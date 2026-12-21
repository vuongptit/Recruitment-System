package middleware

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"video-service/internal/jwt"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type userContextKey string

const (
	UserIDKey    userContextKey = "user_id"
	UserEmailKey userContextKey = "user_email"
	UserNameKey  userContextKey = "user_name"
)

func Auth(verifier *jwt.Verifier, redisClients ...*redis.Client) func(http.Handler) http.Handler {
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

			// No fallback to query param for Video API

			if tokenString == "" {
				http.Error(w, `{"error":"authorization token required"}`, http.StatusUnauthorized)
				return
			}

			claims, err := verifier.VerifyToken(tokenString)
			if err != nil {
				http.Error(w, `{"error":"invalid or expired token"}`, http.StatusUnauthorized)
				return
			}
			if len(redisClients) > 0 {
				if redisClients[0] == nil {
					http.Error(w, `{"error":"authentication revocation state unavailable"}`, http.StatusServiceUnavailable)
					return
				}
				rdb := redisClients[0]
				version, err := rdb.Get(r.Context(), fmt.Sprintf("auth:user_version:%s", claims.UserID)).Int64()
				if err == redis.Nil {
					http.Error(w, `{"error":"session version unavailable"}`, http.StatusServiceUnavailable)
					return
				}
				if err != nil {
					http.Error(w, `{"error":"authentication revocation state unavailable"}`, http.StatusServiceUnavailable)
					return
				}
				blacklisted, err := rdb.Exists(r.Context(), fmt.Sprintf("auth:token_blacklist:%s", claims.ID)).Result()
				if err != nil {
					http.Error(w, `{"error":"authentication revocation state unavailable"}`, http.StatusServiceUnavailable)
					return
				}
				if blacklisted > 0 || claims.EffectiveSessionVersion() != version {
					http.Error(w, `{"error":"invalid or revoked token"}`, http.StatusUnauthorized)
					return
				}
			}

			ctx := context.WithValue(r.Context(), UserIDKey, claims.UserID)
			ctx = context.WithValue(ctx, UserEmailKey, claims.Email)
			ctx = context.WithValue(ctx, UserNameKey, claims.FullName)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func GetUserID(ctx context.Context) (uuid.UUID, bool) {
	val, ok := ctx.Value(UserIDKey).(uuid.UUID)
	return val, ok
}

func GetUserName(ctx context.Context) string {
	if val, ok := ctx.Value(UserNameKey).(string); ok {
		return val
	}
	return "User"
}
