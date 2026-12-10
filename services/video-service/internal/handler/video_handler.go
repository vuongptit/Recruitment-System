package handler

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"video-service/internal/middleware"
	"video-service/internal/model"
	"video-service/internal/repository"
	"video-service/internal/service"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func sendError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func conversationAccessStatus(err error) int {
	var accessErr *service.ConversationAccessError
	if errors.As(err, &accessErr) {
		if accessErr.Status >= 500 {
			return http.StatusServiceUnavailable
		}
		return http.StatusForbidden
	}
	if strings.Contains(err.Error(), "conversation access unavailable") || strings.Contains(err.Error(), "conversation access is not configured") || strings.Contains(err.Error(), "presence service unavailable") {
		return http.StatusServiceUnavailable
	}
	return http.StatusForbidden
}

func actionErrorStatus(err error, fallback int) int {
	if errors.Is(err, repository.ErrCallNotFound) {
		return http.StatusNotFound
	}
	if errors.Is(err, repository.ErrNotInvited) {
		return http.StatusForbidden
	}
	var accessErr *service.ConversationAccessError
	if errors.As(err, &accessErr) {
		if accessErr.Status >= 500 {
			return http.StatusServiceUnavailable
		}
		return http.StatusForbidden
	}
	message := strings.ToLower(err.Error())
	if strings.Contains(message, "unavailable") || strings.Contains(message, "closure failed") {
		return http.StatusServiceUnavailable
	}
	if strings.Contains(message, "not authorized") || strings.Contains(message, "not invited") || strings.Contains(message, "not a current conversation member") || strings.Contains(message, "invitation was rejected") {
		return http.StatusForbidden
	}
	return fallback
}

func (h *VideoHandler) CreateConversationCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	convID := chi.URLParam(r, "conversation_id")
	if _, err := uuid.Parse(convID); err != nil {
		sendError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}
	var req struct {
		Title string `json:"title"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			sendError(w, "invalid request body", http.StatusBadRequest)
			return
		}
	}
	call, err := h.videoService.CreateConversationCall(r.Context(), convID, userID, middleware.GetUserName(r.Context()), req.Title)
	if err != nil {
		status := conversationAccessStatus(err)
		if status == http.StatusForbidden && !strings.Contains(err.Error(), "conversation access") && err.Error() != "user is not a current conversation member" {
			status = http.StatusConflict
		}
		sendError(w, err.Error(), status)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]any{"data": call})
}

func (h *VideoHandler) CurrentConversationCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	convID := chi.URLParam(r, "conversation_id")
	if _, err := uuid.Parse(convID); err != nil {
		sendError(w, "invalid conversation_id", http.StatusBadRequest)
		return
	}
	call, err := h.videoService.CurrentConversationCall(r.Context(), convID, userID)
	if err != nil {
		sendError(w, err.Error(), conversationAccessStatus(err))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": call})
}

func (h *VideoHandler) CallSnapshot(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "call_id"))
	if err != nil {
		sendError(w, "invalid call_id", http.StatusBadRequest)
		return
	}
	call, err := h.videoService.CallSnapshot(r.Context(), id, userID)
	if err != nil {
		sendError(w, err.Error(), actionErrorStatus(err, http.StatusBadRequest))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": call})
}

func (h *VideoHandler) ConversationInvitations(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	calls, err := h.videoService.ConversationInvitations(r.Context(), userID)
	if err != nil {
		sendError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": calls})
}

func (h *VideoHandler) LeaveCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "call_id"))
	if err != nil {
		sendError(w, "invalid call_id", http.StatusBadRequest)
		return
	}
	if err = h.videoService.LeaveCall(r.Context(), id, userID); err != nil {
		sendError(w, err.Error(), actionErrorStatus(err, http.StatusBadRequest))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]bool{"success": true}})
}

type VideoHandler struct {
	videoService *service.VideoService
}

func NewVideoHandler(videoService *service.VideoService) *VideoHandler {
	return &VideoHandler{videoService: videoService}
}

func (h *VideoHandler) LiveKitWebhook(w http.ResponseWriter, r *http.Request) {
	if err := h.videoService.ReceiveLiveKitWebhook(r); err != nil {
		sendError(w, "invalid LiveKit webhook", http.StatusUnauthorized)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type CreateCallRequest struct {
	Title          string      `json:"title"`
	ConversationID string      `json:"conversation_id"`
	ParticipantIDs []uuid.UUID `json:"participant_ids"`
}

func (h *VideoHandler) CreateCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var req CreateCallRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		sendError(w, "invalid request body", http.StatusBadRequest)
		return
	}

	call, err := h.videoService.CreateCall(r.Context(), userID, req.Title, req.ParticipantIDs, req.ConversationID)
	if err != nil {
		sendError(w, err.Error(), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]any{"data": call})
}

func (h *VideoHandler) JoinCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	userName := middleware.GetUserName(r.Context())

	callIDStr := chi.URLParam(r, "call_id")
	callID, err := uuid.Parse(callIDStr)
	if err != nil {
		sendError(w, "invalid call_id", http.StatusBadRequest)
		return
	}

	var req struct {
		DisplayName string `json:"display_name"`
		AvatarURL   string `json:"avatar_url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		sendError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(userName) == "" && strings.TrimSpace(req.DisplayName) != "" {
		userName = strings.TrimSpace(req.DisplayName)
	}

	result, err := h.videoService.JoinCall(r.Context(), callID, userID, userName, strings.TrimSpace(req.AvatarURL))
	if err != nil {
		sendError(w, err.Error(), actionErrorStatus(err, http.StatusBadRequest))
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": result})
}

func (h *VideoHandler) EndCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	callIDStr := chi.URLParam(r, "call_id")
	callID, err := uuid.Parse(callIDStr)
	if err != nil {
		sendError(w, "invalid call_id", http.StatusBadRequest)
		return
	}

	if err := h.videoService.EndCall(r.Context(), callID, userID); err != nil {
		sendError(w, err.Error(), actionErrorStatus(err, http.StatusBadRequest))
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]bool{"success": true}})
}

func (h *VideoHandler) RejectCall(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	callIDStr := chi.URLParam(r, "call_id")
	callID, err := uuid.Parse(callIDStr)
	if err != nil {
		sendError(w, "invalid call_id", http.StatusBadRequest)
		return
	}

	if err := h.videoService.RejectCall(r.Context(), callID, userID); err != nil {
		sendError(w, err.Error(), actionErrorStatus(err, http.StatusBadRequest))
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]bool{"success": true}})
}

func (h *VideoHandler) ListCalls(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		sendError(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	calls, err := h.videoService.ListCalls(r.Context(), userID)
	if err != nil {
		sendError(w, err.Error(), http.StatusInternalServerError)
		return
	}

	if calls == nil {
		calls = make([]*model.VideoCall, 0)
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": calls})
}
