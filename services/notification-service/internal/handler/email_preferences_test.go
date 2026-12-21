package handler

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"notification-service/internal/middleware"
	"notification-service/internal/repository"
	"notification-service/internal/testutil"
	"strings"
	"testing"
)

func TestEmailPreferenceAPI(t *testing.T) {
	database := testutil.Database(t)
	user, other := uuid.New(), uuid.New()
	h := NewEmailPreferenceHandler(repository.NewEmailPreferenceRepository(database))
	invoke := func(method, body string, authenticated bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/notifications/settings", strings.NewReader(body))
		if authenticated {
			ctx := context.WithValue(r.Context(), middleware.UserIDKey, user)
			r = r.WithContext(ctx)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	if w := invoke("GET", "", false); w.Code != http.StatusUnauthorized {
		t.Fatal(w.Code)
	}
	for _, value := range []int{0, 1, 0} {
		method, body := "PATCH", `{"emailEnabled":0}`
		if value == 1 {
			body = `{"emailEnabled":1}`
		}
		w := invoke(method, body, true)
		if w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		w = invoke("GET", "", true)
		var payload struct {
			Data repository.EmailPreferences `json:"data"`
		}
		json.Unmarshal(w.Body.Bytes(), &payload)
		if payload.Data.UserID != user || payload.Data.EmailEnabled != value {
			t.Fatalf("unexpected preference: %+v", payload)
		}
	}
	for _, body := range []string{`{}`, `{"emailEnabled":2}`, `{"emailEnabled":true}`, `{"emailEnabled":1.5}`, `{"emailEnabled":null}`, `{"emailEnabled":1} {}`, `{"emailEnabled":1,"userId":"` + other.String() + `"}`, `{"emailEnabled":1,"email":"attacker@example.test"}`} {
		if w := invoke("PATCH", body, true); w.Code != 400 {
			t.Fatalf("accepted invalid body %s", body)
		}
	}
	var enabled int
	database.QueryRow(`SELECT email_enabled FROM notification_email_preferences WHERE user_id=$1`, user).Scan(&enabled)
	if enabled != 0 {
		t.Fatal("last saved setting was not stored by user ID")
	}
	var count int
	database.QueryRow(`SELECT COUNT(*) FROM notification_email_preferences WHERE user_id=$1`, other).Scan(&count)
	if count != 0 {
		t.Fatal("cross-user preference write")
	}
	// Unknown users default to opt-out; a read does not silently enable email.
	repo := repository.NewEmailPreferenceRepository(database)
	p, err := repo.Get(context.Background(), other)
	if err != nil || p.EmailEnabled != 0 {
		t.Fatal("default must be disabled")
	}
	database.QueryRow(`SELECT COUNT(*) FROM notification_email_preferences WHERE user_id=$1`, other).Scan(&count)
	if count != 0 {
		t.Fatal("reading the default must not create a preference")
	}
	// Delivery resolves the current Auth address by the same user ID.
	testutil.SeedAuthUser(t, database, user, "current@example.test")
	if _, err := repo.Set(context.Background(), user, 1); err != nil {
		t.Fatal(err)
	}
	address, active, err := repo.Recipient(context.Background(), user)
	if err != nil || !active || address != "current@example.test" {
		t.Fatalf("wrong recipient: %q %v %v", address, active, err)
	}
	if _, err := database.Exec(`UPDATE auth.users SET email='updated@example.test' WHERE id=$1`, user); err != nil {
		t.Fatal(err)
	}
	address, active, err = repo.Recipient(context.Background(), user)
	if err != nil || !active || address != "updated@example.test" {
		t.Fatalf("recipient must use the current email: %q %v %v", address, active, err)
	}
	if _, err := database.Exec(`UPDATE auth.users SET is_locked=TRUE WHERE id=$1`, user); err != nil {
		t.Fatal(err)
	}
	_, active, err = repo.Recipient(context.Background(), user)
	if err != nil || active {
		t.Fatal("locked accounts must not receive mail")
	}
}
