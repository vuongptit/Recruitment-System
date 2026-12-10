package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
)

var ErrAmbiguousCompanyMembership = errors.New("ambiguous company membership projection")

// CompanyIdentitySnapshot is the versioned, complete company access snapshot
// carried by company.chat-identity.v1. An empty members list is meaningful only
// after the snapshot has been accepted (bootstrap is tracked separately).
type CompanyIdentitySnapshot struct {
	EventID     string `json:"eventId"`
	AggregateID string `json:"aggregateId"`
	Version     int64  `json:"version"`
	Type        string `json:"type"`
	Payload     struct {
		CompanyID string `json:"companyId"`
		Version   int64  `json:"version"`
		Company   struct {
			Name      string `json:"name"`
			AvatarURL string `json:"avatarUrl"`
		} `json:"company"`
		Members []struct {
			UserID string `json:"userId"`
			Role   string `json:"role"`
			Name   string `json:"name"`
		} `json:"members"`
		RemovedUserIDs []string `json:"removed_user_ids"`
	} `json:"payload"`
}

func (r *ConversationRepository) ApplyCompanySnapshot(ctx context.Context, e CompanyIdentitySnapshot) error {
	if e.EventID == "" || e.Type != "company.chat-identity.snapshot" {
		return errors.New("invalid company identity event envelope")
	}
	if e.AggregateID != "" && e.Payload.CompanyID != "" && e.AggregateID != e.Payload.CompanyID {
		return errors.New("company identity aggregate mismatch")
	}
	if e.Version > 0 && e.Payload.Version > 0 && e.Version != e.Payload.Version {
		return errors.New("company identity version mismatch")
	}
	cid := e.Payload.CompanyID
	if cid == "" {
		cid = e.AggregateID
	}
	companyID, err := uuid.Parse(cid)
	if err != nil {
		return fmt.Errorf("invalid company snapshot id: %w", err)
	}
	version := e.Payload.Version
	if version == 0 {
		version = e.Version
	}
	if version < 1 {
		return errors.New("company snapshot version must be positive")
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, companyID.String()); err != nil {
		return err
	}
	var current int64
	err = tx.QueryRowContext(ctx, `SELECT version FROM company_identity_projection WHERE company_id=$1 FOR UPDATE`, companyID).Scan(&current)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && version <= current {
		return tx.Commit()
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO company_identity_projection(company_id,version,name,avatar_url,bootstrapped,updated_at)
		VALUES($1,$2,$3,$4,TRUE,CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET version=EXCLUDED.version,name=EXCLUDED.name,avatar_url=EXCLUDED.avatar_url,bootstrapped=TRUE,updated_at=CURRENT_TIMESTAMP`, companyID, version, e.Payload.Company.Name, e.Payload.Company.AvatarURL)
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM company_member_projection WHERE company_id=$1`, companyID); err != nil {
		return err
	}
	for _, member := range e.Payload.Members {
		id, parseErr := uuid.Parse(member.UserID)
		if parseErr != nil {
			return fmt.Errorf("invalid company member id: %w", parseErr)
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO company_member_projection(company_id,user_id,role,display_name) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,user_id) DO UPDATE SET role=EXCLUDED.role,display_name=EXCLUDED.display_name`, companyID, id, member.Role, member.Name); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *ConversationRepository) CompanyAccessReady(ctx context.Context) (bool, error) {
	var ready bool
	err := r.db.QueryRowContext(ctx, `SELECT complete FROM company_identity_projection_bootstrap WHERE id=TRUE`).Scan(&ready)
	return ready, err
}

func (r *ConversationRepository) CompleteCompanyBootstrap(ctx context.Context, watermark string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE company_identity_projection_bootstrap SET complete=TRUE,source_watermark=$1,updated_at=CURRENT_TIMESTAMP WHERE id=TRUE`, watermark)
	return err
}

func (r *ConversationRepository) MarkCompanyBootstrapUnavailable(ctx context.Context) error {
	_, err := r.db.ExecContext(ctx, `UPDATE company_identity_projection_bootstrap SET complete=FALSE,updated_at=CURRENT_TIMESTAMP WHERE id=TRUE`)
	return err
}

func (r *ConversationRepository) CompanyForUser(ctx context.Context, userID uuid.UUID) (uuid.UUID, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT company_id FROM company_member_projection WHERE user_id=$1`, userID)
	if err != nil {
		return uuid.Nil, err
	}
	defer rows.Close()
	var companyID uuid.UUID
	if rows.Next() {
		if err := rows.Scan(&companyID); err != nil {
			return uuid.Nil, err
		}
	}
	if rows.Next() {
		return uuid.Nil, ErrAmbiguousCompanyMembership
	}
	return companyID, rows.Err()
}

func (r *ConversationRepository) IsCandidate(ctx context.Context, userID uuid.UUID) (bool, error) {
	var exists bool
	err := r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=$1 AND role='CANDIDATE')`, userID).Scan(&exists)
	return exists, err
}

func (r *ConversationRepository) CompanyMembers(ctx context.Context, companyID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT user_id FROM company_member_projection WHERE company_id=$1 ORDER BY user_id`, companyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []uuid.UUID{}
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (r *ConversationRepository) CompanyMember(ctx context.Context, companyID, userID uuid.UUID) (bool, error) {
	var exists bool
	err := r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM company_member_projection WHERE company_id=$1 AND user_id=$2)`, companyID, userID).Scan(&exists)
	return exists, err
}

func (r *ConversationRepository) CompanyMemberName(ctx context.Context, userID uuid.UUID) string {
	var name string
	_ = r.db.QueryRowContext(ctx, `SELECT display_name FROM company_member_projection WHERE user_id=$1 ORDER BY company_id LIMIT 1`, userID).Scan(&name)
	return name
}

func (r *ConversationRepository) CompanyIdentity(ctx context.Context, companyID uuid.UUID) (name, avatar string, err error) {
	err = r.db.QueryRowContext(ctx, `SELECT name,avatar_url FROM company_identity_projection WHERE company_id=$1`, companyID).Scan(&name, &avatar)
	return
}

// DecodeCompanySnapshot keeps the Kafka consumer's wire contract explicit.
func DecodeCompanySnapshot(data []byte) (CompanyIdentitySnapshot, error) {
	var e CompanyIdentitySnapshot
	err := json.Unmarshal(data, &e)
	return e, err
}

func (r *ConversationRepository) MarkBootstrapEvent(ctx context.Context, watermark string) error {
	return r.CompleteCompanyBootstrap(ctx, watermark)
}
