package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"chat-service/internal/model"
	"chat-service/internal/repository"
	"github.com/google/uuid"
)

var errCompanyAccessUnavailable = errors.New("company membership service unavailable")

type identityRecord struct {
	UserID    uuid.UUID `json:"userId"`
	CompanyID uuid.UUID `json:"companyId"`
	Name      string    `json:"name"`
	AvatarURL string    `json:"avatarUrl"`
}

type ConversationIdentityResolver struct {
	profileURL, profileKey string
	client                 *http.Client
	companies              *repository.ConversationRepository
}

func NewConversationIdentityResolver(profileURL, profileKey string) *ConversationIdentityResolver {
	return &ConversationIdentityResolver{
		profileURL: strings.TrimRight(profileURL, "/"), profileKey: profileKey,
		client: &http.Client{Timeout: 1500 * time.Millisecond, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }},
	}
}

func (r *ConversationIdentityResolver) SetCompanyProjection(repo *repository.ConversationRepository) {
	r.companies = repo
}

func (r *ConversationIdentityResolver) Profile(ctx context.Context, userID uuid.UUID) (string, string) {
	profile := r.lookup(ctx, r.profileURL, r.profileKey, []uuid.UUID{userID}, "profile")[userID]
	return strings.TrimSpace(profile.Name), profile.AvatarURL
}

// Enrich only records that Chat has already authorized for the viewer. Batch
// non-self direct peers, never enumerate profiles from caller-supplied user IDs.
func (r *ConversationIdentityResolver) Enrich(ctx context.Context, viewer uuid.UUID, conversations []*model.Conversation) {
	peers := map[uuid.UUID]bool{}
	companyIDs := map[uuid.UUID]bool{}
	legacyCompanies := map[uuid.UUID]uuid.UUID{}
	for _, conversation := range conversations {
		if conversation != nil {
			if conversation.CompanyID != nil {
				companyIDs[*conversation.CompanyID] = true
			}
			conversation.Counterpart = nil
		}
		if conversation != nil {
			for _, state := range conversation.ReadStates {
				peers[state.UserID] = true
			}
		}
		if peer, ok := directPeer(viewer, conversation); ok {
			if conversation.CompanyID != nil && peer == *conversation.CompanyID {
				continue
			}
			if conversation.CompanyID == nil && r.companies != nil {
				companyID, _ := r.companies.CompanyForUser(ctx, peer)
				if companyID != uuid.Nil {
					companyIDs[companyID] = true
					legacyCompanies[peer] = companyID
					continue
				}
			}
			peers[peer] = true
		}
	}
	if len(peers) == 0 && len(companyIDs) == 0 {
		return
	}
	ids := make([]uuid.UUID, 0, len(peers))
	for id := range peers {
		ids = append(ids, id)
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	profiles := r.lookup(ctx, r.profileURL, r.profileKey, ids, "profile")
	companies := map[uuid.UUID]identityRecord{}
	if r.companies != nil {
		for id := range companyIDs {
			name, avatar, err := r.companies.CompanyIdentity(ctx, id)
			if err == nil {
				companies[id] = identityRecord{UserID: id, CompanyID: id, Name: name, AvatarURL: avatar}
			}
		}
		for _, conversation := range conversations {
			if conversation != nil && conversation.CompanyID != nil {
				conversation.ActiveCompanyMembers, _ = r.companies.CompanyMembers(ctx, *conversation.CompanyID)
			}
		}
	}
	for _, conversation := range conversations {
		if conversation != nil {
			for i := range conversation.ReadStates {
				state := &conversation.ReadStates[i]
				if conversation.CompanyID != nil && state.UserID == *conversation.CompanyID {
					if company, found := companies[state.UserID]; found {
						state.DisplayName = company.Name
						state.AvatarURL = company.AvatarURL
					}
					continue
				}
				if profile, found := profiles[state.UserID]; found {
					state.DisplayName = strings.TrimSpace(profile.Name)
					state.AvatarURL = profile.AvatarURL
				}
			}
		}
		peer, ok := directPeer(viewer, conversation)
		if !ok {
			continue
		}
		companyID := legacyCompanies[peer]
		if conversation.CompanyID != nil && peer == *conversation.CompanyID {
			companyID = peer
		}
		if company, found := companies[companyID]; found && company.CompanyID != uuid.Nil && strings.TrimSpace(company.Name) != "" {
			identity := &model.ConversationIdentity{Kind: "COMPANY", DisplayName: company.Name, AvatarURL: company.AvatarURL, CompanyID: &company.CompanyID}
			if conversation.CompanyID == nil {
				identity.UserID = &peer
			}
			conversation.Counterpart = identity
		} else if profile, found := profiles[peer]; found {
			name := strings.TrimSpace(profile.Name)
			if name == "" {
				name = "Ứng viên chưa cập nhật tên"
			}
			conversation.Counterpart = &model.ConversationIdentity{UserID: &peer, Kind: "CANDIDATE", DisplayName: name, AvatarURL: profile.AvatarURL}
		}
	}
}

func directPeer(viewer uuid.UUID, conversation *model.Conversation) (uuid.UUID, bool) {
	if conversation == nil || conversation.IsGroup {
		return uuid.Nil, false
	}
	if conversation.CompanyID != nil && conversation.CandidateID != nil {
		if viewer == *conversation.CandidateID {
			return *conversation.CompanyID, true
		}
		return *conversation.CandidateID, true
	}
	if len(conversation.Members) != 2 {
		return uuid.Nil, false
	}
	if conversation.Members[0] == viewer && conversation.Members[1] != viewer && conversation.Members[1] != uuid.Nil {
		return conversation.Members[1], true
	}
	if conversation.Members[1] == viewer && conversation.Members[0] != viewer && conversation.Members[0] != uuid.Nil {
		return conversation.Members[0], true
	}
	return uuid.Nil, false
}

func (r *ConversationIdentityResolver) lookup(ctx context.Context, base, key string, ids []uuid.UUID, source string) map[uuid.UUID]identityRecord {
	result := map[uuid.UUID]identityRecord{}
	u, err := url.Parse(base)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" || len(key) < 32 {
		return result
	}
	for start := 0; start < len(ids); start += 100 {
		if ctx.Err() != nil {
			break
		}
		end := start + 100
		if end > len(ids) {
			end = len(ids)
		}
		batch := ids[start:end]
		body, _ := json.Marshal(map[string]any{"userIds": batch})
		request, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/internal/v1/chat-identities", bytes.NewReader(body))
		if err != nil {
			break
		}
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Internal-Service", "chat-service")
		request.Header.Set("X-Internal-Api-Key", key)
		response, err := r.client.Do(request)
		if err != nil {
			log.Printf("[Chat] %s identity lookup unavailable", source)
			break
		}
		var envelope struct {
			Data []identityRecord `json:"data"`
		}
		err = json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&envelope)
		response.Body.Close()
		if response.StatusCode != http.StatusOK || err != nil {
			log.Printf("[Chat] %s identity lookup unavailable", source)
			break
		}
		requested := map[uuid.UUID]bool{}
		for _, id := range batch {
			requested[id] = true
		}
		for _, record := range envelope.Data {
			if requested[record.UserID] {
				result[record.UserID] = record
			}
		}
	}
	return result
}

func (r *ConversationIdentityResolver) EnrichMessages(ctx context.Context, messages []*model.Message) {
	ids, seen := []uuid.UUID{}, map[uuid.UUID]bool{}
	for _, message := range messages {
		if message != nil && !seen[message.SenderID] {
			ids = append(ids, message.SenderID)
			seen[message.SenderID] = true
		}
	}
	if len(ids) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	profiles := r.lookup(ctx, r.profileURL, r.profileKey, ids, "profile")
	for _, message := range messages {
		if message != nil {
			if r.companies != nil {
				message.SenderName = strings.TrimSpace(r.companies.CompanyMemberName(ctx, message.SenderID))
			}
			if message.SenderName == "" {
				message.SenderName = strings.TrimSpace(profiles[message.SenderID].Name)
			}
		}
	}
}
