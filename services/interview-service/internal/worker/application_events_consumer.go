package worker

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/segmentio/kafka-go"

	"interview-service/internal/config"
	"interview-service/internal/model"
)

type ApplicationClosedRepo interface {
	CloseActiveForClosedApplication(
		ctx context.Context,
		applicationID uuid.UUID,
		cancelReason string,
		now time.Time,
	) (cancelled []*model.Interview, completed []*model.Interview, err error)
}

type applicationStatusEvent struct {
	Action        string `json:"action"`
	ApplicationID string `json:"application_id"`
	ToStatus      string `json:"to_status"`
}

// ApplicationEventsConsumer consumes application-events from Kafka and reconciles
// active interviews whenever an application moves to REJECTED or WITHDRAWN.
type ApplicationEventsConsumer struct {
	repo       ApplicationClosedRepo
	roomCloser RoomCloser
	cfg        *config.Config
	reader     *kafka.Reader
	nowFn      func() time.Time
}

func NewApplicationEventsConsumer(
	repo ApplicationClosedRepo,
	roomCloser RoomCloser,
	cfg *config.Config,
) *ApplicationEventsConsumer {
	var reader *kafka.Reader
	if cfg != nil && cfg.ApplicationConsumerEnabled && len(cfg.KafkaBrokers) > 0 && strings.TrimSpace(cfg.KafkaApplicationTopic) != "" {
		reader = kafka.NewReader(kafka.ReaderConfig{
			Brokers:        cfg.KafkaBrokers,
			GroupID:        cfg.KafkaApplicationConsumerGroup,
			Topic:          cfg.KafkaApplicationTopic,
			MinBytes:       1,
			MaxBytes:       1 << 20, // 1 MiB
			MaxWait:        2 * time.Second,
			CommitInterval: 0, // commit explicitly after successful reconciliation
		})
	}
	return &ApplicationEventsConsumer{
		repo:       repo,
		roomCloser: roomCloser,
		cfg:        cfg,
		reader:     reader,
		nowFn:      func() time.Time { return time.Now().UTC() },
	}
}

func (c *ApplicationEventsConsumer) Close() error {
	if c.reader != nil {
		return c.reader.Close()
	}
	return nil
}

func (c *ApplicationEventsConsumer) Start(ctx context.Context) {
	if c.reader == nil {
		slog.Info("application-events consumer disabled or kafka brokers not configured")
		return
	}
	slog.Info("application-events consumer started",
		slog.String("topic", c.cfg.KafkaApplicationTopic),
		slog.String("group", c.cfg.KafkaApplicationConsumerGroup),
	)

	for {
		msg, err := c.reader.FetchMessage(ctx)
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, context.Canceled) {
				return
			}
			slog.Warn("application-events fetch error", slog.String("error", err.Error()))
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}

		if err := c.HandleMessage(ctx, msg.Value); err != nil {
			slog.Warn("application-events reconciliation failed; will retry",
				slog.Int64("offset", msg.Offset),
				slog.String("error", err.Error()),
			)
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}

		if err := c.reader.CommitMessages(ctx, msg); err != nil && ctx.Err() == nil {
			slog.Warn("application-events commit failed",
				slog.Int64("offset", msg.Offset),
				slog.String("error", err.Error()),
			)
		}
	}
}

func (c *ApplicationEventsConsumer) HandleMessage(ctx context.Context, payload []byte) error {
	if len(payload) == 0 {
		return nil
	}
	var evt applicationStatusEvent
	if err := json.Unmarshal(payload, &evt); err != nil {
		slog.Warn("ignoring malformed application-events payload", slog.String("error", err.Error()))
		return nil
	}
	if !strings.EqualFold(strings.TrimSpace(evt.Action), "STATUS_CHANGED") {
		return nil
	}

	toStatus := strings.ToUpper(strings.TrimSpace(evt.ToStatus))
	var cancelReason string
	switch toStatus {
	case "REJECTED":
		cancelReason = "Hồ sơ đã bị từ chối"
	case "WITHDRAWN":
		cancelReason = "Ứng viên đã rút hồ sơ"
	default:
		return nil
	}

	appID, err := uuid.Parse(strings.TrimSpace(evt.ApplicationID))
	if err != nil {
		slog.Warn("ignoring application-events message with invalid application_id",
			slog.String("application_id", evt.ApplicationID),
		)
		return nil
	}

	now := time.Now().UTC()
	if c.nowFn != nil {
		now = c.nowFn()
	}

	cancelled, completed, err := c.repo.CloseActiveForClosedApplication(ctx, appID, cancelReason, now)
	if err != nil {
		return err
	}

	if len(cancelled) > 0 || len(completed) > 0 {
		slog.Info("reconciled active interviews for closed application",
			slog.String("application_id", appID.String()),
			slog.String("to_status", toStatus),
			slog.Int("cancelled", len(cancelled)),
			slog.Int("completed", len(completed)),
		)
	}
	closeInterviewRooms(ctx, c.roomCloser, completed)
	return nil
}
