package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestMappingRequiresOneStableCompanyPerRecruiter(t *testing.T) {
	recruiter, company, other := uuid.New(), uuid.New(), uuid.New()
	path := filepath.Join(t.TempDir(), "mapping.csv")
	write := func(body string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("recruiter_id,company_id\n" + recruiter.String() + "," + company.String() + "\n")
	mapping, err := readMapping(path)
	if err != nil || mapping[recruiter] != company {
		t.Fatalf("valid mapping failed: %v", err)
	}
	write("recruiter_id,company_id\n" + recruiter.String() + "," + company.String() + "\n" + recruiter.String() + "," + other.String() + "\n")
	if _, err := readMapping(path); err == nil {
		t.Fatal("conflicting historical company mapping accepted")
	}
	write("recruiter_id,company_id\ninvalid," + company.String() + "\n")
	if _, err := readMapping(path); err == nil {
		t.Fatal("invalid UUID accepted")
	}
}
