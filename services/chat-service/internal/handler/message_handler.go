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
)

type MessageHandler struct {
	chatService *service.ChatService
	hub         *ws.Hub
}

func NewMessageHandler(chatService *service.ChatService, hub *ws.Hub) *MessageHandler {
	return &MessageHandler{chatService: chatService, hub: hub}
}

type SendMessageRequest struct {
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

	msg, memberIDs, err := h.chatService.SendMessage(r.Context(), convID, userID, req.ClientMessageID, req.Content)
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
	count, err := h.chatService.CountUnread(r.Context(), userID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: map[string]int{"unread_count": count}})
}
