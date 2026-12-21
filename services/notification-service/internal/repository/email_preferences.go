package repository

import (
	"context"
	"database/sql"
	"errors"
	"github.com/google/uuid"
)

type EmailPreferences struct {
	UserID       uuid.UUID `json:"userId"`
	EmailEnabled int       `json:"emailEnabled"`
}

type EmailPreferenceRepository struct{ db *sql.DB }

func NewEmailPreferenceRepository(db *sql.DB) *EmailPreferenceRepository {
	return &EmailPreferenceRepository{db: db}
}

func (r *EmailPreferenceRepository) Get(ctx context.Context, userID uuid.UUID) (EmailPreferences, error) {
	p := EmailPreferences{UserID: userID}
	err := r.db.QueryRowContext(ctx, `SELECT email_enabled FROM notification_email_preferences WHERE user_id=$1`, userID).Scan(&p.EmailEnabled)
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil
	}
	return p, err
}
func (r *EmailPreferenceRepository) Set(ctx context.Context, userID uuid.UUID, enabled int) (EmailPreferences, error) {
	p := EmailPreferences{UserID: userID, EmailEnabled: enabled}
	if enabled != 0 && enabled != 1 {
		return p, errors.New("invalid email preference")
	}
	_, err := r.db.ExecContext(ctx, `INSERT INTO notification_email_preferences(user_id,email_enabled)
        VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET
        email_enabled=EXCLUDED.email_enabled,updated_at=CURRENT_TIMESTAMP`, userID, enabled)
	return p, err
}
func (r *EmailPreferenceRepository) Recipient(ctx context.Context, userID uuid.UUID) (string, bool, error) {
	var email string
	var enabled int
	err := r.db.QueryRowContext(ctx, `SELECT u.email,p.email_enabled FROM notification_email_preferences p
        JOIN auth.users u ON u.id=p.user_id
        WHERE p.user_id=$1 AND u.is_verified=TRUE AND u.is_locked=FALSE`, userID).Scan(&email, &enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return email, enabled == 1, err
}
