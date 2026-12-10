package middleware

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func TestCheckSessionRevocationAndRedisFailure(t *testing.T) {
	server := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: server.Addr()})
	defer client.Close()
	user, token := uuid.New(), uuid.NewString()
	ctx := context.Background()
	if err := client.Set(ctx, "auth:user_version:"+user.String(), "0", 0).Err(); err != nil {
		t.Fatal(err)
	}
	if err := CheckSession(ctx, client, user, token, 0); err != nil {
		t.Fatalf("new session rejected: %v", err)
	}
	if err := client.Set(ctx, "auth:user_version:"+user.String(), "3", 0).Err(); err != nil {
		t.Fatal(err)
	}
	if err := CheckSession(ctx, client, user, token, 2); !errors.Is(err, ErrSessionRevoked) {
		t.Fatalf("stale version accepted: %v", err)
	}
	if err := CheckSession(ctx, client, user, token, 3); err != nil {
		t.Fatalf("current version rejected: %v", err)
	}
	if err := client.Set(ctx, "auth:token_blacklist:"+token, "1", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	if err := CheckSession(ctx, client, user, token, 3); !errors.Is(err, ErrSessionRevoked) {
		t.Fatalf("blacklisted jti accepted: %v", err)
	}
	_ = client.Close()
	if err := CheckSession(ctx, client, user, token, 3); !errors.Is(err, ErrRevocationUnavailable) {
		t.Fatalf("Redis outage did not fail closed: %v", err)
	}
}
