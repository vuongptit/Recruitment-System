package handler

import (
	"chat-service/internal/middleware"
	"chat-service/internal/service"
	"context"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"net/http"
	"strings"
	"time"
)

type presencePeerFinder interface {
	PresencePeers(ctx context.Context, conversationID, userID uuid.UUID) ([]uuid.UUID, error)
}

type PresenceHandler struct {
	chat  presencePeerFinder
	redis *redis.Client
}

func NewPresenceHandler(chat *service.ChatService, client *redis.Client) *PresenceHandler {
	return &PresenceHandler{chat: chat, redis: client}
}
func (h *PresenceHandler) Batch(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", 401)
		return
	}
	values := strings.Split(r.URL.Query().Get("conversation_ids"), ",")
	if len(values) == 0 || len(values) > 100 {
		writeError(w, "expected 1 to 100 conversations", 400)
		return
	}
	peers := map[string][]uuid.UUID{}
	for _, raw := range values {
		id, err := uuid.Parse(raw)
		if err != nil {
			writeError(w, "invalid conversation id", 400)
			return
		}
		audience, err := h.chat.PresencePeers(r.Context(), id, user)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		peers[id.String()] = audience
	}
	if h.redis == nil {
		writeError(w, "presence unavailable", 503)
		return
	}
	pipeline := h.redis.Pipeline()
	counts := map[uuid.UUID]*redis.IntCmd{}
	threshold := fmt.Sprintf("(%d", time.Now().UnixMilli())
	for _, audience := range peers {
		for _, id := range audience {
			if counts[id] == nil {
				counts[id] = pipeline.ZCount(r.Context(), "presence:leases:"+id.String(), threshold, "+inf")
			}
		}
	}
	if _, err := pipeline.Exec(r.Context()); err != nil {
		writeError(w, "presence unavailable", 503)
		return
	}
	statuses := map[string]bool{}
	for conversation, audience := range peers {
		statuses[conversation] = false
		for _, id := range audience {
			if counts[id].Val() > 0 {
				statuses[conversation] = true
				break
			}
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: map[string]any{"statuses": statuses}})
}
