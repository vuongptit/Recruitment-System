package repository

import (
	"chat-service/internal/model"
	"context"
	"database/sql"
	"encoding/json"
	"github.com/google/uuid"
)

func (r *MessageRepository) ReserveFile(ctx context.Context, conv, client, owner uuid.UUID, a *model.Attachment) error {
	data, _ := json.Marshal(a)
	result, err := r.db.ExecContext(ctx, `INSERT INTO chat_file_bindings(conversation_id,client_message_id,sender_id,file_id,attachment) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT(conversation_id,client_message_id) DO UPDATE SET updated_at=clock_timestamp()
 WHERE chat_file_bindings.sender_id=$3 AND chat_file_bindings.file_id=$4 AND chat_file_bindings.status IN ('pending','committed')`, conv, client, owner, a.FileID, string(data))
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrClientMessageIDConflict
	}
	return nil
}
func (r *MessageRepository) AttachmentFor(ctx context.Context, conv, message uuid.UUID) (*model.Attachment, uuid.UUID, error) {
	var raw []byte
	var owner uuid.UUID
	err := r.db.QueryRowContext(ctx, `SELECT attachment,sender_id FROM messages WHERE id=$2 AND (conversation_id=$1 OR conversation_id IN (SELECT legacy_id FROM conversation_aliases WHERE canonical_id=$1))`, conv, message).Scan(&raw, &owner)
	if err == sql.ErrNoRows {
		return nil, owner, ErrConversationNotFound
	}
	if err != nil {
		return nil, owner, err
	}
	if len(raw) == 0 {
		return nil, owner, ErrConversationNotFound
	}
	var a model.Attachment
	err = json.Unmarshal(raw, &a)
	return &a, owner, err
}
func (r *MessageRepository) ReconcileFiles(ctx context.Context, release func(uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) error) error {
	_, err := r.db.ExecContext(ctx, `UPDATE chat_file_bindings SET status='abandoned' WHERE status='pending' AND updated_at<clock_timestamp()-interval '1 day'`)
	if err != nil {
		return err
	}
	rows, err := r.db.QueryContext(ctx, `SELECT conversation_id,client_message_id,file_id,sender_id FROM chat_file_bindings WHERE status='abandoned' LIMIT 20`)
	if err != nil {
		return err
	}
	type item struct{ conv, client, file, owner uuid.UUID }
	var items []item
	for rows.Next() {
		var i item
		if err = rows.Scan(&i.conv, &i.client, &i.file, &i.owner); err != nil {
			rows.Close()
			return err
		}
		items = append(items, i)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, i := range items {
		if err = release(i.conv, i.client, i.file, i.owner); err != nil {
			return err
		}
		_, err = r.db.ExecContext(ctx, `UPDATE chat_file_bindings SET status='released' WHERE conversation_id=$1 AND client_message_id=$2 AND status='abandoned'`, i.conv, i.client)
		if err != nil {
			return err
		}
	}
	return nil
}

func commitFile(ctx context.Context, tx *sql.Tx, conv, client uuid.UUID) error {
	result, err := tx.ExecContext(ctx, `UPDATE chat_file_bindings SET status='committed' WHERE conversation_id=$1 AND client_message_id=$2 AND status='pending'`, conv, client)
	if err != nil {
		return err
	}
	n, _ := result.RowsAffected()
	if n != 1 {
		return ErrClientMessageIDConflict
	}
	return nil
}
