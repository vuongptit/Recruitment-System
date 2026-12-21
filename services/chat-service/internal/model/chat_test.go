package model

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
)

func TestCompanyReadStateDoesNotExposeCompanyIDAsUserID(t *testing.T) {
	company := uuid.New()
	body, err := json.Marshal(ReadState{CompanyID: &company, UserID: company, ReadLast: true})
	if err != nil {
		t.Fatal(err)
	}
	var state map[string]any
	if err = json.Unmarshal(body, &state); err != nil {
		t.Fatal(err)
	}
	if state["company_id"] != company.String() || state["user_id"] != nil {
		t.Fatalf("company principal mislabeled as user: %s", body)
	}
	user := uuid.New()
	body, err = json.Marshal(ReadState{UserID: user, ReadLast: true})
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(body, &state); err != nil {
		t.Fatal(err)
	}
	if state["user_id"] != user.String() {
		t.Fatalf("personal principal missing: %s", body)
	}
}
