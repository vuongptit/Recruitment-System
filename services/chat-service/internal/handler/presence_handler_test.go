package handler

import (
	"chat-service/internal/middleware"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type stubPresencePeers struct {
	peers map[uuid.UUID][]uuid.UUID
}

func (s stubPresencePeers) PresencePeers(_ context.Context, conversationID, _ uuid.UUID) ([]uuid.UUID, error) {
	return s.peers[conversationID], nil
}

func TestPresenceHandlerBatchReportsOnlineAndExpiredLeases(t *testing.T) {
	server := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: server.Addr()})
	t.Cleanup(func() { _ = rdb.Close() })

	viewer := uuid.New()
	onlinePeer := uuid.New()
	expiredPeer := uuid.New()
	missingPeer := uuid.New()

	convOnline := uuid.New()
	convExpired := uuid.New()
	convMissing := uuid.New()

	now := time.Now()
	if err := rdb.ZAdd(context.Background(), "presence:leases:"+onlinePeer.String(), redis.Z{
		Score:  float64(now.Add(45 * time.Second).UnixMilli()),
		Member: "inst-1:conn-1",
	}).Err(); err != nil {
		t.Fatal(err)
	}
	if err := rdb.ZAdd(context.Background(), "presence:leases:"+expiredPeer.String(), redis.Z{
		Score:  float64(now.Add(-5 * time.Second).UnixMilli()),
		Member: "inst-1:conn-2",
	}).Err(); err != nil {
		t.Fatal(err)
	}

	h := &PresenceHandler{
		chat: stubPresencePeers{peers: map[uuid.UUID][]uuid.UUID{
			convOnline:  {onlinePeer},
			convExpired: {expiredPeer},
			convMissing: {missingPeer},
		}},
		redis: rdb,
	}

	req := httptest.NewRequest(
		http.MethodGet,
		"/presence?conversation_ids="+convOnline.String()+","+convExpired.String()+","+convMissing.String(),
		nil,
	)
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDKey, viewer))
	rec := httptest.NewRecorder()

	h.Batch(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", rec.Code, rec.Body.String())
	}

	var resp struct {
		Data struct {
			Statuses map[string]bool `json:"statuses"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if !resp.Data.Statuses[convOnline.String()] {
		t.Fatalf("expected %s to be online, got %+v", convOnline, resp.Data.Statuses)
	}
	if resp.Data.Statuses[convExpired.String()] {
		t.Fatalf("expected %s with expired lease to be offline, got %+v", convExpired, resp.Data.Statuses)
	}
	if resp.Data.Statuses[convMissing.String()] {
		t.Fatalf("expected %s with missing lease to be offline, got %+v", convMissing, resp.Data.Statuses)
	}
}
