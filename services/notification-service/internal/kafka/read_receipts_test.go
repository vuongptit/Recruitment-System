package kafka

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	kafkaGo "github.com/segmentio/kafka-go"
	"notification-service/internal/repository"
	"notification-service/internal/sse"
	"notification-service/internal/testutil"
	"testing"
	"time"
)

func TestReadReceiptSSEDoesNotCreateNotificationOrEmail(t *testing.T) {
	database := testutil.Database(t)
	ctx := context.Background()
	a, b := uuid.New(), uuid.New()
	conv := uuid.NewString()
	lastID := uuid.NewString()
	hub := sse.NewHub(nil)
	ca, cb := make(chan sse.SSEEvent, 64), make(chan sse.SSEEvent, 64)
	hub.Register(a, ca)
	hub.Register(b, cb)
	defer hub.Unregister(a, ca)
	defer hub.Unregister(b, cb)
	c := &Consumer{notifRepo: repository.NewNotificationRepository(database), eventRepo: repository.NewProcessedEventRepository(database), sseHub: hub}
	prefs := repository.NewEmailPreferenceRepository(database)
	testutil.SeedAuthUser(t, database, b, "receipts@example.test")
	if _, err := prefs.Set(ctx, b, 1); err != nil {
		t.Fatal(err)
	}
	feed := func(kind string, data map[string]any, id string) {
		t.Helper()
		payload, _ := json.Marshal(map[string]any{"event_id": id, "event_type": kind, "data": data})
		if err := c.processMessage(ctx, kafkaGo.Message{Topic: "chat-events", Value: payload}); err != nil {
			t.Fatal(err)
		}
	}
	message := func(version int) {
		feed("message.created", map[string]any{"sender_id": a.String(), "conversation_id": conv, "message_id": lastID, "content": "test message", "state_version": version, "member_ids": []string{a.String(), b.String()}}, uuid.NewString())
	}
	message(1)
	count := func(table string) int {
		t.Helper()
		var n int
		query := `SELECT COUNT(*) FROM notifications WHERE user_id=$1`
		if table == "email" {
			query = `SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1`
		}
		if err := database.QueryRow(query, b).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	beforeNotifications, beforeEmails := count("notification"), count("email")
	read := map[string]any{"user_id": b.String(), "conversation_id": conv, "last_message_id": lastID, "read_last": true, "state_version": 2, "read_at": time.Now().UTC(), "member_ids": []string{a.String(), b.String()}}
	id := uuid.NewString()
	feed("conversation.read", read, id)
	feed("conversation.read", read, id)
	if count("notification") != beforeNotifications || count("email") != beforeEmails {
		t.Fatal("receipt created a notification/email")
	}
	for _, ch := range []chan sse.SSEEvent{ca, cb} {
		got := 0
		for len(ch) > 0 {
			frame := <-ch
			if frame.Event == "conversation.read" {
				got++
				var body map[string]any
				json.Unmarshal(frame.Data, &body)
				if body["last_message_id"] != lastID {
					t.Fatal("wrong read pointer")
				}
			}
		}
		if got != 1 {
			t.Fatalf("expected one receipt per connected member, got %d", got)
		}
	}
	var unread int
	database.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND NOT is_read`, b).Scan(&unread)
	if unread != 0 {
		t.Fatal("read did not synchronize inbox")
	}
	// Chat messages never create inbox notification rows, regardless of version.
	message(1)
	database.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND NOT is_read`, b).Scan(&unread)
	if unread != 0 {
		t.Fatal("old message resurrected unread")
	}
	message(3)
	read["state_version"] = 2
	feed("conversation.read", read, uuid.NewString())
	database.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND NOT is_read`, b).Scan(&unread)
	if unread != 0 {
		t.Fatal("chat message entered the notification inbox")
	}
}
