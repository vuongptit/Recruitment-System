package repository

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestLastMessagePreviewHidesOnlyValidLegacyCallMarkers(t *testing.T) {
	db := receiptsDB(t)
	repo, msgs, conversation, sender, _ := testConversation(t, db)
	ctx := context.Background()
	if _, _, err := msgs.Create(ctx, conversation.ID, sender, uuid.New(), "Visible message"); err != nil {
		t.Fatal(err)
	}
	time.Sleep(2 * time.Millisecond)
	if _, _, err := msgs.Create(ctx, conversation.ID, sender, uuid.New(), "[CALL_ENDED] 1795c0de-7908-4ab5-9bed-4c4f1cf9c211"); err != nil {
		t.Fatal(err)
	}
	if got := repo.LastMessagePreview(ctx, conversation.ID); got != "Visible message" {
		t.Fatalf("valid call marker surfaced in preview: %q", got)
	}
	time.Sleep(2 * time.Millisecond)
	if _, _, err := msgs.Create(ctx, conversation.ID, sender, uuid.New(), "[CALL_ENDED] not-a-call-id"); err != nil {
		t.Fatal(err)
	}
	if got := repo.LastMessagePreview(ctx, conversation.ID); got != "[CALL_ENDED] not-a-call-id" {
		t.Fatalf("ordinary content was hidden: %q", got)
	}
}
