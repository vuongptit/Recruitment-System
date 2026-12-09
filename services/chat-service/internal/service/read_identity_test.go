package service

import (
	"chat-service/internal/model"
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestReceiptUsesPersonalAvatarRatherThanCompanyLogo(t *testing.T) {
	viewer, peer, companyID := uuid.New(), uuid.New(), uuid.New()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var record identityRecord
		if r.URL.Path == "/company/internal/v1/chat-identities" {
			record = identityRecord{UserID: peer, CompanyID: companyID, Name: "Employer", AvatarURL: "https://example.test/company-logo.png"}
		} else {
			record = identityRecord{UserID: peer, Name: "Personal Reader", AvatarURL: "https://example.test/personal-avatar.png"}
		}
		json.NewEncoder(w).Encode(map[string]any{"data": []identityRecord{record}})
	}))
	defer server.Close()
	resolver := NewConversationIdentityResolver(server.URL+"/company", "chat-contract-key-00000000000000001", server.URL+"/profile", "chat-contract-key-00000000000000001")
	c := &model.Conversation{Members: []uuid.UUID{viewer, peer}, ReadStates: []model.ReadState{{UserID: peer}}}
	resolver.Enrich(context.Background(), viewer, []*model.Conversation{c})
	if c.Counterpart == nil || c.Counterpart.AvatarURL != "https://example.test/company-logo.png" {
		t.Fatal("company identity changed")
	}
	if c.ReadStates[0].AvatarURL != "https://example.test/personal-avatar.png" || c.ReadStates[0].DisplayName != "Personal Reader" {
		t.Fatal("receipt used company identity")
	}
}
