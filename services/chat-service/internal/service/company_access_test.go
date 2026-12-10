package service

import (
	"testing"

	"chat-service/internal/repository"
)

func TestCompanySnapshotWireContract(t *testing.T) {
	event, err := repository.DecodeCompanySnapshot([]byte(`{"eventId":"evt-1","aggregateId":"00000000-0000-4000-8000-000000000001","version":2,"type":"company.chat-identity.snapshot","payload":{"companyId":"00000000-0000-4000-8000-000000000001","version":2,"company":{"name":"Example Co","avatarUrl":"/logo.png"},"members":[{"userId":"00000000-0000-4000-8000-000000000002","role":"MEMBER","name":"Staff Name"}],"removed_user_ids":[]}}`))
	if err != nil {
		t.Fatal(err)
	}
	if event.EventID != "evt-1" || event.Version != 2 || event.Payload.Company.Name != "Example Co" || len(event.Payload.Members) != 1 || event.Payload.Members[0].Name != "Staff Name" {
		t.Fatalf("snapshot fields not decoded: %+v", event)
	}
}
