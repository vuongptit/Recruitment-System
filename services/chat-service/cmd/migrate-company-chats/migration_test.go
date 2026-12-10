package main

import (
	"chat-service/internal/db"
	"chat-service/internal/repository"
	"chat-service/migrations"
	"context"
	"database/sql"
	"github.com/google/uuid"
	_ "github.com/lib/pq"
	"os"
	"strings"
	"testing"
	"time"
)

func TestMigrationKeepsHistoricalMessageIDsAndOriginalOrdering(t *testing.T) {
	dsn := os.Getenv("CHAT_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("CHAT_TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(dsn, "/chat_receipts_test?") {
		t.Fatal("requires isolated chat_receipts_test")
	}
	database, err := sql.Open("postgres", db.EnsureSearchPath(dsn, db.TargetSchema))
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if err = db.RunMigrations(database, migrations.FS); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	recruiter, candidate, company := uuid.New(), uuid.New(), uuid.New()
	repo := repository.NewConversationRepository(database)
	old, err := repo.Create(ctx, "Legacy", false, []uuid.UUID{recruiter, candidate})
	if err != nil {
		t.Fatal(err)
	}
	created := time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)
	updated := created.Add(time.Hour)
	_, err = database.ExecContext(ctx, `UPDATE conversations SET created_at=$2,updated_at=$3 WHERE id=$1`, old.ID, created, updated)
	if err != nil {
		t.Fatal(err)
	}
	message := uuid.New()
	_, err = database.ExecContext(ctx, `INSERT INTO messages(id,conversation_id,sender_id,client_message_id,content,created_at,state_version) VALUES($1,$2,$3,$4,'historical',$5,1)`, message, old.ID, recruiter, uuid.New(), updated)
	if err != nil {
		t.Fatal(err)
	}
	tx, err := database.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	err = migrateOne(ctx, tx, legacy{id: old.ID, recruiter: recruiter, candidate: candidate, company: company, created: created.Format(time.RFC3339), updated: updated.Format(time.RFC3339), version: old.StateVersion})
	if err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	canonical, err := repo.CanonicalID(ctx, old.ID)
	if err != nil || canonical == old.ID {
		t.Fatalf("missing canonical alias: %v", err)
	}
	defer func() {
		database.Exec(`DELETE FROM conversation_aliases WHERE legacy_id=$1`, old.ID)
		database.Exec(`DELETE FROM conversations WHERE id=$1 OR id=$2`, old.ID, canonical)
	}()
	var actualCreated, actualUpdated time.Time
	if err = database.QueryRow(`SELECT created_at,updated_at FROM conversations WHERE id=$1`, canonical).Scan(&actualCreated, &actualUpdated); err != nil {
		t.Fatal(err)
	}
	if !actualCreated.Equal(created) || !actualUpdated.Equal(updated) {
		t.Fatalf("migration changed historical ordering: %v %v", actualCreated, actualUpdated)
	}
	messages, err := repository.NewMessageRepository(database).List(ctx, canonical, 20, time.Time{})
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 1 || messages[0].ID != message || messages[0].SenderID != recruiter || !messages[0].CreatedAt.Equal(updated) {
		t.Fatalf("historical message changed: %+v", messages)
	}
}
