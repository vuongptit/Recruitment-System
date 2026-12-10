package kafka

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"log"
	"strings"
	"time"

	"chat-service/internal/repository"

	kafkago "github.com/segmentio/kafka-go"
)

type bootstrapEvent struct {
	Type      string `json:"type"`
	EventID   string `json:"eventId"`
	Watermark string `json:"watermark"`
}

func validWatermark(value string) error { version,err:=strconv.ParseInt(value,10,64);if err!=nil||version<0{return errors.New("invalid watermark")};return nil }

func RunCompanyIdentityConsumer(ctx context.Context, brokers []string, repo *repository.ConversationRepository) {
	clean := make([]string, 0, len(brokers))
	for _, broker := range brokers {
		if broker = strings.TrimSpace(broker); broker != "" {
			clean = append(clean, broker)
		}
	}
	if len(clean) == 0 {
		log.Printf("[company projection] Kafka brokers missing; projection consumer disabled")
		return
	}
	reader := kafkago.NewReader(kafkago.ReaderConfig{Brokers: clean, Topic: "company.chat-identity.v1", GroupID: "chat-company-identity-v1", MinBytes: 1, MaxBytes: 10 << 20})
	defer reader.Close()
	for {
		message, err := reader.FetchMessage(ctx)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("[company projection] read failed: %v", err)
			continue
		}
		var head bootstrapEvent
		var applyErr error
		if json.Unmarshal(message.Value, &head) == nil && head.Type == "company.chat-identity.bootstrap-complete" {
			if head.EventID == "" || head.Watermark == "" {
				applyErr = errors.New("invalid company bootstrap marker")
				_ = repo.MarkCompanyBootstrapUnavailable(ctx)
				return
			}
			if watermarkErr:=validWatermark(head.Watermark);watermarkErr!=nil {log.Printf("[company projection] invalid bootstrap watermark: %v",watermarkErr);_=repo.MarkCompanyBootstrapUnavailable(ctx);return}
			applyErr = repo.MarkBootstrapEvent(ctx, head.Watermark)
		} else {
			event, decodeErr := repository.DecodeCompanySnapshot(message.Value)
			if decodeErr != nil {
				log.Printf("[company projection] invalid event; stopping consumer to fail closed: %v", decodeErr)
				if markErr := repo.MarkCompanyBootstrapUnavailable(ctx); markErr != nil {
					log.Printf("[company projection] failed to close projection gate: %v", markErr)
				}
				return
			}
			applyErr = repo.ApplyCompanySnapshot(ctx, event)
		}
		if applyErr != nil {
			log.Printf("[company projection] apply failed; will retry same offset: %v", applyErr)
			time.Sleep(time.Second)
			continue
		}
		if err = reader.CommitMessages(ctx, message); err != nil {
			log.Printf("[company projection] commit failed; event may replay: %v", err)
		}
	}
}
