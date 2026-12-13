package livekit

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/livekit/protocol/auth"
	lk "github.com/livekit/protocol/livekit"
	"github.com/twitchtv/twirp"
)

type TokenIssuer struct {
	livekitURL string
	apiKey     string
	apiSecret  string
	ttl        time.Duration
}

func NewTokenIssuer(url, apiKey, apiSecret string) *TokenIssuer {
	if strings.TrimSpace(url) == "" {
		url = "ws://localhost:7880"
	}
	if strings.TrimSpace(apiKey) == "" || strings.Contains(apiKey, "placeholder") {
		apiKey = "devkey"
	}
	if strings.TrimSpace(apiSecret) == "" || strings.Contains(apiSecret, "placeholder") {
		apiSecret = "secret01234567890123456789012345"
	}
	return &TokenIssuer{
		livekitURL: strings.TrimSpace(url),
		apiKey:     strings.TrimSpace(apiKey),
		apiSecret:  strings.TrimSpace(apiSecret),
		ttl:        4 * time.Hour,
	}
}

func (ti *TokenIssuer) LiveKitURL() string {
	return ti.livekitURL
}

func (ti *TokenIssuer) GenerateJoinToken(roomName, identity, name, metadata string, validFor time.Duration) (string, error) {
	if strings.TrimSpace(roomName) == "" || strings.TrimSpace(identity) == "" {
		return "", fmt.Errorf("roomName and identity are required")
	}
	if validFor <= 0 {
		validFor = 2 * time.Hour
	}

	at := auth.NewAccessToken(ti.apiKey, ti.apiSecret)
	canPublish := true
	canSubscribe := true
	canPublishData := true
	grant := &auth.VideoGrant{
		RoomJoin:       true,
		Room:           roomName,
		CanPublish:     &canPublish,
		CanSubscribe:   &canSubscribe,
		CanPublishData: &canPublishData,
	}

	at.AddGrant(grant).
		SetIdentity(identity).
		SetName(name).
		SetMetadata(metadata).
		SetValidFor(validFor)

	jwtToken, err := at.ToJWT()
	if err != nil {
		return "", fmt.Errorf("generating livekit token: %w", err)
	}
	return jwtToken, nil
}

func (ti *TokenIssuer) IssueToken(roomName, identity, displayName, avatarURL, role string) (string, error) {
	metaBytes, _ := json.Marshal(map[string]string{
		"avatar_url": avatarURL,
		"role":       role,
	})
	return ti.GenerateJoinToken(roomName, identity, displayName, string(metaBytes), ti.ttl)
}

type adminTransport struct {
	base           http.RoundTripper
	apiKey, secret string
	grant          *auth.VideoGrant
}

func (t *adminTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	at := auth.NewAccessToken(t.apiKey, t.secret).
		AddGrant(t.grant.Clone()).
		SetIdentity("interview-service").
		SetName("interview-service").
		SetValidFor(time.Minute)
	token, err := at.ToJWT()
	if err != nil {
		return nil, err
	}
	clone := req.Clone(req.Context())
	clone.Header = req.Header.Clone()
	clone.Header.Set("Authorization", "Bearer "+token)
	return t.base.RoundTrip(clone)
}

func (ti *TokenIssuer) roomService(grant *auth.VideoGrant) (lk.RoomService, error) {
	if ti.apiKey == "" || ti.apiSecret == "" {
		return nil, fmt.Errorf("livekit admin credentials are not configured")
	}
	base := strings.TrimRight(ti.livekitURL, "/")
	switch {
	case strings.HasPrefix(base, "wss://"):
		base = "https://" + strings.TrimPrefix(base, "wss://")
	case strings.HasPrefix(base, "ws://"):
		base = "http://" + strings.TrimPrefix(base, "ws://")
	case strings.HasPrefix(base, "http://"), strings.HasPrefix(base, "https://"):
	default:
		base = "http://" + base
	}
	return lk.NewRoomServiceProtobufClient(base, &http.Client{
		Timeout: 5 * time.Second,
		Transport: &adminTransport{
			base:   http.DefaultTransport,
			apiKey: ti.apiKey,
			secret: ti.apiSecret,
			grant:  grant,
		},
	}), nil
}

func isTwirpNotFound(err error) bool {
	var twErr twirp.Error
	return errors.As(err, &twErr) && twErr.Code() == twirp.NotFound
}

// CloseRoom terminates an active LiveKit interview room and disconnects all participants.
func (ti *TokenIssuer) CloseRoom(ctx context.Context, roomName string) error {
	svc, err := ti.roomService(&auth.VideoGrant{
		RoomCreate: true,
		RoomAdmin:  true,
		Room:       roomName,
	})
	if err != nil {
		return err
	}
	_, err = svc.DeleteRoom(ctx, &lk.DeleteRoomRequest{Room: roomName})
	if isTwirpNotFound(err) {
		return nil
	}
	return err
}
