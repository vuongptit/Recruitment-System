package sse

import (
	"bufio"
	"context"
	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"net/http"
	"net/http/httptest"
	"notification-service/internal/middleware"
	"strings"
	"testing"
	"time"
)

func streamServer(t *testing.T, hub *Hub, user uuid.UUID) *httptest.Server {
	t.Helper()
	if err := hub.rdb.Set(context.Background(), "auth:user_version:"+user.String(), "0", 0).Err(); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hub.ServeStream(w, r.WithContext(context.WithValue(r.Context(), middleware.UserIDKey, user)))
	}))
	t.Cleanup(server.Close)
	return server
}

func TestExpiredCursorResetsAndContinuesOnTheSameConnection(t *testing.T) {
	mini := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer client.Close()
	hub := NewHub(client)
	user := uuid.New()
	id, err := hub.AppendEvent(context.Background(), user, "chat.message", "old", map[string]string{"message_id": "first"})
	if err != nil {
		t.Fatal(err)
	}
	server := streamServer(t, hub, user)
	request, _ := http.NewRequest("GET", server.URL, nil)
	request.Header.Set("Last-Event-ID", "invalid-cursor")
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	scanner := bufio.NewScanner(response.Body)
	var lines []string
	for scanner.Scan() {
		lines = append(lines, scanner.Text())
		if strings.HasPrefix(scanner.Text(), "event: connected") {
			break
		}
	}
	joined := strings.Join(lines, "\n")
	if !strings.Contains(joined, "id: "+id) || !strings.Contains(joined, "event: resync_required") {
		t.Fatalf("cursor was not reset: %s", joined)
	}
	// A second instance appends after the reset. This connection must still receive it.
	otherHub := NewHub(client)
	if _, err = otherHub.AppendEvent(context.Background(), user, "chat.message", "new", map[string]string{"message_id": "second"}); err != nil {
		t.Fatal(err)
	}
	for scanner.Scan() {
		if strings.Contains(scanner.Text(), `"message_id":"second"`) {
			return
		}
	}
	t.Fatalf("reset stream did not continue: %v", scanner.Err())
}

func TestReconnectReplaysOnlyEventsAfterAcknowledgedCursor(t *testing.T) {
	mini := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer client.Close()
	hub := NewHub(client)
	user := uuid.New()
	first, err := hub.AppendEvent(context.Background(), user, "chat.message", "one", map[string]string{"message_id": "one"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = hub.AppendEvent(context.Background(), user, "chat.message", "two", map[string]string{"message_id": "two"})
	if err != nil {
		t.Fatal(err)
	}
	server := streamServer(t, hub, user)
	req, _ := http.NewRequest("GET", server.URL, nil)
	req.Header.Set("Last-Event-ID", first)
	res, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	scan := bufio.NewScanner(res.Body)
	for scan.Scan() {
		if strings.Contains(scan.Text(), `"message_id":"one"`) {
			t.Fatal("replayed acknowledged event")
		}
		if strings.Contains(scan.Text(), `"message_id":"two"`) {
			return
		}
	}
	t.Fatalf("missing replay: %v", scan.Err())
}

func TestOpenStreamChecksRevocationBeforeDeliveringQueuedMessage(t *testing.T) {
	mini := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	defer client.Close()
	hub, user := NewHub(client), uuid.New()
	server := streamServer(t, hub, user)
	response, err := (&http.Client{Timeout: 5 * time.Second}).Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	scan := bufio.NewScanner(response.Body)
	for scan.Scan() {
		if scan.Text() == "event: connected" {
			break
		}
	}
	key := "auth:user_version:" + user.String()
	if err := mini.Set(key, "1"); err != nil {
		t.Fatal(err)
	}
	if _, err := hub.AppendEvent(context.Background(), user, "chat.message", "queued", map[string]string{"message_id": "queued-after-removal"}); err != nil {
		t.Fatal(err)
	}
	revoked := false
	for scan.Scan() {
		if strings.Contains(scan.Text(), "queued-after-removal") {
			t.Fatal("queued message leaked to a revoked session")
		}
		revoked = revoked || scan.Text() == "event: session.revoked"
	}
	if !revoked || scan.Err() != nil {
		t.Fatalf("revoked stream did not close cleanly: event=%v err=%v", revoked, scan.Err())
	}
}
