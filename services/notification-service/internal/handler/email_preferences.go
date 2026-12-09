package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"net/mail"
	"notification-service/internal/middleware"
	"notification-service/internal/repository"
)

type EmailPreferenceHandler struct {
	repo *repository.EmailPreferenceRepository
}

func NewEmailPreferenceHandler(repo *repository.EmailPreferenceRepository) *EmailPreferenceHandler {
	return &EmailPreferenceHandler{repo: repo}
}
func (h *EmailPreferenceHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	userID, ok := middleware.GetUserID(r.Context())
	email, _ := r.Context().Value(middleware.UserEmailKey).(string)
	address, err := mail.ParseAddress(email)
	if !ok || err != nil || address.Address != email {
		w.WriteHeader(http.StatusUnauthorized)
		io.WriteString(w, `{"code":"AUTH_INVALID"}`)
		return
	}
	var result repository.EmailPreferences
	switch r.Method {
	case http.MethodGet:
		result, err = h.repo.Get(r.Context(), userID, email)
	case http.MethodPatch:
		var body struct {
			EmailEnabled *int `json:"emailEnabled"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&body) != nil || body.EmailEnabled == nil || (*body.EmailEnabled != 0 && *body.EmailEnabled != 1) || decoder.Decode(&struct{}{}) != io.EOF {
			w.WriteHeader(http.StatusBadRequest)
			io.WriteString(w, `{"code":"INVALID_EMAIL_PREFERENCE"}`)
			return
		}
		result, err = h.repo.Set(r.Context(), userID, email, *body.EmailEnabled)
	default:
		w.Header().Set("Allow", "GET, PATCH")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		io.WriteString(w, `{"code":"NOTIFICATION_SETTINGS_UNAVAILABLE"}`)
		return
	}
	json.NewEncoder(w).Encode(map[string]any{"data": result})
}
