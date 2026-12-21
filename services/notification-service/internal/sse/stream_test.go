package sse

import (
	"context"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func TestAppendEventIsDurableAndIdempotentPerRecipientAndKind(t *testing.T) {
	mini := miniredis.RunT(t)
	hub := NewHub(redis.NewClient(&redis.Options{Addr: mini.Addr()}))
	ctx := context.Background()
	eventID := uuid.NewString()
	one, two := uuid.New(), uuid.New()
	payload := map[string]string{"content": "hello"}
	id1, err := hub.AppendEvent(ctx, one, "chat.message", eventID, payload)
	if err != nil {
		t.Fatal(err)
	}
	id2, err := hub.AppendEvent(ctx, one, "chat.message", eventID, payload)
	if err != nil {
		t.Fatal(err)
	}
	if id1 != id2 {
		t.Fatalf("duplicate append got ids %s and %s", id1, id2)
	}
	_, err = hub.AppendEvent(ctx, two, "chat.message", eventID, payload)
	if err != nil {
		t.Fatal(err)
	}
	if count := hub.rdb.XLen(ctx, "sse:events:"+two.String()).Val(); count != 1 {
		t.Fatalf("second recipient must have its own event, got %d", count)
	}
	rows, err := hub.rdb.XRange(ctx, "sse:events:"+one.String(), "-", "+").Result()
	if err != nil || len(rows) != 1 {
		t.Fatalf("expected exactly one durable event, rows=%d err=%v", len(rows), err)
	}
	if rows[0].Values["event"] != "chat.message" {
		t.Fatalf("wrong stream event: %v", rows[0].Values)
	}
}
