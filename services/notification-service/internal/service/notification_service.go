package service

import (
	"context"

	"time"

	"notification-service/internal/model"
	"notification-service/internal/repository"

	"github.com/google/uuid"
)

type NotificationService struct {
	notifRepo *repository.NotificationRepository
}

func NewNotificationService(notifRepo *repository.NotificationRepository) *NotificationService {
	return &NotificationService{notifRepo: notifRepo}
}

func (s *NotificationService) RecruitmentPreferences(ctx context.Context, userID uuid.UUID) (model.RecruitmentPreferences, error) {
	return s.notifRepo.RecruitmentPreferences(ctx, userID)
}

func (s *NotificationService) SaveRecruitmentPreferences(ctx context.Context, userID uuid.UUID, prefs model.RecruitmentPreferences, messages, videoCalls *bool) (model.RecruitmentPreferences, error) {
	return s.notifRepo.SaveRecruitmentPreferences(ctx, userID, prefs, messages, videoCalls)
}

func (s *NotificationService) List(ctx context.Context, userID uuid.UUID, notifType *string, limit int, cursorCreatedAt time.Time, cursorID string) ([]*model.Notification, error) {
	return s.notifRepo.ListByUserID(ctx, userID, notifType, limit, cursorCreatedAt, cursorID)
}

func (s *NotificationService) GetUnreadCounts(ctx context.Context, userID uuid.UUID) (repository.UnreadCounts, error) {
	return s.notifRepo.CountUnreadDetailed(ctx, userID)
}

func (s *NotificationService) GetUnreadCount(ctx context.Context, userID uuid.UUID) (int, error) {
	return s.notifRepo.CountUnread(ctx, userID)
}

func (s *NotificationService) MarkConversationAsRead(ctx context.Context, conversationID string, userID uuid.UUID) error {
	return s.notifRepo.MarkConversationAsRead(ctx, conversationID, userID)
}

func (s *NotificationService) MarkAsRead(ctx context.Context, notifID, userID uuid.UUID) error {
	return s.notifRepo.MarkAsRead(ctx, notifID, userID)
}

func (s *NotificationService) MarkAllAsRead(ctx context.Context, userID uuid.UUID) error {
	return s.notifRepo.MarkAllAsRead(ctx, userID)
}
