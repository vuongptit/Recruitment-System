package repository

import (
	"context"
	"github.com/google/uuid"
)

func (r *ConversationRepository) LastMessagePreview(ctx context.Context, id uuid.UUID) string {
	var preview string
	_ = r.db.QueryRowContext(ctx, `SELECT CASE WHEN content='' AND attachment IS NOT NULL THEN 'Đã gửi tệp' ELSE content END FROM messages
		WHERE (conversation_id=$1 OR conversation_id IN (SELECT legacy_id FROM conversation_aliases WHERE canonical_id=$1))
		AND content !~* '^\[CALL_(STARTED|ACCEPTED|REJECTED|ENDED)\] [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
		ORDER BY created_at DESC,id DESC LIMIT 1`, id).Scan(&preview)
	return preview
}
