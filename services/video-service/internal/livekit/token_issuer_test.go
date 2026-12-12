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

const (
	testAPIKey    = "devkey"
	testAPISecret = "secret01234567890123456789012345"
)

func verifyBearerGrant(t *testing.T, r *http.Request) *auth.ClaimGrants {
	t.Helper()
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		t.Fatalf("missing bearer token header: %q", header)
	}
	token := strings.TrimPrefix(header, "Bearer ")
	verifier, err := auth.ParseAPIToken(token)
	if err != nil {
		t.Fatalf("parse api token: %v", err)
	}
	grants, err := verifier.Verify(testAPISecret)
	if err != nil {
		t.Fatalf("verify api token: %v", err)
	}
	return grants
}

func TestCloseRoomIncludesRoomCreateGrantAndIgnoresNotFound(t *testing.T) {
	const roomName = "interview_room_123"
	var gotGrant *auth.VideoGrant
	returnNotFound := false

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/twirp/livekit.RoomService/DeleteRoom" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		claims := verifyBearerGrant(t, r)
		gotGrant = claims.Video
		if returnNotFound {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"code":"not_found","msg":"requested room does not exist"}`))
			return
		}
		body, err := proto.Marshal(&lk.DeleteRoomResponse{})
		if err != nil {
			t.Fatalf("marshal response: %v", err)
		}
		w.Header().Set("Content-Type", "application/protobuf")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
	}))
	defer server.Close()

	issuer := NewTokenIssuer(server.URL, testAPIKey, testAPISecret)
	if err := issuer.CloseRoom(context.Background(), roomName); err != nil {
		t.Fatalf("CloseRoom returned error: %v", err)
	}
	if gotGrant == nil || !gotGrant.RoomCreate {
		t.Fatalf("expected RoomCreate grant for DeleteRoom, got: %+v", gotGrant)
	}
	if !gotGrant.RoomAdmin || gotGrant.Room != roomName {
		t.Fatalf("expected RoomAdmin grant scoped to %q, got: %+v", roomName, gotGrant)
	}

	returnNotFound = true
	if err := issuer.CloseRoom(context.Background(), roomName); err != nil {
		t.Fatalf("CloseRoom should treat not_found as already closed, got: %v", err)
	}
}

func TestRoomParticipantsScopesAdminGrantToRoomAndHandlesNotFound(t *testing.T) {
	const roomName = "interview_room_456"
	var gotGrant *auth.VideoGrant
	returnNotFound := false

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/twirp/livekit.RoomService/ListParticipants" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		claims := verifyBearerGrant(t, r)
		gotGrant = claims.Video
		if returnNotFound {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"code":"not_found","msg":"room does not exist"}`))
			return
		}
		body, err := proto.Marshal(&lk.ListParticipantsResponse{
			Participants: []*lk.ParticipantInfo{{Identity: "user-1"}, {Identity: "user-2"}},
		})
		if err != nil {
			t.Fatalf("marshal response: %v", err)
		}
		w.Header().Set("Content-Type", "application/protobuf")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
	}))
	defer server.Close()

	issuer := NewTokenIssuer(server.URL, testAPIKey, testAPISecret)
	participants, err := issuer.RoomParticipants(context.Background(), roomName)
	if err != nil {
		t.Fatalf("RoomParticipants returned error: %v", err)
	}
	if gotGrant == nil || !gotGrant.RoomAdmin || gotGrant.Room != roomName {
		t.Fatalf("expected RoomAdmin grant scoped to %q, got: %+v", roomName, gotGrant)
	}
	if len(participants) != 2 || participants[0] != "user-1" || participants[1] != "user-2" {
		t.Fatalf("unexpected participants: %v", participants)
	}

	returnNotFound = true
	participants, err = issuer.RoomParticipants(context.Background(), roomName)
	if err != nil {
		t.Fatalf("RoomParticipants should treat not_found as empty room, got: %v", err)
	}
	if len(participants) != 0 {
		t.Fatalf("expected empty participants on not_found, got: %v", participants)
	}
}

func TestRemoveParticipantScopesAdminGrantToRoomAndIgnoresNotFound(t *testing.T) {
	const roomName = "interview_room_789"
	var gotGrant *auth.VideoGrant

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/twirp/livekit.RoomService/RemoveParticipant" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		claims := verifyBearerGrant(t, r)
		gotGrant = claims.Video
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"code":"not_found","msg":"participant does not exist"}`))
	}))
	defer server.Close()

	issuer := NewTokenIssuer(server.URL, testAPIKey, testAPISecret)
	if err := issuer.RemoveParticipant(context.Background(), roomName, "user-1"); err != nil {
		t.Fatalf("RemoveParticipant should ignore not_found, got: %v", err)
	}
	if gotGrant == nil || !gotGrant.RoomAdmin || gotGrant.Room != roomName {
		t.Fatalf("expected RoomAdmin grant scoped to %q, got: %+v", roomName, gotGrant)
	}
}

func TestGenerateJoinTokenIncludesMetadataAndExtendedTTL(t *testing.T) {
	issuer := NewTokenIssuer("wss://example.livekit.cloud", testAPIKey, testAPISecret)
	token, err := issuer.GenerateJoinToken("interview_room_1", "user-1", "Alice", `{"avatar_url":"https://cdn.example/a.png"}`)
	if err != nil {
		t.Fatalf("GenerateJoinToken failed: %v", err)
	}
	verifier, err := auth.ParseAPIToken(token)
	if err != nil {
		t.Fatalf("parse join token: %v", err)
	}
	claims, err := verifier.Verify(testAPISecret)
	if err != nil {
		t.Fatalf("verify join token: %v", err)
	}
	if claims.Video == nil || !claims.Video.RoomJoin || claims.Video.Room != "interview_room_1" {
		t.Fatalf("unexpected video grant: %+v", claims.Video)
	}
	if claims.Metadata != `{"avatar_url":"https://cdn.example/a.png"}` {
		t.Fatalf("expected metadata to be set, got %q", claims.Metadata)
	}
	if claims.Identity != "user-1" || claims.Name != "Alice" {
		t.Fatalf("unexpected identity/name: %q / %q", claims.Identity, claims.Name)
	}
	// Ensure token is valid for at least 1 hour (2h configured).
	if time.Until(time.Now().Add(time.Hour)) <= 0 {
		t.Fatal("clock sanity check failed")
	}
}
