package repository

import (
	"chat-service/internal/model"
	"context"
	"errors"
	"github.com/google/uuid"
	"testing"
	"time"
)

func TestAttachmentCommitRetryAndAbandonedBinding(t *testing.T) {
	database := receiptsDB(t)
	_, repo, conv, owner, _ := testConversation(t, database)
	ctx := context.Background()
	client := uuid.New()
	a := &model.Attachment{FileID: uuid.New(), Filename: "cv.pdf", MimeType: "application/pdf", Bytes: 100}
	if e := repo.ReserveFile(ctx, conv.ID, client, owner, a); e != nil {
		t.Fatal(e)
	}
	message, _, e := repo.CreateAs(ctx, conv.ID, owner, owner, client, "", "", nil, nil, a)
	if e != nil {
		t.Fatal(e)
	}
	duplicate, isNew, e := repo.CreateAs(ctx, conv.ID, owner, owner, client, "", "", nil, nil, a)
	if e != nil || isNew || duplicate.ID != message.ID {
		t.Fatal("retry duplicated attachment", e)
	}
	list, e := repo.List(ctx, conv.ID, 10, time.Time{})
	if e != nil || len(list) != 1 || list[0].Attachment.FileID != a.FileID {
		t.Fatal("attachment missing from history", e)
	}
	other := uuid.New()
	if e = repo.ReserveFile(ctx, conv.ID, other, owner, a); e != nil {
		t.Fatal(e)
	}
	_, e = database.Exec(`UPDATE chat_file_bindings SET updated_at=clock_timestamp()-interval '2 days' WHERE conversation_id=$1 AND client_message_id=$2`, conv.ID, other)
	if e != nil {
		t.Fatal(e)
	}
	releases := 0
	e = repo.ReconcileFiles(ctx, func(c, m, f, o uuid.UUID) error { releases++; return nil })
	if e != nil || releases != 1 {
		t.Fatal("interrupted send not reclaimed", e)
	}
	if e = repo.ReserveFile(ctx, conv.ID, other, owner, a); !errors.Is(e, ErrClientMessageIDConflict) {
		t.Fatal("abandoned send resurrected", e)
	}
}
