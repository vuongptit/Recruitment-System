package kafka

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"notification-service/internal/model"
	"notification-service/internal/repository"
	"notification-service/internal/sse"

	"github.com/google/uuid"
	"github.com/segmentio/kafka-go"
)

type Consumer struct {
	reader       *kafka.Reader
	dlqWriter    *kafka.Writer
	notifRepo    *repository.NotificationRepository
	eventRepo    *repository.ProcessedEventRepository
	sseHub       *sse.Hub
	kafkaBrokers []string
	topics       []string
}

func NewConsumer(
	brokers []string,
	groupID string,
	topics []string,
	notifRepo *repository.NotificationRepository,
	eventRepo *repository.ProcessedEventRepository,
	sseHub *sse.Hub,
) *Consumer {
	reader := kafka.NewReader(kafka.ReaderConfig{
		Brokers:        brokers,
		GroupID:        groupID,
		GroupTopics:    topics,
		MinBytes:       1,                     // Changed from 10KB to 1 byte to prevent delay
		MaxBytes:       10e6,                  // 10MB
		MaxWait:        50 * time.Millisecond, // Max wait time for a batch
		CommitInterval: time.Second,
		StartOffset:    kafka.FirstOffset,
	})

	dlqWriter := &kafka.Writer{
		Addr:         kafka.TCP(brokers...),
		Balancer:     &kafka.LeastBytes{},
		WriteTimeout: 5 * time.Second,
	}

	return &Consumer{
		reader:       reader,
		dlqWriter:    dlqWriter,
		notifRepo:    notifRepo,
		eventRepo:    eventRepo,
		sseHub:       sseHub,
		kafkaBrokers: brokers,
		topics:       topics,
	}
}

func (c *Consumer) Start(ctx context.Context) {
	log.Println("[Kafka Consumer] Starting notification event consumer loop...")
	// A consumer that joins before every subscribed topic exists can receive an
	// empty assignment and then wait indefinitely, even after the topic appears.
	// Provision and observe all topics before the first FetchMessage.
	for ctx.Err() == nil {
		if err := c.ensureTopics(ctx); err == nil {
			break
		} else {
			log.Printf("[Kafka Consumer] Waiting for subscribed topics: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Second):
		}
	}
	for {
		select {
		case <-ctx.Done():
			log.Println("[Kafka Consumer] Stopping consumer...")
			_ = c.reader.Close()
			_ = c.dlqWriter.Close()
			return
		default:
			msg, err := c.reader.FetchMessage(ctx)
			if err != nil {
				if ctx.Err() != nil {
					return
				}
				log.Printf("[Kafka Consumer] Error fetching message: %v. Retrying...", err)
				time.Sleep(time.Second)
				continue
			}

			if err := c.handleMessageWithRetry(ctx, msg, 3); err != nil {
				log.Printf("[Kafka Consumer] Failed to process message %s after 3 retries: %v. Forwarding to DLQ.", string(msg.Key), err)
				if dlqErr := c.sendToDLQ(ctx, msg); dlqErr != nil {
					log.Printf("[Kafka Consumer] DLQ write failed, not committing offset")
					time.Sleep(5 * time.Second)
					continue
				}
			}

			if err := c.reader.CommitMessages(ctx, msg); err != nil {
				log.Printf("[Kafka Consumer] Failed to commit message offset: %v", err)
			}
		}
	}
}

func (c *Consumer) ensureTopics(ctx context.Context) error {
	client := &kafka.Client{Addr: kafka.TCP(c.kafkaBrokers...), Timeout: 3 * time.Second}
	configs := make([]kafka.TopicConfig, 0, len(c.topics))
	for _, topic := range c.topics {
		partitions := 3
		if topic == "call.updated" {
			partitions = 1
		}
		configs = append(configs, kafka.TopicConfig{Topic: topic, NumPartitions: partitions, ReplicationFactor: 1})
	}
	response, err := client.CreateTopics(ctx, &kafka.CreateTopicsRequest{Topics: configs})
	if err != nil {
		return err
	}
	for _, topicErr := range response.Errors {
		if topicErr != nil && !errors.Is(topicErr, kafka.TopicAlreadyExists) {
			return topicErr
		}
	}
	metadata, err := client.Metadata(ctx, &kafka.MetadataRequest{Topics: c.topics})
	if err != nil {
		return err
	}
	ready := make(map[string]bool, len(metadata.Topics))
	for _, topic := range metadata.Topics {
		ready[topic.Name] = topic.Error == nil && len(topic.Partitions) > 0
	}
	for _, topic := range c.topics {
		if !ready[topic] {
			return fmt.Errorf("topic %s has no partitions yet", topic)
		}
	}
	return nil
}

func (c *Consumer) handleMessageWithRetry(ctx context.Context, msg kafka.Message, maxRetries int) error {
	var lastErr error
	for attempt := 1; attempt <= maxRetries; attempt++ {
		err := c.processMessage(ctx, msg)
		if err == nil {
			return nil
		}
		lastErr = err
		log.Printf("[Kafka Consumer] Attempt %d/%d failed: %v", attempt, maxRetries, err)
		time.Sleep(time.Duration(attempt) * 500 * time.Millisecond)
	}
	return lastErr
}

func (c *Consumer) processMessage(ctx context.Context, msg kafka.Message) error {
	topic := msg.Topic

	switch topic {
	case "application-events":
		return c.handleApplicationEvent(ctx, msg)
	case "interview-events":
		return c.handleInterviewEvent(ctx, msg)
	case "call.updated":
		return c.handleCallUpdated(ctx, msg)
	default:
		// Legacy: parse as generic KafkaEvent for chat/video topics
		return c.processGenericMessage(ctx, msg)
	}
}

// processGenericMessage handles the existing message.created and video.call.started events.
func (c *Consumer) processGenericMessage(ctx context.Context, msg kafka.Message) error {
	var event model.KafkaEvent
	if err := json.Unmarshal(msg.Value, &event); err != nil {
		return fmt.Errorf("malformed event json: %w", err)
	}

	if event.EventID == "" {
		return nil
	}

	// Idempotency check
	alreadyProcessed, err := c.eventRepo.IsProcessed(ctx, event.EventID)
	if err != nil {
		return err
	}
	if alreadyProcessed {
		log.Printf("[Kafka Consumer] Event %s already processed (idempotent skip)", event.EventID)
		return nil
	}

	switch event.EventType {
	case "conversation.read":
		err = c.handleConversationRead(ctx, event)
	case "message.created":
		err = c.handleMessageCreated(ctx, event)
	case "video.call.started":
		err = c.handleVideoCallStarted(ctx, event)
	case "video.call.ended":
		err = c.handleVideoCallEnded(ctx, event)
	default:
		log.Printf("[Kafka Consumer] Unknown event type: %s", event.EventType)
	}

	if err != nil {
		return err
	}

	// Mark event as processed
	return c.eventRepo.MarkProcessed(ctx, event.EventID, event.EventType)
}

// handleApplicationEvent processes events from the application-events topic.
func (c *Consumer) handleApplicationEvent(ctx context.Context, msg kafka.Message) error {
	var event model.ApplicationEvent
	if err := json.Unmarshal(msg.Value, &event); err != nil {
		return fmt.Errorf("malformed application event json: %w", err)
	}

	if event.EventID == "" {
		return nil
	}

	// Idempotency check with hash
	payloadHash := hashSHA256(msg.Value)
	alreadyProcessed, err := c.eventRepo.IsProcessed(ctx, event.EventID)
	if err != nil {
		return err
	}
	if alreadyProcessed {
		log.Printf("[Kafka Consumer] Application event %s already processed (idempotent skip)", event.EventID)
		return nil
	}

	draft := mapApplicationEvent(event)
	if draft != nil {
		notif := &model.Notification{
			ID:            uuid.New(),
			UserID:        draft.UserID,
			Type:          draft.Type,
			Title:         draft.Title,
			Body:          draft.Body,
			Metadata:      draft.Metadata,
			IsRead:        false,
			CreatedAt:     time.Now(),
			SourceTopic:   strPtr("application-events"),
			SourceEventID: strPtr(event.EventID),
		}

		created, err := c.notifRepo.CreateIfEnabled(ctx, notif)
		if err != nil {
			log.Printf("[Kafka Consumer] Error saving application notification: %v", err)
			return err
		}

		if created {
			c.sseHub.Dispatch(draft.UserID, notif)
		}
	}

	// Mark event as processed with hash
	return c.eventRepo.MarkProcessedWithHash(ctx, event.EventID, "application-events", event.ApplicationID, payloadHash)
}

// handleInterviewEvent processes events from the interview-events topic.
func (c *Consumer) handleInterviewEvent(ctx context.Context, msg kafka.Message) error {
	var event model.InterviewEvent
	if err := json.Unmarshal(msg.Value, &event); err != nil {
		return fmt.Errorf("malformed interview event json: %w", err)
	}

	if event.EventID == "" {
		return nil
	}

	// Idempotency check with hash
	payloadHash := hashSHA256(msg.Value)
	alreadyProcessed, err := c.eventRepo.IsProcessed(ctx, event.EventID)
	if err != nil {
		return err
	}
	if alreadyProcessed {
		log.Printf("[Kafka Consumer] Interview event %s already processed (idempotent skip)", event.EventID)
		return nil
	}

	draft := mapInterviewEvent(event)
	if draft != nil {
		notif := &model.Notification{
			ID:            uuid.New(),
			UserID:        draft.UserID,
			Type:          draft.Type,
			Title:         draft.Title,
			Body:          draft.Body,
			Metadata:      draft.Metadata,
			IsRead:        false,
			CreatedAt:     time.Now(),
			SourceTopic:   strPtr("interview-events"),
			SourceEventID: strPtr(event.EventID),
		}

		created, err := c.notifRepo.CreateIfEnabled(ctx, notif)
		if err != nil {
			log.Printf("[Kafka Consumer] Error saving interview notification: %v", err)
			return err
		}

		if created {
			c.sseHub.Dispatch(draft.UserID, notif)
		}
	}

	return c.eventRepo.MarkProcessedWithHash(ctx, event.EventID, "interview-events", event.InterviewID, payloadHash)
}

func (c *Consumer) handleMessageCreated(ctx context.Context, event model.KafkaEvent) error {
	log.Printf("[Kafka Consumer] Processing message.created event %s", event.EventID)
	data := event.Data
	senderIDStr, _ := data["sender_id"].(string)
	content, _ := data["content"].(string)
	convIDStr, _ := data["conversation_id"].(string)

	rawMembers, ok := data["member_ids"].([]any)
	if !ok {
		log.Printf("[Kafka Consumer] Warning: member_ids is not []any. Type is %T", data["member_ids"])
		return nil
	}

	log.Printf("[Kafka Consumer] Members: %d", len(rawMembers))

	var memberUUIDs []uuid.UUID
	for _, m := range rawMembers {
		if mStr, ok := m.(string); ok {
			if mUID, err := uuid.Parse(mStr); err == nil {
				memberUUIDs = append(memberUUIDs, mUID)
			}
		}
	}
	if len(memberUUIDs) > 1 && data["company_id"] == nil {
		c.sseHub.LinkGroup(memberUUIDs)
	}
	frame := map[string]any{
		"message_id": data["message_id"], "conversation_id": convIDStr,
		"sender_id": senderIDStr, "client_message_id": data["client_message_id"],
		"sender_name": data["sender_name"], "attachment": data["attachment"],
		"content": content, "created_at": data["created_at"], "state_version": data["state_version"],
	}
	for _, memberID := range memberUUIDs {
		if err := c.sseHub.DispatchEvent(memberID, event.EventID, "chat.message", frame); err != nil {
			return err
		}
	}
	// Chat messages are a realtime conversation event only. Chat unread state is
	// owned by the chat service and must never enter the notification inbox.
	return nil

}

func (c *Consumer) handleCallUpdated(ctx context.Context, msg kafka.Message) error {
	var envelope struct {
		EventID      string         `json:"event_id"`
		EventType    string         `json:"event_type"`
		RecipientIDs []string       `json:"recipient_ids"`
		Data         map[string]any `json:"data"`
	}
	if err := json.Unmarshal(msg.Value, &envelope); err != nil {
		return fmt.Errorf("malformed call.updated event: %w", err)
	}
	if envelope.EventID == "" {
		return fmt.Errorf("call.updated event missing event_id")
	}
	if len(envelope.RecipientIDs) == 0 {
		return fmt.Errorf("call.updated event missing recipient_ids")
	}
	already, err := c.eventRepo.IsProcessed(ctx, envelope.EventID)
	if err != nil {
		return err
	}
	if already {
		return nil
	}
	if envelope.EventType != "" && envelope.EventType != "call.updated" {
		return fmt.Errorf("unexpected call event type %q", envelope.EventType)
	}
	for _, raw := range envelope.RecipientIDs {
		uid, err := uuid.Parse(raw)
		if err != nil {
			return fmt.Errorf("invalid call.updated recipient: %w", err)
		}
		if err := c.sseHub.DispatchEvent(uid, envelope.EventID, "call.updated", envelope.Data); err != nil {
			return err
		}
	}
	return c.eventRepo.MarkProcessed(ctx, envelope.EventID, "call.updated")
}

func (c *Consumer) handleVideoCallStarted(ctx context.Context, event model.KafkaEvent) error {
	data := event.Data
	hostIDStr, _ := data["host_id"].(string)
	roomName, _ := data["room_name"].(string)
	callIDStr, _ := data["call_id"].(string)
	convIDStr, _ := data["conversation_id"].(string)

	hostID, _ := uuid.Parse(hostIDStr)
	metadataJSON, _ := json.Marshal(map[string]string{
		"call_id":         callIDStr,
		"room_name":       roomName,
		"conversation_id": convIDStr,
	})

	rawMembers, ok := data["participant_ids"].([]any)
	if !ok {
		return nil
	}

	for _, m := range rawMembers {
		mStr, ok := m.(string)
		if !ok {
			continue
		}
		pID, err := uuid.Parse(mStr)
		if err != nil || pID == hostID {
			continue
		}

		notif := &model.Notification{
			ID:            uuid.New(),
			UserID:        pID,
			Type:          model.TypeVideoCall,
			Title:         "Cuộc gọi phỏng vấn mới",
			Body:          fmt.Sprintf("Bạn có lời mời tham gia phỏng vấn phòng '%s'", roomName),
			Metadata:      metadataJSON,
			IsRead:        false,
			CreatedAt:     time.Now(),
			SourceTopic:   strPtr("video.call.started"),
			SourceEventID: strPtr(event.EventID),
		}

		created, err := c.notifRepo.CreateIfEnabled(ctx, notif)
		if err != nil {
			return err
		}
		if !created {
			continue
		}

		if c.sseHub.IsUserConnected(pID) {
			c.sseHub.Dispatch(pID, notif)
		} else {
			// Notify caller that receiver is offline
			offlineNotif := &model.Notification{
				ID:        uuid.New(),
				UserID:    hostID,
				Type:      "VIDEO_CALL_OFFLINE",
				Title:     "Người dùng không trực tuyến",
				Body:      "Người nhận hiện không trực tuyến để nhận cuộc gọi.",
				Metadata:  metadataJSON,
				IsRead:    false,
				CreatedAt: time.Now(),
			}
			c.sseHub.Dispatch(hostID, offlineNotif)
		}
	}

	return nil
}

func (c *Consumer) handleVideoCallEnded(ctx context.Context, event model.KafkaEvent) error {
	data := event.Data
	callIDStr, _ := data["call_id"].(string)
	convIDStr, _ := data["conversation_id"].(string)

	rawMembers, ok := data["participant_ids"].([]any)
	if !ok || len(rawMembers) == 0 {
		return nil
	}

	metadataJSON, _ := json.Marshal(map[string]string{
		"call_id":         callIDStr,
		"conversation_id": convIDStr,
	})

	for _, m := range rawMembers {
		mStr, ok := m.(string)
		if !ok {
			continue
		}
		pID, err := uuid.Parse(mStr)
		if err != nil {
			continue
		}

		notif := &model.Notification{
			SourceTopic: strPtr("video.call.ended"), SourceEventID: strPtr(event.EventID),
			ID:        uuid.New(),
			UserID:    pID,
			Type:      "VIDEO_CALL_ENDED",
			Title:     "Cuộc gọi video đã kết thúc",
			Body:      fmt.Sprintf("[CALL_ENDED] %s", callIDStr),
			Metadata:  metadataJSON,
			IsRead:    true,
			CreatedAt: time.Now(),
		}

		// Dispatch via SSE
		c.sseHub.Dispatch(pID, notif)
	}

	return nil
}

func (c *Consumer) sendToDLQ(ctx context.Context, msg kafka.Message) error {
	dlqTopic := fmt.Sprintf("%s.dlq", msg.Topic)
	err := c.dlqWriter.WriteMessages(ctx, kafka.Message{
		Topic: dlqTopic,
		Key:   msg.Key,
		Value: msg.Value,
		Headers: append(msg.Headers, kafka.Header{
			Key:   "dlq_timestamp",
			Value: []byte(time.Now().Format(time.RFC3339)),
		}),
	})
	if err != nil {
		log.Printf("[Kafka DLQ] Error sending message to DLQ %s: %v", dlqTopic, err)
		return err
	} else {
		log.Printf("[Kafka DLQ] Successfully moved failed message to %s", dlqTopic)
		return nil
	}
}

func hashSHA256(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func strPtr(s string) *string {
	return &s
}

func chatEventVersion(data map[string]any) int64 {
	switch v := data["state_version"].(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	case json.Number:
		n, _ := v.Int64()
		return n
	}
	return 0
}
func (c *Consumer) handleConversationRead(ctx context.Context, event model.KafkaEvent) error {
	data := event.Data
	readerStr, _ := data["user_id"].(string)
	if readerStr == "" {
		if side, ok := data["read_side_user_ids"].([]any); ok && len(side) > 0 {
			readerStr, _ = side[0].(string)
		}
	}
	convID, _ := data["conversation_id"].(string)
	reader, err := uuid.Parse(readerStr)
	if err != nil || convID == "" {
		return fmt.Errorf("invalid read event identity")
	}
	var lastID *uuid.UUID
	if raw, ok := data["last_message_id"].(string); ok && raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return err
		}
		lastID = &id
	}
	readers := []uuid.UUID{reader}
	if side, ok := data["read_side_user_ids"].([]any); ok {
		readers = []uuid.UUID{}
		for _, raw := range side {
			if value, ok := raw.(string); ok {
				if id, err := uuid.Parse(value); err == nil {
					readers = append(readers, id)
				}
			}
		}
	}
	conversationIDs := []string{convID}
	if aliases, ok := data["legacy_ids"].([]any); ok {
		for _, raw := range aliases {
			if value, ok := raw.(string); ok {
				if _, err := uuid.Parse(value); err == nil {
					conversationIDs = append(conversationIDs, value)
				}
			}
		}
	}
	for _, id := range readers {
		for _, conversationID := range conversationIDs {
			fresh, err := c.notifRepo.ApplyChatRead(ctx, id, conversationID, chatEventVersion(data), lastID)
			if err != nil {
				return err
			}
			_ = fresh
		}
	}
	members, _ := data["member_ids"].([]any)
	for _, raw := range members {
		if value, ok := raw.(string); ok {
			if id, err := uuid.Parse(value); err == nil {
				if err := c.sseHub.DispatchEvent(id, event.EventID, "conversation.read", data); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
