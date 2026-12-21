package service

import (
	"context"
	"github.com/google/uuid"
)

// PresencePeers authorizes the conversation without loading profile identities.
func (s *ChatService) PresencePeers(ctx context.Context, conversationID, userID uuid.UUID) ([]uuid.UUID, error) {
	id, err := s.convRepo.CanonicalID(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	_, members, err := s.participant(ctx, id, userID)
	if err != nil {
		return nil, err
	}
	company, candidate, err := s.convRepo.CompanyParticipant(ctx, id)
	if err != nil {
		return nil, err
	}
	if company != uuid.Nil && userID != candidate {
		return []uuid.UUID{candidate}, nil
	}
	peers := make([]uuid.UUID, 0, len(members))
	for _, member := range members {
		if member != userID {
			peers = append(peers, member)
		}
	}
	return peers, nil
}
