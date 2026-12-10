package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
)

func TestConversationClientUsesChatServiceAccessContract(t *testing.T) {
	conversationID, companyID, candidateID, staffID, viewerID := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/internal/v1/conversations/access" || r.Method != http.MethodPost {
			t.Fatalf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("X-Internal-Service") != "video-service" || r.Header.Get("X-Internal-Api-Key") != "unit-test-key" {
			t.Fatal("internal service authentication headers missing")
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if body["conversation_id"] != conversationID.String() || body["user_id"] != viewerID.String() {
			t.Fatalf("unexpected access request body: %#v", body)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{
			"conversation_id": conversationID.String(), "company_id": companyID.String(), "candidate_id": candidateID.String(),
			"members": []string{staffID.String()}, "company": map[string]string{"name": "Trusted Company", "avatar_url": "https://example.test/company.png"},
			"candidate":   map[string]string{"user_id": candidateID.String(), "name": "Trusted Candidate", "avatar_url": "https://example.test/candidate.png"},
			"viewer_kind": "COMPANY",
		}})
	}))
	defer server.Close()

	access, err := NewConversationClient(server.URL, "unit-test-key").Access(context.Background(), conversationID.String(), viewerID)
	if err != nil {
		t.Fatal(err)
	}
	if access.ViewerKind != "company" || access.Company.Name != "Trusted Company" || access.Candidate.Name != "Trusted Candidate" || len(access.Members) != 1 || access.Members[0] != staffID {
		t.Fatalf("chat access was not decoded as authoritative company identity: %+v", access)
	}
}
