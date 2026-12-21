package worker

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"

	"interview-service/internal/model"
)

type stubAppClosedRepo struct {
	calls     int
	lastAppID uuid.UUID
	lastWhy   string
	cancelled []*model.Interview
	completed []*model.Interview
	err       error
}

func (s *stubAppClosedRepo) CloseActiveForClosedApplication(
	_ context.Context,
	applicationID uuid.UUID,
	cancelReason string,
	_ time.Time,
) ([]*model.Interview, []*model.Interview, error) {
	s.calls++
	s.lastAppID = applicationID
	s.lastWhy = cancelReason
	return s.cancelled, s.completed, s.err
}

type stubRoomCloser struct {
	rooms []string
	err   error
}

func (s *stubRoomCloser) CloseRoom(_ context.Context, roomName string) error {
	s.rooms = append(s.rooms, roomName)
	return s.err
}

func TestApplicationEventsConsumerReconcilesRejectedAndWithdrawn(t *testing.T) {
	appID := uuid.New()
	ivOnline := &model.Interview{
		ID:            uuid.New(),
		ApplicationID: appID,
		Mode:          model.ModeOnline,
		Status:        model.StatusCompleted,
	}
	ivOffline := &model.Interview{
		ID:            uuid.New(),
		ApplicationID: appID,
		Mode:          model.ModeOffline,
		Status:        model.StatusCompleted,
	}

	repo := &stubAppClosedRepo{
		completed: []*model.Interview{ivOnline, ivOffline},
	}
	closer := &stubRoomCloser{}
	consumer := &ApplicationEventsConsumer{
		repo:       repo,
		roomCloser: closer,
		nowFn:      func() time.Time { return time.Date(2026, 12, 14, 3, 0, 0, 0, time.UTC) },
	}

	payload := fmt.Sprintf(`{"schema_version":1,"action":"STATUS_CHANGED","application_id":"%s","to_status":"REJECTED"}`, appID.String())
	if err := consumer.HandleMessage(context.Background(), []byte(payload)); err != nil {
		t.Fatalf("expected nil error, got %v", err)
	}
	if repo.calls != 1 || repo.lastAppID != appID {
		t.Fatalf("expected 1 repo call for %s, got calls=%d id=%s", appID, repo.calls, repo.lastAppID)
	}
	if repo.lastWhy != "Hồ sơ đã bị từ chối" {
		t.Fatalf("unexpected cancel reason: %q", repo.lastWhy)
	}
	wantRoom := fmt.Sprintf("interview-%s-%s", appID.String(), ivOnline.ID.String())
	if len(closer.rooms) != 1 || closer.rooms[0] != wantRoom {
		t.Fatalf("expected CloseRoom only for ONLINE interview %q, got %v", wantRoom, closer.rooms)
	}

	// Non-closing statuses and non-STATUS_CHANGED actions must be ignored
	ignorePayloads := []string{
		fmt.Sprintf(`{"action":"STATUS_CHANGED","application_id":"%s","to_status":"INTERVIEW"}`, appID.String()),
		fmt.Sprintf(`{"action":"OFFER_SENT","application_id":"%s","to_status":"OFFER"}`, appID.String()),
		`not-valid-json`,
		`{"action":"STATUS_CHANGED","application_id":"bad-uuid","to_status":"REJECTED"}`,
	}
	for _, raw := range ignorePayloads {
		if err := consumer.HandleMessage(context.Background(), []byte(raw)); err != nil {
			t.Fatalf("expected ignored payload %q to return nil, got %v", raw, err)
		}
	}
	if repo.calls != 1 {
		t.Fatalf("expected ignored payloads not to hit repo, got calls=%d", repo.calls)
	}

	// WITHDRAWN should also reconcile
	withdrawnPayload := fmt.Sprintf(`{"action":"STATUS_CHANGED","application_id":"%s","to_status":"WITHDRAWN"}`, appID.String())
	if err := consumer.HandleMessage(context.Background(), []byte(withdrawnPayload)); err != nil {
		t.Fatalf("expected WITHDRAWN to succeed, got %v", err)
	}
	if repo.calls != 2 || repo.lastWhy != "Ứng viên đã rút hồ sơ" {
		t.Fatalf("expected WITHDRAWN reconciliation, got calls=%d why=%q", repo.calls, repo.lastWhy)
	}

	// Repo error must be returned so Kafka message is NOT committed
	repo.err = errors.New("db unavailable")
	if err := consumer.HandleMessage(context.Background(), []byte(withdrawnPayload)); err == nil {
		t.Fatal("expected repo error to propagate")
	}
}
