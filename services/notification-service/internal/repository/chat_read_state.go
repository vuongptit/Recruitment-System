package repository

import (
	"context"
	"database/sql"
	"github.com/google/uuid"
)

// State versions make delayed/retried Kafka frames harmless. This projection is
// only for notification consistency; Chat owns the authoritative unread count.
func applyChatState(ctx context.Context, tx *sql.Tx, userID uuid.UUID, convID string, version int64, read bool, lastID *uuid.UUID) (bool, error) {
	if version <= 0 {
		return true, nil
	} // Compatibility with events from older Chat deployments.
	result, err := tx.ExecContext(ctx, `INSERT INTO chat_read_states(user_id,conversation_id,state_version,read_last,last_message_id)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,conversation_id) DO UPDATE
      SET state_version=EXCLUDED.state_version,read_last=EXCLUDED.read_last,
          last_message_id=CASE WHEN EXCLUDED.read_last THEN EXCLUDED.last_message_id ELSE chat_read_states.last_message_id END
      WHERE chat_read_states.state_version<EXCLUDED.state_version`, userID, convID, version, read, lastID)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n > 0, err
}

func (r *NotificationRepository) ApplyChatRead(ctx context.Context, userID uuid.UUID, convID string, version int64, lastID *uuid.UUID) (bool, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	fresh, err := applyChatState(ctx, tx, userID, convID, version, true, lastID)
	if err != nil {
		return false, err
	}
	if fresh {
		_, err = tx.ExecContext(ctx, `UPDATE notifications SET is_read=TRUE,read_at=CURRENT_TIMESTAMP
      WHERE user_id=$1 AND type='new_message' AND metadata->>'conversation_id'=$2 AND NOT is_read
      AND COALESCE(NULLIF(metadata->>'state_version','')::bigint,0)<=$3`, userID, convID, version)
		if err != nil {
			return false, err
		}
	}
	return fresh, tx.Commit()
}
