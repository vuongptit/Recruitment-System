package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

// ConversationAccess is returned by chat-service; it is the sole source of
// membership and identity data for company conversation calls.
type ConversationAccess struct {
	ConversationID string      `json:"conversation_id"`
	CompanyID      string      `json:"company_id"`
	CandidateID    string      `json:"candidate_id"`
	Members        []uuid.UUID `json:"members"`
	Company        struct {
		Name      string `json:"name"`
		AvatarURL string `json:"avatar_url"`
	} `json:"company"`
	Candidate struct {
		UserID    string `json:"user_id"`
		Name      string `json:"name"`
		AvatarURL string `json:"avatar_url"`
	} `json:"candidate"`
	ViewerKind string `json:"viewer_kind"`
}

type conversationAccessEnvelope struct {
	Data ConversationAccess `json:"data"`
}

type ConversationClient struct {
	url, key string
	http     *http.Client
}

type ConversationAccessError struct{ Status int }

func (e *ConversationAccessError) Error() string {
	return fmt.Sprintf("conversation access denied or unavailable (%d)", e.Status)
}
func isAccessRevoked(err error) bool {
	var e *ConversationAccessError
	return errors.As(err, &e) && (e.Status == http.StatusForbidden || e.Status == http.StatusNotFound || e.Status == http.StatusUnauthorized)
}

func NewConversationClient(url, key string) *ConversationClient {
	return &ConversationClient{url: strings.TrimRight(url, "/"), key: key, http: &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *ConversationClient) Access(ctx context.Context, conversationID string, userID uuid.UUID) (*ConversationAccess, error) {
	if c == nil || c.url == "" || c.key == "" {
		return nil, fmt.Errorf("conversation access is not configured")
	}
	body, _ := json.Marshal(map[string]string{"conversation_id": conversationID, "user_id": userID.String()})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.url+"/internal/v1/conversations/access", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Service", "video-service")
	req.Header.Set("X-Internal-Api-Key", c.key)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("conversation access unavailable: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, &ConversationAccessError{Status: resp.StatusCode}
	}
	var envelope conversationAccessEnvelope
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil {
		return nil, err
	}
	if envelope.Data.ConversationID != conversationID {
		return nil, fmt.Errorf("chat service returned a mismatched conversation")
	}
	envelope.Data.ViewerKind = strings.ToLower(envelope.Data.ViewerKind)
	return &envelope.Data, nil
}
