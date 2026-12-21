package repository

import (
	"context"
	"sync"
	"testing"

	"github.com/google/uuid"
)

func snapshot(company uuid.UUID, version int64, members ...uuid.UUID) CompanyIdentitySnapshot {
	e := CompanyIdentitySnapshot{EventID: uuid.NewString(), AggregateID: company.String(), Version: version, Type: "company.chat-identity.snapshot"}
	e.Payload.CompanyID = company.String()
	e.Payload.Version = version
	e.Payload.Company.Name = "Company"
	for _, id := range members {
		e.Payload.Members = append(e.Payload.Members, struct {
			UserID string `json:"userId"`
			Role   string `json:"role"`
			Name   string `json:"name"`
		}{UserID: id.String(), Role: "MEMBER", Name: "Staff"})
	}
	return e
}

func TestCompanyProjectionSnapshotVersioningAndRemoval(t *testing.T) {
	db := receiptsDB(t)
	repo := NewConversationRepository(db)
	ctx := context.Background()
	if _, err := db.Exec(`UPDATE company_identity_projection_bootstrap SET complete=FALSE WHERE id=TRUE`); err != nil {
		t.Fatal(err)
	}
	company, staff := uuid.New(), uuid.New()
	if ready, err := repo.CompanyAccessReady(ctx); err != nil || ready {
		t.Fatalf("bootstrap unexpectedly complete: %v %v", ready, err)
	}
	if err := repo.ApplyCompanySnapshot(ctx, snapshot(company, 1, staff)); err != nil {
		t.Fatal(err)
	}
	if got, err := repo.CompanyForUser(ctx, staff); err != nil || got != company {
		t.Fatalf("membership not projected: %s %v", got, err)
	}
	if err := repo.ApplyCompanySnapshot(ctx, snapshot(company, 2)); err != nil {
		t.Fatal(err)
	}
	if err := repo.ApplyCompanySnapshot(ctx, snapshot(company, 1, staff)); err != nil {
		t.Fatal(err)
	}
	if got, err := repo.CompanyForUser(ctx, staff); err != nil || got != uuid.Nil {
		t.Fatalf("removed membership resurrected from stale snapshot: %s %v", got, err)
	}
	if err := repo.CompleteCompanyBootstrap(ctx, "2"); err != nil {
		t.Fatal(err)
	}
	if ready, err := repo.CompanyAccessReady(ctx); err != nil || !ready {
		t.Fatalf("bootstrap marker missing: %v %v", ready, err)
	}
}

func TestCompanyProjectionConcurrentSnapshotsKeepHighestVersion(t *testing.T) {
	db := receiptsDB(t)
	repo := NewConversationRepository(db)
	ctx := context.Background()
	company, staff := uuid.New(), uuid.New()
	if err := repo.ApplyCompanySnapshot(ctx, snapshot(company, 1)); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for _, event := range []CompanyIdentitySnapshot{snapshot(company, 2), snapshot(company, 3, staff)} {
		wg.Add(1)
		go func(e CompanyIdentitySnapshot) { defer wg.Done(); errs <- repo.ApplyCompanySnapshot(ctx, e) }(event)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var version int64
	if err := db.QueryRow(`SELECT version FROM company_identity_projection WHERE company_id=$1`, company).Scan(&version); err != nil || version != 3 {
		t.Fatalf("version=%d err=%v", version, err)
	}
	if got, err := repo.CompanyForUser(ctx, staff); err != nil || got != company {
		t.Fatalf("latest membership snapshot lost: %s %v", got, err)
	}
}
