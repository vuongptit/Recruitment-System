package repository

import (
	"context"
	"database/sql"
	"errors"
	"github.com/google/uuid"
	"notification-service/internal/model"
	"time"
)

// Enqueue in the same transaction as the notification: Kafka retries cannot lose mail.
func enqueueEmail(ctx context.Context, tx *sql.Tx, n *model.Notification) error {
	key := n.ID.String()
	if n.SourceEventID != nil && n.SourceTopic != nil {
		key = *n.SourceTopic + ":" + *n.SourceEventID + ":" + n.UserID.String()
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO notification_logs(notification_id,channel,delivery_key,subject,body)
        SELECT $1,'EMAIL',$2,$3,$4 FROM notification_email_preferences WHERE user_id=$5 AND email_enabled=1
        ON CONFLICT(delivery_key,channel) DO NOTHING`, n.ID, key, n.Title, n.Body, n.UserID)
	return err
}

type EmailDelivery struct {
	ID, UserID         uuid.UUID
	Key, Subject, Body string
	Attempt            int
}
type EmailDeliveryRepository struct{ db *sql.DB }

func NewEmailDeliveryRepository(db *sql.DB) *EmailDeliveryRepository {
	return &EmailDeliveryRepository{db: db}
}
func (r *EmailDeliveryRepository) Claim(ctx context.Context) (*EmailDelivery, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	d := new(EmailDelivery)
	err = tx.QueryRowContext(ctx, `SELECT l.id,n.user_id,l.delivery_key,COALESCE(l.subject,n.title),COALESCE(l.body,n.body),l.attempt
        FROM notification_logs l JOIN notifications n ON n.id=l.notification_id
        WHERE l.channel='EMAIL' AND ((l.status='PENDING' AND l.next_attempt_at<=CURRENT_TIMESTAMP)
        OR (l.status='SENDING' AND l.claimed_at<CURRENT_TIMESTAMP-INTERVAL '5 minutes'))
        ORDER BY l.next_attempt_at,l.id LIMIT 1 FOR UPDATE OF l SKIP LOCKED`).Scan(&d.ID, &d.UserID, &d.Key, &d.Subject, &d.Body, &d.Attempt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	d.Attempt++
	_, err = tx.ExecContext(ctx, `UPDATE notification_logs SET status='SENDING',claimed_at=CURRENT_TIMESTAMP,attempt=$2 WHERE id=$1`, d.ID, d.Attempt)
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return d, nil
}
func (r *EmailDeliveryRepository) Finish(ctx context.Context, d *EmailDelivery, status, code string) error {
	next := time.Now().Add(time.Duration(1<<min(d.Attempt, 6)) * 5 * time.Second)
	_, err := r.db.ExecContext(ctx, `UPDATE notification_logs SET status=$2::text,error_code=NULLIF($3,''),
        sent_at=CASE WHEN $2::text='SENT' THEN CURRENT_TIMESTAMP ELSE sent_at END,next_attempt_at=$4,claimed_at=NULL
        WHERE id=$1 AND status='SENDING' AND attempt=$5`, d.ID, status, code, next, d.Attempt)
	return err
}
