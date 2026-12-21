package service

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"chat-service/internal/kafka"
	"chat-service/internal/model"
	"chat-service/internal/repository"

	"github.com/google/uuid"
)

var (
	ErrNotMember                = repository.ErrNotMember
	ErrCompanyAccessUnavailable = errCompanyAccessUnavailable
	ErrInvalidContent           = errors.New("message content must be 1-4000 characters")
	ErrInvalidMembers           = errors.New("conversation requires at least one other valid member")
)

const maxMessageRunes = 4000

type ChatService struct {
	convRepo   *repository.ConversationRepository
	msgRepo    *repository.MessageRepository
	media      *MediaClient
	identities *ConversationIdentityResolver
	outboxWake chan<- struct{}
}

type InternalConversationAccess struct {
	ConversationID uuid.UUID   `json:"conversation_id"`
	CompanyID      uuid.UUID   `json:"company_id"`
	CandidateID    uuid.UUID   `json:"candidate_id"`
	Members        []uuid.UUID `json:"members"`
	Company        struct {
		Name      string `json:"name"`
		AvatarURL string `json:"avatar_url"`
	} `json:"company"`
	Candidate struct {
		UserID    uuid.UUID `json:"user_id"`
		Name      string    `json:"name"`
		AvatarURL string    `json:"avatar_url"`
	} `json:"candidate"`
	ViewerKind string `json:"viewer_kind"`
}

func (s *ChatService) InternalAccess(ctx context.Context, conversationID, userID uuid.UUID) (*InternalConversationAccess, error) {
	canonical, err := s.convRepo.CanonicalID(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	_, ids, err := s.participant(ctx, canonical, userID)
	if err != nil {
		return nil, err
	}
	companyID, candidateID, err := s.convRepo.CompanyParticipant(ctx, canonical)
	if err != nil {
		return nil, err
	}
	if companyID == uuid.Nil {
		companyID, candidateID, err = s.convRepo.LegacyCallParticipants(ctx, canonical)
		if err != nil {
			return nil, err
		}
	}
	name, avatar, identityErr := s.convRepo.CompanyIdentity(ctx, companyID)
	if identityErr != nil {
		return nil, identityErr
	}
	result := &InternalConversationAccess{ConversationID: canonical, CompanyID: companyID, CandidateID: candidateID, Members: ids, ViewerKind: "COMPANY"}
	result.Company.Name = name
	result.Company.AvatarURL = avatar
	result.Candidate.UserID = candidateID
	if userID == candidateID {
		result.ViewerKind = "CANDIDATE"
	}
	if s.identities != nil {
		result.Candidate.Name, result.Candidate.AvatarURL = s.identities.Profile(ctx, candidateID)
	}
	return result, nil
}

func NewChatService(
	convRepo *repository.ConversationRepository,
	msgRepo *repository.MessageRepository,
	_ *kafka.Producer, // Delivery is owned by the transactional outbox worker.
	identities ...*ConversationIdentityResolver,
) *ChatService {
	svc := &ChatService{
		convRepo: convRepo,
		msgRepo:  msgRepo,
	}
	if len(identities) > 0 {
		svc.identities = identities[0]
	}
	return svc
}

func (s *ChatService) SetOutboxWake(wake chan<- struct{}) { s.outboxWake = wake }

func (s *ChatService) wakeOutbox() {
	select {
	case s.outboxWake <- struct{}{}:
	default:
	}
}

func (s *ChatService) enrich(ctx context.Context, viewer uuid.UUID, conversations ...*model.Conversation) {
	for _, c := range conversations {
		if c == nil {
			continue
		}
		c.CanVideoCall = c.CompanyID != nil
		if !c.IsGroup && c.CompanyID == nil && len(c.Members) == 2 {
			_, _, err := s.convRepo.LegacyCallParticipants(ctx, c.ID)
			c.CanVideoCall = err == nil
		}
		c.LastMessageContent = s.convRepo.LastMessagePreview(ctx, c.ID)
		memberID := viewer
		if c.CompanyID != nil && c.CandidateID != nil && *c.CandidateID != viewer {
			memberID = *c.CompanyID
		}
		states, version, err := s.convRepo.ReadStates(ctx, c.ID, memberID)
		if err == nil {
			c.ReadStates = states
			c.StateVersion = version
			for _, state := range states {
				if state.UserID == memberID {
					c.ReadLast = state.ReadLast
					if !state.ReadLast {
						c.UnreadCount = 1
					}
				}
			}
		}
	}
	if s.identities != nil {
		s.identities.Enrich(ctx, viewer, conversations)
	}
}

func (s *ChatService) companyOf(ctx context.Context, userID uuid.UUID) (uuid.UUID, error) {
	ready, err := s.convRepo.CompanyAccessReady(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if !ready {
		return uuid.Nil, nil
	}
	return s.convRepo.CompanyForUser(ctx, userID)
}

// Return the persisted member key and current human recipients. Company membership
// is checked on every operation, so newly invited and removed employees take effect.
func (s *ChatService) participant(ctx context.Context, convID, userID uuid.UUID) (uuid.UUID, []uuid.UUID, error) {
	companyID, candidateID, err := s.convRepo.CompanyParticipant(ctx, convID)
	if err != nil {
		return uuid.Nil, nil, err
	}
	if companyID == uuid.Nil {
		member, err := s.convRepo.IsMember(ctx, convID, userID)
		if err != nil {
			return uuid.Nil, nil, err
		}
		if !member {
			return uuid.Nil, nil, ErrNotMember
		}
		ids, err := s.convRepo.GetMemberIDs(ctx, convID)
		return userID, ids, err
	}
	ready, readyErr := s.convRepo.CompanyAccessReady(ctx)
	if readyErr != nil || !ready {
		return uuid.Nil, nil, errCompanyAccessUnavailable
	}
	memberID := candidateID
	if userID != candidateID {
		memberID = companyID
		allowed, err := s.convRepo.CompanyMember(ctx, companyID, userID)
		if err != nil {
			return uuid.Nil, nil, err
		}
		if !allowed {
			return uuid.Nil, nil, ErrNotMember
		}
	}
	recipients := []uuid.UUID{candidateID}
	seen := map[uuid.UUID]bool{candidateID: true}
	members, err := s.convRepo.CompanyMembers(ctx, companyID)
	if err != nil {
		return uuid.Nil, nil, err
	}
	for _, memberID := range members {
		if !seen[memberID] {
			recipients = append(recipients, memberID)
			seen[memberID] = true
		}
	}
	return memberID, recipients, nil
}

func (s *ChatService) CreateConversation(ctx context.Context, creatorID uuid.UUID, title string, memberIDs []uuid.UUID, isGroup bool, role ...string) (*model.Conversation, error) {
	// Dedupe, drop nil IDs, and ensure creator is a member.
	seen := map[uuid.UUID]bool{creatorID: true}
	unique := []uuid.UUID{creatorID}
	for _, m := range memberIDs {
		if m == uuid.Nil || seen[m] {
			continue
		}
		seen[m] = true
		unique = append(unique, m)
	}
	if len(unique) < 2 {
		return nil, ErrInvalidMembers
	}
	if !isGroup && len(unique) == 2 && len(role) > 0 {
		ready, readyErr := s.convRepo.CompanyAccessReady(ctx)
		if readyErr != nil || !ready {
			return nil, errCompanyAccessUnavailable
		}
		companyByUser := map[uuid.UUID]uuid.UUID{}
		for _, member := range unique {
			companyID, lookupErr := s.convRepo.CompanyForUser(ctx, member)
			if lookupErr != nil {
				return nil, lookupErr
			}
			companyByUser[member] = companyID
		}
		if len(role) > 0 {
			if role[0] == "RECRUITER" && companyByUser[creatorID] == uuid.Nil {
				return nil, ErrInvalidMembers
			}
			if role[0] == "CANDIDATE" && companyByUser[creatorID] != uuid.Nil {
				return nil, ErrInvalidMembers
			}
			if role[0] != "CANDIDATE" && role[0] != "RECRUITER" {
				return nil, ErrInvalidMembers
			}
			if role[0] == "CANDIDATE" {
				isCandidate, roleErr := s.convRepo.IsCandidate(ctx, creatorID)
				if roleErr != nil {
					return nil, roleErr
				}
				if !isCandidate {
					return nil, ErrInvalidMembers
				}
			}
		}
		companyID := companyByUser[unique[0]]
		candidateID := unique[1]
		if companyID == uuid.Nil {
			companyID, candidateID = companyByUser[unique[1]], unique[0]
		}
		if companyID == uuid.Nil || companyByUser[candidateID] != uuid.Nil {
			return nil, ErrInvalidMembers
		}
		isCandidate, roleErr := s.convRepo.IsCandidate(ctx, candidateID)
		if roleErr != nil {
			return nil, roleErr
		}
		if !isCandidate {
			return nil, ErrInvalidMembers
		}
		conversation, err := s.convRepo.CreateCompanyDirect(ctx, companyID, candidateID)
		if err == nil {
			s.enrich(ctx, creatorID, conversation)
		}
		return conversation, err
	}

	// Check existing 1-on-1 conversation
	if !isGroup && len(unique) == 2 {
		existing, err := s.convRepo.FindDirectConversation(ctx, unique[0], unique[1])
		if err == nil && existing != nil {
			s.enrich(ctx, creatorID, existing)
			return existing, nil
		}
	}

	conversation, err := s.convRepo.Create(ctx, strings.TrimSpace(title), isGroup, unique)
	if err == nil {
		s.enrich(ctx, creatorID, conversation)
	}
	return conversation, err
}

func (s *ChatService) CreateCompanyConversation(ctx context.Context, candidateID, companyID uuid.UUID) (*model.Conversation, error) {
	if candidateID == uuid.Nil || companyID == uuid.Nil {
		return nil, ErrInvalidMembers
	}
	ready, readyErr := s.convRepo.CompanyAccessReady(ctx)
	if readyErr != nil || !ready {
		return nil, errCompanyAccessUnavailable
	}
	companyForCandidate, err := s.convRepo.CompanyForUser(ctx, candidateID)
	if err != nil {
		return nil, err
	}
	_, _, err = s.convRepo.CompanyIdentity(ctx, companyID)
	if err != nil || companyForCandidate != uuid.Nil {
		return nil, ErrInvalidMembers
	}
	isCandidate, err := s.convRepo.IsCandidate(ctx, candidateID)
	if err != nil {
		return nil, err
	}
	if !isCandidate {
		return nil, ErrInvalidMembers
	}
	conversation, err := s.convRepo.CreateCompanyDirect(ctx, companyID, candidateID)
	if err == nil {
		s.enrich(ctx, candidateID, conversation)
	}
	return conversation, err
}

func (s *ChatService) GetConversation(ctx context.Context, convID, userID uuid.UUID) (*model.Conversation, error) {
	var err error
	convID, err = s.convRepo.CanonicalID(ctx, convID)
	if err != nil {
		return nil, err
	}
	memberID, _, err := s.participant(ctx, convID, userID)
	if err != nil {
		return nil, err
	}
	conversation, err := s.convRepo.FindByID(ctx, convID, memberID)
	if err == nil {
		s.enrich(ctx, userID, conversation)
	}
	return conversation, err
}

func (s *ChatService) ListUserConversations(ctx context.Context, userID uuid.UUID, role ...string) ([]*model.Conversation, error) {
	companyID := uuid.Nil
	var err error
	if len(role) == 0 || role[0] != "CANDIDATE" {
		companyID, err = s.companyOf(ctx, userID)
		if err != nil {
			return nil, err
		}
	}
	conversations, err := s.convRepo.ListByUserID(ctx, userID, companyID)
	if err == nil {
		s.enrich(ctx, userID, conversations...)
	}
	return conversations, err
}

func (s *ChatService) SendMessage(ctx context.Context, convID, senderID, clientMsgID uuid.UUID, content string, fileIDs ...uuid.UUID) (*model.Message, []uuid.UUID, error) {
	fileID := uuid.Nil
	if len(fileIDs) > 0 {
		fileID = fileIDs[0]
	}
	if (strings.TrimSpace(content) == "" && fileID == uuid.Nil) || utf8.RuneCountInString(content) > maxMessageRunes {
		return nil, nil, ErrInvalidContent
	}
	var err error
	convID, err = s.convRepo.CanonicalID(ctx, convID)
	if err != nil {
		return nil, nil, err
	}

	memberID, recipients, err := s.participant(ctx, convID, senderID)
	if err != nil {
		return nil, nil, err
	}
	var notifyIDs []uuid.UUID
	if memberID != senderID {
		companyID, candidateID, err := s.convRepo.CompanyParticipant(ctx, convID)
		if err != nil {
			return nil, nil, err
		}
		if companyID != uuid.Nil {
			if memberID == companyID {
				notifyIDs = []uuid.UUID{candidateID}
			} else {
				notifyIDs = make([]uuid.UUID, 0, len(recipients))
				for _, id := range recipients {
					if id != candidateID {
						notifyIDs = append(notifyIDs, id)
					}
				}
			}
		}
	}
	senderName := ""
	if s.identities != nil {
		companyID, _, lookupErr := s.convRepo.CompanyParticipant(ctx, convID)
		if lookupErr != nil {
			return nil, nil, lookupErr
		}
		if companyID != uuid.Nil {
			// Company members are in the local projection. Do not wait for the
			// profile service on the message write path.
			if s.identities.companies != nil {
				senderName = strings.TrimSpace(s.identities.companies.CompanyMemberName(ctx, senderID))
			}
		} else {
			stub := &model.Message{SenderID: senderID}
			s.identities.EnrichMessages(ctx, []*model.Message{stub})
			senderName = stub.SenderName
		}
	}
	var attachment *model.Attachment
	if fileID != uuid.Nil {
		attachment, err = s.media.verify(ctx, fileID, senderID)
		if err != nil {
			return nil, nil, err
		}
		if err = s.msgRepo.ReserveFile(ctx, convID, clientMsgID, senderID, attachment); err != nil {
			return nil, nil, err
		}
		if _, err = s.media.bind(ctx, convID, clientMsgID, fileID, senderID); err != nil {
			return nil, nil, err
		}
	}
	msg, created, err := s.msgRepo.CreateAs(ctx, convID, memberID, senderID, clientMsgID, content, senderName, recipients, notifyIDs, attachment)
	if err != nil {
		return nil, nil, err
	}
	if created {
		s.wakeOutbox()
	}

	return msg, recipients, nil
}

func (s *ChatService) ListMessages(ctx context.Context, convID, userID uuid.UUID, limit int, before time.Time, beforeID ...uuid.UUID) ([]*model.Message, error) {
	var err error
	convID, err = s.convRepo.CanonicalID(ctx, convID)
	if err != nil {
		return nil, err
	}
	_, _, err = s.participant(ctx, convID, userID)
	if err != nil {
		return nil, err
	}

	messages, err := s.msgRepo.List(ctx, convID, limit, before, beforeID...)
	if err == nil && s.identities != nil {
		s.identities.EnrichMessages(ctx, messages)
	}
	return messages, err
}

func (s *ChatService) CountUnread(ctx context.Context, userID uuid.UUID, role ...string) (int, error) {
	companyID := uuid.Nil
	var err error
	if len(role) == 0 || role[0] != "CANDIDATE" {
		companyID, err = s.companyOf(ctx, userID)
		if err != nil {
			return 0, err
		}
	}
	return s.convRepo.CountUnreadFor(ctx, userID, companyID)
}
func (s *ChatService) MarkRead(ctx context.Context, convID, userID uuid.UUID) (*model.ReadState, error) {
	var err error
	convID, err = s.convRepo.CanonicalID(ctx, convID)
	if err != nil {
		return nil, err
	}
	memberID, recipients, err := s.participant(ctx, convID, userID)
	if err != nil {
		return nil, err
	}
	readSideIDs := []uuid.UUID{userID}
	if memberID != userID {
		companyID, candidateID, err := s.convRepo.CompanyParticipant(ctx, convID)
		if err != nil {
			return nil, err
		}
		if companyID == memberID {
			readSideIDs = []uuid.UUID{}
			for _, id := range recipients {
				if id != candidateID {
					readSideIDs = append(readSideIDs, id)
				}
			}
		}
	}
	state, err := s.convRepo.MarkReadAs(ctx, convID, memberID, recipients, readSideIDs)
	if err == nil {
		s.wakeOutbox()
	}
	return state, err
}
func (s *ChatService) MarkMessageRead(ctx context.Context, msgID, userID uuid.UUID) (*model.ReadState, error) {
	convID, err := s.msgRepo.ConversationIDForMessage(ctx, msgID)
	if err != nil {
		return nil, err
	}
	return s.MarkRead(ctx, convID, userID)
}
