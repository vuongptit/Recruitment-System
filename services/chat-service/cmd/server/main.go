package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"chat-service/internal/db"
	"chat-service/internal/handler"
	"chat-service/internal/jwt"
	"chat-service/internal/kafka"
	"chat-service/internal/middleware"
	"chat-service/internal/repository"
	"chat-service/internal/service"
	"chat-service/internal/ws"
	"chat-service/migrations"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/redis/go-redis/v9"
)

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

func main() {
	log.Println("[Chat Service] Starting up...")

	dbURL := getEnv("DATABASE_URL", "postgres://chat_user:chat_secure_pass_123@localhost:5432/chat_db?sslmode=disable&search_path=chat")
	kafkaBrokersStr := getEnv("KAFKA_BROKERS", "redpanda:9092")
	jwtPublicKeyPath := getEnv("JWT_PUBLIC_KEY", "/run/secrets/jwt_public_key")
	jwtJwksURI := getEnv("JWT_JWKS_URI", "")
	allowedOriginsStr := getEnv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173,http://localhost:8080")
	port := getEnv("PORT", "8080")

	// Connect to Database with Retry
	database, err := db.ConnectWithRetry(dbURL, 15, 2*time.Second)
	if err != nil {
		log.Fatalf("[Chat Service] DB connection failed: %v", err)
	}
	defer database.Close()

	// Run auto-migrations
	if err := db.RunMigrations(database, migrations.FS); err != nil {
		log.Fatalf("[Chat Service] DB migration failed: %v", err)
	}

	// Initialize JWT Verifier
	verifier, err := jwt.NewVerifier(jwtJwksURI, jwtPublicKeyPath,
		getEnv("JWT_ISSUER", "https://auth.recruitment.local"), getEnv("JWT_AUDIENCE", "recruitment-api"))
	if err != nil {
		log.Fatalf("[Chat Service] Failed to initialize JWT verifier: %v", err)
	}

	// Initialize Kafka Producer
	kafkaBrokers := strings.Split(kafkaBrokersStr, ",")
	producer := kafka.NewProducer(kafkaBrokers)
	defer producer.Close()
	outboxCtx, stopOutbox := context.WithCancel(context.Background())
	defer stopOutbox()
	outboxWake := make(chan struct{}, 1)
	go repository.RunOutbox(outboxCtx, database, producer, outboxWake)

	// Repositories & Services
	convRepo := repository.NewConversationRepository(database)
	go kafka.RunCompanyIdentityConsumer(outboxCtx, kafkaBrokers, convRepo)
	msgRepo := repository.NewMessageRepository(database)
	identities := service.NewConversationIdentityResolver(
		getEnv("PROFILE_SERVICE_URL", ""), getEnv("PROFILE_INTERNAL_API_KEY", ""),
	)
	identities.SetCompanyProjection(convRepo)
	chatSvc := service.NewChatService(convRepo, msgRepo, producer, identities)
	chatSvc.SetOutboxWake(outboxWake)

	chatSvc.SetMedia(&service.MediaClient{URL: getEnv("MEDIA_SERVICE_URL", ""), Key: getEnv("MEDIA_INTERNAL_API_KEY", ""), HTTP: &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}})
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-outboxCtx.Done():
				return
			case <-ticker.C:
				ctx, cancel := context.WithTimeout(outboxCtx, time.Minute)
				if err := chatSvc.ReconcileFiles(ctx); err != nil {
					log.Printf("[attachments] reconciliation: %v", err)
				}
				cancel()
			}
		}
	}()
	// Shared Redis client backs both cross-instance typing and revocation checks.
	redisClient := redis.NewClient(&redis.Options{Addr: getEnv("REDIS_ADDR", "redis:6379"), Password: getEnv("REDIS_PASSWORD", "")})
	defer redisClient.Close()
	// WebSocket Hub
	hub := ws.NewHub()
	hub.EnableTypingBroker(outboxCtx, redisClient)

	// Handlers
	chatHandler := handler.NewChatHandler(chatSvc, getEnv("VIDEO_INTERNAL_API_KEY", ""))
	msgHandler := handler.NewMessageHandler(chatSvc, hub, redisClient)
	presenceHandler := handler.NewPresenceHandler(chatSvc, redisClient)
	healthHandler := handler.NewHealthHandler(database)

	// Router setup
	r := chi.NewRouter()

	allowedOrigins := strings.Split(allowedOriginsStr, ",")
	ws.SetAllowedOrigins(allowedOrigins)
	r.Use(chimiddleware.Recoverer)
	r.Use(middleware.RequestID)
	r.Use(middleware.CORS(allowedOrigins))

	// WebSocket route
	r.HandleFunc("/ws/chat", func(w http.ResponseWriter, req *http.Request) {
		ws.ServeWS(hub, chatSvc, verifier, w, req, redisClient)
	})

	// Health routes
	r.Get("/health/live", healthHandler.Live)
	r.Get("/health/ready", healthHandler.Ready)
	r.Get("/api/health/live", healthHandler.Live)
	r.Get("/api/health/ready", healthHandler.Ready)
	r.Post("/internal/v1/conversations/access", chatHandler.InternalConversationAccess)
	// The gateway strips /api/chat/ before proxying. Keep the direct legacy
	// route for callers that reach the service without the gateway.
	r.With(func(next http.Handler) http.Handler { return middleware.Auth(verifier, redisClient)(next) }).Get("/presence", presenceHandler.Batch)
	r.With(func(next http.Handler) http.Handler { return middleware.Auth(verifier, redisClient)(next) }).Get("/api/chat/presence", presenceHandler.Batch)

	// REST API Routes
	registerAPIRoutes := func(mux chi.Router) {
		mux.Use(middleware.Auth(verifier, redisClient))

		mux.Post("/chats", chatHandler.CreateConversation)
		mux.Get("/chats", chatHandler.ListConversations)
		mux.Get("/unread-count", msgHandler.CountUnread)
		mux.Patch("/chats/{conversation_id}/read", msgHandler.MarkConversationRead)
		mux.Get("/chats/{conversation_id}", chatHandler.GetConversation)

		mux.Post("/chats/{conversation_id}/messages", msgHandler.SendMessage)
		mux.Post("/chats/{conversation_id}/typing", msgHandler.Typing)
		mux.Get("/chats/{conversation_id}/messages", msgHandler.ListMessages)
		mux.Post("/chats/{conversation_id}/messages/{message_id}/attachment/download-url", msgHandler.DownloadAttachment)

		mux.Patch("/messages/{message_id}/read", msgHandler.MarkRead)
	}

	// Support both with and without /api prefix
	r.Group(registerAPIRoutes)
	r.Route("/api", registerAPIRoutes)

	serverAddr := fmt.Sprintf(":%s", port)
	log.Printf("[Chat Service] Server listening on %s", serverAddr)
	if err := http.ListenAndServe(serverAddr, r); err != nil {
		log.Fatalf("[Chat Service] Server terminated: %v", err)
	}
}
