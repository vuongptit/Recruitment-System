package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"video-service/internal/kafka"
	"video-service/internal/livekit"
	"video-service/internal/model"
	"video-service/internal/repository"

	"github.com/google/uuid"
	lk "github.com/livekit/protocol/livekit"
	"github.com/livekit/protocol/webhook"
	"github.com/redis/go-redis/v9"
)

type VideoService struct {
	repo          *repository.VideoRepository
	tokenIssuer   *livekit.TokenIssuer
	producer      *kafka.Producer
	rdb           *redis.Client
	conversations *ConversationClient
}

func (s *VideoService) SetConversationClient(client *ConversationClient) { s.conversations = client }

func (s *VideoService) RunOutbox(ctx context.Context) {
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	lastLiveKitReconcile := time.Time{}
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.repo.ReconcileCallStates(ctx); err != nil {
				continue
			}
			if s.conversations != nil {
				members, err := s.repo.MembershipsToReconcile(ctx)
				if err == nil {
					for _, m := range members {
						_, accessErr := s.conversations.Access(ctx, m.Conversation, m.UserID)
						if accessErr != nil {
							if isAccessRevoked(accessErr) {
								_ = s.tokenIssuer.RemoveParticipant(ctx, m.Room, m.UserID.String())
								_ = s.repo.RemoveRevokedParticipant(ctx, m.CallID, m.UserID)
								continue
							}
							break
						}
						_ = s.repo.MarkMembershipChecked(ctx, m.CallID, m.UserID)
					}
				}
			}
			if time.Since(lastLiveKitReconcile) >= 5*time.Second {
				lastLiveKitReconcile = time.Now()
				rooms, roomErr := s.repo.OpenCompanyRooms(ctx)
				if roomErr == nil {
					for _, room := range rooms {
						identities, listErr := s.tokenIssuer.RoomParticipants(ctx, room.Name)
						if listErr == nil {
							_ = s.repo.ReconcileLiveParticipants(ctx, room.ID, identities)
						}
					}
				}
			}
			rooms, err := s.repo.RoomsNeedingClosure(ctx)
			if err == nil {
				for _, room := range rooms {
					if s.tokenIssuer.CloseRoom(ctx, room.Name) == nil {
						_ = s.repo.MarkRoomClosed(ctx, room.ID)
					} else {
						_ = s.repo.MarkRoomCloseAttempt(ctx, room.ID)
					}
				}
			}
			if s.producer == nil {
				continue
			}
			if err := s.producer.EnsureCallUpdatedTopic(ctx); err != nil {
				continue
			}
			for i := 0; i < 50; i++ {
				e, err := s.repo.NextOutbox(ctx)
				if err != nil || e == nil {
					break
				}
				payload, filterErr := s.filterOutboxRecipients(ctx, e.Payload)
				if filterErr != nil {
					break
				}
				if err = s.producer.PublishCallUpdated(ctx, e.ID.String(), e.AggregateID.String(), payload); err != nil {
					break
				}
				if err = s.repo.MarkOutboxPublished(ctx, e.ID); err != nil {
					break
				}
			}
		}
	}
}

func (s *VideoService) filterOutboxRecipients(ctx context.Context, payload []byte) ([]byte, error) {
	var event map[string]any
	if err := json.Unmarshal(payload, &event); err != nil {
		return nil, err
	}
	raw, _ := event["recipient_ids"].([]any)
	data, _ := event["data"].(map[string]any)
	conv, _ := data["conversation_id"].(string)
	kept := make([]string, 0, len(raw))
	for _, value := range raw {
		sid, ok := value.(string)
		if !ok {
			continue
		}
		id, err := uuid.Parse(sid)
		if err != nil {
			continue
		}
		_, err = s.conversations.Access(ctx, conv, id)
		if err != nil {
			if isAccessRevoked(err) {
				continue
			}
			return nil, err
		}
		kept = append(kept, id.String())
	}
	event["recipient_ids"] = kept
	return json.Marshal(event)
}

func (s *VideoService) HandleLiveKitWebhook(ctx context.Context, event *lk.WebhookEvent) error {
	if event == nil || event.GetRoom() == nil {
		return fmt.Errorf("invalid LiveKit webhook")
	}
	room := event.GetRoom().GetName()
	switch event.GetEvent() {
	case webhook.EventParticipantJoined:
		if event.GetParticipant() == nil {
			return fmt.Errorf("missing participant")
		}
		return s.repo.HandleLiveKitParticipant(ctx, event.GetId(), room, event.GetParticipant().GetIdentity(), true)
	case webhook.EventParticipantLeft:
		if event.GetParticipant() == nil {
			return fmt.Errorf("missing participant")
		}
		return s.repo.HandleLiveKitParticipant(ctx, event.GetId(), room, event.GetParticipant().GetIdentity(), false)
	case webhook.EventRoomFinished:
		return s.repo.EndByRoom(ctx, event.GetId(), room)
	default:
		return nil
	}
}

func (s *VideoService) ReceiveLiveKitWebhook(r *http.Request) error {
	event, err := webhook.ReceiveWebhookEvent(r, s.tokenIssuer.WebhookKeyProvider())
	if err != nil {
		return err
	}
	return s.HandleLiveKitWebhook(r.Context(), event)
}

func (s *VideoService) CreateConversationCall(ctx context.Context, convID string, userID uuid.UUID, name, title string) (*model.VideoCall, error) {
	access, err := s.conversations.Access(ctx, convID, userID)
	if err != nil {
		return nil, err
	}
	if access.ViewerKind != "company" && access.ViewerKind != "candidate" {
		return nil, fmt.Errorf("user is not a current conversation member")
	}
	if strings.TrimSpace(title) == "" {
		title = "Cuộc phỏng vấn mới"
	}
	candidateID, err := uuid.Parse(access.CandidateID)
	if err != nil {
		return nil, fmt.Errorf("invalid candidate identity from chat service")
	}
	staff := make([]uuid.UUID, 0, len(access.Members))
	for _, memberID := range access.Members {
		if memberID == candidateID {
			continue
		}
		if access.ViewerKind == "company" && memberID == userID {
			staff = append(staff, memberID)
			continue
		}
		if s.rdb == nil {
			return nil, fmt.Errorf("presence service unavailable")
		}
		count, presenceErr := s.rdb.ZCount(ctx, fmt.Sprintf("presence:leases:%s", memberID), fmt.Sprintf("(%d", time.Now().UnixMilli()), "+inf").Result()
		if presenceErr != nil {
			return nil, fmt.Errorf("presence service unavailable: %w", presenceErr)
		}
		if count > 0 {
			staff = append(staff, memberID)
		}
	}
	if len(staff) == 0 {
		return nil, fmt.Errorf("no company employees are online")
	}
	call := &model.VideoCall{HostID: userID, Title: title, ConversationID: convID, CreatorName: access.Company.Name}
	if access.ViewerKind == "company" {
		call.CreatorAvatarURL = access.Company.AvatarURL
	} else {
		call.CreatorAvatarURL = access.Company.AvatarURL
	}
	if err := s.repo.CreateCompanyCall(ctx, call, staff, access.Members, candidateID, access.Company.Name, access.Company.AvatarURL, access.Candidate.Name, access.Candidate.AvatarURL); err != nil {
		return nil, err
	}
	return s.decorateCall(ctx, call, userID, access)
}

func (s *VideoService) CurrentConversationCall(ctx context.Context, convID string, userID uuid.UUID) (*model.VideoCall, error) {
	access, err := s.conversations.Access(ctx, convID, userID)
	if err != nil {
		return nil, err
	}
	call, err := s.repo.CurrentConversationCall(ctx, convID)
	if err != nil || call == nil {
		return call, err
	}
	return s.decorateCall(ctx, call, userID, access)
}

func (s *VideoService) CallSnapshot(ctx context.Context, callID, userID uuid.UUID) (*model.VideoCall, error) {
	call, err := s.repo.FindByID(ctx, callID)
	if err != nil {
		return nil, err
	}
	if call.CallType == "company" {
		access, e := s.conversations.Access(ctx, call.ConversationID, userID)
		if e != nil {
			return nil, e
		}
		return s.decorateCall(ctx, call, userID, access)
	}
	ok, err := s.repo.IsParticipant(ctx, callID, userID)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf("user is not invited to this call")
	}
	call.Participants, err = s.repo.CallParticipants(ctx, callID)
	if err != nil {
		return nil, err
	}
	call.ParticipantCount = 0
	for _, participant := range call.Participants {
		if participant.Joined {
			call.ParticipantCount++
		}
	}
	rejected, err := s.repo.ParticipantRejected(ctx, callID, userID)
	if err != nil {
		return nil, err
	}
	call.CanJoin = (call.Status == "waiting" || call.Status == "active") && !rejected
	call.CanEnd = call.HostID == userID
	call.CanReject = call.Status == "waiting" && !call.CanEnd && !rejected
	return call, nil
}

func (s *VideoService) ConversationInvitations(ctx context.Context, userID uuid.UUID) ([]*model.VideoCall, error) {
	calls, err := s.repo.ConversationInvitations(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := []*model.VideoCall{}
	for _, call := range calls {
		access, e := s.conversations.Access(ctx, call.ConversationID, userID)
		if e != nil {
			continue
		}
		decorated, e := s.decorateCall(ctx, call, userID, access)
		if e == nil {
			out = append(out, decorated)
		}
	}
	return out, nil
}

func (s *VideoService) decorateCall(ctx context.Context, call *model.VideoCall, userID uuid.UUID, access *ConversationAccess) (*model.VideoCall, error) {
	if call == nil {
		return nil, nil
	}
	parts, err := s.repo.CallParticipants(ctx, call.ID)
	if err != nil {
		return nil, err
	}
	call.Participants = parts
	call.ParticipantCount = 0
	for _, participant := range parts {
		if participant.Joined {
			call.ParticipantCount++
		}
	}
	if access.ViewerKind == "company" {
		call.Caller.DisplayName = access.Candidate.Name
		call.Caller.AvatarURL = access.Candidate.AvatarURL
	} else {
		call.Caller.DisplayName = access.Company.Name
		call.Caller.AvatarURL = access.Company.AvatarURL
	}
	rejected, err := s.repo.ParticipantRejected(ctx, call.ID, userID)
	if err != nil {
		return nil, err
	}
	call.CanJoin = (call.Status == "waiting" || call.Status == "active") && !rejected
	call.CanEnd = call.HostID == userID
	call.CanReject = call.Status == "waiting" && call.HostID != userID && !rejected
	return call, nil
}

func NewVideoService(
	repo *repository.VideoRepository,
	tokenIssuer *livekit.TokenIssuer,
	producer *kafka.Producer,
	rdb *redis.Client,
) *VideoService {
	return &VideoService{
		repo:        repo,
		tokenIssuer: tokenIssuer,
		producer:    producer,
		rdb:         rdb,
	}
}

func (s *VideoService) CreateCall(ctx context.Context, hostID uuid.UUID, title string, participantIDs []uuid.UUID, conversationID string) (*model.VideoCall, error) {
	if strings.TrimSpace(title) == "" {
		title = "Cuộc phỏng vấn mới"
	}

	// Check if non-host participants are online via Redis presence
	if s.rdb != nil {
		for _, pid := range participantIDs {
			if pid == hostID {
				continue
			}
			if s.rdb == nil {
				return nil, fmt.Errorf("presence service unavailable")
			}
			count, err := s.rdb.ZCount(ctx, fmt.Sprintf("presence:leases:%s", pid), fmt.Sprintf("(%d", time.Now().UnixMilli()), "+inf").Result()
			if err != nil {
				return nil, fmt.Errorf("presence service unavailable: %w", err)
			}
			if count == 0 {
				return nil, fmt.Errorf("Người nhận hiện không trực tuyến")
			}
		}
	}

	roomName := fmt.Sprintf("interview_%s", uuid.New().String()[:8])
	call := &model.VideoCall{
		ID:             uuid.New(),
		RoomName:       roomName,
		HostID:         hostID,
		Title:          title,
		Status:         "waiting",
		ConversationID: conversationID,
	}

	if err := s.repo.CreateCall(ctx, call, participantIDs); err != nil {
		return nil, err
	}

	// Produce Kafka event
	if s.producer != nil {
		_ = s.producer.PublishCallStarted(ctx, call, participantIDs, conversationID)
	}

	return call, nil
}

type JoinCallResult struct {
	Token      string           `json:"token"`
	RoomName   string           `json:"room_name"`
	LiveKitURL string           `json:"livekit_url"`
	Call       *model.VideoCall `json:"call"`
}

func (s *VideoService) JoinCall(ctx context.Context, callID, userID uuid.UUID, userName string, avatarURL ...string) (*JoinCallResult, error) {
	call, err := s.repo.FindByID(ctx, callID)
	if err != nil {
		return nil, err
	}

	if call.Status != "waiting" && call.Status != "active" {
		return nil, fmt.Errorf("this video call has ended")
	}
	companyCall := call.CallType == "company"
	resolvedAvatar := ""
	if len(avatarURL) > 0 {
		resolvedAvatar = strings.TrimSpace(avatarURL[0])
	}
	var access *ConversationAccess
	if companyCall {
		rejected, rejectErr := s.repo.ParticipantRejected(ctx, callID, userID)
		if rejectErr != nil {
			return nil, rejectErr
		}
		if rejected {
			return nil, fmt.Errorf("call invitation was rejected")
		}
		var accessErr error
		access, accessErr = s.conversations.Access(ctx, call.ConversationID, userID)
		if accessErr != nil {
			return nil, accessErr
		}
		if access.ViewerKind == "company" {
			userName = access.Company.Name
			if access.Company.AvatarURL != "" {
				resolvedAvatar = access.Company.AvatarURL
			}
			if err := s.repo.EnsureCompanyParticipant(ctx, callID, userID, access.Company.Name, access.Company.AvatarURL, false); err != nil {
				return nil, err
			}
		} else if access.ViewerKind == "candidate" {
			userName = access.Candidate.Name
			if access.Candidate.AvatarURL != "" {
				resolvedAvatar = access.Candidate.AvatarURL
			}
			candidateID, parseErr := uuid.Parse(access.CandidateID)
			if parseErr != nil || candidateID != userID {
				return nil, fmt.Errorf("user is not the conversation candidate")
			}
			if err := s.repo.EnsureCompanyParticipant(ctx, callID, userID, access.Candidate.Name, access.Candidate.AvatarURL, true); err != nil {
				return nil, err
			}
		} else {
			return nil, fmt.Errorf("user is not a current conversation member")
		}
		if err := s.repo.RecordCompanyJoin(ctx, callID, userID); err != nil {
			return nil, err
		}
		call, err = s.repo.FindByID(ctx, callID)
		if err != nil {
			return nil, err
		}
	}

	if !companyCall {
		err = s.repo.AddParticipant(ctx, callID, userID)
	}
	if err != nil {
		return nil, err
	}

	var metadata string
	if resolvedAvatar != "" {
		metaBytes, _ := json.Marshal(map[string]string{"avatar_url": resolvedAvatar})
		metadata = string(metaBytes)
	}

	token, err := s.tokenIssuer.GenerateJoinToken(call.RoomName, userID.String(), userName, metadata)
	if err != nil {
		return nil, err
	}
	if companyCall {
		call, err = s.decorateCall(ctx, call, userID, access)
		if err != nil {
			return nil, err
		}
	}

	return &JoinCallResult{
		Token:      token,
		RoomName:   call.RoomName,
		LiveKitURL: s.tokenIssuer.LiveKitURL(),
		Call:       call,
	}, nil
}

func (s *VideoService) EndCall(ctx context.Context, callID, userID uuid.UUID) error {
	call, err := s.repo.FindByID(ctx, callID)
	if err != nil {
		return err
	}

	if call.CallType == "company" {
		if call.HostID != userID {
			return fmt.Errorf("user is not authorized to end this call")
		}
		if _, err := s.conversations.Access(ctx, call.ConversationID, userID); err != nil {
			return err
		}
	}
	isParticipant, err := s.repo.IsParticipant(ctx, callID, userID)
	if err != nil {
		return err
	}
	if call.HostID != userID && !isParticipant {
		return fmt.Errorf("user is not authorized to end this call")
	}

	if err := s.repo.EndCall(ctx, callID); err != nil {
		return err
	}
	if call.CallType == "company" {
		if err := s.tokenIssuer.CloseRoom(ctx, call.RoomName); err != nil {
			return fmt.Errorf("call ended but LiveKit room closure failed: %w", err)
		}
		_ = s.repo.MarkRoomClosed(ctx, callID)
	}

	if s.producer != nil {
		pIDs, _ := s.repo.GetParticipantIDs(ctx, callID)
		_ = s.producer.PublishCallEnded(ctx, call, pIDs...)
	}

	return nil
}

func (s *VideoService) RejectCall(ctx context.Context, callID, userID uuid.UUID) error {
	call, err := s.repo.FindByID(ctx, callID)
	if err != nil {
		return err
	}

	if call.CallType == "company" {
		if _, err := s.conversations.Access(ctx, call.ConversationID, userID); err != nil {
			return err
		}
		return s.repo.RejectCompanyCall(ctx, callID, userID)
	}
	if err := s.repo.RejectCall(ctx, callID, userID); err != nil {
		return err
	}

	if s.producer != nil {
		pIDs, _ := s.repo.GetParticipantIDs(ctx, callID)
		_ = s.producer.PublishCallEnded(ctx, call, pIDs...)
	}

	return nil
}

func (s *VideoService) LeaveCall(ctx context.Context, callID, userID uuid.UUID) error {
	call, err := s.repo.FindByID(ctx, callID)
	if err != nil {
		return err
	}
	if call.CallType == "company" {
		if _, err = s.conversations.Access(ctx, call.ConversationID, userID); err != nil {
			return err
		}
	}
	return s.repo.LeaveCall(ctx, callID, userID)
}

func (s *VideoService) ListCalls(ctx context.Context, userID uuid.UUID) ([]*model.VideoCall, error) {
	return s.repo.ListActiveCalls(ctx, userID)
}
