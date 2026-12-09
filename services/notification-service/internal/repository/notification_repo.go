package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"notification-service/internal/model"

	"github.com/google/uuid"
)

type NotificationRepository struct {
	db *sql.DB
}

func NewNotificationRepository(db *sql.DB) *NotificationRepository {
	return &NotificationRepository{db: db}
}

func (r *NotificationRepository) Create(ctx context.Context, n *model.Notification) error {
	query := `
		INSERT INTO notifications (id, user_id, type, title, body, metadata, is_read, created_at, source_topic, source_event_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (source_topic, source_event_id, user_id) WHERE source_topic IS NOT NULL
        DO UPDATE SET source_event_id=EXCLUDED.source_event_id RETURNING id
	`
	if n.ID == uuid.Nil {
		n.ID = uuid.New()
	}
	if n.CreatedAt.IsZero() {
		n.CreatedAt = time.Now()
	}
	if len(n.Metadata) == 0 {
		n.Metadata = json.RawMessage(`{}`)
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	err = tx.QueryRowContext(ctx, query, n.ID, n.UserID, n.Type, n.Title, n.Body, n.Metadata, n.IsRead, n.CreatedAt, n.SourceTopic, n.SourceEventID).Scan(&n.ID)
	if err != nil {
		return err
	}
	if err = enqueueEmail(ctx, tx, n); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *NotificationRepository) UpsertChatMessageNotification(ctx context.Context, n *model.Notification, convID string) (*model.Notification, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// PostgreSQL UPSERT (ON CONFLICT) cannot be easily used here because we don't have a unique constraint on (user_id, conversation_id, is_read=false).
	// Instead, we can do an UPDATE. If rows affected == 0, we do INSERT.

	updateQuery := `
		UPDATE notifications
		SET body = $1, created_at = $2, source_event_id = $3, source_topic=COALESCE(source_topic,$7)
		WHERE user_id = $4 AND type = $5 AND is_read = false AND metadata->>'conversation_id' = $6
		RETURNING id, title, metadata, created_at, source_topic
	`
	var updated model.Notification
	err = tx.QueryRowContext(ctx, updateQuery, n.Body, n.CreatedAt, n.SourceEventID, n.UserID, n.Type, convID, n.SourceTopic).Scan(
		&updated.ID, &updated.Title, &updated.Metadata, &updated.CreatedAt, &updated.SourceTopic,
	)

	if err == nil {
		// Update successful
		n.ID = updated.ID
		n.Title = updated.Title
		n.Metadata = updated.Metadata
		n.CreatedAt = updated.CreatedAt
		n.SourceTopic = updated.SourceTopic
		if err = enqueueEmail(ctx, tx, n); err != nil {
			return nil, err
		}
		return n, tx.Commit()
	}

	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	// Not found, do insert
	if n.ID == uuid.Nil {
		n.ID = uuid.New()
	}
	if n.CreatedAt.IsZero() {
		n.CreatedAt = time.Now()
	}
	if len(n.Metadata) == 0 {
		n.Metadata = json.RawMessage(`{}`)
	}

	insertQuery := `
		INSERT INTO notifications (id, user_id, type, title, body, metadata, is_read, created_at, source_topic, source_event_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		ON CONFLICT (source_topic, source_event_id, user_id) WHERE source_topic IS NOT NULL
		DO UPDATE SET source_event_id=EXCLUDED.source_event_id RETURNING id
	`
	err = tx.QueryRowContext(ctx, insertQuery, n.ID, n.UserID, n.Type, n.Title, n.Body, n.Metadata, n.IsRead, n.CreatedAt, n.SourceTopic, n.SourceEventID).Scan(&n.ID)
	if err != nil {
		return nil, err
	}

	if err = enqueueEmail(ctx, tx, n); err != nil {
		return nil, err
	}
	return n, tx.Commit()
}

func (r *NotificationRepository) ListByUserID(ctx context.Context, userID uuid.UUID, notifType *string, limit int, cursorCreatedAt time.Time, cursorID string) ([]*model.Notification, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	query := `
		SELECT id, user_id, type, title, body, metadata, is_read, created_at, read_at, source_topic, source_event_id
		FROM notifications
		WHERE user_id = $1 AND NOT inbox_muted
	`
	args := []any{userID}
	argIdx := 2

	if notifType != nil {
		query += ` AND type = $` + strconv.Itoa(argIdx)
		args = append(args, *notifType)
		argIdx++
	}

	if !cursorCreatedAt.IsZero() && cursorID != "" {
		query += ` AND (created_at < $` + strconv.Itoa(argIdx) + ` OR (created_at = $` + strconv.Itoa(argIdx) + ` AND id < $` + strconv.Itoa(argIdx+1) + `))`
		args = append(args, cursorCreatedAt, cursorID)
		argIdx += 2
	}

	query += ` ORDER BY created_at DESC, id DESC LIMIT $` + strconv.Itoa(argIdx)
	args = append(args, limit+1)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var notifs []*model.Notification
	for rows.Next() {
		var n model.Notification
		if err := rows.Scan(&n.ID, &n.UserID, &n.Type, &n.Title, &n.Body, &n.Metadata, &n.IsRead, &n.CreatedAt, &n.ReadAt, &n.SourceTopic, &n.SourceEventID); err != nil {
			return nil, err
		}
		notifs = append(notifs, &n)
	}

	return notifs, rows.Err()
}

type UnreadCounts struct {
	Total         int
	Messages      int
	Notifications int
}

func (r *NotificationRepository) CountUnreadDetailed(ctx context.Context, userID uuid.UUID) (UnreadCounts, error) {
	query := `
		SELECT 
			COUNT(*) FILTER (WHERE NOT inbox_muted),
			COUNT(DISTINCT COALESCE(NULLIF(metadata->>'conversation_id', ''), id::text)) FILTER (WHERE LOWER(type) LIKE '%message%'),
			COUNT(*) FILTER (WHERE LOWER(type) NOT LIKE '%message%' AND NOT inbox_muted)
		FROM notifications
		WHERE user_id = $1 AND is_read = FALSE
	`
	var counts UnreadCounts
	err := r.db.QueryRowContext(ctx, query, userID).Scan(&counts.Total, &counts.Messages, &counts.Notifications)
	return counts, err
}

func (r *NotificationRepository) CountUnread(ctx context.Context, userID uuid.UUID) (int, error) {
	query := `
		SELECT COUNT(*)
		FROM notifications
		WHERE user_id = $1 AND is_read = FALSE AND NOT inbox_muted
	`
	var count int
	err := r.db.QueryRowContext(ctx, query, userID).Scan(&count)
	return count, err
}

func (r *NotificationRepository) MarkConversationAsRead(ctx context.Context, conversationID string, userID uuid.UUID) error {
	query := `
		UPDATE notifications
		SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
		WHERE user_id = $1 AND LOWER(type) LIKE '%message%' AND metadata->>'conversation_id' = $2 AND is_read = FALSE
	`
	_, err := r.db.ExecContext(ctx, query, userID, conversationID)
	return err
}

func (r *NotificationRepository) MarkAsRead(ctx context.Context, notifID, userID uuid.UUID) error {
	query := `
		UPDATE notifications
		SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
		WHERE id = $1 AND user_id = $2 AND is_read = FALSE
	`
	res, err := r.db.ExecContext(ctx, query, notifID, userID)
	if err != nil {
		return err
	}
	rowsAffected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if rowsAffected == 0 {
		return errors.New("notification not found or already read")
	}
	return nil
}

func (r *NotificationRepository) MarkAllAsRead(ctx context.Context, userID uuid.UUID) error {
	query := `
		UPDATE notifications
		SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
		WHERE user_id = $1 AND is_read = FALSE AND NOT inbox_muted
	`
	_, err := r.db.ExecContext(ctx, query, userID)
	return err
}
