package service

import (
	"bytes"
	"chat-service/internal/model"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"io"
	"net/http"
	"strings"
)

var ErrInvalidAttachment = errors.New("invalid or unavailable attachment")

type MediaClient struct {
	URL, Key string
	HTTP     *http.Client
}

func (m *MediaClient) call(ctx context.Context, method, path string, body any, output any) error {
	if m == nil || m.URL == "" || len(m.Key) < 32 {
		return ErrInvalidAttachment
	}
	data, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(m.URL, "/")+"/internal/"+path, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Service", "chat-service")
	req.Header.Set("X-Internal-Api-Key", m.Key)
	resp, err := m.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return ErrInvalidAttachment
	}
	var envelope struct {
		Data json.RawMessage `json:"data"`
	}
	if err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&envelope); err != nil {
		return err
	}
	if output != nil {
		return json.Unmarshal(envelope.Data, output)
	}
	return nil
}
func expectation(file, owner uuid.UUID) map[string]any {
	return map[string]any{"fileId": file, "expectedOwnerId": owner, "expectedOwnerType": "USER", "expectedType": "CHAT_ATTACHMENT"}
}
func bindingKey(conv, client uuid.UUID) string { return conv.String() + ":" + client.String() }
func (m *MediaClient) verify(ctx context.Context, file, owner uuid.UUID) (*model.Attachment, error) {
	var meta struct {
		ID       uuid.UUID `json:"id"`
		Status   string    `json:"status"`
		Filename string    `json:"originalFilename"`
		MIME     string    `json:"mimeType"`
		Bytes    int64     `json:"bytes"`
	}
	err := m.call(ctx, "POST", "verify", expectation(file, owner), &meta)
	if err != nil || meta.ID != file || meta.Status != "ACTIVE" || meta.Bytes <= 0 || meta.Bytes > 10*1024*1024 {
		return nil, ErrInvalidAttachment
	}
	return &model.Attachment{FileID: file, Filename: meta.Filename, MimeType: meta.MIME, Bytes: meta.Bytes}, nil
}
func (m *MediaClient) bind(ctx context.Context, conv, client, file, owner uuid.UUID) (uuid.UUID, error) {
	body := expectation(file, owner)
	body["referenceType"] = "CHAT_MESSAGE"
	body["referenceId"] = bindingKey(conv, client)
	var result struct {
		ID uuid.UUID `json:"id"`
	}
	err := m.call(ctx, "POST", "references", body, &result)
	return result.ID, err
}
func (s *ChatService) SetMedia(m *MediaClient) { s.media = m }
func (s *ChatService) AttachmentDownload(ctx context.Context, conv, message, viewer uuid.UUID, inline bool) (any, error) {
	id, err := s.convRepo.CanonicalID(ctx, conv)
	if err != nil {
		return nil, err
	}
	if _, _, err = s.participant(ctx, id, viewer); err != nil {
		return nil, err
	}
	attachment, owner, err := s.msgRepo.AttachmentFor(ctx, id, message)
	if err != nil {
		return nil, err
	}
	var result struct {
		URL       string `json:"url"`
		ExpiresAt string `json:"expiresAt"`
	}
	body := expectation(attachment.FileID, owner)
	if inline {
		body["inline"] = true
	}
	err = s.media.call(ctx, "POST", "download-url", body, &result)
	return result, err
}

// Reconcile interrupted binds after a day. Abandoned IDs cannot be committed later.
func (s *ChatService) ReconcileFiles(ctx context.Context) error {
	return s.msgRepo.ReconcileFiles(ctx, func(conv, client, file, owner uuid.UUID) error {
		ref, err := s.media.bind(ctx, conv, client, file, owner)
		if err != nil {
			return err
		}
		if ref == uuid.Nil {
			return fmt.Errorf("missing media reference")
		}
		return s.media.call(ctx, "DELETE", "references/"+ref.String(), nil, nil)
	})
}
