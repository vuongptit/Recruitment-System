package model

import (
	"time"

	"github.com/google/uuid"
)

type Conversation struct {
	StateVersion int64                 `json:"state_version"`
	ReadLast     bool                  `json:"read_last"`
	UnreadCount  int                   `json:"unread_count"`
	ReadStates   []ReadState           `json:"read_states"`
	ID           uuid.UUID             `json:"id"`
	Title        string                `json:"title"`
	IsGroup      bool                  `json:"is_group"`
	Members      []uuid.UUID           `json:"members,omitempty"`
	AvatarURL    string                `json:"avatar_url,omitempty"`
	Counterpart  *ConversationIdentity `json:"counterpart,omitempty"`
	CreatedAt    time.Time             `json:"created_at"`
	UpdatedAt    time.Time             `json:"updated_at"`
}

// A viewer-specific, minimal projection. Never persist it as the shared title.
type ConversationIdentity struct {
	UserID      uuid.UUID  `json:"user_id"`
	Kind        string     `json:"kind"`
	DisplayName string     `json:"display_name"`
	AvatarURL   string     `json:"avatar_url,omitempty"`
	CompanyID   *uuid.UUID `json:"company_id,omitempty"`
}

type ConversationMember struct {
	ReadLast       bool       `json:"read_last"`
	LastMessageID  *uuid.UUID `json:"last_message_id"`
	StateVersion   int64      `json:"state_version"`
	ReadAt         *time.Time `json:"read_at,omitempty"`
	ConversationID uuid.UUID  `json:"conversation_id"`
	UserID         uuid.UUID  `json:"user_id"`
	Role           string     `json:"role"`
	JoinedAt       time.Time  `json:"joined_at"`
}

type Message struct {
	StateVersion    int64     `json:"state_version"`
	ID              uuid.UUID `json:"id"`
	ConversationID  uuid.UUID `json:"conversation_id"`
	SenderID        uuid.UUID `json:"sender_id"`
	ClientMessageID uuid.UUID `json:"client_message_id"`
	Content         string    `json:"content"`
	CreatedAt       time.Time `json:"created_at"`
}

type ReadState struct {
	ConversationID uuid.UUID  `json:"conversation_id"`
	UserID         uuid.UUID  `json:"user_id"`
	ReadLast       bool       `json:"read_last"`
	LastMessageID  *uuid.UUID `json:"last_message_id"`
	StateVersion   int64      `json:"state_version"`
	ReadAt         *time.Time `json:"read_at,omitempty"`
	DisplayName    string     `json:"display_name,omitempty"`
	AvatarURL      string     `json:"avatar_url,omitempty"`
}

type KafkaEvent struct {
	EventID      string         `json:"event_id"`
	EventType    string         `json:"event_type"`
	AggregateKey string         `json:"aggregate_key"`
	AggregateID  string         `json:"aggregate_id"`
	CreatedAt    time.Time      `json:"created_at"`
	Data         map[string]any `json:"data"`
}
