package kafka

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
	kafkaGo "github.com/segmentio/kafka-go"
	"notification-service/internal/repository"
	"notification-service/internal/sse"
	"notification-service/internal/testutil"
)

func TestChatCallNotificationCopy(t *testing.T) {
	id := "65cb7c6b-e0b5-4a78-8a65-ef9d645e4564"
	for _, item := range []struct{ action, title, body string }{
		{"STARTED", "Cuộc gọi video", "Bạn có lời mời tham gia cuộc gọi video."},
		{"ACCEPTED", "Đã chấp nhận cuộc gọi", "Đối phương đã chấp nhận cuộc gọi video."},
		{"REJECTED", "Cuộc gọi không được kết nối", "Cuộc gọi đã bị từ chối hoặc không được trả lời."},
		{"ENDED", "Cuộc gọi video đã kết thúc", "Cuộc gọi đã kết thúc."},
	} {
		title, body, signal := chatNotificationCopy("[CALL_"+item.action+"] "+id, "Reader")
		if title != item.title || body != item.body || signal == nil || signal.action != item.action || signal.id != id {
			t.Fatalf("incorrect %s copy: %q %q %+v", item.action, title, body, signal)
		}
	}
	for _, content := range []string{"Normal message", "Please explain [CALL_ENDED] in this document.", "[CALL_ENDED] not-a-room-id"} {
		title, body, signal := chatNotificationCopy(content, "Reader")
		if title != "Tin nhắn mới từ Reader" || body != content || signal != nil {
			t.Fatalf("user content changed: %q", content)
		}
	}
	_, body, _ := chatNotificationCopy(strings.Repeat("ế", 110), "")
	if len([]rune(body)) != 100 || !strings.HasSuffix(body, "...") {
		t.Fatal("message preview truncation changed")
	}
}

func TestKafkaCallNotificationsAndEmailStoreFriendlyCopy(t *testing.T) {
	database := testutil.Database(t)
	ctx := context.Background()
	sender, reader := uuid.New(), uuid.New()
	convID, callID := uuid.NewString(), uuid.NewString()
	prefs := repository.NewEmailPreferenceRepository(database)
	if _, err := prefs.Set(ctx, reader, "call-copy@example.test", 1); err != nil {
		t.Fatal(err)
	}
	consumer := &Consumer{notifRepo: repository.NewNotificationRepository(database), eventRepo: repository.NewProcessedEventRepository(database), sseHub: sse.NewHub(nil)}
	for index, action := range []string{"STARTED", "ACCEPTED", "REJECTED", "ENDED"} {
		payload, _ := json.Marshal(map[string]any{"event_id": uuid.NewString(), "event_type": "message.created", "data": map[string]any{"sender_id": sender.String(), "conversation_id": convID, "content": "[CALL_" + action + "] " + callID, "member_ids": []string{sender.String(), reader.String()}, "state_version": index + 1}})
		if err := consumer.processMessage(ctx, kafkaGo.Message{Topic: "chat-events", Value: payload}); err != nil {
			t.Fatal(err)
		}
	}
	var title, body string
	var metadata map[string]string
	var raw []byte
	if err := database.QueryRow(`SELECT title,body,metadata FROM notifications WHERE user_id=$1`, reader).Scan(&title, &body, &raw); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &metadata); err != nil {
		t.Fatal(err)
	}
	if title != "Cuộc gọi video đã kết thúc" || body != "Cuộc gọi đã kết thúc." || metadata["call_action"] != "ENDED" || metadata["call_id"] != callID {
		t.Fatalf("incorrect stored notification: %q %q %v", title, body, metadata)
	}
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1 AND l.body NOT LIKE '%[CALL_%' AND l.body NOT LIKE '%'||$2||'%'`, reader, callID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 3 {
		t.Fatalf("expected three readable emails, no duplicate STARTED alert; got %d", count)
	}
}
