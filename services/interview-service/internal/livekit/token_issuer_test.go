package livekit

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/livekit/protocol/auth"
	lk "github.com/livekit/protocol/livekit"
	"google.golang.org/protobuf/proto"
)

func TestTokenIssuerGenerateJoinToken(t *testing.T) {
	issuer := NewTokenIssuer("wss://livekit.recruitment.local", "devkey", "secret01234567890123456789012345")
	if issuer.LiveKitURL() != "wss://livekit.recruitment.local" {
		t.Fatalf("unexpected LiveKit URL: %s", issuer.LiveKitURL())
	}

	token, err := issuer.GenerateJoinToken("interview-room-123", "user-uuid-1", "Nguyen Van A", `{"role":"CANDIDATE"}`, 90*time.Minute)
	if err != nil {
		t.Fatalf("expected valid token, got error: %v", err)
	}
	if token == "" {
		t.Fatal("expected non-empty token")
	}

	if _, err := issuer.GenerateJoinToken("", "user-uuid-1", "Name", "", time.Hour); err == nil {
		t.Fatal("expected error when roomName is empty")
	}
}

func TestTokenIssuerCloseRoomUsesRoomCreateAndAdminGrants(t *testing.T) {
	const (
		apiKey    = "testkey"
		apiSecret = "secret01234567890123456789012345"
		roomName  = "interview-app-1-iv-1"
	)

	var gotPath string
	var gotGrant *auth.VideoGrant
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		rawToken := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		verifier, err := auth.ParseAPIToken(rawToken)
		if err != nil {
			t.Errorf("parse token: %v", err)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		claims, err := verifier.Verify(apiSecret)
		if err != nil {
			t.Errorf("verify token: %v", err)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		gotGrant = claims.Video
		body, err := proto.Marshal(&lk.DeleteRoomResponse{})
		if err != nil {
			t.Errorf("marshal response: %v", err)
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/protobuf")
		_, _ = w.Write(body)
	}))
	defer srv.Close()

	issuer := NewTokenIssuer(srv.URL, apiKey, apiSecret)
	if err := issuer.CloseRoom(context.Background(), roomName); err != nil {
		t.Fatalf("CloseRoom failed: %v", err)
	}
	if gotPath != "/twirp/livekit.RoomService/DeleteRoom" {
		t.Fatalf("unexpected twirp path: %s", gotPath)
	}
	if gotGrant == nil || !gotGrant.RoomCreate || !gotGrant.RoomAdmin || gotGrant.Room != roomName {
		t.Fatalf("expected RoomCreate+RoomAdmin grants for %q, got %+v", roomName, gotGrant)
	}
}
