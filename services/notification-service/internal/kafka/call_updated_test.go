package kafka

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	kafkaGo "github.com/segmentio/kafka-go"
	"notification-service/internal/repository"
	"notification-service/internal/sse"
	"notification-service/internal/testutil"
)

func TestCallUpdatedIsDurablyDeliveredAndIdempotent(t *testing.T) {
	db := testutil.Database(t)
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	recipients := []uuid.UUID{uuid.New(), uuid.New()}
	hub := sse.NewHub(rdb)
	consumer := &Consumer{eventRepo: repository.NewProcessedEventRepository(db), sseHub: hub}
	eventID := uuid.NewString()
	payload, _ := json.Marshal(map[string]any{"event_id": eventID, "event_type": "call.updated", "recipient_ids": []string{recipients[0].String(), recipients[1].String()}, "data": map[string]any{"call_id": uuid.NewString(), "status": "ended", "version": 4}})
	msg := kafkaGo.Message{Topic: "call.updated", Value: payload}
	if err := consumer.processMessage(context.Background(), msg); err != nil {
		t.Fatal(err)
	}
	if err := consumer.processMessage(context.Background(), msg); err != nil {
		t.Fatal(err)
	}
	for _, uid := range recipients {
		rows, err := rdb.XRange(context.Background(), "sse:events:"+uid.String(), "-", "+").Result()
		if err != nil || len(rows) != 1 {
			t.Fatalf("recipient %s expected one persisted event; rows=%d err=%v", uid, len(rows), err)
		}
		if rows[0].Values["event"] != "call.updated" {
			t.Fatalf("unexpected event %v", rows[0].Values)
		}
	}
}
