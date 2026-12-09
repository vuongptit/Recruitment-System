package kafka

import (
	"fmt"
	"regexp"
	"strings"
)

var callMarker = regexp.MustCompile(`(?i)^\[CALL_(STARTED|ACCEPTED|REJECTED|ENDED)\] ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`)

type callSignal struct{ action, id string }

func parseCallMarker(content string) *callSignal {
	match := callMarker.FindStringSubmatch(strings.TrimSpace(content))
	if match == nil {
		return nil
	}
	return &callSignal{action: strings.ToUpper(match[1]), id: strings.ToLower(match[2])}
}

// Notification/email copy must never expose chat control markers or room IDs.
// Keep those in metadata so signaling and navigation do not depend on UI text.
func chatNotificationCopy(content, senderName string) (string, string, *callSignal) {
	if call := parseCallMarker(content); call != nil {
		switch call.action {
		case "STARTED":
			return "Cuộc gọi video", "Bạn có lời mời tham gia cuộc gọi video.", call
		case "ACCEPTED":
			return "Đã chấp nhận cuộc gọi", "Đối phương đã chấp nhận cuộc gọi video.", call
		case "REJECTED":
			return "Cuộc gọi không được kết nối", "Cuộc gọi đã bị từ chối hoặc không được trả lời.", call
		case "ENDED":
			return "Cuộc gọi video đã kết thúc", "Cuộc gọi đã kết thúc.", call
		}
	}
	title := "Tin nhắn mới"
	if senderName != "" {
		title = fmt.Sprintf("Tin nhắn mới từ %s", senderName)
	}
	runes := []rune(content)
	if len(runes) > 100 {
		content = string(runes[:97]) + "..."
	}
	return title, content, nil
}
