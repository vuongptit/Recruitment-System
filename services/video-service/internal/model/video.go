package model

import (
	"time"

	"github.com/google/uuid"
)

type VideoCall struct {
	ID               uuid.UUID         `json:"id"`
	RoomName         string            `json:"room_name"`
	HostID           uuid.UUID         `json:"host_id"`
	Title            string            `json:"title"`
	Status           string            `json:"status"` // waiting, active, ended
	ConversationID   string            `json:"conversation_id"`
	CallType         string            `json:"call_type"`
	StartedAt        time.Time         `json:"started_at"`
	EndedAt          *time.Time        `json:"ended_at,omitempty"`
	CreatedAt        time.Time         `json:"created_at"`
	Version          int64             `json:"version"`
	CreatorName      string            `json:"creator_name"`
	CreatorAvatarURL string            `json:"creator_avatar_url"`
	Caller           DisplayIdentity   `json:"caller"`
	Participants     []CallParticipant `json:"participants"`
	ParticipantCount int               `json:"participant_count"`
	CanJoin          bool              `json:"can_join"`
	CanEnd           bool              `json:"can_end"`
	CanReject        bool              `json:"can_reject"`
}

type DisplayIdentity struct {
	DisplayName string `json:"display_name"`
	AvatarURL   string `json:"avatar_url"`
}
type CallParticipant struct {
	DisplayIdentity
	Side     string `json:"side"`
	Joined   bool   `json:"joined"`
	Rejected bool   `json:"rejected"`
}

type VideoCallParticipant struct {
	CallID   uuid.UUID  `json:"call_id"`
	UserID   uuid.UUID  `json:"user_id"`
	JoinedAt time.Time  `json:"joined_at"`
	LeftAt   *time.Time `json:"left_at,omitempty"`
}

type KafkaEvent struct {
	EventID      string         `json:"event_id"`
	EventType    string         `json:"event_type"`
	AggregateKey string         `json:"aggregate_key"`
	AggregateID  string         `json:"aggregate_id"`
	CreatedAt    time.Time      `json:"created_at"`
	Data         map[string]any `json:"data"`
}
