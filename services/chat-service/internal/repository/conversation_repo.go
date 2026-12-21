package repository

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"chat-service/internal/model"

	"github.com/google/uuid"
)

var ErrConversationNotFound = errors.New("conversation not found")

type ConversationRepository struct {
	db *sql.DB
}

func NewConversationRepository(db *sql.DB) *ConversationRepository {
	return &ConversationRepository{db: db}
}

func (r *ConversationRepository) Create(ctx context.Context, title string, isGroup bool, memberIDs []uuid.UUID) (*model.Conversation, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	conv := &model.Conversation{
		ID:        uuid.New(),
		Title:     title,
		IsGroup:   isGroup,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	insertConv := `
		INSERT INTO conversations (id, title, is_group, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5)
	`
	_, err = tx.ExecContext(ctx, insertConv, conv.ID, conv.Title, conv.IsGroup, conv.CreatedAt, conv.UpdatedAt)
	if err != nil {
		return nil, err
	}

	insertMember := `
		INSERT INTO conversation_members (conversation_id, user_id, role, joined_at)
		VALUES ($1, $2, $3, $4)
	`
	for _, mID := range memberIDs {
		_, err = tx.ExecContext(ctx, insertMember, conv.ID, mID, "member", time.Now())
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	conv.Members = memberIDs
	return conv, nil
}

// The unique company/candidate key serializes employees opening the same chat.
func (r *ConversationRepository) CreateCompanyDirect(ctx context.Context, companyID, candidateID uuid.UUID) (*model.Conversation, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	id := uuid.New()
	err = tx.QueryRowContext(ctx, `INSERT INTO conversations(id,title,is_group,company_id,candidate_id)
		VALUES($1,'',FALSE,$2,$3)
		ON CONFLICT (company_id,candidate_id) WHERE company_id IS NOT NULL DO NOTHING RETURNING id`, id, companyID, candidateID).Scan(&id)
	created := err == nil
	if errors.Is(err, sql.ErrNoRows) {
		err = tx.QueryRowContext(ctx, `SELECT id FROM conversations WHERE company_id=$1 AND candidate_id=$2`, companyID, candidateID).Scan(&id)
	}
	if err != nil {
		return nil, err
	}
	if created {
		if _, err = tx.ExecContext(ctx, `INSERT INTO conversation_members(conversation_id,company_id) VALUES($1,$2)`, id, companyID); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2)`, id, candidateID); err != nil {
			return nil, err
		}
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return r.FindByID(ctx, id, candidateID)
}

func (r *ConversationRepository) FindDirectConversation(ctx context.Context, u1, u2 uuid.UUID) (*model.Conversation, error) {
	query := `
		SELECT c.id, c.title, c.is_group, c.created_at, c.updated_at
		FROM conversations c
		JOIN conversation_members cm1 ON c.id = cm1.conversation_id
		JOIN conversation_members cm2 ON c.id = cm2.conversation_id
		WHERE c.is_group = false AND c.company_id IS NULL
		  AND cm1.user_id = $1 
		  AND cm2.user_id = $2
	`
	var c model.Conversation
	err := r.db.QueryRowContext(ctx, query, u1, u2).Scan(&c.ID, &c.Title, &c.IsGroup, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	members, err := r.GetMemberIDs(ctx, c.ID)
	if err != nil {
		return nil, err
	}
	c.Members = members

	return &c, nil
}

func (r *ConversationRepository) FindByID(ctx context.Context, convID uuid.UUID, currentUserID uuid.UUID) (*model.Conversation, error) {
	// Conversation titles belong to Chat. Profile enrichment must use an API or
	// projection, never a join against another service's private database.
	query := `
        SELECT c.id, c.is_group, c.created_at, c.updated_at, c.company_id, c.candidate_id,
               COALESCE(NULLIF(c.title, ''), 'Đối tác')
        FROM conversations c
        JOIN conversation_members cm ON c.id = cm.conversation_id
		WHERE c.id = $1 AND cm.member_key = $2
    `
	var c model.Conversation
	err := r.db.QueryRowContext(ctx, query, convID, currentUserID).Scan(&c.ID, &c.IsGroup, &c.CreatedAt, &c.UpdatedAt, &c.CompanyID, &c.CandidateID, &c.Title)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}

	members, err := r.GetMemberIDs(ctx, convID)
	if err != nil {
		return nil, err
	}
	c.Members = members

	return &c, nil
}

func (r *ConversationRepository) ListByUserID(ctx context.Context, userID uuid.UUID, companyID ...uuid.UUID) ([]*model.Conversation, error) {
	memberID := userID
	if len(companyID) > 0 && companyID[0] != uuid.Nil {
		memberID = companyID[0]
	}
	query := `
        SELECT c.id, c.is_group, c.created_at, c.updated_at, c.company_id, c.candidate_id,
               COALESCE(NULLIF(c.title, ''), 'Đối tác')
        FROM conversations c
        JOIN conversation_members cm ON c.id = cm.conversation_id
		WHERE (cm.user_id = $1 OR cm.company_id = $2)
          AND NOT EXISTS (SELECT 1 FROM conversation_aliases a WHERE a.legacy_id=c.id)
        ORDER BY c.updated_at DESC
    `
	rows, err := r.db.QueryContext(ctx, query, userID, memberID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	convs := make([]*model.Conversation, 0)
	for rows.Next() {
		var c model.Conversation
		if err := rows.Scan(&c.ID, &c.IsGroup, &c.CreatedAt, &c.UpdatedAt, &c.CompanyID, &c.CandidateID, &c.Title); err != nil {
			return nil, err
		}
		convs = append(convs, &c)
	}

	for _, c := range convs {
		members, err := r.GetMemberIDs(ctx, c.ID)
		if err != nil {
			return nil, err
		}
		c.Members = members
	}

	return convs, rows.Err()
}

func (r *ConversationRepository) GetMemberIDs(ctx context.Context, convID uuid.UUID) ([]uuid.UUID, error) {
	query := `
		SELECT user_id
		FROM conversation_members
		WHERE conversation_id = $1 AND user_id IS NOT NULL
	`
	rows, err := r.db.QueryContext(ctx, query, convID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []uuid.UUID
	for rows.Next() {
		var uid uuid.UUID
		if err := rows.Scan(&uid); err != nil {
			return nil, err
		}
		ids = append(ids, uid)
	}
	return ids, rows.Err()
}

func (r *ConversationRepository) IsMember(ctx context.Context, convID, userID uuid.UUID) (bool, error) {
	query := `
		SELECT 1
		FROM conversation_members
		WHERE conversation_id = $1 AND member_key = $2
	`
	var dummy int
	err := r.db.QueryRowContext(ctx, query, convID, userID).Scan(&dummy)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (r *ConversationRepository) CompanyParticipant(ctx context.Context, convID uuid.UUID) (uuid.UUID, uuid.UUID, error) {
	var companyID, candidateID *uuid.UUID
	err := r.db.QueryRowContext(ctx, `SELECT company_id,candidate_id FROM conversations WHERE id=$1`, convID).Scan(&companyID, &candidateID)
	if errors.Is(err, sql.ErrNoRows) {
		return uuid.Nil, uuid.Nil, ErrConversationNotFound
	}
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	if companyID == nil {
		return uuid.Nil, uuid.Nil, nil
	}
	return *companyID, *candidateID, nil
}

// Legacy calls stay private to the original pair, even when the company has other staff.
func (r *ConversationRepository) LegacyCallParticipants(ctx context.Context, convID uuid.UUID) (uuid.UUID, uuid.UUID, error) {
	var companyID, candidateID uuid.UUID
	err := r.db.QueryRowContext(ctx, `
		WITH members AS (
			SELECT m.user_id, p.company_id
			FROM conversations c
			JOIN conversation_members m ON m.conversation_id = c.id
			LEFT JOIN company_member_projection p ON p.user_id = m.user_id
			WHERE c.id = $1 AND NOT c.is_group AND c.company_id IS NULL
			  AND m.user_id IS NOT NULL
			  AND EXISTS (SELECT 1 FROM company_identity_projection_bootstrap WHERE complete)
		)
		SELECT staff.company_id, candidate.user_id
		FROM members staff CROSS JOIN members candidate
		WHERE staff.company_id IS NOT NULL AND candidate.company_id IS NULL
		  AND (SELECT count(*) FROM members) = 2`, convID).Scan(&companyID, &candidateID)
	if errors.Is(err, sql.ErrNoRows) {
		return uuid.Nil, uuid.Nil, ErrConversationNotFound
	}
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	valid, err := r.IsCandidate(ctx, candidateID)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	if !valid {
		return uuid.Nil, uuid.Nil, ErrConversationNotFound
	}
	return companyID, candidateID, nil
}

func (r *ConversationRepository) CanonicalID(ctx context.Context, convID uuid.UUID) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.db.QueryRowContext(ctx, `SELECT COALESCE((SELECT canonical_id FROM conversation_aliases WHERE legacy_id=$1),$1)`, convID).Scan(&id)
	return id, err
}
