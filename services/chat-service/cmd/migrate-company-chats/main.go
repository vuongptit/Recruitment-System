// migrate-company-chats links legacy employee/candidate chats to one company
// conversation without moving or rewriting historical messages.
package main

import (
	"context"
	"database/sql"
	"encoding/csv"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"

	"chat-service/internal/db"
	"chat-service/migrations"
	"github.com/google/uuid"
	"github.com/lib/pq"
)

type legacy struct {
	id, recruiter, candidate, company uuid.UUID
	created, updated                  string
	version                           int64
	pending                           int64
}

func main() {
	mapPath := flag.String("map", "", "CSV with recruiter_id,company_id, including former employees")
	conversationMapPath := flag.String("conversation-map", "", "reviewed CSV with conversation_id,company_id; overrides recruiter mapping for historical company changes")
	schemaOnly := flag.Bool("schema-only", false, "apply additive schema migrations without linking conversations")
	apply := flag.Bool("apply", false, "apply the reviewed plan")
	maintenance := flag.Bool("maintenance", false, "confirm chat writes are paused and a database backup exists")
	flag.Parse()
	if *mapPath == "" && *conversationMapPath == "" && !*schemaOnly {
		fail(errors.New("--map or --conversation-map is required"))
	}
	if *apply && !*maintenance {
		fail(errors.New("--apply requires --maintenance after backup and write pause"))
	}
	mapping := map[uuid.UUID]uuid.UUID{}
	conversationMapping := map[uuid.UUID]uuid.UUID{}
	var err error
	if *mapPath != "" {
		mapping, err = readMapping(*mapPath)
		if err != nil {
			fail(err)
		}
	}
	if *conversationMapPath != "" {
		conversationMapping, err = readIDMapping(*conversationMapPath, "conversation_id")
		if err != nil {
			fail(err)
		}
	}
	url := os.Getenv("CHAT_MIGRATION_DATABASE_URL")
	if url == "" {
		fail(errors.New("CHAT_MIGRATION_DATABASE_URL is required"))
	}
	database, err := sql.Open("postgres", db.EnsureSearchPath(url, db.TargetSchema))
	if err != nil {
		fail(err)
	}
	defer database.Close()
	ctx := context.Background()
	if err = database.PingContext(ctx); err != nil {
		fail(err)
	}
	if *schemaOnly {
		if err = db.RunMigrations(database, migrations.FS); err != nil {
			fail(err)
		}
		fmt.Println("Chat schema migrations complete; historical conversations have not been linked.")
		return
	}
	rows, err := database.QueryContext(ctx, `SELECT c.id, array_agg(cm.user_id::text ORDER BY cm.user_id),
		c.created_at::text,c.updated_at::text,c.state_version,
		(SELECT COUNT(*) FROM chat_outbox o WHERE o.conversation_id=c.id AND o.published_at IS NULL)
		FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id
		WHERE c.is_group=FALSE AND c.company_id IS NULL
		  AND NOT EXISTS(SELECT 1 FROM conversation_aliases a WHERE a.legacy_id=c.id)
		GROUP BY c.id ORDER BY c.id`)
	if err != nil {
		fail(err)
	}
	plan := []legacy{}
	blockers := 0
	for rows.Next() {
		var item legacy
		var members []string
		if err = rows.Scan(&item.id, pq.Array(&members), &item.created, &item.updated, &item.version, &item.pending); err != nil {
			break
		}
		if len(members) != 2 {
			fmt.Printf("BLOCK %s: expected two members, found %d\n", item.id, len(members))
			blockers++
			continue
		}
		if item.pending > 0 {
			fmt.Printf("BLOCK %s: %d unpublished chat events; drain outbox before migration\n", item.id, item.pending)
			blockers++
			continue
		}
		first, e1 := uuid.Parse(members[0])
		second, e2 := uuid.Parse(members[1])
		if e1 != nil || e2 != nil {
			fmt.Printf("BLOCK %s: invalid member UUID\n", item.id)
			blockers++
			continue
		}
		company1, found1 := mapping[first]
		company2, found2 := mapping[second]
		explicitCompany, explicit := conversationMapping[item.id]
		var firstRole, secondRole string
		if err = database.QueryRowContext(ctx, `SELECT role FROM auth.users WHERE id=$1`, first).Scan(&firstRole); err != nil {
			fail(fmt.Errorf("conversation %s: first user role: %w", item.id, err))
		}
		if err = database.QueryRowContext(ctx, `SELECT role FROM auth.users WHERE id=$1`, second).Scan(&secondRole); err != nil {
			fail(fmt.Errorf("conversation %s: second user role: %w", item.id, err))
		}
		if explicit {
			if firstRole == "RECRUITER" && secondRole == "CANDIDATE" {
				company1, found1, found2 = explicitCompany, true, false
			} else if firstRole == "CANDIDATE" && secondRole == "RECRUITER" {
				company2, found1, found2 = explicitCompany, false, true
			} else {
				fmt.Printf("BLOCK %s: expected recruiter and candidate roles\n", item.id)
				blockers++
				continue
			}
		}
		if found1 == found2 {
			fmt.Printf("BLOCK %s: map exactly one recruiter (%s, %s)\n", item.id, first, second)
			blockers++
			continue
		}
		if found1 {
			item.recruiter, item.candidate, item.company = first, second, company1
		} else {
			item.recruiter, item.candidate, item.company = second, first, company2
		}
		if (found1 && (firstRole != "RECRUITER" || secondRole != "CANDIDATE")) || (found2 && (secondRole != "RECRUITER" || firstRole != "CANDIDATE")) {
			fmt.Printf("BLOCK %s: mapping conflicts with authenticated user roles\n", item.id)
			blockers++
			continue
		}
		var companyExists bool
		if err = database.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM company.companies WHERE id=$1)`, item.company).Scan(&companyExists); err != nil {
			fail(err)
		}
		if !companyExists {
			fmt.Printf("BLOCK %s: company does not exist\n", item.id)
			blockers++
			continue
		}
		fmt.Printf("LINK %s: recruiter %s, company %s, candidate %s\n", item.id, item.recruiter, item.company, item.candidate)
		plan = append(plan, item)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		fail(err)
	}
	fmt.Printf("Plan: %d legacy conversations, %d blockers, %d distinct company/candidate pairs\n", len(plan), blockers, countPairs(plan))
	if blockers > 0 {
		fail(errors.New("resolve every blocker before applying; no changes made"))
	}
	if !*apply {
		fmt.Println("Dry run only. Re-run with --apply --maintenance after reviewing the mapping and backup.")
		return
	}
	tx, err := database.BeginTx(ctx, nil)
	if err != nil {
		fail(err)
	}
	defer tx.Rollback()
	var locked bool
	if err = tx.QueryRowContext(ctx, `SELECT pg_try_advisory_xact_lock(841029731)`).Scan(&locked); err != nil {
		fail(err)
	}
	if !locked {
		fail(errors.New("another company chat migration is running"))
	}
	for _, item := range plan {
		if err = migrateOne(ctx, tx, item); err != nil {
			fail(fmt.Errorf("conversation %s: %w", item.id, err))
		}
	}
	if err = tx.Commit(); err != nil {
		fail(err)
	}
	fmt.Printf("Applied %d legacy aliases. Verify counts and restart chat writes.\n", len(plan))
}

func migrateOne(ctx context.Context, tx *sql.Tx, item legacy) error {
	// Maintenance mode is required because ordinary chat sends lock a legacy row.
	var legacyVersion int64
	if err := tx.QueryRowContext(ctx, `SELECT state_version FROM conversations WHERE id=$1 AND company_id IS NULL AND is_group=FALSE FOR UPDATE`, item.id).Scan(&legacyVersion); err != nil {
		return err
	}
	if legacyVersion != item.version {
		return errors.New("conversation changed since plan; restart migration")
	}
	var pending int64
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM chat_outbox WHERE conversation_id=$1 AND published_at IS NULL`, item.id).Scan(&pending); err != nil {
		return err
	}
	if pending != 0 {
		return errors.New("unpublished chat events appeared since plan")
	}
	canonicalID := uuid.New()
	err := tx.QueryRowContext(ctx, `INSERT INTO conversations(id,title,is_group,company_id,candidate_id,created_at,updated_at)
		VALUES($1,'',FALSE,$2,$3,$4::timestamptz,$5::timestamptz)
		ON CONFLICT (company_id,candidate_id) WHERE company_id IS NOT NULL DO NOTHING RETURNING id`, canonicalID, item.company, item.candidate, item.created, item.updated).Scan(&canonicalID)
	if errors.Is(err, sql.ErrNoRows) {
		err = tx.QueryRowContext(ctx, `SELECT id FROM conversations WHERE company_id=$1 AND candidate_id=$2 FOR UPDATE`, item.company, item.candidate).Scan(&canonicalID)
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO conversation_members(conversation_id,company_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, canonicalID, item.company); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, canonicalID, item.candidate); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO conversation_aliases(legacy_id,canonical_id) VALUES($1,$2)`, item.id, canonicalID); err != nil {
		return err
	}
	var hasMessages bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM messages WHERE conversation_id=$1)`, item.id).Scan(&hasMessages); err != nil {
		return err
	}
	var version int64
	if err = tx.QueryRowContext(ctx, `UPDATE conversations SET created_at=LEAST(created_at,$2::timestamptz),
		updated_at=GREATEST(updated_at,$3::timestamptz),state_version=GREATEST(state_version,$4)+1
		WHERE id=$1 RETURNING state_version`, canonicalID, item.created, item.updated, legacyVersion).Scan(&version); err != nil {
		return err
	}
	if hasMessages {
		_, err = tx.ExecContext(ctx, `UPDATE conversation_members SET read_last=FALSE,state_version=$2 WHERE conversation_id=$1`, canonicalID, version)
	}
	return err
}

func readMapping(path string) (map[uuid.UUID]uuid.UUID, error) {
	return readIDMapping(path, "recruiter_id")
}

func readIDMapping(path, keyHeader string) (map[uuid.UUID]uuid.UUID, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 || len(rows[0]) != 2 || strings.TrimSpace(rows[0][0]) != keyHeader || strings.TrimSpace(rows[0][1]) != "company_id" {
		return nil, fmt.Errorf("CSV header must be %s,company_id", keyHeader)
	}
	mapping := map[uuid.UUID]uuid.UUID{}
	for index, row := range rows[1:] {
		if len(row) != 2 {
			return nil, fmt.Errorf("CSV row %d must have two columns", index+2)
		}
		recruiter, e1 := uuid.Parse(strings.TrimSpace(row[0]))
		company, e2 := uuid.Parse(strings.TrimSpace(row[1]))
		if e1 != nil || e2 != nil || recruiter.Version() != 4 || company.Version() != 4 || recruiter == company {
			return nil, fmt.Errorf("CSV row %d contains invalid IDs", index+2)
		}
		if existing, found := mapping[recruiter]; found && existing != company {
			return nil, fmt.Errorf("CSV row %d maps one recruiter to two companies", index+2)
		}
		mapping[recruiter] = company
	}
	return mapping, nil
}

func countPairs(plan []legacy) int {
	pairs := map[string]bool{}
	for _, item := range plan {
		pairs[item.company.String()+":"+item.candidate.String()] = true
	}
	return len(pairs)
}

func fail(err error) { fmt.Fprintln(os.Stderr, err); os.Exit(1) }
