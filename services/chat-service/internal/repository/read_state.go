package repository

import (
	"chat-service/internal/model"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"time"
)

var ErrNotMember = errors.New("user is not a member of this conversation")

// All writers lock the conversation before touching messages or member state.
// A read snapshot can therefore never overtake a concurrently inserted message.
func lockConversation(ctx context.Context, tx *sql.Tx, convID, userID uuid.UUID) (int64, error) {
	var version int64
	err := tx.QueryRowContext(ctx, `SELECT state_version FROM conversations WHERE id=$1 FOR UPDATE`, convID).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrConversationNotFound
	}
	if err != nil {
		return 0, err
	}
	var member bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND member_key=$2)`, convID, userID).Scan(&member)
	if err != nil {
		return 0, err
	}
	if !member {
		return 0, ErrNotMember
	}
	return version, nil
}

func enqueueEvent(ctx context.Context, tx *sql.Tx, convID uuid.UUID, kind string, data map[string]any) error {
	id := uuid.New()
	payload, err := json.Marshal(model.KafkaEvent{EventID: id.String(), EventType: kind, AggregateKey: convID.String(), AggregateID: convID.String(), CreatedAt: time.Now().UTC(), Data: data})
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO chat_outbox(conversation_id,event_id,event_type,payload) VALUES($1,$2,$3,$4)`, convID, id, kind, payload)
	return err
}

func memberIDs(ctx context.Context, tx *sql.Tx, convID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := tx.QueryContext(ctx, `SELECT user_id FROM conversation_members WHERE conversation_id=$1 AND user_id IS NOT NULL ORDER BY user_id`, convID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []uuid.UUID{}
	for rows.Next() {
		var id uuid.UUID
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (r *ConversationRepository) CountUnread(ctx context.Context, userID uuid.UUID) (int, error) {
	return r.CountUnreadFor(ctx, userID, uuid.Nil)
}

func (r *ConversationRepository) CountUnreadFor(ctx context.Context, userID, companyID uuid.UUID) (int, error) {
	var count int
	err := r.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM conversation_members cm WHERE (cm.user_id=$1 OR cm.company_id=$2) AND cm.read_last=FALSE AND NOT EXISTS(SELECT 1 FROM conversation_aliases a WHERE a.legacy_id=cm.conversation_id)`, userID, companyID).Scan(&count)
	return count, err
}

func (r *ConversationRepository) ReadStates(ctx context.Context, convID, userID uuid.UUID) ([]model.ReadState, int64, error) {
	// One statement keeps the snapshot and its version consistent.
	rows, err := r.db.QueryContext(ctx, `SELECT cm.member_key,cm.company_id,cm.read_last,cm.last_message_id,cm.state_version,cm.read_at,c.state_version
        FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id
		WHERE cm.conversation_id=$1 AND EXISTS(SELECT 1 FROM conversation_members me WHERE me.conversation_id=$1 AND me.member_key=$2)`, convID, userID)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	states := []model.ReadState{}
	var version int64
	for rows.Next() {
		s := model.ReadState{ConversationID: convID}
		if err = rows.Scan(&s.UserID, &s.CompanyID, &s.ReadLast, &s.LastMessageID, &s.StateVersion, &s.ReadAt, &version); err != nil {
			return nil, 0, err
		}
		states = append(states, s)
	}
	return states, version, rows.Err()
}

func (r *ConversationRepository) MarkRead(ctx context.Context, convID, userID uuid.UUID) (*model.ReadState, error) {
	return r.MarkReadAs(ctx, convID, userID, nil, nil)
}

func (r *ConversationRepository) MarkReadAs(ctx context.Context, convID, memberID uuid.UUID, recipients, readSideIDs []uuid.UUID) (*model.ReadState, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	version, err := lockConversation(ctx, tx, convID, memberID)
	if err != nil {
		return nil, err
	}
	state := &model.ReadState{ConversationID: convID, UserID: memberID}
	err = tx.QueryRowContext(ctx, `SELECT company_id,read_last,last_message_id,state_version,read_at FROM conversation_members WHERE conversation_id=$1 AND member_key=$2`, convID, memberID).Scan(&state.CompanyID, &state.ReadLast, &state.LastMessageID, &state.StateVersion, &state.ReadAt)
	if err != nil {
		return nil, err
	}
	var latest *uuid.UUID
	err = tx.QueryRowContext(ctx, `SELECT id FROM messages WHERE conversation_id=$1 OR conversation_id IN (SELECT legacy_id FROM conversation_aliases WHERE canonical_id=$1) ORDER BY created_at DESC,id DESC LIMIT 1`, convID).Scan(&latest)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	same := (latest == nil && state.LastMessageID == nil) || (latest != nil && state.LastMessageID != nil && *latest == *state.LastMessageID)
	if state.ReadLast && same {
		return state, tx.Commit()
	}
	version++
	now := time.Now().UTC()
	state.ReadLast = true
	state.LastMessageID = latest
	state.StateVersion = version
	state.ReadAt = &now
	_, err = tx.ExecContext(ctx, `UPDATE conversations SET state_version=$2 WHERE id=$1`, convID, version)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `UPDATE conversation_members SET read_last=TRUE,last_message_id=$3,state_version=$4,read_at=$5 WHERE conversation_id=$1 AND member_key=$2`, convID, memberID, latest, version, now)
	if err != nil {
		return nil, err
	}
	ids, err := memberIDs(ctx, tx, convID)
	if err != nil {
		return nil, err
	}
	if recipients != nil {
		ids = recipients
	}
	payload := map[string]any{"conversation_id": convID, "last_message_id": latest, "read_last": true, "read_at": now, "state_version": version, "member_ids": ids}
	if state.CompanyID != nil {
		payload["company_id"] = state.CompanyID
	} else {
		payload["user_id"] = memberID
	}
	if readSideIDs != nil {
		payload["read_side_user_ids"] = readSideIDs
	}
	aliasRows, err := tx.QueryContext(ctx, `SELECT legacy_id FROM conversation_aliases WHERE canonical_id=$1`, convID)
	if err != nil {
		return nil, err
	}
	aliases := []uuid.UUID{}
	for aliasRows.Next() {
		var alias uuid.UUID
		if err = aliasRows.Scan(&alias); err != nil {
			aliasRows.Close()
			return nil, err
		}
		aliases = append(aliases, alias)
	}
	err = aliasRows.Err()
	aliasRows.Close()
	if err != nil {
		return nil, err
	}
	if len(aliases) > 0 {
		payload["legacy_ids"] = aliases
		state.LegacyIDs = aliases
	}
	err = enqueueEvent(ctx, tx, convID, "conversation.read", payload)
	if err != nil {
		return nil, err
	}
	return state, tx.Commit()
}
