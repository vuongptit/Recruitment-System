package ws

import (
	"context"
	"encoding/json"
	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"testing"
	"time"
)

func readTyping(t *testing.T, c *Client) map[string]any {
	t.Helper()
	select {
	case b := <-c.Send:
		var p map[string]any
		if e := json.Unmarshal(b, &p); e != nil {
			t.Fatal(e)
		}
		return p
	case <-time.After(3 * time.Second):
		t.Fatal("typing event missing")
		return nil
	}
}
func TestTypingAudiencePrivacyAndIndependentConnections(t *testing.T) {
	h := NewHub()
	company, candidate, employee, teammate := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	candidateClient := &Client{UserID: candidate, Send: make(chan []byte, 10)}
	teamClient := &Client{UserID: teammate, Send: make(chan []byte, 10)}
	self := &Client{UserID: employee, Send: make(chan []byte, 10)}
	h.Register(candidateClient)
	h.Register(teamClient)
	h.Register(self)
	first := typingEvent{Type: "typing_start", ConversationID: uuid.New(), UserID: employee, ConnectionID: uuid.New(), Sequence: 1, CompanyID: company, CandidateID: candidate, Name: "Lan", Recipients: []uuid.UUID{candidate, employee, teammate}, ExpiresAt: time.Now().Add(8 * time.Second)}
	h.publishTyping(first)
	public := readTyping(t, candidateClient)
	internal := readTyping(t, teamClient)
	if public["user_id"] != nil || public["display_name"] != nil || public["company_id"] != company.String() {
		t.Fatalf("private identity leaked: %v", public)
	}
	if internal["display_name"] != "Lan" || internal["user_id"] != employee.String() {
		t.Fatal("coworker identity missing")
	}
	if len(self.Send) != 0 {
		t.Fatal("received own typing")
	}
	second := first
	second.ConnectionID = uuid.New()
	h.publishTyping(second)
	readTyping(t, candidateClient)
	readTyping(t, teamClient)
	c := &Client{Hub: h, typing: &first, sequence: 1}
	c.stopTyping()
	stopped := readTyping(t, candidateClient)
	readTyping(t, teamClient)
	if stopped["type"] != "typing_stop" || stopped["connection_id"] != first.ConnectionID.String() || second.ConnectionID == first.ConnectionID {
		t.Fatal("stop affects another connection")
	}
	first.ExpiresAt = time.Now().Add(-time.Second)
	h.deliverTyping(first)
	if len(candidateClient.Send) != 0 {
		t.Fatal("expired event delivered")
	}
}
func TestTypingCrossInstanceRedis(t *testing.T) {
	server := miniredis.RunT(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	a, b := NewHub(), NewHub()
	ra := redis.NewClient(&redis.Options{Addr: server.Addr()})
	rb := redis.NewClient(&redis.Options{Addr: server.Addr()})
	defer ra.Close()
	defer rb.Close()
	a.EnableTypingBroker(ctx, ra)
	b.EnableTypingBroker(ctx, rb)
	// Subscription acknowledgement fences the first publish.
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		n, _ := ra.PubSubNumSub(ctx, typingChannel).Result()
		if n[typingChannel] == 2 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	recipient := uuid.New()
	c := &Client{UserID: recipient, Send: make(chan []byte, 8)}
	b.Register(c)
	event := typingEvent{Type: "typing_start", ConversationID: uuid.New(), ConnectionID: uuid.New(), UserID: uuid.New(), Sequence: 1, Recipients: []uuid.UUID{recipient}, ExpiresAt: time.Now().Add(8 * time.Second)}
	a.publishTyping(event)
	if p := readTyping(t, c); p["type"] != "typing_start" {
		t.Fatal(p)
	}
	event.Type = "typing_stop"
	event.Sequence++
	a.publishTyping(event)
	if p := readTyping(t, c); p["type"] != "typing_stop" {
		t.Fatal(p)
	}
}

func TestDisconnectedTabStopsOnlyAfterItsLastPresenceLease(t *testing.T) {
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	defer client.Close()
	h := NewHub()
	h.redis = client
	user, conn, recipient := uuid.New(), uuid.New(), uuid.New()
	receiver := &Client{UserID: recipient, Send: make(chan []byte, 4)}
	h.Register(receiver)
	state := TypingState{Type: "typing_start", ConversationID: uuid.New(), UserID: user, ConnectionID: conn, Sequence: 7, Recipients: []uuid.UUID{recipient}, ExpiresAt: time.Now().Add(8 * time.Second)}
	encoded, _ := json.Marshal(state)
	activeKey := "chat:typing:active:" + user.String() + ":" + conn.String()
	if err := client.Set(context.Background(), activeKey, encoded, 45*time.Second).Err(); err != nil {
		t.Fatal(err)
	}
	leaseKey := "presence:leases:" + user.String()
	if err := client.ZAdd(context.Background(), leaseKey, redis.Z{Score: float64(time.Now().Add(20 * time.Second).UnixMilli()), Member: "instance:" + conn.String()}).Err(); err != nil {
		t.Fatal(err)
	}
	event, _ := json.Marshal(connectionLifecycle{UserID: user, ConnectionID: conn, Connected: false})
	h.handleTypingConnectionLifecycle(context.Background(), client, event)
	if len(receiver.Send) != 0 {
		t.Fatal("typing stopped while an active SSE lease remained")
	}
	if err := client.ZRem(context.Background(), leaseKey, "instance:"+conn.String()).Err(); err != nil {
		t.Fatal(err)
	}
	h.handleTypingConnectionLifecycle(context.Background(), client, event)
	stop := readTyping(t, receiver)
	if stop["type"] != "typing_stop" || stop["sequence"] != float64(7) || stop["connection_id"] != conn.String() {
		t.Fatalf("bad lifecycle stop: %v", stop)
	}
	h.handleTypingConnectionLifecycle(context.Background(), client, event)
	if len(receiver.Send) != 0 {
		t.Fatal("duplicate lifecycle stop emitted")
	}
}
