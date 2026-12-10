package handler

import (
	"encoding/json"
	"net/http"

	"chat-service/internal/middleware"
	"chat-service/internal/model"
	"chat-service/internal/service"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type ChatHandler struct {
	chatService *service.ChatService
	videoKey    string
}

func NewChatHandler(chatService *service.ChatService, videoKey ...string) *ChatHandler {
	h := &ChatHandler{chatService: chatService}
	if len(videoKey) > 0 {
		h.videoKey = videoKey[0]
	}
	return h
}

func (h *ChatHandler) InternalConversationAccess(w http.ResponseWriter, r *http.Request) {
	if h.videoKey == "" || r.Header.Get("X-Internal-Service") != "video-service" || r.Header.Get("X-Internal-Api-Key") != h.videoKey {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		ConversationID uuid.UUID `json:"conversation_id"`
		UserID         uuid.UUID `json:"user_id"`
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil || req.ConversationID == uuid.Nil || req.UserID == uuid.Nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	data, err := h.chatService.InternalAccess(r.Context(), req.ConversationID, req.UserID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: data})
}

type CreateConversationRequest struct {
	Title     string      `json:"title"`
	MemberIDs []uuid.UUID `json:"member_ids"`
	IsGroup   bool        `json:"is_group"`
	CompanyID uuid.UUID   `json:"company_id"`
}

type ApiEnvelope struct {
	Data interface{} `json:"data"`
	Meta interface{} `json:"meta,omitempty"`
}

func (h *ChatHandler) CreateConversation(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var req CreateConversationRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}

	var conv *model.Conversation
	var err error
	if req.CompanyID != uuid.Nil {
		if middleware.GetUserRole(r.Context()) != "CANDIDATE" || req.IsGroup || len(req.MemberIDs) > 0 {
			writeError(w, "invalid company conversation request", http.StatusBadRequest)
			return
		}
		conv, err = h.chatService.CreateCompanyConversation(r.Context(), userID, req.CompanyID)
	} else {
		conv, err = h.chatService.CreateConversation(r.Context(), userID, req.Title, req.MemberIDs, req.IsGroup, middleware.GetUserRole(r.Context()))
	}
	if err != nil {
		writeServiceError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: conv})
}

func (h *ChatHandler) ListConversations(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		writeError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	convs, err := h.chatService.ListUserConversations(r.Context(), userID, middleware.GetUserRole(r.Context()))
	if err != nil {
		writeServiceError(w, err)
		return
	}

	if convs == nil {
		convs = make([]*model.Conversation, 0)
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: convs})
}

func (h *ChatHandler) GetConversation(w http.ResponseWriter, r *http.Request) {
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

	conv, err := h.chatService.GetConversation(r.Context(), convID, userID)
	if err != nil {
		writeServiceError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(ApiEnvelope{Data: conv})
}
