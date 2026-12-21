package livekit

import (
	"context"
	"errors"
	"fmt"
	"log"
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
}

func NewTokenIssuer(url, apiKey, apiSecret string) *TokenIssuer {
	if strings.Contains(apiKey, "placeholder") || apiKey == "" {
		log.Println("[LiveKit] NOTICE: Running with placeholder credentials. When ready for actual video/audio streams, update LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in .env.")
	}
	return &TokenIssuer{
		livekitURL: url,
		apiKey:     apiKey,
		apiSecret:  apiSecret,
	}
}

func (ti *TokenIssuer) LiveKitURL() string {
	return ti.livekitURL
}

func (ti *TokenIssuer) GenerateJoinToken(roomName, identity, name, metadata string) (string, error) {
	apiKey := ti.apiKey
	apiSecret := ti.apiSecret

	if apiKey == "" || strings.Contains(apiKey, "placeholder") {
		return "", fmt.Errorf("LiveKit API key is not configured")
	}

	at := auth.NewAccessToken(apiKey, apiSecret)
	grant := &auth.VideoGrant{
		RoomJoin: true,
		Room:     roomName,
	}

	at.AddGrant(grant).
		SetIdentity(identity).
		SetName(name).
		SetValidFor(2 * time.Hour)
	if strings.TrimSpace(metadata) != "" {
		at.SetMetadata(metadata)
	}

	jwtToken, err := at.ToJWT()
	if err != nil {
		return "", fmt.Errorf("failed to generate livekit token: %w", err)
	}

	return jwtToken, nil
}

type adminTransport struct {
	base           http.RoundTripper
	apiKey, secret string
	grant          *auth.VideoGrant
}

func (t *adminTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	at := auth.NewAccessToken(t.apiKey, t.secret).
		AddGrant(t.grant.Clone()).
		SetIdentity("video-service").
		SetName("video-service").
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
		return nil, fmt.Errorf("LiveKit admin credentials are not configured")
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

func (ti *TokenIssuer) RemoveParticipant(ctx context.Context, roomName, identity string) error {
	svc, err := ti.roomService(&auth.VideoGrant{
		RoomAdmin: true,
		Room:      roomName,
	})
	if err != nil {
		return err
	}
	_, err = svc.RemoveParticipant(ctx, &lk.RoomParticipantIdentity{Room: roomName, Identity: identity})
	if isTwirpNotFound(err) {
		return nil
	}
	return err
}

func (ti *TokenIssuer) RoomParticipants(ctx context.Context, roomName string) ([]string, error) {
	svc, err := ti.roomService(&auth.VideoGrant{
		RoomAdmin: true,
		Room:      roomName,
	})
	if err != nil {
		return nil, err
	}
	response, err := svc.ListParticipants(ctx, &lk.ListParticipantsRequest{Room: roomName})
	if err != nil {
		if isTwirpNotFound(err) {
			return []string{}, nil
		}
		return nil, err
	}
	out := []string{}
	for _, participant := range response.GetParticipants() {
		if participant != nil {
			out = append(out, participant.GetIdentity())
		}
	}
	return out, nil
}

func (ti *TokenIssuer) WebhookKeyProvider() auth.KeyProvider {
	return auth.NewSimpleKeyProvider(ti.apiKey, ti.apiSecret)
}
