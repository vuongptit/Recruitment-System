package testutil

import (
	"database/sql"
	"github.com/google/uuid"
	"notification-service/internal/db"
	"notification-service/migrations"
	"os"
	"strings"
	"testing"
)

// Opt-in native PostgreSQL tests; never fall back to a developer/application database.
func Database(t *testing.T) *sql.DB {
	t.Helper()
	url := os.Getenv("NOTIFICATION_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("NOTIFICATION_TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(url, "/notification_mail_test?") && !strings.Contains(url, "/notification_receipts_test?") {
		t.Fatal("requires an isolated notification_mail_test or notification_receipts_test database")
	}
	database, err := sql.Open("postgres", db.EnsureSearchPath(url, db.TargetSchema))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	if err = db.RunMigrations(database, migrations.FS); err != nil {
		t.Fatal(err)
	}
	return database
}

// SeedAuthUser supplies the minimal shared Auth identity needed by mail tests.
func SeedAuthUser(t *testing.T, database *sql.DB, userID uuid.UUID, email string) {
	t.Helper()
	if _, err := database.Exec(`CREATE SCHEMA IF NOT EXISTS auth`); err != nil {
		t.Fatal(err)
	}
	if _, err := database.Exec(`CREATE TABLE IF NOT EXISTS auth.users (
		id UUID PRIMARY KEY, email VARCHAR(320) NOT NULL,
		is_verified BOOLEAN NOT NULL, is_locked BOOLEAN NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	if _, err := database.Exec(`INSERT INTO auth.users(id,email,is_verified,is_locked)
		VALUES($1,$2,TRUE,FALSE) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,
		is_verified=TRUE,is_locked=FALSE`, userID, email); err != nil {
		t.Fatal(err)
	}
}
