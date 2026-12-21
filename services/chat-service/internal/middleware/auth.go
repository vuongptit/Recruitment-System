package middleware

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"chat-service/internal/jwt"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

var (
	ErrRevocationUnavailable = errors.New("authentication revocation state unavailable")
	ErrSessionRevoked        = errors.New("session revoked")
)

func CheckSession(ctx context.Context, client *redis.Client, userID uuid.UUID, tokenID string, sessionVersion int64) error {
	if client == nil {
		return ErrRevocationUnavailable
	}
	version, err := client.Get(ctx, "auth:user_version:"+userID.String()).Int64()
	if err == redis.Nil {
		return ErrRevocationUnavailable
	} else if err != nil {
		return ErrRevocationUnavailable
	}
	blacklisted, err := client.Exists(ctx, "auth:token_blacklist:"+tokenID).Result()
	if err != nil {
		return ErrRevocationUnavailable
	}
	if blacklisted > 0 || version != sessionVersion {
		return ErrSessionRevoked
	}
	return nil
}

type userContextKey string

const (
	UserIDKey    userContextKey = "user_id"
	UserEmailKey userContextKey = "user_email"
	UserRoleKey  userContextKey = "user_role"
)

func Auth(verifier *jwt.Verifier, redisClients ...*redis.Client) func(http.Handler) http.Handler {
	var client *redis.Client
	if len(redisClients) > 0 {
		client = redisClients[0]
	}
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

			// Fallback to query param for WebSocket
			if tokenString == "" && strings.HasPrefix(r.URL.Path, "/ws/chat") {
				tokenString = r.URL.Query().Get("token")
			}

			// Fallback to cookie
			if tokenString == "" {
				if cookie, err := r.Cookie("careerhub_token"); err == nil {
					tokenString = cookie.Value
				}
			}

			if tokenString == "" {
				http.Error(w, `{"error":"authorization token required"}`, http.StatusUnauthorized)
				return
			}

			claims, err := verifier.VerifyToken(tokenString)
			if err != nil {
				http.Error(w, `{"error":"invalid or expired token"}`, http.StatusUnauthorized)
				return
			}
			revocationErr := CheckSession(r.Context(), client, claims.UserID, claims.ID, *claims.SessionVersion)
			if errors.Is(revocationErr, ErrRevocationUnavailable) {
				http.Error(w, `{"error":"authentication state unavailable"}`, http.StatusServiceUnavailable)
				return
			}
			if revocationErr != nil {
				http.Error(w, `{"error":"invalid or expired token"}`, http.StatusUnauthorized)
				return
			}

			ctx := context.WithValue(r.Context(), UserIDKey, claims.UserID)
			ctx = context.WithValue(ctx, UserEmailKey, claims.Email)
			ctx = context.WithValue(ctx, UserRoleKey, claims.Role)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func GetUserID(ctx context.Context) (uuid.UUID, bool) {
	val, ok := ctx.Value(UserIDKey).(uuid.UUID)
	return val, ok
}

func GetUserRole(ctx context.Context) string {
	role, _ := ctx.Value(UserRoleKey).(string)
	return role
}
