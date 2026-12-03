package main

// ============================================================================
// DEMO-ONLY FILE — chapter 6 demo endpoint. Like chapter 5, chapter 6 makes no
// changes to the API itself (its work happens in migration files and the
// migrate CLI). So the live demo exposes the RESULTS of the chapter: the
// applied migration state, the movies table the migrations created, and proof
// that the CHECK constraints now enforce our business rules at the
// database-level.
//
// In the real book this endpoint does not exist — it is demo-only.
// ============================================================================

import (
	"context"
	"net/http"
	"os"
	"time"
)

// GET /ch6/demo/migrations — show the migration state, the schema the
// migrations created, and demonstrate the CHECK constraints.
func (app *application) demoMigrationsHandler(w http.ResponseWriter, r *http.Request) {
	if app.demoDB == nil {
		app.errorResponse(w, r, http.StatusServiceUnavailable, "no database connection pool")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Which migrations have been applied? (The table the migrate tool manages.)
	var version int
	var dirty bool
	err := app.demoDB.QueryRowContext(ctx, "SELECT version, dirty FROM schema_migrations").Scan(&version, &dirty)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// What tables exist now?
	rows, err := app.demoDB.QueryContext(ctx,
		"SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	tables := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			app.serverErrorResponse(w, r, err)
			return
		}
		tables = append(tables, name)
	}
	rows.Close()

	// The structure of the movies table (analogous to the Movie struct).
	rows, err = app.demoDB.QueryContext(ctx,
		`SELECT column_name, data_type, is_nullable, coalesce(column_default, '')
		 FROM information_schema.columns
		 WHERE table_name = 'movies' ORDER BY ordinal_position`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	columns := []envelope{}
	for rows.Next() {
		var name, dataType, nullable, def string
		if err := rows.Scan(&name, &dataType, &nullable, &def); err != nil {
			rows.Close()
			app.serverErrorResponse(w, r, err)
			return
		}
		columns = append(columns, envelope{
			"name": name, "type": dataType, "nullable": nullable, "default": def,
		})
	}
	rows.Close()

	// The CHECK constraints from migration 000002.
	rows, err = app.demoDB.QueryContext(ctx,
		`SELECT conname, pg_get_constraintdef(oid)
		 FROM pg_constraint
		 WHERE contype = 'c' AND conrelid = 'movies'::regclass
		 ORDER BY conname`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	checks := envelope{}
	for rows.Next() {
		var name, def string
		if err := rows.Scan(&name, &def); err != nil {
			rows.Close()
			app.serverErrorResponse(w, r, err)
			return
		}
		checks[name] = def
	}
	rows.Close()

	// DEMO: try to insert a movie with year 1000 — the database-level CHECK
	// constraint must reject it (this is exactly the pq error the book shows).
	_, err = app.demoDB.ExecContext(ctx,
		`INSERT INTO movies (title, year, runtime, genres)
		 VALUES ('Bad Year', 1000, 100, ARRAY['drama'])`)
	constraintErr := "<no error>"
	if err != nil {
		constraintErr = err.Error()
	}

	// DEMO: insert a valid movie inside a transaction, read the
	// system-generated values back, then ROLLBACK — so the demo leaves no data
	// behind while still proving the table works end-to-end.
	var row envelope
	tx, err := app.demoDB.BeginTx(ctx, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	var id, rowVersion int
	var createdAt time.Time
	err = tx.QueryRowContext(ctx,
		`INSERT INTO movies (title, year, runtime, genres)
		 VALUES ('Moana', 2016, 107, ARRAY['animation','adventure'])
		 RETURNING id, created_at, version`).Scan(&id, &createdAt, &rowVersion)
	if err != nil {
		tx.Rollback()
		app.serverErrorResponse(w, r, err)
		return
	}
	row = envelope{
		"id": id, "created_at": createdAt.Format(time.RFC3339),
		"title": "Moana", "year": 2016, "runtime": 107,
		"genres": []string{"animation", "adventure"}, "version": rowVersion,
	}
	if err := tx.Rollback(); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// List the migration files from disk so this never goes stale as new pairs
	// are added (e.g. 000003_add_movies_indexes in chapter 9).
	migrationFiles := []string{}
	if entries, err := os.ReadDir("migrations"); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				migrationFiles = append(migrationFiles, entry.Name())
			}
		}
	}

	env := envelope{
		"migrations": envelope{
			"version": version,
			"dirty":   dirty,
			"tool":    "golang-migrate/migrate v4.14.1 (as in the book)",
			"files":   migrationFiles,
		},
		"tables":            tables,
		"movies_columns":    columns,
		"check_constraints": checks,
		"constraint_demo": envelope{
			"attempted": "INSERT ... year=1000",
			"result":    constraintErr,
		},
		"insert_roundtrip": envelope{
			"attempted":   "INSERT 'Moana' ... RETURNING id, created_at, version",
			"rolled_back": true,
			"row":         row,
		},
	}

	err = app.writeJSON(w, http.StatusOK, env, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
