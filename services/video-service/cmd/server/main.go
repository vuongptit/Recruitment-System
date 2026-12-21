package main

import (
	"context"
	"fmt"
	"github.com/redis/go-redis/v9"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"video-service/internal/db"
	"video-service/internal/handler"
	"video-service/internal/jwt"
	"video-service/internal/kafka"
	"video-service/internal/livekit"
	"video-service/internal/middleware"
	"video-service/internal/repository"
	"video-service/internal/service"
	"video-service/migrations"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
)

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

func main() {
	log.Println("[Video Service] Starting up...")

	dbURL := getEnv("DATABASE_URL", "postgres://video_user:video_secure_pass_123@localhost:5432/video_db?sslmode=disable&search_path=video")
	kafkaBrokersStr := getEnv("KAFKA_BROKERS", "redpanda:9092")
	jwtPublicKeyPath := getEnv("JWT_PUBLIC_KEY", "/run/secrets/jwt_public_key")
	jwtJwksURI := getEnv("JWT_JWKS_URI", "")
	livekitURL := getEnv("LIVEKIT_URL", "wss://your-project.livekit.cloud")
	livekitAPIKey := getEnv("LIVEKIT_API_KEY", "devkey")
	livekitAPISecret := getEnv("LIVEKIT_API_SECRET", "secret01234567890123456789012345")
	allowedOriginsStr := getEnv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:8080")
	port := getEnv("PORT", "8080")
	redisAddr := getEnv("REDIS_ADDR", "redis:6379")
	redisPassword := getEnv("REDIS_PASSWORD", "")

	// Connect to Database with Retry
	database, err := db.ConnectWithRetry(dbURL, 15, 2*time.Second)
	if err != nil {
		log.Fatalf("[Video Service] DB connection failed: %v", err)
	}
	defer database.Close()

	// Run auto-migrations
	if err := db.RunMigrations(database, migrations.FS); err != nil {
		log.Fatalf("[Video Service] DB migration failed: %v", err)
	}

	// Initialize JWT Verifier
	verifier, err := jwt.NewVerifier(jwtJwksURI, jwtPublicKeyPath,
		getEnv("JWT_ISSUER", "https://auth.recruitment.local"), getEnv("JWT_AUDIENCE", "recruitment-api"))
	if err != nil {
		log.Fatalf("[Video Service] Failed to initialize JWT verifier: %v", err)
	}

	// Initialize Kafka Producer
	kafkaBrokers := strings.Split(kafkaBrokersStr, ",")
	producer := kafka.NewProducer(kafkaBrokers)
	defer producer.Close()

	// Initialize LiveKit Token Issuer
	tokenIssuer := livekit.NewTokenIssuer(livekitURL, livekitAPIKey, livekitAPISecret)

	// Redis client for presence check
	var rdb *redis.Client
	if redisAddr != "" {
		rdb = redis.NewClient(&redis.Options{
			Addr:     redisAddr,
			Password: redisPassword,
			DB:       0,
		})
		pingCtx, pingCancel := context.WithTimeout(context.Background(), 2*time.Second)
		if err := rdb.Ping(pingCtx).Err(); err != nil {
			log.Printf("[Video Service] Warning: Redis ping failed (%v), presence check will be skipped", err)
		} else {
			log.Println("[Video Service] Connected to Redis for presence checks")
		}
		pingCancel()
	}

	// Repositories & Services
	videoRepo := repository.NewVideoRepository(database)
	videoSvc := service.NewVideoService(videoRepo, tokenIssuer, producer, rdb)
	videoSvc.SetConversationClient(service.NewConversationClient(getEnv("CHAT_SERVICE_URL", "http://chat-service:8080"), getEnv("VIDEO_INTERNAL_API_KEY", "")))
	outboxCtx, stopOutbox := context.WithCancel(context.Background())
	defer stopOutbox()
	go videoSvc.RunOutbox(outboxCtx)

	// Handlers
	videoHandler := handler.NewVideoHandler(videoSvc)
	healthHandler := handler.NewHealthHandler(database)

	// Router setup
	r := chi.NewRouter()

	allowedOrigins := strings.Split(allowedOriginsStr, ",")
	r.Use(chimiddleware.Recoverer)
	r.Use(middleware.RequestID)
	r.Use(middleware.CORS(allowedOrigins))

	// Health routes
	r.Get("/health/live", healthHandler.Live)
	r.Get("/health/ready", healthHandler.Ready)
	r.Get("/api/health/live", healthHandler.Live)
	r.Get("/api/health/ready", healthHandler.Ready)
	r.Post("/webhooks/livekit", videoHandler.LiveKitWebhook)
	r.Post("/calls/webhooks/livekit", videoHandler.LiveKitWebhook)
	r.Post("/api/video/webhooks/livekit", videoHandler.LiveKitWebhook)

	// Video API routes
	registerVideoRoutes := func(mux chi.Router) {
		mux.Use(middleware.Auth(verifier, rdb))

		mux.Post("/calls/conversations/{conversation_id}", videoHandler.CreateConversationCall)
		mux.Get("/calls/conversations/{conversation_id}/current", videoHandler.CurrentConversationCall)
		mux.Get("/calls/invitations", videoHandler.ConversationInvitations)
		mux.Get("/calls/{call_id}", videoHandler.CallSnapshot)
		mux.Post("/calls", videoHandler.CreateCall)
		mux.Get("/calls", videoHandler.ListCalls)
		mux.Post("/calls/{call_id}/join", videoHandler.JoinCall)
		mux.Post("/calls/{call_id}/leave", videoHandler.LeaveCall)
		mux.Post("/calls/{call_id}/end", videoHandler.EndCall)
		mux.Post("/calls/{call_id}/reject", videoHandler.RejectCall)
	}

	r.Group(registerVideoRoutes)
	r.Route("/api", registerVideoRoutes)
	r.Route("/api/video", registerVideoRoutes)

	serverAddr := fmt.Sprintf(":%s", port)
	log.Printf("[Video Service] Server listening on %s", serverAddr)
	if err := http.ListenAndServe(serverAddr, r); err != nil {
		log.Fatalf("[Video Service] Server terminated: %v", err)
	}
}
