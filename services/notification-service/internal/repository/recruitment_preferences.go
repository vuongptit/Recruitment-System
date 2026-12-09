package repository

import (
	"context"

	"notification-service/internal/model"

	"github.com/google/uuid"
)

func (r *NotificationRepository) RecruitmentPreferences(ctx context.Context, userID uuid.UUID) (model.RecruitmentPreferences, error) {
	var prefs model.RecruitmentPreferences
	err := r.db.QueryRowContext(ctx, `
		SELECT COALESCE(applications_enabled, true), COALESCE(interviews_enabled, true), COALESCE(offers_enabled, true),
			COALESCE(messages_enabled, true), COALESCE(video_calls_enabled, true)
		FROM (SELECT $1::uuid AS user_id) account
		LEFT JOIN notification_settings USING (user_id)
	`, userID).Scan(&prefs.Applications, &prefs.Interviews, &prefs.Offers, &prefs.Messages, &prefs.VideoCalls)
	return prefs, err
}

func (r *NotificationRepository) SaveRecruitmentPreferences(ctx context.Context, userID uuid.UUID, prefs model.RecruitmentPreferences, messages, videoCalls *bool) (model.RecruitmentPreferences, error) {
	err := r.db.QueryRowContext(ctx, `
		INSERT INTO notification_settings (user_id, applications_enabled, interviews_enabled, offers_enabled, messages_enabled, video_calls_enabled)
		VALUES ($1, $2, $3, $4, COALESCE($5::boolean, true), COALESCE($6::boolean, true))
		ON CONFLICT (user_id) DO UPDATE SET
			applications_enabled = EXCLUDED.applications_enabled,
			interviews_enabled = EXCLUDED.interviews_enabled,
			offers_enabled = EXCLUDED.offers_enabled,
			messages_enabled = COALESCE($5::boolean, notification_settings.messages_enabled),
			video_calls_enabled = COALESCE($6::boolean, notification_settings.video_calls_enabled),
			updated_at = CURRENT_TIMESTAMP
		RETURNING messages_enabled, video_calls_enabled
	`, userID, prefs.Applications, prefs.Interviews, prefs.Offers, messages, videoCalls).Scan(&prefs.Messages, &prefs.VideoCalls)
	return prefs, err
}

// CreateIfEnabled enforces preferences at the point of delivery.
func (r *NotificationRepository) CreateIfEnabled(ctx context.Context, n *model.Notification) (bool, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `
		INSERT INTO notifications (id, user_id, type, title, body, metadata, is_read, created_at, source_topic, source_event_id)
		SELECT $1, $2, $3::varchar, $4, $5, $6, false, $7, $8, $9
		WHERE COALESCE((SELECT CASE
			WHEN $3 IN ($10, $11) THEN applications_enabled
			WHEN $3 = $12 THEN interviews_enabled
			WHEN $3 IN ($13, $14, $15) THEN offers_enabled
			WHEN $3 = $16 THEN video_calls_enabled
			ELSE true
		END FROM notification_settings WHERE user_id = $2), true)
		ON CONFLICT (source_topic, source_event_id, user_id) WHERE source_topic IS NOT NULL DO NOTHING
	`, n.ID, n.UserID, n.Type, n.Title, n.Body, n.Metadata, n.CreatedAt, n.SourceTopic, n.SourceEventID,
		model.TypeApplicationReceived, model.TypeApplicationStatusChanged, model.TypeInterviewScheduled,
		model.TypeOfferReceived, model.TypeOfferAccepted, model.TypeOfferDeclined, model.TypeVideoCall)
	if err != nil {
		return false, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	if count > 0 {
		if err = enqueueEmail(ctx, tx, n); err != nil {
			return false, err
		}
	}
	return count > 0, tx.Commit()
}
