package middleware

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"notification-service/internal/jwt"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type userContextKey string

const (
	UserIDKey         userContextKey = "user_id"
	UserEmailKey      userContextKey = "user_email"
	SessionVersionKey userContextKey = "session_version"
	TokenIDKey        userContextKey = "token_id"
	TokenExpiresKey   userContextKey = "token_expires_at"
)

func Auth(verifier *jwt.Verifier, rdb *redis.Client) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var tokenString string

			authHeader := r.Header.Get("Authorization")
			if authHeader != "" {
				parts := strings.Split(authHeader, " ")
				if len(parts) == 2 && strings.ToLower(parts[0]) == "bearer" {
					tokenString = parts[1]
				}
			}

			// Fallback to query param for EventSource SSE
			if tokenString == "" && strings.HasSuffix(r.URL.Path, "/stream") {
				tokenString = r.URL.Query().Get("token")
			}

			if tokenString == "" {
				http.Error(w, `{"error":"authorization token required"}`, http.StatusUnauthorized)
				return
			}

			claims, err := verifier.VerifyToken(tokenString)
			if err != nil {
				log.Println("[Auth Middleware] Token verification failed: ", err.Error())
				http.Error(w, `{"error":"invalid or expired token"}`, http.StatusUnauthorized)
				return
			}
			if rdb == nil {
				http.Error(w, `{"error":"authentication state unavailable"}`, http.StatusServiceUnavailable)
				return
			}
			valid, stateErr := CheckTokenState(r.Context(), rdb, claims.UserID, claims.SessionVersion, claims.ID)
			if stateErr != nil {
				http.Error(w, `{"error":"authentication state unavailable"}`, http.StatusServiceUnavailable)
				return
			}
			if !valid {
				http.Error(w, `{"error":"session revoked"}`, http.StatusUnauthorized)
				return
			}

			ctx := context.WithValue(r.Context(), UserIDKey, claims.UserID)
			ctx = context.WithValue(ctx, UserEmailKey, claims.Email)
			ctx = context.WithValue(ctx, SessionVersionKey, claims.SessionVersion)
			ctx = context.WithValue(ctx, TokenIDKey, claims.ID)
			ctx = context.WithValue(ctx, TokenExpiresKey, claims.ExpiresAt.Time)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// CheckTokenState validates account-wide session version and per-token revocation.
// A missing key fails closed until auth has restored the durable version.
func CheckTokenState(ctx context.Context, rdb *redis.Client, userID uuid.UUID, version int64, tokenID string) (bool, error) {
	if rdb == nil {
		return false, errors.New("redis unavailable")
	}
	currentRaw, err := rdb.Get(ctx, fmt.Sprintf("auth:user_version:%s", userID)).Result()
	if err == redis.Nil {
		return false, errors.New("session state must be restored by authentication")
	}
	if err != nil && err != redis.Nil {
		return false, err
	}
	current := int64(0)
	if err == nil {
		current, err = strconv.ParseInt(currentRaw, 10, 64)
		if err != nil {
			return false, err
		}
	}
	if current != version {
		return false, nil
	}
	blacklisted, err := rdb.Exists(ctx, fmt.Sprintf("auth:token_blacklist:%s", tokenID)).Result()
	if err != nil {
		return false, err
	}
	return blacklisted == 0, nil
}

func GetUserID(ctx context.Context) (uuid.UUID, bool) {
	val, ok := ctx.Value(UserIDKey).(uuid.UUID)
	return val, ok
}

func GetSessionVersion(ctx context.Context) (int64, bool) {
	val, ok := ctx.Value(SessionVersionKey).(int64)
	return val, ok
}
func GetTokenID(ctx context.Context) (string, bool) {
	val, ok := ctx.Value(TokenIDKey).(string)
	return val, ok
}

func GetTokenExpiry(ctx context.Context) (time.Time, bool) {
	val, ok := ctx.Value(TokenExpiresKey).(time.Time)
	return val, ok
}
