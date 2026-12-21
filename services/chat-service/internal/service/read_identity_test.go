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
	viewer, peer := uuid.New(), uuid.New()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/company/internal/v1/chat-identities" {
			t.Fatal("company-service was called at request time")
		}
		json.NewEncoder(w).Encode(map[string]any{"data": []identityRecord{{UserID: peer, Name: "Personal Reader", AvatarURL: "https://example.test/personal-avatar.png"}}})
	}))
	defer server.Close()
	resolver := NewConversationIdentityResolver(server.URL+"/profile", "profile-contract-key-00000000000000001")
	c := &model.Conversation{Members: []uuid.UUID{viewer, peer}, ReadStates: []model.ReadState{{UserID: peer}}}
	resolver.Enrich(context.Background(), viewer, []*model.Conversation{c})
	if c.Counterpart == nil || c.Counterpart.AvatarURL != "https://example.test/personal-avatar.png" {
		t.Fatal("profile enrichment did not use the local company projection boundary")
	}
	if c.ReadStates[0].AvatarURL != "https://example.test/personal-avatar.png" || c.ReadStates[0].DisplayName != "Personal Reader" {
		t.Fatal("receipt used company identity")
	}
}
