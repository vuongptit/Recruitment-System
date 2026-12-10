package repository

import (
	"chat-service/internal/model"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"time"
)

type EventPublisher interface {
	PublishEvent(context.Context, model.KafkaEvent) error
}

// ProcessOutbox publishes at least once, using a stable event ID. A transaction
// lock prevents competing replicas publishing the same stream out of order.
func ProcessOutbox(ctx context.Context, database *sql.DB, publisher EventPublisher) (bool, error) {
	tx, err := database.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var locked bool
	if err = tx.QueryRowContext(ctx, `SELECT pg_try_advisory_xact_lock(841029730)`).Scan(&locked); err != nil {
		return false, err
	}
	if !locked {
		return false, nil
	}
	var id int64
	var payload []byte
	var attempts int
	err = tx.QueryRowContext(ctx, `SELECT o.id,o.payload,o.attempts FROM chat_outbox o
      WHERE o.published_at IS NULL AND o.next_attempt_at<=CURRENT_TIMESTAMP
      AND NOT EXISTS(SELECT 1 FROM chat_outbox older WHERE older.conversation_id=o.conversation_id AND older.id<o.id AND older.published_at IS NULL)
      ORDER BY o.id LIMIT 1 FOR UPDATE OF o`).Scan(&id, &payload, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var event model.KafkaEvent
	if err = json.Unmarshal(payload, &event); err != nil {
		return false, err
	}
	publishCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	err = publisher.PublishEvent(publishCtx, event)
	cancel()
	if err != nil {
		delay := time.Duration(1<<min(attempts, 6)) * time.Second
		if _, saveErr := tx.ExecContext(ctx, `UPDATE chat_outbox SET attempts=attempts+1,next_attempt_at=$2 WHERE id=$1`, id, time.Now().Add(delay)); saveErr != nil {
			return false, saveErr
		}
		if saveErr := tx.Commit(); saveErr != nil {
			return false, saveErr
		}
		return false, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE chat_outbox SET published_at=CURRENT_TIMESTAMP WHERE id=$1`, id); err != nil {
		return false, err
	}
	return true, tx.Commit()
}

func RunOutbox(ctx context.Context, database *sql.DB, publisher EventPublisher, wake <-chan struct{}) {
	runOutbox(ctx, database, publisher, wake, 500*time.Millisecond, nil)
}

func runOutbox(ctx context.Context, database *sql.DB, publisher EventPublisher, wake <-chan struct{}, fallbackInterval time.Duration, ready chan<- struct{}) {
	ticker := time.NewTicker(fallbackInterval)
	defer ticker.Stop()
	drain := func() {
		for ctx.Err() == nil {
			done, err := ProcessOutbox(ctx, database, publisher)
			if err != nil {
				log.Printf("[Chat Outbox] Delivery will retry: %v", err)
				return
			}
			if !done {
				return
			}
		}
	}
	drain() // Recover pending events immediately after a restart.
	if ready != nil {
		close(ready)
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-wake:
			drain()
		case <-ticker.C:
			drain()
		}
	}
}
