package test

import (
	"context"
	"strings"
	"testing"
	"time"

	"video-service/internal/db"
	"video-service/internal/kafka"
	"video-service/internal/livekit"
	"video-service/internal/model"
	"video-service/internal/repository"
	"video-service/internal/service"
	"video-service/migrations"

	"github.com/google/uuid"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/modules/redpanda"
	"github.com/testcontainers/testcontainers-go/wait"
)

// MockTokenIssuer implements livekit token issuer interface for testing
type MockTokenIssuer struct{}

func (m *MockTokenIssuer) IssueToken(roomName, identity, name string) (string, error) {
	return "mock-token", nil
}

func TestVideoServiceIntegration(t *testing.T) {
	ctx := context.Background()

	// 1. Start PostgreSQL Container
	pgContainer, err := postgres.Run(ctx, "postgres:15-alpine",
		postgres.WithDatabase("video_db"),
		postgres.WithUsername("video_user"),
		postgres.WithPassword("video_secure_pass_123"),
		testcontainers.WithWaitStrategy(
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).WithStartupTimeout(60*time.Second),
		),
	)
	if err != nil {
		t.Fatalf("failed to start postgres container: %v", err)
	}
	defer func() {
		if err := pgContainer.Terminate(ctx); err != nil {
			t.Fatalf("failed to terminate pg container: %v", err)
		}
	}()

	dbURL, err := pgContainer.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("failed to get connection string: %v", err)
	}

	// 2. Start Redpanda (Kafka) Container
	rpContainer, err := redpanda.Run(ctx, "docker.redpanda.com/redpandadata/redpanda:v23.2.28")
	if err != nil {
		t.Fatalf("failed to start redpanda container: %v", err)
	}
	defer func() {
		if err := rpContainer.Terminate(ctx); err != nil {
			t.Fatalf("failed to terminate redpanda container: %v", err)
		}
	}()

	kafkaBrokersStr, err := rpContainer.KafkaSeedBroker(ctx)
	if err != nil {
		t.Fatalf("failed to get kafka broker: %v", err)
	}

	// 3. Connect to Database and Run Migrations
	database, err := db.ConnectWithRetry(dbURL, 5, 2*time.Second)
	if err != nil {
		t.Fatalf("DB connection failed: %v", err)
	}
	defer database.Close()

	if err := db.RunMigrations(database, migrations.FS); err != nil {
		t.Fatalf("DB migration failed: %v", err)
	}

	// 4. Initialize Kafka Producer
	kafkaBrokers := strings.Split(kafkaBrokersStr, ",")
	producer := kafka.NewProducer(kafkaBrokers)
	defer producer.Close()
	if err := producer.EnsureCallUpdatedTopic(ctx); err != nil {
		t.Fatalf("failed to idempotently provision call.updated topic: %v", err)
	}

	// 5. Initialize Repositories and Service
	videoRepo := repository.NewVideoRepository(database)
	tokenIssuer := livekit.NewTokenIssuer("ws://localhost:7880", "devkey", "secret")
	videoSvc := service.NewVideoService(videoRepo, tokenIssuer, producer, nil)

	// 6. Execute Test Cases
	t.Run("Only invited users reject calls and rejected rooms stay closed", func(t *testing.T) {
		host, invited, outsider := uuid.New(), uuid.New(), uuid.New()
		call, err := videoSvc.CreateCall(ctx, host, "Private rejected call", []uuid.UUID{invited}, uuid.NewString())
		if err != nil {
			t.Fatal(err)
		}
		if err := videoSvc.RejectCall(ctx, call.ID, outsider); err != repository.ErrCallNotFound {
			t.Fatalf("uninvited rejection must be denied: %v", err)
		}
		stored, err := videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.Status != "waiting" {
			t.Fatal("uninvited rejection changed the call")
		}
		if err := videoSvc.RejectCall(ctx, call.ID, invited); err != nil {
			t.Fatal(err)
		}
		if _, err := videoSvc.JoinCall(ctx, call.ID, host, "Host"); err == nil {
			t.Fatal("rejected room issued a join token")
		}
		calls, err := videoSvc.ListCalls(ctx, invited)
		if err != nil {
			t.Fatal(err)
		}
		for _, active := range calls {
			if active.ID == call.ID {
				t.Fatal("rejected call is still active")
			}
		}
	})

	t.Run("Create and Join Call", func(t *testing.T) {
		callerID := uuid.New()
		participantID := uuid.New()

		conversationID := uuid.New().String()
		call, err := videoSvc.CreateCall(ctx, callerID, "Test Call", []uuid.UUID{participantID}, conversationID)
		if err != nil {
			t.Fatalf("failed to create call: %v", err)
		}

		if call.Status != "waiting" && call.Status != "initiating" {
			t.Errorf("unexpected status: %s", call.Status)
		}

		stored, err := videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.ConversationID != conversationID {
			t.Fatalf("conversation link was not persisted: %v, %v", stored, err)
		}

		// Join Call
		res, err := videoSvc.JoinCall(ctx, call.ID, callerID, "Caller Name")
		if err != nil {
			t.Fatalf("failed to join call: %v", err)
		}
		if res.Token == "" {
			t.Errorf("expected token to not be empty")
		}

		// Uninvited user tries to join
		uninvitedID := uuid.New()
		_, err = videoSvc.JoinCall(ctx, call.ID, uninvitedID, "Hacker")
		if err == nil {
			t.Errorf("expected error when uninvited user tries to join, got nil")
		} else if err.Error() != "user is not invited to this call" {
			t.Errorf("expected error 'user is not invited to this call', got %v", err)
		}
	})

	t.Run("Company calls are unique, reject is personal, and webhooks activate the room", func(t *testing.T) {
		convID := uuid.NewString()
		candidate, employee1, employee2 := uuid.New(), uuid.New(), uuid.New()
		results := make(chan error, 2)
		for _, host := range []uuid.UUID{employee1, employee2} {
			go func(host uuid.UUID) {
				call := &model.VideoCall{HostID: host, Title: "Group interview", ConversationID: convID, CreatorName: "Example Company"}
				results <- videoRepo.CreateCompanyCall(ctx, call, []uuid.UUID{employee1, employee2}, []uuid.UUID{employee1, employee2}, candidate, "Example Company", "", "Candidate", "")
			}(host)
		}
		successes := 0
		for i := 0; i < 2; i++ {
			if <-results == nil {
				successes++
			}
		}
		if successes != 1 {
			t.Fatalf("expected one concurrent create, got %d", successes)
		}
		created, err := videoRepo.CurrentConversationCall(ctx, convID)
		if err != nil || created == nil {
			t.Fatalf("current company call missing: %v", err)
		}

		convID = uuid.NewString()
		call := &model.VideoCall{HostID: employee1, Title: "Reject test", ConversationID: convID, CreatorName: "Example Company"}
		if err = videoRepo.CreateCompanyCall(ctx, call, []uuid.UUID{employee1, employee2}, []uuid.UUID{employee1, employee2}, candidate, "Example Company", "", "Candidate", ""); err != nil {
			t.Fatal(err)
		}
		if err = videoRepo.RejectCompanyCall(ctx, call.ID, employee2); err != nil {
			t.Fatal(err)
		}
		stored, err := videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.Status != "waiting" {
			t.Fatalf("employee reject ended the shared call: %+v %v", stored, err)
		}
		rejected, err := videoRepo.ParticipantRejected(ctx, call.ID, employee2)
		if err != nil || !rejected {
			t.Fatalf("reject was not persisted: %v %v", rejected, err)
		}
		if err = videoSvc.EndCall(ctx, call.ID, employee2); err == nil {
			t.Fatal("non-creator was allowed to end the shared call")
		}

		if err = videoRepo.HandleLiveKitParticipant(ctx, "webhook-host", call.RoomName, employee1.String(), true); err != nil {
			t.Fatal(err)
		}
		stored, err = videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.Status != "waiting" {
			t.Fatalf("same-side join activated call: %+v %v", stored, err)
		}
		if err = videoRepo.HandleLiveKitParticipant(ctx, "webhook-candidate", call.RoomName, candidate.String(), true); err != nil {
			t.Fatal(err)
		}
		stored, err = videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.Status != "active" {
			t.Fatalf("opposite-side LiveKit join did not activate call: %+v %v", stored, err)
		}
		version := stored.Version
		if err = videoRepo.HandleLiveKitParticipant(ctx, "webhook-candidate", call.RoomName, candidate.String(), true); err != nil {
			t.Fatal(err)
		}
		stored, err = videoRepo.FindByID(ctx, call.ID)
		if err != nil || stored.Version != version {
			t.Fatalf("duplicate webhook changed call version: %+v %v", stored, err)
		}
	})
}
