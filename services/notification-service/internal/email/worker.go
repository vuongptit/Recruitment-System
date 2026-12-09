package email

import (
	"context"
	"github.com/google/uuid"
	"log"
	"notification-service/internal/repository"
	"time"
)

type DeliveryStore interface {
	Claim(context.Context) (*repository.EmailDelivery, error)
	Finish(context.Context, *repository.EmailDelivery, string, string) error
}
type PreferenceStore interface {
	Recipient(context.Context, uuid.UUID) (string, bool, error)
}
type MailSender interface {
	Send(context.Context, string, string, string, string) error
}
type Worker struct {
	Deliveries  DeliveryStore
	Preferences PreferenceStore
	Sender      MailSender
}

func (w *Worker) ProcessOne(ctx context.Context) (bool, error) {
	d, err := w.Deliveries.Claim(ctx)
	if err != nil || d == nil {
		return false, err
	}
	address, enabled, err := w.Preferences.Recipient(ctx, d.UserID)
	status, code := "SENT", ""
	if err != nil {
		status, code = "PENDING", "PREFERENCE_LOOKUP_FAILED"
	} else if !enabled {
		status = "SKIPPED"
	} else {
		sendCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		err = w.Sender.Send(sendCtx, address, d.Subject, d.Body, d.Key)
		cancel()
		if err != nil {
			status, code = "PENDING", "SMTP_SEND_FAILED"
		}
	}
	if status == "PENDING" && d.Attempt >= 5 {
		status = "FAILED"
	}
	// Do not log SMTP responses or recipient addresses.
	if code != "" {
		log.Printf("[Notification Email] delivery=%s code=%s attempt=%d", d.ID, code, d.Attempt)
	}
	return true, w.Deliveries.Finish(ctx, d, status, code)
}
func (w *Worker) Run(ctx context.Context) {
	timer := time.NewTicker(time.Second)
	defer timer.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		processed, err := w.ProcessOne(ctx)
		if err != nil {
			log.Print("[Notification Email] delivery storage unavailable")
		}
		if processed && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}
