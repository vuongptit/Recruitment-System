package service

import (
	"chat-service/internal/model"
	"context"
	"github.com/google/uuid"
)

// TypingAudience uses the same current membership checks as sending a message.
func (s *ChatService) TypingAudience(ctx context.Context, conversation, actor uuid.UUID) (uuid.UUID, []uuid.UUID, uuid.UUID, uuid.UUID, string, error) {
	id, err := s.convRepo.CanonicalID(ctx, conversation)
	if err != nil {
		return id, nil, uuid.Nil, uuid.Nil, "", err
	}
	_, recipients, err := s.participant(ctx, id, actor)
	if err != nil {
		return id, nil, uuid.Nil, uuid.Nil, "", err
	}
	company, candidate, err := s.convRepo.CompanyParticipant(ctx, id)
	name := ""
	if err == nil && s.identities != nil {
		if company != uuid.Nil && actor != candidate {
			name = s.convRepo.CompanyMemberName(ctx, actor)
		} else {
			m := &model.Message{SenderID: actor}
			s.identities.EnrichMessages(ctx, []*model.Message{m})
			name = m.SenderName
		}
	}
	return id, recipients, company, candidate, name, err
}
