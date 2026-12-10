package kafka

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	kafkaGo "github.com/segmentio/kafka-go"
	"notification-service/internal/repository"
	"notification-service/internal/sse"
	"notification-service/internal/testutil"
)

func TestCompanyChatMessagesNeverCreateNotifications(t *testing.T) {
	database := testutil.Database(t)
	ctx := context.Background()
	company, candidate, first, second := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	conversation := uuid.NewString()
	consumer := &Consumer{notifRepo: repository.NewNotificationRepository(database), eventRepo: repository.NewProcessedEventRepository(database), sseHub: sse.NewHub(nil)}
	feed := func(kind string, data map[string]any) {
		t.Helper()
		payload, _ := json.Marshal(map[string]any{"event_id": uuid.NewString(), "event_type": kind, "data": data})
		if err := consumer.processMessage(ctx, kafkaGo.Message{Topic: "chat-events", Value: payload}); err != nil {
			t.Fatal(err)
		}
	}
	members := []string{candidate.String(), first.String(), second.String()}
	feed("message.created", map[string]any{"message_id": uuid.NewString(), "sender_id": first.String(), "company_id": company.String(), "conversation_id": conversation, "content": "company reply", "state_version": 1, "member_ids": members, "notification_ids": []string{candidate.String()}})
	count := func(id uuid.UUID) int {
		t.Helper()
		var value int
		if err := database.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND metadata->>'conversation_id'=$2 AND NOT is_read`, id, conversation).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	if count(candidate) != 0 || count(first) != 0 || count(second) != 0 {
		t.Fatal("chat message entered notification inbox")
	}
	feed("message.created", map[string]any{"message_id": uuid.NewString(), "sender_id": candidate.String(), "company_id": company.String(), "conversation_id": conversation, "content": "candidate reply", "state_version": 2, "member_ids": members, "notification_ids": []string{first.String(), second.String()}})
	if count(candidate) != 0 || count(first) != 0 || count(second) != 0 {
		t.Fatal("chat message entered notification inbox")
	}
	feed("conversation.read", map[string]any{"company_id": company.String(), "conversation_id": conversation, "last_message_id": uuid.NewString(), "read_last": true, "read_at": time.Now().UTC(), "state_version": 3, "member_ids": members, "read_side_user_ids": []string{first.String(), second.String()}})
	if count(first) != 0 || count(second) != 0 || count(candidate) != 0 {
		t.Fatal("conversation read created or retained a chat notification")
	}
}
