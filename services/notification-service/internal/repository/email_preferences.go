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

// Address comes exclusively from the authenticated JWT, never from the request body.
func (r *EmailPreferenceRepository) Get(ctx context.Context, userID uuid.UUID, email string) (EmailPreferences, error) {
	p := EmailPreferences{UserID: userID}
	err := r.db.QueryRowContext(ctx, `INSERT INTO notification_email_preferences(user_id,email)
        VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET email=EXCLUDED.email
        RETURNING email_enabled`, userID, email).Scan(&p.EmailEnabled)
	return p, err
}
func (r *EmailPreferenceRepository) Set(ctx context.Context, userID uuid.UUID, email string, enabled int) (EmailPreferences, error) {
	p := EmailPreferences{UserID: userID, EmailEnabled: enabled}
	if enabled != 0 && enabled != 1 {
		return p, errors.New("invalid email preference")
	}
	_, err := r.db.ExecContext(ctx, `INSERT INTO notification_email_preferences(user_id,email,email_enabled)
        VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET email=EXCLUDED.email,
        email_enabled=EXCLUDED.email_enabled,updated_at=CURRENT_TIMESTAMP`, userID, email, enabled)
	return p, err
}
func (r *EmailPreferenceRepository) Recipient(ctx context.Context, userID uuid.UUID) (string, bool, error) {
	var email string
	var enabled int
	err := r.db.QueryRowContext(ctx, `SELECT email,email_enabled FROM notification_email_preferences WHERE user_id=$1`, userID).Scan(&email, &enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return email, enabled == 1, err
}
