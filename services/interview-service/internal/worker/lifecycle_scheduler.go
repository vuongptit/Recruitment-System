package worker

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"interview-service/internal/config"
	"interview-service/internal/model"
	"interview-service/internal/repository"
)

type RoomCloser interface {
	CloseRoom(ctx context.Context, roomName string) error
}

type LifecycleScheduler struct {
	repo       *repository.InterviewRepository
	cfg        *config.Config
	roomCloser RoomCloser
}

func NewLifecycleScheduler(repo *repository.InterviewRepository, cfg *config.Config) *LifecycleScheduler {
	return &LifecycleScheduler{
		repo: repo,
		cfg:  cfg,
	}
}

func (s *LifecycleScheduler) WithRoomCloser(closer RoomCloser) *LifecycleScheduler {
	s.roomCloser = closer
	return s
}

func (s *LifecycleScheduler) Start(ctx context.Context) {
	noShowInterval := s.cfg.NoShowCheckInterval
	if noShowInterval <= 0 {
		noShowInterval = 15 * time.Minute
	}
	reminderInterval := s.cfg.ReminderCheckInterval
	if reminderInterval <= 0 {
		reminderInterval = 15 * time.Minute
	}

	noShowTicker := time.NewTicker(noShowInterval)
	reminderTicker := time.NewTicker(reminderInterval)
	defer noShowTicker.Stop()
	defer reminderTicker.Stop()

	s.RunOnce(ctx, time.Now().UTC())

	for {
		select {
		case <-ctx.Done():
			return
		case <-noShowTicker.C:
			now := time.Now().UTC()
			s.runNoShowSweep(ctx, now)
			s.runOverdueInProgressSweep(ctx, now)
		case <-reminderTicker.C:
			s.runReminderSweep(ctx, time.Now().UTC())
		}
	}
}

func (s *LifecycleScheduler) RunOnce(ctx context.Context, now time.Time) {
	s.runNoShowSweep(ctx, now)
	s.runOverdueInProgressSweep(ctx, now)
	s.runReminderSweep(ctx, now)
}

func (s *LifecycleScheduler) runNoShowSweep(ctx context.Context, now time.Time) {
	count, err := s.repo.MarkNoShowsBatch(ctx, s.cfg.KafkaInterviewTopic, now, 100)
	if err != nil {
		slog.Warn("lifecycle scheduler failed to mark no-show interviews", "error", err)
		return
	}
	if count > 0 {
		slog.Info("marked overdue interviews as NO_SHOW", "count", count)
	}
}

func (s *LifecycleScheduler) runOverdueInProgressSweep(ctx context.Context, now time.Time) {
	completed, err := s.repo.CompleteOverdueInProgressBatch(ctx, now, 100)
	if err != nil {
		slog.Warn("lifecycle scheduler failed to complete overdue in-progress interviews", "error", err)
		return
	}
	if len(completed) == 0 {
		return
	}
	slog.Info("auto-completed overdue IN_PROGRESS interviews", "count", len(completed))
	closeInterviewRooms(ctx, s.roomCloser, completed)
}

func (s *LifecycleScheduler) runReminderSweep(ctx context.Context, now time.Time) {
	count, err := s.repo.SendRemindersBatch(ctx, s.cfg.KafkaInterviewTopic, now, 100)
	if err != nil {
		slog.Warn("lifecycle scheduler failed to queue 24h unconfirmed reminders", "error", err)
		return
	}
	if count > 0 {
		slog.Info("queued 24h unconfirmed interview reminders", "count", count)
	}
}

func closeInterviewRooms(ctx context.Context, closer RoomCloser, interviews []*model.Interview) {
	if closer == nil || len(interviews) == 0 {
		return
	}
	for _, iv := range interviews {
		if iv == nil || iv.Mode != model.ModeOnline {
			continue
		}
		roomName := fmt.Sprintf("interview-%s-%s", iv.ApplicationID.String(), iv.ID.String())
		closeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		err := closer.CloseRoom(closeCtx, roomName)
		cancel()
		if err != nil {
			slog.Warn("best-effort livekit room closure failed",
				slog.String("interview_id", iv.ID.String()),
				slog.String("room_name", roomName),
				slog.String("error", err.Error()),
			)
		}
	}
}
