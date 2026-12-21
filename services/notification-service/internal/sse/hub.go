package sse

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"notification-service/internal/middleware"
	"notification-service/internal/model"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type SSEEvent struct {
	ID    string
	Event string
	Data  []byte
}

type PresencePayload struct {
	UserID    string `json:"user_id"`
	Online    bool   `json:"online"`
	Timestamp string `json:"timestamp"`
}

type Hub struct {
	sync.RWMutex
	clients    map[uuid.UUID]map[chan SSEEvent]bool
	peers      map[uuid.UUID]map[uuid.UUID]struct{}
	rdb        *redis.Client
	instanceID string
}

func NewHub(rdb *redis.Client) *Hub {
	return &Hub{
		clients:    make(map[uuid.UUID]map[chan SSEEvent]bool),
		peers:      make(map[uuid.UUID]map[uuid.UUID]struct{}),
		rdb:        rdb,
		instanceID: uuid.NewString(),
	}
}

func (h *Hub) Register(userID uuid.UUID, ch chan SSEEvent) {
	h.Lock()
	wasOnline := len(h.clients[userID]) > 0
	if _, exists := h.clients[userID]; !exists {
		h.clients[userID] = make(map[chan SSEEvent]bool)
	}
	h.clients[userID][ch] = true
	totalClients := len(h.clients[userID])
	h.Unlock()

	log.Printf("[SSE Hub] User %s connected to SSE (total clients: %d)", userID, totalClients)

	if !wasOnline {
		if h.rdb != nil {
			go func(uid uuid.UUID) {
				ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
				defer cancel()
				_ = h.rdb.Set(ctx, fmt.Sprintf("presence:online:%s", uid), "1", 45*time.Second).Err()
			}(userID)
		}
		go h.BroadcastPresence(userID, true)
	}
}

func (h *Hub) TouchPresence(userID uuid.UUID) {
	if h.rdb != nil {
		go func(uid uuid.UUID) {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = h.rdb.Expire(ctx, fmt.Sprintf("presence:online:%s", uid), 45*time.Second).Err()
		}(userID)
	}
}

func (h *Hub) LinkUsers(userID uuid.UUID, peerIDs []uuid.UUID) {
	if len(peerIDs) == 0 {
		return
	}

	h.Lock()
	if _, exists := h.peers[userID]; !exists {
		h.peers[userID] = make(map[uuid.UUID]struct{})
	}
	for _, pid := range peerIDs {
		if pid == uuid.Nil || pid == userID {
			continue
		}
		h.peers[userID][pid] = struct{}{}
		if _, exists := h.peers[pid]; !exists {
			h.peers[pid] = make(map[uuid.UUID]struct{})
		}
		h.peers[pid][userID] = struct{}{}
	}
	h.Unlock()

	if h.rdb != nil {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			pipe := h.rdb.Pipeline()
			for _, pid := range peerIDs {
				if pid == uuid.Nil || pid == userID {
					continue
				}
				key1 := fmt.Sprintf("presence:peers:%s", userID)
				key2 := fmt.Sprintf("presence:peers:%s", pid)
				pipe.SAdd(ctx, key1, pid.String())
				pipe.Expire(ctx, key1, 7*24*time.Hour)
				pipe.SAdd(ctx, key2, userID.String())
				pipe.Expire(ctx, key2, 7*24*time.Hour)
			}
			_, _ = pipe.Exec(ctx)
		}()
	}
}

func (h *Hub) LinkGroup(memberIDs []uuid.UUID) {
	for i := 0; i < len(memberIDs); i++ {
		h.LinkUsers(memberIDs[i], memberIDs)
	}
}

// Presence subscriptions are established by authorized domain events, never by
// an arbitrary online-status query supplied by a browser.
func (h *Hub) CanObservePresence(ctx context.Context, viewer, peer uuid.UUID) (bool, error) {
	if viewer == peer {
		return true, nil
	}
	if h.rdb == nil {
		return false, fmt.Errorf("presence unavailable")
	}
	return h.rdb.SIsMember(ctx, "presence:peers:"+viewer.String(), peer.String()).Result()
}

func (h *Hub) BroadcastPresence(userID uuid.UUID, online bool) {
	// 1. Gather linked peers from in-memory dictionary
	h.RLock()
	peerSet := make(map[uuid.UUID]struct{})
	if peersMap, exists := h.peers[userID]; exists {
		for peerID := range peersMap {
			peerSet[peerID] = struct{}{}
		}
	}
	h.RUnlock()

	// 2. If memory is empty, fallback to Redis Set
	if len(peerSet) == 0 && h.rdb != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		members, err := h.rdb.SMembers(ctx, fmt.Sprintf("presence:peers:%s", userID)).Result()
		if err == nil {
			for _, m := range members {
				if pUUID, err := uuid.Parse(m); err == nil {
					peerSet[pUUID] = struct{}{}
				}
			}
		}
	}

	if len(peerSet) == 0 {
		return
	}

	payload := PresencePayload{
		UserID:    userID.String(),
		Online:    online,
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	}
	for peerID := range peerSet {
		if err := h.DispatchEvent(peerID, uuid.NewString(), "presence", payload); err != nil {
			log.Printf("[SSE] dispatch presence: %v", err)
		}
	}

}

func (h *Hub) IsUserConnected(userID uuid.UUID) bool {
	h.RLock()
	_, exists := h.clients[userID]
	h.RUnlock()
	if exists {
		return true
	}

	if h.rdb != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		key := fmt.Sprintf("presence:leases:%s", userID)
		_, _ = h.rdb.ZRemRangeByScore(ctx, key, "-inf", fmt.Sprint(time.Now().UnixMilli())).Result()
		res, err := h.rdb.ZCard(ctx, key).Result()
		if err == nil && res > 0 {
			return true
		}
	}
	return false
}

func (h *Hub) GetUsersOnlineStatuses(userIDs []uuid.UUID) map[uuid.UUID]bool {
	statuses := make(map[uuid.UUID]bool, len(userIDs))
	if len(userIDs) == 0 {
		return statuses
	}

	h.RLock()
	var missing []uuid.UUID
	for _, uid := range userIDs {
		if _, exists := h.clients[uid]; exists {
			statuses[uid] = true
		} else {
			statuses[uid] = false
			missing = append(missing, uid)
		}
	}
	h.RUnlock()

	if len(missing) > 0 && h.rdb != nil {
		for _, uid := range missing {
			statuses[uid] = h.IsUserConnected(uid)
		}
	}

	return statuses
}

func (h *Hub) Unregister(userID uuid.UUID, ch chan SSEEvent) {
	h.Lock()
	isLast := false
	if userClients, exists := h.clients[userID]; exists {
		delete(userClients, ch)
		if len(userClients) == 0 {
			delete(h.clients, userID)
			isLast = true
		}
	}
	h.Unlock()

	log.Printf("[SSE Hub] User %s disconnected from SSE", userID)

	if isLast {
		go func(uid uuid.UUID) {
			// Grace period 3 seconds to avoid disconnect flicker on page navigation/refresh
			time.Sleep(3 * time.Second)
			h.RLock()
			stillConnected := len(h.clients[uid]) > 0
			h.RUnlock()

			if !stillConnected {
				if !h.IsUserConnected(uid) {
					h.BroadcastPresence(uid, false)
				}
			}
		}(userID)
	}
}

func (h *Hub) Dispatch(userID uuid.UUID, notif *model.Notification) {
	dataBytes, err := json.Marshal(notif)
	if err != nil {
		return
	}

	msg := SSEEvent{
		ID:    notif.ID.String(),
		Event: "notification",
		Data:  dataBytes,
	}

	if h.rdb != nil {
		if id, err := h.AppendEvent(context.Background(), userID, "notification", notif.ID.String(), notif); err == nil {
			msg.ID = id
		} else {
			log.Printf("[SSE] persist notification event: %v", err)
			return
		}
		return
	}
	h.RLock()
	defer h.RUnlock()

	if userClients, exists := h.clients[userID]; exists {
		for ch := range userClients {
			select {
			case ch <- msg:
			default:
				log.Printf("[SSE Hub] Buffer full for user %s, skipping frame", userID)
			}
		}
	}
}

// Non-notification events never enter the inbox, email or toast pipeline.
func (h *Hub) DispatchEvent(userID uuid.UUID, id, kind string, payload any) error {
	if h.rdb != nil {
		streamID, err := h.AppendEvent(context.Background(), userID, kind, id, payload)
		if err != nil {
			log.Printf("[SSE] persist %s event: %v", kind, err)
			return err
		}
		id = streamID
		return nil
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	msg := SSEEvent{ID: id, Event: kind, Data: data}
	h.RLock()
	defer h.RUnlock()
	for ch := range h.clients[userID] {
		select {
		case ch <- msg:
		default:
			log.Printf("[SSE Hub] Buffer full; client must resync on reconnect")
		}
	}
	return nil
}

// AppendEvent atomically deduplicates a source event per recipient and appends it to
// the user's replay stream. Stream retention is bounded to 24 hours and 10,000 entries.
func (h *Hub) AppendEvent(ctx context.Context, userID uuid.UUID, kind, sourceID string, payload any) (string, error) {
	if h.rdb == nil {
		return sourceID, nil
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	if sourceID == "" {
		sourceID = uuid.NewString()
	}
	key := fmt.Sprintf("sse:dedupe:%s:%s:%s", userID, kind, sourceID)
	stream := fmt.Sprintf("sse:events:%s", userID)
	return appendScript.Run(ctx, h.rdb, []string{key, stream}, kind, string(data)).Text()
}

var appendScript = redis.NewScript(`
local prior=redis.call('GET',KEYS[1]); if prior then
  local existing=redis.call('XRANGE',KEYS[2],prior,prior,'COUNT',1)
  if #existing > 0 then return prior end
  redis.call('DEL',KEYS[1])
end
local id=redis.call('XADD',KEYS[2],'MAXLEN','~',10000,'*','event',ARGV[1],'data',ARGV[2])
local now=redis.call('TIME'); local cutoff=(tonumber(now[1])*1000+math.floor(tonumber(now[2])/1000)-86400000)..'-0'
redis.call('XTRIM',KEYS[2],'MINID','~',cutoff)
redis.call('EXPIRE',KEYS[2],86400); redis.call('SET',KEYS[1],id,'EX',86400)
return id
`)

func (h *Hub) ServeStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming unsupported", http.StatusInternalServerError)
		return
	}

	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
		return
	}
	sessionVersion, _ := middleware.GetSessionVersion(r.Context())
	tokenID, _ := middleware.GetTokenID(r.Context())
	expires, _ := middleware.GetTokenExpiry(r.Context())

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	controller := http.NewResponseController(w)
	_ = controller.SetWriteDeadline(time.Now().Add(10 * time.Second))

	connectionID := r.URL.Query().Get("connection_id")
	if connectionID == "" {
		connectionID = uuid.NewString()
	}
	messageChan := make(chan SSEEvent, 64)
	h.Register(userID, messageChan)
	defer h.Unregister(userID, messageChan)
	if h.rdb != nil {
		h.publishLifecycle(userID, connectionID, true)
	}
	defer func() {
		if h.rdb != nil {
			h.clearTypingReceiver(userID, connectionID)
			h.publishLifecycle(userID, connectionID, false)
		}
	}()

	lastID := r.Header.Get("Last-Event-ID")
	if lastID == "" {
		lastID = "0-0"
	}
	if h.rdb != nil {
		latest, err := h.latestStreamID(r.Context(), userID)
		if err != nil {
			http.Error(w, `{"error":"stream unavailable"}`, http.StatusServiceUnavailable)
			return
		}
		if supplied := r.Header.Get("Last-Event-ID"); supplied == "" {
			lastID = latest
		} else {
			oldest, e := h.oldestStreamID(r.Context(), userID)
			if e != nil || !validRedisID(supplied) || (oldest != "" && compareRedisID(supplied, oldest) < 0) || compareRedisID(supplied, latest) > 0 {
				_, _ = fmt.Fprintf(w, "id: %s\nevent: resync_required\ndata: {\"reason\":\"cursor_expired_or_invalid\",\"latest_id\":%q}\n\n", latest, latest)
				flusher.Flush()
				supplied = latest
			}
			lastID = supplied
		}
	}
	_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"status\":\"connected\",\"user_id\":%q,\"connection_id\":%q,\"latest_id\":%q}\n\n", userID.String(), connectionID, lastID)
	flusher.Flush()

	var typingSub *redis.PubSub
	if h.rdb != nil {
		typingSub = h.rdb.Subscribe(r.Context(), "chat:typing:v1")
		defer typingSub.Close()
		go h.typingForwarder(r.Context(), userID, connectionID, messageChan, typingSub)
	}

	validSession := func() bool {
		if !expires.IsZero() && !time.Now().Before(expires) {
			return false
		}
		authCtx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		valid, err := middleware.CheckTokenState(authCtx, h.rdb, userID, sessionVersion, tokenID)
		if err != nil {
			log.Printf("[SSE] authentication state unavailable: %v", err)
			return false
		}
		if !valid {
			_, _ = fmt.Fprint(w, "event: session.revoked\ndata: {\"reason\":\"token_revoked\"}\n\n")
			flusher.Flush()
		}
		return valid
	}

	heartbeatTicker := time.NewTicker(15 * time.Second)
	defer heartbeatTicker.Stop()

	for {
		_ = controller.SetWriteDeadline(time.Now().Add(20 * time.Second))
		select {
		case <-r.Context().Done():
			return

		case <-heartbeatTicker.C:
			if !validSession() {
				return
			}
			h.TouchPresence(userID)
			if h.rdb != nil {
				h.refreshConnection(userID, connectionID)
			}
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()

		case msg, ok := <-messageChan:
			if !ok || !validSession() {
				return
			}
			if msg.ID != "" {
				if _, err := fmt.Fprintf(w, "id: %s\nevent: %s\ndata: %s\n\n", msg.ID, msg.Event, string(msg.Data)); err != nil {
					return
				}
			} else {
				if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", msg.Event, string(msg.Data)); err != nil {
					return
				}
			}
			flusher.Flush()
		default:
			if h.rdb != nil {
				entries, err := h.rdb.XRead(r.Context(), &redis.XReadArgs{Streams: []string{fmt.Sprintf("sse:events:%s", userID), lastID}, Count: 100, Block: time.Second}).Result()
				if err != nil && err != redis.Nil && r.Context().Err() == nil {
					log.Printf("[SSE] stream read for %s: %v", userID, err)
				}
				if len(entries) != 0 && !validSession() {
					return
				}
				for _, stream := range entries {
					for _, entry := range stream.Messages {
						kind, _ := entry.Values["event"].(string)
						data, _ := entry.Values["data"].(string)
						if kind != "" {
							if _, err := fmt.Fprintf(w, "id: %s\nevent: %s\ndata: %s\n\n", entry.ID, kind, data); err != nil {
								return
							}
							flusher.Flush()
						}
						lastID = entry.ID
					}
				}
			}
		}
	}
}

func (h *Hub) latestStreamID(ctx context.Context, uid uuid.UUID) (string, error) {
	rows, e := h.rdb.XRevRangeN(ctx, fmt.Sprintf("sse:events:%s", uid), "+", "-", 1).Result()
	if e != nil {
		return "", e
	}
	if len(rows) == 0 {
		return "0-0", nil
	}
	return rows[0].ID, nil
}
func (h *Hub) oldestStreamID(ctx context.Context, uid uuid.UUID) (string, error) {
	rows, e := h.rdb.XRangeN(ctx, fmt.Sprintf("sse:events:%s", uid), "-", "+", 1).Result()
	if e != nil {
		return "", e
	}
	if len(rows) == 0 {
		return "", nil
	}
	return rows[0].ID, nil
}
func validRedisID(s string) bool {
	var a, b uint64
	n, e := fmt.Sscanf(s, "%d-%d", &a, &b)
	return e == nil && n == 2 && s == fmt.Sprintf("%d-%d", a, b)
}
func compareRedisID(a, b string) int {
	var am, as, bm, bs uint64
	_, _ = fmt.Sscanf(a, "%d-%d", &am, &as)
	_, _ = fmt.Sscanf(b, "%d-%d", &bm, &bs)
	if am < bm || (am == bm && as < bs) {
		return -1
	}
	if am > bm || (am == bm && as > bs) {
		return 1
	}
	return 0
}

func (h *Hub) publishLifecycle(uid uuid.UUID, connectionID string, connected bool) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	payload, _ := json.Marshal(map[string]any{"user_id": uid.String(), "connection_id": connectionID, "instance_id": h.instanceID, "connected": connected})
	key := fmt.Sprintf("presence:leases:%s", uid)
	member := h.instanceID + ":" + connectionID
	if connected {
		_ = h.rdb.ZAdd(ctx, key, redis.Z{Score: float64(time.Now().Add(45 * time.Second).UnixMilli()), Member: member}).Err()
		_ = h.rdb.Expire(ctx, key, 90*time.Second).Err()
	} else {
		_ = h.rdb.ZRem(ctx, key, member).Err()
	}
	_ = h.rdb.Publish(ctx, "chat:connection:lifecycle:v1", payload).Err()
}
func (h *Hub) refreshConnection(uid uuid.UUID, connectionID string) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	key := fmt.Sprintf("presence:leases:%s", uid)
	member := h.instanceID + ":" + connectionID
	_ = h.rdb.ZAdd(ctx, key, redis.Z{Score: float64(time.Now().Add(45 * time.Second).UnixMilli()), Member: member}).Err()
	_ = h.rdb.Expire(ctx, key, 90*time.Second).Err()
}
func (h *Hub) clearTypingReceiver(uid uuid.UUID, connectionID string) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_ = h.rdb.Del(ctx, fmt.Sprintf("chat:typing:receiver:%s:%s", uid, connectionID)).Err()
}
func (h *Hub) typingForwarder(ctx context.Context, uid uuid.UUID, connectionID string, out chan SSEEvent, sub *redis.PubSub) {
	ch := sub.Channel()
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			var p map[string]any
			if json.Unmarshal([]byte(msg.Payload), &p) != nil {
				continue
			}
			if raw, ok := p["expires_at"].(string); ok {
				if expiry, err := time.Parse(time.RFC3339Nano, raw); err == nil && time.Now().After(expiry) {
					continue
				}
			}
			if actor, _ := p["user_id"].(string); actor == uid.String() {
				continue
			}
			recipients, _ := p["recipients"].([]any)
			allowed := false
			for _, v := range recipients {
				if v == uid.String() {
					allowed = true
				}
			}
			if !allowed {
				continue
			}
			senderConnection, _ := p["connection_id"].(string)
			if senderConnection != "" {
				key := fmt.Sprintf("chat:typing:receiver:%s:%s", uid, connectionID)
				if strings.HasSuffix(kindFromTyping(p), "_stop") {
					_ = h.rdb.HDel(ctx, key, senderConnection).Err()
				} else {
					_ = h.rdb.HSet(ctx, key, senderConnection, msg.Payload).Err()
					_ = h.rdb.Expire(ctx, key, 8*time.Second).Err()
				}
			}
			candidate, _ := p["candidate_id"].(string)
			company, _ := p["company_id"].(string)
			delete(p, "candidate_id")
			delete(p, "recipients")
			delete(p, "origin")
			if candidate == uid.String() && company != "" {
				delete(p, "user_id")
				delete(p, "display_name")
				delete(p, "name")
				p["company_id"] = company
			}
			if candidate != uid.String() {
				delete(p, "company_id")
			}
			data, _ := json.Marshal(p)
			kind, _ := p["type"].(string)
			select {
			case out <- SSEEvent{Event: kind, Data: data}:
			default:
				return
			}
		}
	}
}

func kindFromTyping(p map[string]any) string { kind, _ := p["type"].(string); return kind }
