package handler

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"chat-service/internal/middleware"
	"chat-service/internal/model"
	"chat-service/internal/service"
	"chat-service/internal/ws"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type MessageHandler struct {
	chatService *service.ChatService
	hub         *ws.Hub
	redis       *redis.Client
}

func NewMessageHandler(chatService *service.ChatService, hub *ws.Hub, clients ...*redis.Client) *MessageHandler {
	h := &MessageHandler{chatService: chatService, hub: hub}
	if len(clients) > 0 {
		h.redis = clients[0]
	}
	return h
}

type SendMessageRequest struct {
	FileID          uuid.UUID `json:"file_id"`
	ClientMessageID uuid.UUID `json:"client_message_id"`
	Content         string    `json:"content"`
}

func (h *MessageHandler) SendMessage(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	convIDStr := chi.URLParam(r, "conversation_id")
	convID, err := uuid.Parse(convIDStr)
	if err != nil {
		writeError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}

	var req SendMessageRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.ClientMessageID == uuid.Nil {
		req.ClientMessageID = uuid.New()
	}

	msg, memberIDs, err := h.chatService.SendMessage(r.Context(), convID, userID, req.ClientMessageID, req.Content, req.FileID)
	if err != nil {
		writeServiceError(w, err)
		return
	}

	// Also broadcast to active WS clients
	if h.hub != nil && len(memberIDs) > 0 {
		h.hub.BroadcastToUsers(memberIDs, map[string]any{
			"type":    "new_message",
			"message": msg,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: msg})
}

func (h *MessageHandler) ListMessages(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	convIDStr := chi.URLParam(r, "conversation_id")
	convID, err := uuid.Parse(convIDStr)
	if err != nil {
		writeError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}

	limit := 50
	if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 && l <= 100 {
		limit = l
	}

	var before time.Time
	var beforeID uuid.UUID
	if cursor := r.URL.Query().Get("cursor"); cursor != "" {
		parts := strings.Split(cursor, "|")
		before, err = time.Parse(time.RFC3339Nano, parts[0])
		if err != nil || len(parts) > 2 {
			writeError(w, "invalid cursor", http.StatusBadRequest)
			return
		}
		if len(parts) == 2 {
			beforeID, err = uuid.Parse(parts[1])
			if err != nil {
				writeError(w, "invalid cursor", http.StatusBadRequest)
				return
			}
		}
	}
	messages, err := h.chatService.ListMessages(r.Context(), convID, userID, limit, before, beforeID)
	if err != nil {
		writeServiceError(w, err)
		return
	}

	if messages == nil {
		messages = make([]*model.Message, 0)
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	var nextCursor *string
	if len(messages) == limit {
		value := messages[0].CreatedAt.Format(time.RFC3339Nano) + "|" + messages[0].ID.String()
		nextCursor = &value
	}
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: messages, Meta: map[string]any{"nextCursor": nextCursor}})
}

func (h *MessageHandler) MarkRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "message_id"))
	if err != nil {
		writeError(w, "invalid message_id", http.StatusBadRequest)
		return
	}
	state, err := h.chatService.MarkMessageRead(r.Context(), id, userID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeReadState(w, state)
}
func (h *MessageHandler) MarkConversationRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "conversation_id"))
	if err != nil {
		writeError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}
	state, err := h.chatService.MarkRead(r.Context(), id, userID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeReadState(w, state)
}
func writeReadState(w http.ResponseWriter, state *model.ReadState) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: state})
}
func (h *MessageHandler) CountUnread(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	count, err := h.chatService.CountUnread(r.Context(), userID, middleware.GetUserRole(r.Context()))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: map[string]int{"unread_count": count}})
}

func (h *MessageHandler) Typing(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	conversationID, err := uuid.Parse(chi.URLParam(r, "conversation_id"))
	if err != nil {
		writeError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}
	var req struct {
		Type         string    `json:"type"`
		ConnectionID uuid.UUID `json:"connection_id"`
		Sequence     uint64    `json:"sequence"`
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil || (req.Type != "typing_start" && req.Type != "typing_stop") || req.ConnectionID == uuid.Nil || req.Sequence == 0 {
		writeError(w, "invalid typing event", http.StatusBadRequest)
		return
	}
	if h.redis == nil {
		writeError(w, "typing temporarily unavailable", http.StatusServiceUnavailable)
		return
	}
	key := "chat:typing-seq:" + userID.String() + ":" + req.ConnectionID.String()
	accepted, redisErr := h.redis.Eval(r.Context(), `local old=tonumber(redis.call('GET',KEYS[1]) or '0'); local incoming=tonumber(ARGV[1]); if incoming<=old then return 0 end; redis.call('SET',KEYS[1],incoming,'EX',45); return 1`, []string{key}, req.Sequence).Int()
	if redisErr != nil {
		writeError(w, "typing temporarily unavailable", http.StatusServiceUnavailable)
		return
	}
	if accepted == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	id, recipients, company, candidate, name, err := h.chatService.TypingAudience(r.Context(), conversationID, userID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	if h.hub != nil {
		state := ws.TypingState{Type: req.Type, ConversationID: id, UserID: userID, ConnectionID: req.ConnectionID, Sequence: req.Sequence, DisplayName: name, CompanyID: company, CandidateID: candidate, Recipients: recipients, ExpiresAt: time.Now().Add(8 * time.Second)}
		if req.Type == "typing_start" {
			_ = h.redis.Del(r.Context(), "chat:typing:lifecycle-stop:"+userID.String()+":"+req.ConnectionID.String()).Err()
			payload, _ := json.Marshal(state)
			if err := h.redis.Set(r.Context(), "chat:typing:active:"+userID.String()+":"+req.ConnectionID.String(), payload, 45*time.Second).Err(); err != nil {
				writeError(w, "typing temporarily unavailable", http.StatusServiceUnavailable)
				return
			}
		} else {
			_ = h.redis.Del(r.Context(), "chat:typing:active:"+userID.String()+":"+req.ConnectionID.String()).Err()
		}
		h.hub.PublishTyping(req.Type, id, userID, req.ConnectionID, company, candidate, req.Sequence, name, recipients)
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusAccepted)
}

func (h *MessageHandler) DownloadAttachment(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.GetUserID(r.Context())
	conv, e := uuid.Parse(chi.URLParam(r, "conversation_id"))
	if e != nil {
		writeError(w, "invalid conversation", 400)
		return
	}
	message, e := uuid.Parse(chi.URLParam(r, "message_id"))
	if e != nil {
		writeError(w, "invalid message", 400)
		return
	}
	result, e := h.chatService.AttachmentDownload(r.Context(), conv, message, user, r.URL.Query().Get("inline") == "true")
	if e != nil {
		writeServiceError(w, e)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: result})
}
