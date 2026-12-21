package handler

import (
	"encoding/json"
	"io"
	"net/http"

	"notification-service/internal/middleware"
	"notification-service/internal/model"
)

type recruitmentPreferencesRequest struct {
	Applications *bool `json:"applications"`
	Interviews   *bool `json:"interviews"`
	Offers       *bool `json:"offers"`
	Messages     *bool `json:"messages"`
	VideoCalls   *bool `json:"videoCalls"`
}

func (h *NotificationHandler) RecruitmentPreferences(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
		return
	}
	prefs, err := h.notifService.RecruitmentPreferences(r.Context(), userID)
	if err != nil {
		http.Error(w, `{"error":"could not load preferences"}`, http.StatusInternalServerError)
		return
	}
	writeRecruitmentPreferences(w, prefs)
}

func (h *NotificationHandler) SaveRecruitmentPreferences(w http.ResponseWriter, r *http.Request) {
	userID, ok := middleware.GetUserID(r.Context())
	if !ok {
		http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
		return
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	decoder.DisallowUnknownFields()
	var input recruitmentPreferencesRequest
	if err := decoder.Decode(&input); err != nil || input.Applications == nil || input.Interviews == nil || input.Offers == nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, `{"error":"invalid preferences"}`, http.StatusBadRequest)
		return
	}
	prefs := model.RecruitmentPreferences{Applications: *input.Applications, Interviews: *input.Interviews, Offers: *input.Offers}
	saved, err := h.notifService.SaveRecruitmentPreferences(r.Context(), userID, prefs, input.Messages, input.VideoCalls)
	if err != nil {
		http.Error(w, `{"error":"could not save preferences"}`, http.StatusInternalServerError)
		return
	}
	writeRecruitmentPreferences(w, saved)
}

func writeRecruitmentPreferences(w http.ResponseWriter, prefs model.RecruitmentPreferences) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(map[string]any{"data": prefs, "meta": nil})
}
