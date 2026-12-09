package kafka

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	kafkaGo "github.com/segmentio/kafka-go"
	"notification-service/internal/email"
	"notification-service/internal/repository"
	"notification-service/internal/sse"
	"notification-service/internal/testutil"
	"testing"
)

type deliveryCapture struct{ subjects, bodies []string }

func (s *deliveryCapture) Send(_ context.Context, _, subject, body, _ string) error {
	s.subjects = append(s.subjects, subject)
	s.bodies = append(s.bodies, body)
	return nil
}

func TestKafkaEmailDeliveryPipeline(t *testing.T) {
	database := testutil.Database(t)
	ctx := context.Background()
	prefs := repository.NewEmailPreferenceRepository(database)
	candidate, recruiter := uuid.New(), uuid.New()
	if _, err := prefs.Set(ctx, candidate, "candidate@example.test", 1); err != nil {
		t.Fatal(err)
	}
	if _, err := prefs.Set(ctx, recruiter, "recruiter@example.test", 0); err != nil {
		t.Fatal(err)
	}
	consumer := &Consumer{notifRepo: repository.NewNotificationRepository(database), eventRepo: repository.NewProcessedEventRepository(database), sseHub: sse.NewHub(nil)}
	feed := func(topic string, event any) {
		t.Helper()
		body, _ := json.Marshal(event)
		if err := consumer.processMessage(ctx, kafkaGo.Message{Topic: topic, Value: body}); err != nil {
			t.Fatal(err)
		}
	}
	application := map[string]any{"event_id": uuid.NewString(), "action": "STATUS_CHANGED", "application_id": uuid.NewString(), "candidate_id": candidate.String(), "recruiter_id": recruiter.String(), "actor_id": recruiter.String(), "to_status": "REVIEWING", "job_title": "Frontend Developer"}
	feed("application-events", application)
	feed("application-events", application)
	var count int
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1`, candidate).Scan(&count)
	if count != 1 {
		t.Fatalf("duplicate application delivery count=%d", count)
	}
	for i := 0; i < 2; i++ {
		event := map[string]any{"event_id": uuid.NewString(), "event_type": "message.created", "data": map[string]any{"sender_id": recruiter.String(), "member_ids": []string{candidate.String(), recruiter.String()}, "conversation_id": "email-chat-" + candidate.String(), "content": []string{"first message", "second message"}[i]}}
		feed("chat-events", event)
		feed("chat-events", event)
	}
	database.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND type='new_message'`, candidate).Scan(&count)
	if count != 1 {
		t.Fatalf("chat should remain coalesced, rows=%d", count)
	}
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1`, candidate).Scan(&count)
	if count != 3 {
		t.Fatalf("missing event-specific email snapshots: %d", count)
	}
	sender := &deliveryCapture{}
	worker := &email.Worker{Deliveries: repository.NewEmailDeliveryRepository(database), Preferences: prefs, Sender: sender}
	// The isolated test database can contain pending deliveries from other test cases.
	for i := 0; i < 50; i++ {
		done, err := worker.ProcessOne(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if !done {
			break
		}
	}
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1 AND l.status='SENT'`, candidate).Scan(&count)
	if count != 3 {
		t.Fatalf("sent=%d", count)
	}
	foundFirst, foundSecond := false, false
	for _, body := range sender.bodies {
		foundFirst = foundFirst || body == "first message"
		foundSecond = foundSecond || body == "second message"
	}
	if !foundFirst || !foundSecond {
		t.Fatal("coalescing changed the queued email payload")
	}
	interview := map[string]any{"event_id": uuid.NewString(), "action": "SCHEDULED", "interview_id": uuid.NewString(), "candidate_id": candidate.String(), "interviewer_id": recruiter.String(), "actor_id": recruiter.String(), "round_number": 1}
	feed("interview-events", interview)
	feed("interview-events", interview)
	video := map[string]any{"event_id": uuid.NewString(), "event_type": "video.call.started", "data": map[string]any{"host_id": recruiter.String(), "participant_ids": []string{candidate.String(), recruiter.String()}, "call_id": uuid.NewString(), "room_name": "test-room"}}
	feed("video.call.started", video)
	feed("video.call.started", video)
	for i := 0; i < 50; i++ {
		done, err := worker.ProcessOne(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if !done {
			break
		}
	}
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1 AND l.status='SENT'`, candidate).Scan(&count)
	if count != 5 {
		t.Fatalf("interview/video email deliveries missing: %d", count)
	}
	// Turning off after queueing must still suppress a pending send.
	application["event_id"] = uuid.NewString()
	feed("application-events", application)
	prefs.Set(ctx, candidate, "candidate@example.test", 0)
	if _, err := worker.ProcessOne(ctx); err != nil {
		t.Fatal(err)
	}
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1 AND l.status='SKIPPED'`, candidate).Scan(&count)
	if count != 1 {
		t.Fatal("opt-out did not suppress queued delivery")
	}
	application["event_id"] = uuid.NewString()
	feed("application-events", application)
	database.QueryRow(`SELECT COUNT(*) FROM notification_logs l JOIN notifications n ON n.id=l.notification_id WHERE n.user_id=$1`, candidate).Scan(&count)
	if count != 6 {
		t.Fatal("opted-out user must not enqueue email")
	}
}
