package middleware

import (
	"context"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func TestCheckTokenStateVersionAndBlacklist(t *testing.T) {
	mini := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mini.Addr()})
	user, token := uuid.New(), uuid.NewString()
	valid, err := CheckTokenState(context.Background(), rdb, user, 0, token)
	if err == nil || valid {
		t.Fatalf("missing revocation state must fail closed: valid=%v err=%v", valid, err)
	}
	mini.Set("auth:user_version:"+user.String(), "0")
	valid, err = CheckTokenState(context.Background(), rdb, user, 0, token)
	if err != nil || !valid {
		t.Fatalf("restored version zero must pass: valid=%v err=%v", valid, err)
	}
	mini.Set("auth:user_version:"+user.String(), "2")
	valid, err = CheckTokenState(context.Background(), rdb, user, 1, token)
	if err != nil || valid {
		t.Fatalf("old session version should be revoked: valid=%v err=%v", valid, err)
	}
	valid, err = CheckTokenState(context.Background(), rdb, user, 2, token)
	if err != nil || !valid {
		t.Fatalf("current session should pass: valid=%v err=%v", valid, err)
	}
	mini.Set("auth:token_blacklist:"+token, "1")
	valid, err = CheckTokenState(context.Background(), rdb, user, 2, token)
	if err != nil || valid {
		t.Fatalf("blacklisted token should be revoked: valid=%v err=%v", valid, err)
	}
}
