package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"video-service/internal/model"

	"github.com/google/uuid"
	"github.com/lib/pq"
)

var ErrCallNotFound = errors.New("video call not found")
var ErrNotInvited = errors.New("user is not invited to this call")

type VideoRepository struct {
	db *sql.DB
}

func NewVideoRepository(db *sql.DB) *VideoRepository {
	return &VideoRepository{db: db}
}

func (r *VideoRepository) CreateCompanyCall(ctx context.Context, call *model.VideoCall, staff, notifyRecipients []uuid.UUID, candidateID uuid.UUID, companyName, companyAvatar, candidateName, candidateAvatar string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	call.ID = uuid.New()
	call.RoomName = "interview_" + call.ID.String()
	call.Status = "waiting"
	call.CallType = "company"
	call.StartedAt, call.CreatedAt = time.Now().UTC(), time.Now().UTC()
	call.Version = 1
	deadline := call.CreatedAt.Add(45 * time.Second)
	_, err = tx.ExecContext(ctx, `INSERT INTO video_calls(id,room_name,host_id,title,status,started_at,created_at,conversation_id,version,creator_name,creator_avatar_url,reject_deadline,call_type)
	VALUES($1,$2,$3,$4,'waiting',$5,$5,$6,1,$7,$8,$9,'company')`, call.ID, call.RoomName, call.HostID, call.Title, call.CreatedAt, call.ConversationID, call.CreatorName, call.CreatorAvatarURL, deadline)
	if err != nil {
		return err
	}
	seen := map[uuid.UUID]bool{}
	participants := []map[string]string{}
	for _, id := range append(staff, candidateID) {
		if id == uuid.Nil || seen[id] {
			continue
		}
		seen[id] = true
		name, avatar, candidate, side := companyName, companyAvatar, false, "company"
		if id == candidateID {
			name, avatar, candidate, side = candidateName, candidateAvatar, true, "candidate"
		}
		_ = side
		_, err = tx.ExecContext(ctx, `INSERT INTO video_call_participants(call_id,user_id,joined_at,left_at,display_name,avatar_url,is_candidate) VALUES($1,$2,NULL,NULL,$3,$4,$5)`, call.ID, id, name, avatar, candidate)
		if err != nil {
			return err
		}
		side = "company"
		if candidate {
			side = "candidate"
		}
		participants = append(participants, map[string]string{"display_name": name, "avatar_url": avatar, "side": side})
	}
	callerName, callerAvatar := candidateName, candidateAvatar
	if call.HostID == candidateID {
		callerName, callerAvatar = companyName, companyAvatar
	}
	recipients := append(append([]uuid.UUID{}, notifyRecipients...), candidateID)
	payload, _ := json.Marshal(map[string]any{"event_id": uuid.NewString(), "event_type": "call.updated", "recipient_ids": recipients, "data": map[string]any{"call_id": call.ID, "id": call.ID, "conversation_id": call.ConversationID, "version": call.Version, "status": call.Status, "creator_name": call.CreatorName, "creator_avatar_url": call.CreatorAvatarURL, "caller": map[string]string{"display_name": callerName, "avatar_url": callerAvatar}, "participants": participants, "participant_count": 0}})
	if _, err = tx.ExecContext(ctx, `INSERT INTO video_outbox(event_type,aggregate_id,recipients,payload) VALUES('call.updated',$1,$2,$3)`, call.ID, pq.Array(recipients), payload); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *VideoRepository) CurrentConversationCall(ctx context.Context, convID string) (*model.VideoCall, error) {
	var c model.VideoCall
	err := r.db.QueryRowContext(ctx, `SELECT id,room_name,host_id,title,status,started_at,ended_at,created_at,conversation_id,version,creator_name,creator_avatar_url,call_type FROM video_calls WHERE conversation_id=$1 AND call_type='company' AND status IN ('waiting','active')`, convID).Scan(&c.ID, &c.RoomName, &c.HostID, &c.Title, &c.Status, &c.StartedAt, &c.EndedAt, &c.CreatedAt, &c.ConversationID, &c.Version, &c.CreatorName, &c.CreatorAvatarURL, &c.CallType)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *VideoRepository) ConversationInvitations(ctx context.Context, userID uuid.UUID) ([]*model.VideoCall, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT c.id,c.room_name,c.host_id,c.title,c.status,c.started_at,c.ended_at,c.created_at,c.conversation_id,c.version,c.creator_name,c.creator_avatar_url,c.call_type FROM video_calls c JOIN video_call_participants p ON p.call_id=c.id WHERE p.user_id=$1 AND c.host_id<>$1 AND p.joined_at IS NULL AND p.rejected_at IS NULL AND c.call_type='company' AND c.status IN ('waiting','active') ORDER BY c.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*model.VideoCall{}
	for rows.Next() {
		var c model.VideoCall
		if err := rows.Scan(&c.ID, &c.RoomName, &c.HostID, &c.Title, &c.Status, &c.StartedAt, &c.EndedAt, &c.CreatedAt, &c.ConversationID, &c.Version, &c.CreatorName, &c.CreatorAvatarURL, &c.CallType); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	return out, rows.Err()
}

func (r *VideoRepository) CallParticipants(ctx context.Context, callID uuid.UUID) ([]model.CallParticipant, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT display_name,avatar_url,is_candidate,(joined_at IS NOT NULL AND left_at IS NULL),rejected_at IS NOT NULL FROM video_call_participants WHERE call_id=$1 ORDER BY is_candidate,display_name`, callID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.CallParticipant{}
	for rows.Next() {
		var p model.CallParticipant
		var candidate bool
		if err := rows.Scan(&p.DisplayName, &p.AvatarURL, &candidate, &p.Joined, &p.Rejected); err != nil {
			return nil, err
		}
		if candidate {
			p.Side = "candidate"
		} else {
			p.Side = "company"
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *VideoRepository) JoinCompanyCall(ctx context.Context, callID, userID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `UPDATE video_call_participants p SET joined_at=COALESCE(p.joined_at,NOW()),left_at=NULL FROM video_calls c WHERE p.call_id=c.id AND c.id=$1 AND p.user_id=$2 AND c.status IN ('waiting','active')`, callID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotInvited
	}
	return nil
}

func (r *VideoRepository) EnsureCompanyParticipant(ctx context.Context, callID, userID uuid.UUID, displayName, avatar string, isCandidate bool) error {
	_, err := r.db.ExecContext(ctx, `INSERT INTO video_call_participants(call_id,user_id,display_name,avatar_url,is_candidate) VALUES($1,$2,$3,$4,$5) ON CONFLICT(call_id,user_id) DO UPDATE SET display_name=EXCLUDED.display_name,avatar_url=EXCLUDED.avatar_url,is_candidate=EXCLUDED.is_candidate`, callID, userID, displayName, avatar, isCandidate)
	return err
}

func (r *VideoRepository) RecordCompanyJoin(ctx context.Context, callID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE video_call_participants p SET joined_at=COALESCE(p.joined_at,NOW()),left_at=NULL FROM video_calls c WHERE p.call_id=c.id AND c.id=$1 AND p.user_id=$2 AND c.status IN ('waiting','active')`, callID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotInvited
	}
	_, err = tx.ExecContext(ctx, `UPDATE video_calls c SET status=CASE WHEN c.status='waiting' AND EXISTS(SELECT 1 FROM video_call_participants joining JOIN video_call_participants host ON host.call_id=joining.call_id AND host.user_id=c.host_id WHERE joining.call_id=c.id AND joining.user_id=$2 AND joining.is_candidate<>host.is_candidate) THEN 'active' ELSE c.status END,opposite_joined_at=CASE WHEN EXISTS(SELECT 1 FROM video_call_participants joining JOIN video_call_participants host ON host.call_id=joining.call_id AND host.user_id=c.host_id WHERE joining.call_id=c.id AND joining.user_id=$2 AND joining.is_candidate<>host.is_candidate) THEN COALESCE(opposite_joined_at,NOW()) ELSE opposite_joined_at END,last_participant_left_at=NULL,version=version+1 WHERE c.id=$1 AND c.status IN ('waiting','active')`, callID, userID)
	if err != nil {
		return err
	}
	if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *VideoRepository) LeaveCall(ctx context.Context, callID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE video_call_participants SET left_at=NOW() WHERE call_id=$1 AND user_id=$2`, callID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotInvited
	}
	if _, err = tx.ExecContext(ctx, `UPDATE video_calls SET last_participant_left_at=CASE WHEN status='active' AND NOT EXISTS(SELECT 1 FROM video_call_participants WHERE call_id=$1 AND joined_at IS NOT NULL AND left_at IS NULL) THEN NOW() ELSE NULL END,version=version+1 WHERE id=$1 AND status IN ('waiting','active')`, callID); err != nil {
		return err
	}
	var callType string
	if err = tx.QueryRowContext(ctx, `SELECT call_type FROM video_calls WHERE id=$1`, callID).Scan(&callType); err != nil {
		return err
	}
	if callType == "company" {
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *VideoRepository) RejectCompanyCall(ctx context.Context, callID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE video_call_participants p SET rejected_at=NOW() FROM video_calls c WHERE p.call_id=c.id AND p.call_id=$1 AND p.user_id=$2 AND c.status='waiting' AND c.host_id<>$2`, callID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotInvited
	}
	if _, err = tx.ExecContext(ctx, `UPDATE video_calls SET version=version+1 WHERE id=$1`, callID); err != nil {
		return err
	}
	var callType string
	if err = tx.QueryRowContext(ctx, `SELECT call_type FROM video_calls WHERE id=$1`, callID).Scan(&callType); err != nil {
		return err
	}
	if callType == "company" {
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

type OutboxEvent struct {
	ID          uuid.UUID
	Type        string
	AggregateID uuid.UUID
	Payload     []byte
}

func (r *VideoRepository) NextOutbox(ctx context.Context) (*OutboxEvent, error) {
	var e OutboxEvent
	err := r.db.QueryRowContext(ctx, `SELECT id,event_type,aggregate_id,payload FROM video_outbox WHERE published_at IS NULL ORDER BY created_at LIMIT 1`).Scan(&e.ID, &e.Type, &e.AggregateID, &e.Payload)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &e, err
}
func (r *VideoRepository) MarkOutboxPublished(ctx context.Context, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `UPDATE video_outbox SET published_at=NOW() WHERE id=$1 AND published_at IS NULL`, id)
	return err
}

func (r *VideoRepository) enqueueCallUpdate(ctx context.Context, tx *sql.Tx, callID uuid.UUID) error {
	var conv, title, status, creator, creatorAvatar string
	var version int64
	var hostID uuid.UUID
	if err := tx.QueryRowContext(ctx, `SELECT conversation_id::text,title,status,creator_name,creator_avatar_url,version,host_id FROM video_calls WHERE id=$1`, callID).Scan(&conv, &title, &status, &creator, &creatorAvatar, &version, &hostID); err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx, `SELECT user_id,display_name,avatar_url,is_candidate,(joined_at IS NOT NULL AND left_at IS NULL),rejected_at IS NOT NULL FROM video_call_participants WHERE call_id=$1`, callID)
	if err != nil {
		return err
	}
	ids := []uuid.UUID{}
	parts := []map[string]any{}
	caller := map[string]string{}
	hostSide := ""
	type item struct {
		id               uuid.UUID
		name, avatar     string
		side             string
		joined, rejected bool
	}
	all := []item{}
	for rows.Next() {
		var x item
		var candidate bool
		if err = rows.Scan(&x.id, &x.name, &x.avatar, &candidate, &x.joined, &x.rejected); err != nil {
			rows.Close()
			return err
		}
		if candidate {
			x.side = "candidate"
		} else {
			x.side = "company"
		}
		ids = append(ids, x.id)
		all = append(all, x)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, x := range all {
		if x.id == hostID {
			hostSide = x.side
		}
	}
	for _, x := range all {
		parts = append(parts, map[string]any{"display_name": x.name, "avatar_url": x.avatar, "side": x.side, "joined": x.joined, "rejected": x.rejected})
		if x.side != "" && x.side != hostSide && caller["display_name"] == "" {
			caller = map[string]string{"display_name": x.name, "avatar_url": x.avatar}
		}
	}
	joinedCount := 0
	for _, x := range all {
		if x.joined {
			joinedCount++
		}
	}
	payload, _ := json.Marshal(map[string]any{"event_id": uuid.NewString(), "event_type": "call.updated", "recipient_ids": ids, "data": map[string]any{"call_id": callID, "id": callID, "conversation_id": conv, "version": version, "status": status, "title": title, "creator_name": creator, "creator_avatar_url": creatorAvatar, "caller": caller, "participants": parts, "participant_count": joinedCount}})
	_, err = tx.ExecContext(ctx, `INSERT INTO video_outbox(event_type,aggregate_id,recipients,payload) VALUES('call.updated',$1,$2,$3)`, callID, pq.Array(ids), payload)
	return err
}

func (r *VideoRepository) HandleLiveKitParticipant(ctx context.Context, eventID, room, identity string, joined bool) error {
	userID, err := uuid.Parse(identity)
	if err != nil {
		return err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if eventID != "" {
		res, e := tx.ExecContext(ctx, `INSERT INTO video_webhook_events(event_id) VALUES($1) ON CONFLICT DO NOTHING`, eventID)
		if e != nil {
			return e
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return nil
		}
	}
	var callID uuid.UUID
	var convID string
	if err = tx.QueryRowContext(ctx, `SELECT id,conversation_id::text FROM video_calls WHERE room_name=$1 AND call_type='company' AND status IN ('waiting','active')`, room).Scan(&callID, &convID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return tx.Commit()
		}
		return err
	}
	var current bool
	err = tx.QueryRowContext(ctx, `SELECT joined_at IS NOT NULL AND left_at IS NULL FROM video_call_participants WHERE call_id=$1 AND user_id=$2`, callID, userID).Scan(&current)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotInvited
	}
	if err != nil {
		return err
	}
	if current == joined {
		return tx.Commit()
	}
	if joined {
		res, e := tx.ExecContext(ctx, `UPDATE video_call_participants p SET joined_at=COALESCE(joined_at,NOW()),left_at=NULL FROM video_calls c WHERE p.call_id=c.id AND c.room_name=$1 AND p.user_id=$2`, room, userID)
		if e != nil {
			return e
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return ErrNotInvited
		}
		_, err = tx.ExecContext(ctx, `UPDATE video_calls c SET status=CASE WHEN c.status='waiting' AND EXISTS(SELECT 1 FROM video_call_participants joining JOIN video_call_participants host ON host.call_id=joining.call_id AND host.user_id=c.host_id WHERE joining.call_id=c.id AND joining.user_id=$2 AND joining.is_candidate<>host.is_candidate) THEN 'active' ELSE c.status END,opposite_joined_at=CASE WHEN EXISTS(SELECT 1 FROM video_call_participants joining JOIN video_call_participants host ON host.call_id=joining.call_id AND host.user_id=c.host_id WHERE joining.call_id=c.id AND joining.user_id=$2 AND joining.is_candidate<>host.is_candidate) THEN COALESCE(opposite_joined_at,NOW()) ELSE opposite_joined_at END,version=version+1,last_participant_left_at=NULL WHERE c.id=$1`, callID, userID)
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE video_call_participants SET left_at=NOW() WHERE call_id=$1 AND user_id=$2`, callID, userID)
		if err == nil {
			_, err = tx.ExecContext(ctx, `UPDATE video_calls SET last_participant_left_at=CASE WHEN status='active' AND NOT EXISTS(SELECT 1 FROM video_call_participants WHERE call_id=$1 AND joined_at IS NOT NULL AND left_at IS NULL) THEN NOW() ELSE NULL END,version=version+1 WHERE id=$1`, callID)
		}
	}
	if err != nil {
		return err
	}
	var callType string
	if err = tx.QueryRowContext(ctx, `SELECT call_type FROM video_calls WHERE id=$1`, callID).Scan(&callType); err != nil {
		return err
	}
	if callType == "company" {
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *VideoRepository) EndByRoom(ctx context.Context, eventID, room string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if eventID != "" {
		res, e := tx.ExecContext(ctx, `INSERT INTO video_webhook_events(event_id) VALUES($1) ON CONFLICT DO NOTHING`, eventID)
		if e != nil {
			return e
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return nil
		}
	}
	var id uuid.UUID
	var conv string
	var version int64
	err = tx.QueryRowContext(ctx, `UPDATE video_calls SET status='ended',ended_at=COALESCE(ended_at,NOW()),room_closed_at=NOW(),version=version+1 WHERE room_name=$1 AND call_type='company' AND status IN ('waiting','active') RETURNING id,conversation_id::text,version`, room).Scan(&id, &conv, &version)
	if errors.Is(err, sql.ErrNoRows) {
		_, _ = tx.ExecContext(ctx, `UPDATE video_calls SET room_closed_at=NOW() WHERE room_name=$1 AND status='ended' AND room_closed_at IS NULL`, room)
		return tx.Commit()
	}
	if err != nil {
		return err
	}
	if err = r.enqueueCallUpdate(ctx, tx, id); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *VideoRepository) ReconcileCallStates(ctx context.Context) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `UPDATE video_calls SET status='ended',ended_at=NOW(),version=version+1 WHERE call_type='company' AND status='waiting' AND COALESCE(reject_deadline,created_at+INTERVAL '45 seconds')<=NOW() RETURNING id`)
	if err != nil {
		return err
	}
	ids := []uuid.UUID{}
	for rows.Next() {
		var id uuid.UUID
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	rows, err = tx.QueryContext(ctx, `UPDATE video_calls SET status='ended',ended_at=NOW(),version=version+1 WHERE call_type='company' AND status='active' AND last_participant_left_at IS NOT NULL AND last_participant_left_at<=NOW()-INTERVAL '30 seconds' AND NOT EXISTS(SELECT 1 FROM video_call_participants p WHERE p.call_id=video_calls.id AND p.joined_at IS NOT NULL AND p.left_at IS NULL) RETURNING id`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id uuid.UUID
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, id := range ids {
		if err = r.enqueueCallUpdate(ctx, tx, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *VideoRepository) RoomsNeedingClosure(ctx context.Context) ([]struct {
	ID   uuid.UUID
	Name string
}, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT id,room_name FROM video_calls WHERE status='ended' AND room_closed_at IS NULL AND (room_close_attempt_at IS NULL OR room_close_attempt_at<NOW()-INTERVAL '5 seconds') ORDER BY ended_at LIMIT 50`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []struct {
		ID   uuid.UUID
		Name string
	}{}
	for rows.Next() {
		var x struct {
			ID   uuid.UUID
			Name string
		}
		if err = rows.Scan(&x.ID, &x.Name); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}
func (r *VideoRepository) MarkRoomCloseAttempt(ctx context.Context, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `UPDATE video_calls SET room_close_attempt_at=NOW() WHERE id=$1 AND room_closed_at IS NULL`, id)
	return err
}
func (r *VideoRepository) MarkRoomClosed(ctx context.Context, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `UPDATE video_calls SET room_closed_at=NOW() WHERE id=$1 AND room_closed_at IS NULL`, id)
	return err
}

type LiveMembership struct {
	CallID, UserID     uuid.UUID
	Room, Conversation string
}

func (r *VideoRepository) MembershipsToReconcile(ctx context.Context) ([]LiveMembership, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT c.id,c.room_name,c.conversation_id::text,p.user_id FROM video_calls c JOIN video_call_participants p ON p.call_id=c.id WHERE c.call_type='company' AND c.status='active' AND p.joined_at IS NOT NULL AND p.left_at IS NULL AND (p.membership_checked_at IS NULL OR p.membership_checked_at<NOW()-INTERVAL '20 seconds') ORDER BY p.membership_checked_at NULLS FIRST LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LiveMembership{}
	for rows.Next() {
		var x LiveMembership
		if err = rows.Scan(&x.CallID, &x.Room, &x.Conversation, &x.UserID); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}
func (r *VideoRepository) MarkMembershipChecked(ctx context.Context, callID, userID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `UPDATE video_call_participants SET membership_checked_at=NOW() WHERE call_id=$1 AND user_id=$2`, callID, userID)
	return err
}

type LiveCallRoom struct {
	ID   uuid.UUID
	Name string
}

func (r *VideoRepository) OpenCompanyRooms(ctx context.Context) ([]LiveCallRoom, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT id,room_name FROM video_calls WHERE call_type='company' AND status IN ('waiting','active') ORDER BY created_at LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LiveCallRoom{}
	for rows.Next() {
		var x LiveCallRoom
		if err = rows.Scan(&x.ID, &x.Name); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func (r *VideoRepository) ReconcileLiveParticipants(ctx context.Context, callID uuid.UUID, identities []string) error {
	actual := map[uuid.UUID]bool{}
	for _, identity := range identities {
		id, err := uuid.Parse(identity)
		if err == nil {
			actual[id] = true
		}
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var hostID uuid.UUID
	var status string
	if err = tx.QueryRowContext(ctx, `SELECT host_id,status FROM video_calls WHERE id=$1 AND call_type='company' AND status IN ('waiting','active')`, callID).Scan(&hostID, &status); errors.Is(err, sql.ErrNoRows) {
		return tx.Commit()
	} else if err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx, `SELECT user_id,is_candidate,(joined_at IS NOT NULL AND left_at IS NULL) FROM video_call_participants WHERE call_id=$1`, callID)
	if err != nil {
		return err
	}
	type part struct {
		id                uuid.UUID
		candidate, joined bool
	}
	parts := []part{}
	hostCandidate := false
	for rows.Next() {
		var p part
		if err = rows.Scan(&p.id, &p.candidate, &p.joined); err != nil {
			rows.Close()
			return err
		}
		if p.id == hostID {
			hostCandidate = p.candidate
		}
		parts = append(parts, p)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	changed := false
	hasActual, opposite := false, false
	for _, p := range parts {
		isHere := actual[p.id]
		if isHere {
			hasActual = true
			if p.candidate != hostCandidate {
				opposite = true
			}
		}
		if p.joined != isHere {
			changed = true
			if isHere {
				_, err = tx.ExecContext(ctx, `UPDATE video_call_participants SET joined_at=COALESCE(joined_at,NOW()),left_at=NULL WHERE call_id=$1 AND user_id=$2`, callID, p.id)
			} else {
				_, err = tx.ExecContext(ctx, `UPDATE video_call_participants SET left_at=NOW() WHERE call_id=$1 AND user_id=$2`, callID, p.id)
			}
			if err != nil {
				return err
			}
		}
	}
	var emptyStart sql.NullTime
	_ = tx.QueryRowContext(ctx, `SELECT last_participant_left_at FROM video_calls WHERE id=$1`, callID).Scan(&emptyStart)
	if status == "waiting" && opposite {
		changed = true
	}
	if status == "active" {
		if !hasActual && !emptyStart.Valid {
			changed = true
		}
		if hasActual && emptyStart.Valid {
			changed = true
		}
	}
	if changed {
		if status == "waiting" && opposite {
			_, err = tx.ExecContext(ctx, `UPDATE video_calls SET status='active',opposite_joined_at=COALESCE(opposite_joined_at,NOW()),last_participant_left_at=NULL,version=version+1 WHERE id=$1`, callID)
		} else if status == "active" && !hasActual {
			_, err = tx.ExecContext(ctx, `UPDATE video_calls SET last_participant_left_at=COALESCE(last_participant_left_at,NOW()),version=version+1 WHERE id=$1`, callID)
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE video_calls SET last_participant_left_at=NULL,version=version+1 WHERE id=$1`, callID)
		}
		if err != nil {
			return err
		}
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}
func (r *VideoRepository) RemoveRevokedParticipant(ctx context.Context, callID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `UPDATE video_call_participants SET left_at=NOW(),membership_checked_at=NOW() WHERE call_id=$1 AND user_id=$2 AND left_at IS NULL`, callID, userID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE video_calls SET version=version+1,last_participant_left_at=CASE WHEN NOT EXISTS(SELECT 1 FROM video_call_participants WHERE call_id=$1 AND joined_at IS NOT NULL AND left_at IS NULL) THEN NOW() ELSE NULL END WHERE id=$1 AND status='active'`, callID); err != nil {
		return err
	}
	if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *VideoRepository) CreateCall(ctx context.Context, call *model.VideoCall, participantIDs []uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
		INSERT INTO video_calls (id, room_name, host_id, title, status, started_at, created_at, conversation_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`
	if call.ID == uuid.Nil {
		call.ID = uuid.New()
	}
	now := time.Now()
	call.StartedAt = now
	call.CreatedAt = now

	// Ensure conversation_id is valid UUID before insert, or use NULL. Here we assume it's valid string or we can store it as string if the DB is UUID
	// Wait, the DB column `conversation_id` is UUID.
	convUUID, err := uuid.Parse(call.ConversationID)
	var convIDArg interface{}
	if err != nil {
		convIDArg = nil
	} else {
		convIDArg = convUUID
	}

	_, err = tx.ExecContext(ctx, query, call.ID, call.RoomName, call.HostID, call.Title, call.Status, call.StartedAt, call.CreatedAt, convIDArg)
	if err != nil {
		return err
	}

	uniqueParticipants := make(map[uuid.UUID]bool)
	uniqueParticipants[call.HostID] = true
	for _, pid := range participantIDs {
		uniqueParticipants[pid] = true
	}

	partQuery := `
		INSERT INTO video_call_participants (call_id, user_id, joined_at)
		VALUES ($1, $2, NULL)
	`
	for pid := range uniqueParticipants {
		_, err = tx.ExecContext(ctx, partQuery, call.ID, pid)
		if err != nil {
			return err
		}
	}

	return tx.Commit()
}

func (r *VideoRepository) FindByID(ctx context.Context, callID uuid.UUID) (*model.VideoCall, error) {
	query := `
		SELECT id, room_name, host_id, title, status, started_at, ended_at, created_at, COALESCE(conversation_id, '00000000-0000-0000-0000-000000000000') as conversation_id,call_type,version,creator_name,creator_avatar_url
		FROM video_calls
		WHERE id = $1
	`
	var c model.VideoCall
	err := r.db.QueryRowContext(ctx, query, callID).Scan(
		&c.ID, &c.RoomName, &c.HostID, &c.Title, &c.Status, &c.StartedAt, &c.EndedAt, &c.CreatedAt, &c.ConversationID, &c.CallType, &c.Version, &c.CreatorName, &c.CreatorAvatarURL,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrCallNotFound
	}
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *VideoRepository) ListActiveCalls(ctx context.Context, userID uuid.UUID) ([]*model.VideoCall, error) {
	_, _ = r.db.ExecContext(ctx, "UPDATE video_calls SET status = 'ended', ended_at = NOW() WHERE call_type='personal' AND status = 'waiting' AND created_at < NOW() - INTERVAL '90 seconds'")
	query := `
		SELECT c.id, c.room_name, c.host_id, c.title, c.status, c.started_at, c.ended_at, c.created_at, COALESCE(c.conversation_id, '00000000-0000-0000-0000-000000000000') as conversation_id
		FROM video_calls c
		JOIN video_call_participants p ON c.id = p.call_id
		WHERE c.call_type='personal' AND c.status IN ('waiting', 'active') AND p.user_id = $1
		ORDER BY c.started_at DESC
		LIMIT 50
	`
	rows, err := r.db.QueryContext(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var calls []*model.VideoCall
	for rows.Next() {
		var c model.VideoCall
		if err := rows.Scan(&c.ID, &c.RoomName, &c.HostID, &c.Title, &c.Status, &c.StartedAt, &c.EndedAt, &c.CreatedAt, &c.ConversationID); err != nil {
			return nil, err
		}
		calls = append(calls, &c)
	}

	return calls, rows.Err()
}

func (r *VideoRepository) EndCall(ctx context.Context, callID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE video_calls SET status='ended',ended_at=NOW(),version=version+1 WHERE id=$1 AND status<>'ended'`, callID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrCallNotFound
	}
	var callType string
	if err = tx.QueryRowContext(ctx, `SELECT call_type FROM video_calls WHERE id=$1`, callID).Scan(&callType); err != nil {
		return err
	}
	if callType == "company" {
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *VideoRepository) RejectCall(ctx context.Context, callID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE video_calls SET status='rejected',ended_at=NOW(),version=version+1 WHERE id=$1 AND status='waiting' AND EXISTS(SELECT 1 FROM video_call_participants WHERE call_id=$1 AND user_id=$2)`, callID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrCallNotFound
	}
	var callType string
	if err = tx.QueryRowContext(ctx, `SELECT call_type FROM video_calls WHERE id=$1`, callID).Scan(&callType); err != nil {
		return err
	}
	if callType == "company" {
		if err = r.enqueueCallUpdate(ctx, tx, callID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *VideoRepository) AddParticipant(ctx context.Context, callID, userID uuid.UUID) error {
	query := `
		UPDATE video_call_participants
		SET joined_at = $1, left_at = NULL
		WHERE call_id = $2 AND user_id = $3
	`
	res, err := r.db.ExecContext(ctx, query, time.Now(), callID, userID)
	if err != nil {
		return err
	}
	rowsAffected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if rowsAffected == 0 {
		return ErrNotInvited
	}

	// Legacy one-to-one calls retain their old activation behavior. Company calls
	// become active only after LiveKit confirms an opposite-side participant.
	_, _ = r.db.ExecContext(ctx, `UPDATE video_calls SET status = 'active' WHERE id = $1 AND status = 'waiting' AND conversation_id IS NULL`, callID)

	return nil
}

func (r *VideoRepository) RemoveParticipant(ctx context.Context, callID, userID uuid.UUID) error {
	query := `
		UPDATE video_call_participants
		SET left_at = $1
		WHERE call_id = $2 AND user_id = $3
	`
	_, err := r.db.ExecContext(ctx, query, time.Now(), callID, userID)
	return err
}

func (r *VideoRepository) IsParticipant(ctx context.Context, callID, userID uuid.UUID) (bool, error) {
	query := `SELECT 1 FROM video_call_participants WHERE call_id = $1 AND user_id = $2`
	var one int
	err := r.db.QueryRowContext(ctx, query, callID, userID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (r *VideoRepository) ParticipantRejected(ctx context.Context, callID, userID uuid.UUID) (bool, error) {
	var rejected bool
	err := r.db.QueryRowContext(ctx, `SELECT rejected_at IS NOT NULL FROM video_call_participants WHERE call_id=$1 AND user_id=$2`, callID, userID).Scan(&rejected)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return rejected, err
}

func (r *VideoRepository) GetParticipantIDs(ctx context.Context, callID uuid.UUID) ([]uuid.UUID, error) {
	query := `SELECT user_id FROM video_call_participants WHERE call_id = $1`
	rows, err := r.db.QueryContext(ctx, query, callID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
