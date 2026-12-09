package testutil

import (
	"database/sql"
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
