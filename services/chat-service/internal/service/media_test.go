package service

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMediaUsesVerifiedMetadataAndOwnerScope(t *testing.T) {
	owner, file, conv, client := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	active := true
	ref := uuid.New()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Service") != "chat-service" || r.Header.Get("X-Internal-Api-Key") != strings.Repeat("k", 32) {
			t.Error("missing internal authentication")
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["expectedOwnerId"] != owner.String() || body["fileId"] != file.String() || body["expectedType"] != "CHAT_ATTACHMENT" {
			t.Error("incorrect file scope")
		}
		if r.URL.Path == "/internal/references" {
			if body["referenceId"] != bindingKey(conv, client) {
				t.Error("unstable reference")
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"id": ref}})
			return
		}
		status := "ACTIVE"
		if !active {
			status = "PENDING"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"id": file, "status": status, "originalFilename": "cv.pdf", "mimeType": "application/pdf", "bytes": 100}})
	}))
	defer server.Close()
	m := &MediaClient{URL: server.URL, Key: strings.Repeat("k", 32), HTTP: server.Client()}
	a, e := m.verify(context.Background(), file, owner)
	if e != nil || a.FileID != file || a.Filename != "cv.pdf" {
		t.Fatalf("metadata: %v %v", a, e)
	}
	if id, e := m.bind(context.Background(), conv, client, file, owner); e != nil || id != ref {
		t.Fatal("bind failed", e)
	}
	active = false
	if _, e = m.verify(context.Background(), file, owner); e == nil {
		t.Fatal("pending upload accepted")
	}
}
