package repository

import (
	"chat-service/internal/db"
	"chat-service/internal/model"
	"chat-service/migrations"
	"context"
	"database/sql"
	"errors"
	"github.com/google/uuid"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func receiptsDB(t *testing.T) *sql.DB {
	t.Helper()
	url := os.Getenv("CHAT_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("CHAT_TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(url, "/chat_receipts_test?") {
		t.Fatal("requires isolated chat_receipts_test database")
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
func testConversation(t *testing.T, database *sql.DB) (*ConversationRepository, *MessageRepository, *model.Conversation, uuid.UUID, uuid.UUID) {
	t.Helper()
	r := NewConversationRepository(database)
	m := NewMessageRepository(database)
	a, b := uuid.New(), uuid.New()
	c, err := r.Create(context.Background(), "Receipts", false, []uuid.UUID{a, b})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Exec(`DELETE FROM conversations WHERE id=$1`, c.ID) })
	return r, m, c, a, b
}
func TestReadStateLifecycleAndIdempotency(t *testing.T) {
	database := receiptsDB(t)
	r, m, c, a, b := testConversation(t, database)
	ctx := context.Background()
	count := func(user uuid.UUID, want int) {
		t.Helper()
		got, err := r.CountUnread(ctx, user)
		if err != nil || got != want {
			t.Fatalf("unread=%d want=%d err=%v", got, want, err)
		}
	}
	count(b, 0)
	clientID := uuid.New()
	first, _, err := m.Create(ctx, c.ID, a, clientID, "one")
	if err != nil {
		t.Fatal(err)
	}
	count(b, 1)
	count(a, 0)
	state, err := r.MarkRead(ctx, c.ID, b)
	if err != nil || state.LastMessageID == nil || *state.LastMessageID != first.ID {
		t.Fatalf("read=%+v err=%v", state, err)
	}
	count(b, 0)
	version := state.StateVersion
	state, err = r.MarkRead(ctx, c.ID, b)
	if err != nil || state.StateVersion != version {
		t.Fatal("repeat read changed state")
	}
	duplicate, isNew, err := m.Create(ctx, c.ID, a, clientID, "one")
	if err != nil || isNew || duplicate.ID != first.ID {
		t.Fatal("duplicate send was inserted")
	}
	count(b, 0)
	if _, _, err = m.Create(ctx, c.ID, b, clientID, "spoof"); !errors.Is(err, ErrClientMessageIDConflict) {
		t.Fatal("idempotency ownership not enforced")
	}
	second, _, err := m.Create(ctx, c.ID, a, uuid.New(), "two")
	if err != nil {
		t.Fatal(err)
	}
	count(b, 1)
	states, _, err := r.ReadStates(ctx, c.ID, b)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range states {
		if s.UserID == b && (s.ReadLast || s.LastMessageID == nil || *s.LastMessageID != first.ID) {
			t.Fatal("incoming message lost last read pointer")
		}
	}
	own, _, err := m.Create(ctx, c.ID, b, uuid.New(), "my reply")
	if err != nil {
		t.Fatal(err)
	}
	count(b, 0)
	state, err = r.MarkRead(ctx, c.ID, b)
	if err != nil || state.LastMessageID == nil || *state.LastMessageID != own.ID {
		t.Fatal("own latest message cannot be read")
	}
	count(b, 0)
	if _, err = r.MarkRead(ctx, c.ID, uuid.New()); !errors.Is(err, ErrNotMember) {
		t.Fatal("nonmember marked read")
	}
	if _, _, err = m.Create(ctx, c.ID, uuid.New(), uuid.New(), "intruder"); !errors.Is(err, ErrNotMember) {
		t.Fatal("nonmember sent message")
	}
	if second.StateVersion <= first.StateVersion {
		t.Fatal("versions did not advance")
	}
}
func TestConcurrentReadAndSend(t *testing.T) {
	database := receiptsDB(t)
	r, m, c, a, b := testConversation(t, database)
	ctx := context.Background()
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			if _, _, err := m.Create(ctx, c.ID, a, uuid.New(), "race"); err != nil {
				t.Error(err)
			}
		}()
		go func() {
			defer wg.Done()
			if _, err := r.MarkRead(ctx, c.ID, b); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	states, _, err := r.ReadStates(ctx, c.ID, b)
	if err != nil {
		t.Fatal(err)
	}
	latest, err := m.List(ctx, c.ID, 1, time.Time{})
	if err != nil || len(latest) != 1 {
		t.Fatal(err)
	}
	for _, state := range states {
		if state.UserID == b && state.ReadLast && (state.LastMessageID == nil || *state.LastMessageID != latest[0].ID) {
			t.Fatal("read snapshot overtook a message")
		}
	}
	var messages, events int
	database.QueryRow(`SELECT COUNT(*) FROM messages WHERE conversation_id=$1`, c.ID).Scan(&messages)
	database.QueryRow(`SELECT COUNT(*) FROM chat_outbox WHERE conversation_id=$1 AND event_type='message.created'`, c.ID).Scan(&events)
	if messages != 20 || events != 20 {
		t.Fatalf("messages=%d events=%d", messages, events)
	}
}

func TestCompanyChatAliasPreservesHistoryAndOneSharedReadState(t *testing.T) {
	database := receiptsDB(t)
	ctx := context.Background()
	conversations, messages := NewConversationRepository(database), NewMessageRepository(database)
	company, candidate, employeeA, employeeB := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	legacyA, err := conversations.Create(ctx, "old A", false, []uuid.UUID{candidate, employeeA})
	if err != nil {
		t.Fatal(err)
	}
	legacyB, err := conversations.Create(ctx, "old B", false, []uuid.UUID{candidate, employeeB})
	if err != nil {
		t.Fatal(err)
	}
	canonical, err := conversations.CreateCompanyDirect(ctx, company, candidate)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		database.Exec(`DELETE FROM conversation_aliases WHERE canonical_id=$1`, canonical.ID)
		for _, id := range []uuid.UUID{legacyA.ID, legacyB.ID, canonical.ID} {
			database.Exec(`DELETE FROM conversations WHERE id=$1`, id)
		}
	})
	first, _, err := messages.Create(ctx, legacyA.ID, employeeA, uuid.New(), "from A")
	if err != nil {
		t.Fatal(err)
	}
	second, _, err := messages.Create(ctx, legacyB.ID, employeeB, uuid.New(), "from B")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []uuid.UUID{legacyA.ID, legacyB.ID} {
		if _, err = database.Exec(`INSERT INTO conversation_aliases(legacy_id,canonical_id) VALUES($1,$2)`, id, canonical.ID); err != nil {
			t.Fatal(err)
		}
	}
	if resolved, err := conversations.CanonicalID(ctx, legacyA.ID); err != nil || resolved != canonical.ID {
		t.Fatalf("alias=%s err=%v", resolved, err)
	}
	history, err := messages.List(ctx, canonical.ID, 10, time.Time{})
	if err != nil || len(history) != 2 || history[0].ID != first.ID || history[1].ID != second.ID || history[0].ConversationID != canonical.ID {
		t.Fatalf("history=%+v err=%v", history, err)
	}
	state, err := conversations.MarkRead(ctx, canonical.ID, candidate)
	if err != nil || state.LastMessageID == nil || *state.LastMessageID != second.ID {
		t.Fatalf("read=%+v err=%v", state, err)
	}
	if len(state.LegacyIDs) != 2 {
		t.Fatalf("legacy notification links missing: %+v", state.LegacyIDs)
	}
	listed, err := conversations.ListByUserID(ctx, candidate)
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, item := range listed {
		if item.ID == canonical.ID {
			count++
		}
		if item.ID == legacyA.ID || item.ID == legacyB.ID {
			t.Fatal("legacy duplicate visible")
		}
	}
	if count != 1 {
		t.Fatalf("canonical count=%d", count)
	}
}

func TestCompanyEmployeesOpenAndSendConcurrently(t *testing.T) {
	database := receiptsDB(t)
	ctx := context.Background()
	conversations, messages := NewConversationRepository(database), NewMessageRepository(database)
	company, candidate, employeeA, employeeB := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	var wg sync.WaitGroup
	ids := make(chan uuid.UUID, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			conversation, err := conversations.CreateCompanyDirect(ctx, company, candidate)
			if err != nil {
				t.Error(err)
				return
			}
			ids <- conversation.ID
		}()
	}
	wg.Wait()
	close(ids)
	var canonicalID uuid.UUID
	for id := range ids {
		if canonicalID != uuid.Nil && canonicalID != id {
			t.Fatal("concurrent opens created two threads")
		}
		canonicalID = id
	}
	if canonicalID == uuid.Nil {
		t.Fatal("no company conversation")
	}
	t.Cleanup(func() { database.Exec(`DELETE FROM conversations WHERE id=$1`, canonicalID) })
	for _, employee := range []uuid.UUID{employeeA, employeeB} {
		wg.Add(1)
		go func(sender uuid.UUID) {
			defer wg.Done()
			_, _, err := messages.CreateAs(ctx, canonicalID, company, sender, uuid.New(), "parallel reply", "", []uuid.UUID{candidate, employeeA, employeeB}, []uuid.UUID{candidate})
			if err != nil {
				t.Error(err)
			}
		}(employee)
	}
	wg.Wait()
	history, err := messages.List(ctx, canonicalID, 10, time.Time{})
	if err != nil || len(history) != 2 {
		t.Fatalf("history=%+v err=%v", history, err)
	}
	if history[0].SenderID == history[1].SenderID {
		t.Fatal("lost actual employee sender")
	}
	if count, err := conversations.CountUnreadFor(ctx, employeeA, company); err != nil || count != 0 {
		t.Fatalf("shared company unread=%d err=%v", count, err)
	}
	if count, err := conversations.CountUnread(ctx, candidate); err != nil || count != 1 {
		t.Fatalf("candidate unread=%d err=%v", count, err)
	}
}
func TestCompositeCursorSameTimestamp(t *testing.T) {
	database := receiptsDB(t)
	_, m, c, a, _ := testConversation(t, database)
	ctx := context.Background()
	for i := 0; i < 7; i++ {
		if _, _, err := m.Create(ctx, c.ID, a, uuid.New(), "same time"); err != nil {
			t.Fatal(err)
		}
	}
	stamp := time.Now().UTC().Add(-time.Minute)
	if _, err := database.Exec(`UPDATE messages SET created_at=$2 WHERE conversation_id=$1`, c.ID, stamp); err != nil {
		t.Fatal(err)
	}
	seen := map[uuid.UUID]bool{}
	var before time.Time
	id := uuid.Nil
	for {
		page, err := m.List(ctx, c.ID, 2, before, id)
		if err != nil {
			t.Fatal(err)
		}
		if len(page) == 0 {
			break
		}
		for _, msg := range page {
			if seen[msg.ID] {
				t.Fatal("duplicate page")
			}
			seen[msg.ID] = true
		}
		before = page[0].CreatedAt
		id = page[0].ID
	}
	if len(seen) != 7 {
		t.Fatalf("lost timestamp ties: %d", len(seen))
	}
}

type testPublisher struct {
	fail   bool
	events []model.KafkaEvent
}

func (p *testPublisher) PublishEvent(_ context.Context, event model.KafkaEvent) error {
	p.events = append(p.events, event)
	if p.fail {
		return errors.New("broker unavailable")
	}
	return nil
}

type signalPublisher struct {
	conversationID uuid.UUID
	published      chan struct{}
}

func (p *signalPublisher) PublishEvent(_ context.Context, event model.KafkaEvent) error {
	if event.AggregateID == p.conversationID.String() {
		select {
		case p.published <- struct{}{}:
		default:
		}
	}
	return nil
}

func TestOutboxWakePublishesWithoutWaitingForPoll(t *testing.T) {
	database := receiptsDB(t)
	_, messages, conversation, sender, _ := testConversation(t, database)
	wake := make(chan struct{}, 1)
	ready := make(chan struct{})
	done := make(chan struct{})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	publisher := &signalPublisher{conversationID: conversation.ID, published: make(chan struct{}, 1)}
	go func() {
		runOutbox(ctx, database, publisher, wake, time.Hour, ready)
		close(done)
	}()
	select {
	case <-ready:
	case <-time.After(2 * time.Second):
		t.Fatal("outbox worker did not start")
	}
	if _, _, err := messages.Create(ctx, conversation.ID, sender, uuid.New(), "send immediately"); err != nil {
		t.Fatal(err)
	}
	wake <- struct{}{}
	select {
	case <-publisher.published:
	case <-time.After(2 * time.Second):
		t.Fatal("outbox waited for the fallback poll despite a wake signal")
	}
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("outbox worker did not stop")
	}
}

func TestTransactionalOutboxRetry(t *testing.T) {
	database := receiptsDB(t)
	r, m, c, a, b := testConversation(t, database)
	ctx := context.Background()
	if _, _, err := m.Create(ctx, c.ID, a, uuid.New(), "durable"); err != nil {
		t.Fatal(err)
	}
	if _, err := r.MarkRead(ctx, c.ID, b); err != nil {
		t.Fatal(err)
	}
	publisher := &testPublisher{fail: true}
	if _, err := ProcessOutbox(ctx, database, publisher); err == nil {
		t.Fatal("expected publisher failure")
	}
	publisher.fail = false
	database.Exec(`UPDATE chat_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE conversation_id=$1`, c.ID)
	for i := 0; i < 2; i++ {
		done, err := ProcessOutbox(ctx, database, publisher)
		if err != nil || !done {
			t.Fatalf("done=%t err=%v", done, err)
		}
	}
	if len(publisher.events) != 3 || publisher.events[0].EventID != publisher.events[1].EventID || publisher.events[2].EventType != "conversation.read" {
		t.Fatal("retry identity/order changed")
	}
	var pending int
	database.QueryRow(`SELECT COUNT(*) FROM chat_outbox WHERE conversation_id=$1 AND published_at IS NULL`, c.ID).Scan(&pending)
	if pending != 0 {
		t.Fatal("pending after successful retry")
	}
}

func TestMigrationBackfillsExistingMessagesAsRead(t *testing.T) {
	database := receiptsDB(t)
	tx, err := database.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	schema := "backfill_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	_, err = tx.Exec(`CREATE SCHEMA ` + schema + `; SET LOCAL search_path=` + schema + `;
	CREATE TABLE conversations(id UUID PRIMARY KEY);
	CREATE TABLE messages(id UUID PRIMARY KEY,conversation_id UUID,created_at TIMESTAMPTZ);
	CREATE TABLE conversation_members(conversation_id UUID,user_id UUID,PRIMARY KEY(conversation_id,user_id));`)
	if err != nil {
		t.Fatal(err)
	}
	convID, userID, firstID, lastID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	if _, err = tx.Exec(`INSERT INTO conversations VALUES($1)`, convID); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(`INSERT INTO messages VALUES($1,$3,CURRENT_TIMESTAMP-INTERVAL '1 hour'),($2,$3,CURRENT_TIMESTAMP)`, firstID, lastID, convID); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(`INSERT INTO conversation_members VALUES($1,$2)`, convID, userID); err != nil {
		t.Fatal(err)
	}
	script, err := migrations.FS.ReadFile("0004_read_receipts_outbox.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(string(script)); err != nil {
		t.Fatal(err)
	}
	var read bool
	var pointer uuid.UUID
	if err = tx.QueryRow(`SELECT read_last,last_message_id FROM conversation_members`).Scan(&read, &pointer); err != nil {
		t.Fatal(err)
	}
	if !read || pointer != lastID {
		t.Fatal("migration resurrected unread history or chose wrong message")
	}
}
