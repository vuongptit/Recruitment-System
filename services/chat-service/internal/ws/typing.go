package ws

import (
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"log"
	"strconv"
	"strings"
	"time"
)

const typingChannel = "chat:typing:v1"
const connectionLifecycleChannel = "chat:connection:lifecycle:v1"

type typingEvent struct {
	Type           string      `json:"type"`
	ConversationID uuid.UUID   `json:"conversation_id"`
	UserID         uuid.UUID   `json:"user_id"`
	ConnectionID   uuid.UUID   `json:"connection_id"`
	Sequence       uint64      `json:"sequence"`
	Name           string      `json:"display_name"`
	CompanyID      uuid.UUID   `json:"company_id"`
	CandidateID    uuid.UUID   `json:"candidate_id"`
	Recipients     []uuid.UUID `json:"recipients"`
	ExpiresAt      time.Time   `json:"expires_at"`
	Origin         uuid.UUID   `json:"origin"`
}

type TypingState struct {
	Type           string      `json:"type"`
	ConversationID uuid.UUID   `json:"conversation_id"`
	UserID         uuid.UUID   `json:"user_id"`
	ConnectionID   uuid.UUID   `json:"connection_id"`
	Sequence       uint64      `json:"sequence"`
	DisplayName    string      `json:"display_name"`
	CompanyID      uuid.UUID   `json:"company_id"`
	CandidateID    uuid.UUID   `json:"candidate_id"`
	Recipients     []uuid.UUID `json:"recipients"`
	ExpiresAt      time.Time   `json:"expires_at"`
}

type connectionLifecycle struct {
	UserID       uuid.UUID `json:"user_id"`
	ConnectionID uuid.UUID `json:"connection_id"`
	Connected    bool      `json:"connected"`
}

func (h *Hub) PublishTyping(typ string, conversationID, userID, connectionID, companyID, candidateID uuid.UUID, sequence uint64, name string, recipients []uuid.UUID) {
	if typ != "typing_start" && typ != "typing_stop" {
		return
	}
	h.publishTyping(typingEvent{Type: typ, ConversationID: conversationID, UserID: userID, ConnectionID: connectionID, Sequence: sequence, Name: name, CompanyID: companyID, CandidateID: candidateID, Recipients: recipients, ExpiresAt: time.Now().Add(8 * time.Second)})
}

// Each instance owns its sockets; Redis only transports ephemeral events.
func (h *Hub) EnableTypingBroker(ctx context.Context, client *redis.Client) {
	h.redis = client
	sub := client.Subscribe(ctx, typingChannel, connectionLifecycleChannel)
	go func() {
		defer sub.Close()
		for {
			select {
			case <-ctx.Done():
				return
			case message, ok := <-sub.Channel():
				if !ok {
					return
				}
				if message.Channel == connectionLifecycleChannel {
					h.handleTypingConnectionLifecycle(ctx, client, []byte(message.Payload))
					continue
				}
				var event typingEvent
				if json.Unmarshal([]byte(message.Payload), &event) == nil && event.Origin != h.instance {
					h.deliverTyping(event)
				}
			}
		}
	}()
}

func (h *Hub) handleTypingConnectionLifecycle(parent context.Context, client *redis.Client, data []byte) {
	var lifecycle connectionLifecycle
	if json.Unmarshal(data, &lifecycle) != nil || lifecycle.UserID == uuid.Nil || lifecycle.ConnectionID == uuid.Nil {
		return
	}
	activeKey := "chat:typing:active:" + lifecycle.UserID.String() + ":" + lifecycle.ConnectionID.String()
	stopKey := "chat:typing:lifecycle-stop:" + lifecycle.UserID.String() + ":" + lifecycle.ConnectionID.String()
	if lifecycle.Connected {
		_ = client.Del(parent, stopKey).Err()
		return
	}
	ctx, cancel := context.WithTimeout(parent, time.Second)
	defer cancel()
	leases, err := client.ZRangeByScore(ctx, "presence:leases:"+lifecycle.UserID.String(), &redis.ZRangeBy{Min: strconv.FormatInt(time.Now().UnixMilli(), 10), Max: "+inf"}).Result()
	if err != nil {
		log.Printf("[typing] presence lease check unavailable: %v", err)
		return
	}
	suffix := ":" + lifecycle.ConnectionID.String()
	for _, lease := range leases {
		if strings.HasSuffix(lease, suffix) {
			return
		}
	}
	won, err := client.SetNX(ctx, stopKey, "1", 45*time.Second).Result()
	if err != nil || !won {
		return
	}
	value, err := client.Get(ctx, activeKey).Bytes()
	if err != nil {
		return
	}
	var state TypingState
	if json.Unmarshal(value, &state) != nil || state.UserID != lifecycle.UserID || state.ConnectionID != lifecycle.ConnectionID {
		return
	}
	removed, err := client.Eval(ctx, `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end`, []string{activeKey}, string(value)).Int()
	if err != nil || removed == 0 {
		return
	}
	event := typingEvent{Type: "typing_stop", ConversationID: state.ConversationID, UserID: state.UserID, ConnectionID: state.ConnectionID, Sequence: state.Sequence, Name: state.DisplayName, CompanyID: state.CompanyID, CandidateID: state.CandidateID, Recipients: state.Recipients, ExpiresAt: time.Now().Add(8 * time.Second)}
	h.publishTyping(event)
}

func (h *Hub) publishTyping(event typingEvent) {
	event.Origin = h.instance
	h.deliverTyping(event)
	if h.redis != nil {
		data, _ := json.Marshal(event)
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		if err := h.redis.Publish(ctx, typingChannel, data).Err(); err != nil {
			log.Printf("[typing] publish unavailable: %v", err)
		}
	}
}

func (h *Hub) deliverTyping(event typingEvent) {
	if time.Now().After(event.ExpiresAt) {
		return
	}
	for _, id := range event.Recipients {
		if id == event.UserID {
			continue
		}
		payload := map[string]any{"type": event.Type, "conversation_id": event.ConversationID, "connection_id": event.ConnectionID, "sequence": event.Sequence, "expires_at": event.ExpiresAt, "user_id": event.UserID, "display_name": event.Name}
		if event.CompanyID != uuid.Nil && id == event.CandidateID && event.UserID != event.CandidateID {
			delete(payload, "user_id")
			delete(payload, "display_name")
			payload["company_id"] = event.CompanyID
		}
		h.BroadcastToUsers([]uuid.UUID{id}, payload)
	}
}

func (c *Client) stopTyping() {
	if c.typing == nil {
		return
	}
	event := *c.typing
	c.sequence++
	event.Sequence = c.sequence
	event.Type = "typing_stop"
	event.ExpiresAt = time.Now().Add(8 * time.Second)
	c.typing = nil
	c.Hub.publishTyping(event)
}

func (c *Client) handleTyping(in ClientMessage) {
	if in.Type == "typing_stop" {
		c.stopTyping()
		return
	}
	if in.ConversationID == uuid.Nil || time.Since(c.lastTyping) < time.Second {
		return
	}
	c.lastTyping = time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	id, recipients, company, candidate, name, err := c.chatService.TypingAudience(ctx, in.ConversationID, c.UserID)
	if err != nil {
		c.stopTyping()
		return
	}
	if c.typing != nil && c.typing.ConversationID != id {
		c.stopTyping()
	}
	c.sequence++
	event := typingEvent{Type: "typing_start", ConversationID: id, UserID: c.UserID, ConnectionID: c.ID, Sequence: c.sequence, Name: name, CompanyID: company, CandidateID: candidate, Recipients: recipients, ExpiresAt: time.Now().Add(8 * time.Second)}
	c.typing = &event
	c.Hub.publishTyping(event)
}
