package sse

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func TestTypingStreamHidesEmployeeIdentityFromCandidate(t *testing.T) {
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer rdb.Close()
	hub := NewHub(rdb)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pubsub := rdb.Subscribe(ctx, "chat:typing:v1")
	if _, err := pubsub.Receive(ctx); err != nil {
		t.Fatal(err)
	}
	defer pubsub.Close()
	candidateID, staffID, companyID := uuid.New(), uuid.New(), uuid.New()
	out := make(chan SSEEvent, 1)
	go hub.typingForwarder(ctx, candidateID, uuid.NewString(), out, pubsub)
	event := map[string]any{
		"type": "typing_start", "conversation_id": uuid.NewString(), "user_id": staffID.String(),
		"connection_id": uuid.NewString(), "sequence": 1, "display_name": "Recruiter Name",
		"company_id": companyID.String(), "candidate_id": candidateID.String(),
		"recipients": []string{candidateID.String()}, "expires_at": time.Now().Add(8 * time.Second).UTC().Format(time.RFC3339Nano),
	}
	payload, _ := json.Marshal(event)
	if err := rdb.Publish(ctx, "chat:typing:v1", payload).Err(); err != nil {
		t.Fatal(err)
	}
	select {
	case frame := <-out:
		var got map[string]any
		if err := json.Unmarshal(frame.Data, &got); err != nil {
			t.Fatal(err)
		}
		if got["user_id"] != nil || got["display_name"] != nil || got["name"] != nil {
			t.Fatalf("candidate received employee identity: %v", got)
		}
		if got["company_id"] != companyID.String() {
			t.Fatalf("candidate should see only company identity: %v", got)
		}
		if got["recipients"] != nil || got["candidate_id"] != nil || got["origin"] != nil {
			t.Fatalf("internal routing metadata leaked: %v", got)
		}
	case <-time.After(time.Second):
		t.Fatal("typing event was not forwarded")
	}
}

func TestTypingStreamShowsStaffDisplayNameWithoutCompanyIdToCoworker(t *testing.T) {
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer rdb.Close()
	hub := NewHub(rdb)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pubsub := rdb.Subscribe(ctx, "chat:typing:v1")
	if _, err := pubsub.Receive(ctx); err != nil {
		t.Fatal(err)
	}
	defer pubsub.Close()
	actorID, coworkerID, candidateID, companyID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	out := make(chan SSEEvent, 1)
	go hub.typingForwarder(ctx, coworkerID, uuid.NewString(), out, pubsub)
	payload, _ := json.Marshal(map[string]any{
		"type": "typing_start", "conversation_id": uuid.NewString(), "user_id": actorID.String(),
		"connection_id": uuid.NewString(), "sequence": 1, "display_name": "Recruiter Name",
		"company_id": companyID.String(), "candidate_id": candidateID.String(),
		"recipients": []string{coworkerID.String()}, "expires_at": time.Now().Add(8 * time.Second).UTC().Format(time.RFC3339Nano),
	})
	if err := rdb.Publish(ctx, "chat:typing:v1", payload).Err(); err != nil {
		t.Fatal(err)
	}
	select {
	case frame := <-out:
		var got map[string]any
		if err := json.Unmarshal(frame.Data, &got); err != nil {
			t.Fatal(err)
		}
		if got["display_name"] != "Recruiter Name" || got["user_id"] != actorID.String() {
			t.Fatalf("staff identity missing: %v", got)
		}
		if got["company_id"] != nil || got["candidate_id"] != nil || got["recipients"] != nil {
			t.Fatalf("company/routing metadata leaked to coworker: %v", got)
		}
	case <-time.After(time.Second):
		t.Fatal("typing event was not forwarded")
	}
}

func TestPresenceLeasesAggregateAcrossInstancesAndConnections(t *testing.T) {
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer rdb.Close()
	first, second := NewHub(rdb), NewHub(rdb)
	user, connection := uuid.New(), uuid.NewString()
	first.publishLifecycle(user, connection, true)
	second.publishLifecycle(user, connection, true)
	if !first.IsUserConnected(user) {
		t.Fatal("expected active leases from two instances")
	}
	first.publishLifecycle(user, connection, false)
	if !second.IsUserConnected(user) {
		t.Fatal("one disconnect removed the other instance's lease")
	}
	second.publishLifecycle(user, connection, false)
	if second.IsUserConnected(user) {
		t.Fatal("user stayed online after final lease disconnected")
	}
}

func TestPresenceBroadcastPersistsForPeerConnectedOnAnotherInstance(t *testing.T) {
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer rdb.Close()
	hub := NewHub(rdb)
	actor, peer := uuid.New(), uuid.New()
	if err := rdb.SAdd(context.Background(), "presence:peers:"+actor.String(), peer.String()).Err(); err != nil {
		t.Fatal(err)
	}
	hub.BroadcastPresence(actor, true)
	rows, err := rdb.XRange(context.Background(), "sse:events:"+peer.String(), "-", "+").Result()
	if err != nil || len(rows) != 1 {
		t.Fatalf("expected durable cross-instance presence event; rows=%d err=%v", len(rows), err)
	}
	if rows[0].Values["event"] != "presence" {
		t.Fatalf("wrong event: %v", rows[0].Values)
	}
}
