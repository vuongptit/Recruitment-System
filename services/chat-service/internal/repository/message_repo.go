package repository

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"chat-service/internal/model"

	"github.com/google/uuid"
)

var ErrClientMessageIDConflict = errors.New("client_message_id already used by another member")

type MessageRepository struct {
	db *sql.DB
}

func NewMessageRepository(db *sql.DB) *MessageRepository {
	return &MessageRepository{db: db}
}

func (r *MessageRepository) Create(ctx context.Context, convID, senderID, clientMsgID uuid.UUID, content string) (*model.Message, bool, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer tx.Rollback()
	version, err := lockConversation(ctx, tx, convID, senderID)
	if err != nil {
		return nil, false, err
	}
	var msg model.Message
	err = tx.QueryRowContext(ctx, `SELECT id,conversation_id,sender_id,client_message_id,content,created_at,state_version FROM messages WHERE conversation_id=$1 AND client_message_id=$2`, convID, clientMsgID).Scan(&msg.ID, &msg.ConversationID, &msg.SenderID, &msg.ClientMessageID, &msg.Content, &msg.CreatedAt, &msg.StateVersion)
	if err == nil {
		if msg.SenderID != senderID {
			return nil, false, ErrClientMessageIDConflict
		}
		return &msg, false, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, false, err
	}
	version++
	msg = model.Message{ID: uuid.New(), ConversationID: convID, SenderID: senderID, ClientMessageID: clientMsgID, Content: content, StateVersion: version}
	err = tx.QueryRowContext(ctx, `INSERT INTO messages(id,conversation_id,sender_id,client_message_id,content,created_at,state_version) VALUES($1,$2,$3,$4,$5,clock_timestamp(),$6) RETURNING created_at`, msg.ID, convID, senderID, clientMsgID, content, version).Scan(&msg.CreatedAt)
	if err != nil {
		return nil, false, err
	}
	_, err = tx.ExecContext(ctx, `UPDATE conversations SET updated_at=$2,state_version=$3 WHERE id=$1`, convID, msg.CreatedAt, version)
	if err != nil {
		return nil, false, err
	}
	_, err = tx.ExecContext(ctx, `UPDATE conversation_members SET read_last=FALSE,state_version=$3 WHERE conversation_id=$1 AND user_id<>$2`, convID, senderID, version)
	if err != nil {
		return nil, false, err
	}
	ids, err := memberIDs(ctx, tx, convID)
	if err != nil {
		return nil, false, err
	}
	err = enqueueEvent(ctx, tx, convID, "message.created", map[string]any{"message_id": msg.ID, "conversation_id": convID, "sender_id": senderID, "client_message_id": clientMsgID, "content": content, "created_at": msg.CreatedAt.Format(time.RFC3339Nano), "state_version": version, "member_ids": ids})
	if err != nil {
		return nil, false, err
	}
	return &msg, true, tx.Commit()
}

func (r *MessageRepository) List(ctx context.Context, convID uuid.UUID, limit int, before time.Time, beforeID ...uuid.UUID) ([]*model.Message, error) {
	query := `
		SELECT id, conversation_id, sender_id, client_message_id, content, created_at, state_version
		FROM messages
		WHERE conversation_id = $1 AND (created_at < $2 OR (created_at=$2 AND id < $4))
		ORDER BY created_at DESC, id DESC
		LIMIT $3
	`
	if before.IsZero() {
		before = time.Now()
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	cursorID := uuid.Nil
	if len(beforeID) > 0 {
		cursorID = beforeID[0]
	}
	rows, err := r.db.QueryContext(ctx, query, convID, before, limit, cursorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var messages []*model.Message
	for rows.Next() {
		var m model.Message
		if err := rows.Scan(&m.ID, &m.ConversationID, &m.SenderID, &m.ClientMessageID, &m.Content, &m.CreatedAt, &m.StateVersion); err != nil {
			return nil, err
		}
		messages = append(messages, &m)
	}

	// Reverse to chronological order (oldest to newest)
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}

	return messages, rows.Err()
}

func (r *MessageRepository) ConversationForMessage(ctx context.Context, id, userID uuid.UUID) (uuid.UUID, error) {
	var convID uuid.UUID
	err := r.db.QueryRowContext(ctx, `SELECT m.conversation_id FROM messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=$2 WHERE m.id=$1`, id, userID).Scan(&convID)
	if errors.Is(err, sql.ErrNoRows) {
		return uuid.Nil, ErrConversationNotFound
	}
	return convID, err
}
