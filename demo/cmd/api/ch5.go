package main

// ============================================================================
// DEMO-ONLY FILE — chapter 5 demo endpoint. Chapter 5 changes no HTTP behavior
// (its changes live in main.go: the DSN/pool flags and openDB()); so what the
// live demo adds here is a way to SEE the book's connection pool working: a
// real ping against PostgreSQL, a query, and the live db.Stats() numbers.
//
// In the real book this endpoint does not exist — it is demo-only.
// ============================================================================

import (
	"context"
	"net/http"
	"time"
)

// GET /ch5/demo/db — proves the pool works and shows its live state.
func (app *application) demoDBHandler(w http.ResponseWriter, r *http.Request) {
	if app.demoDB == nil {
		app.errorResponse(w, r, http.StatusServiceUnavailable, "no database connection pool")
		return
	}

	// Ping the database with the same 5-second context pattern as openDB().
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := app.demoDB.PingContext(ctx); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// Run a couple of real queries through the pool.
	var currentUser, currentDB, serverVersion string
	err := app.demoDB.QueryRowContext(ctx,
		"SELECT current_user::text, current_database(), current_setting('server_version')",
	).Scan(&currentUser, &currentDB, &serverVersion)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	var extensions string
	err = app.demoDB.QueryRowContext(ctx,
		"SELECT string_agg(extname, ', ' ORDER BY extname) FROM pg_extension",
	).Scan(&extensions)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// db.Stats() exposes the live state of the connection pool — the book mentions
	// this method as the way to monitor the pool (it returns to it during load
	// testing later in the book).
	stats := app.demoDB.Stats()

	env := envelope{
		"ping":           "ok (5s deadline)",
		"current_user":   currentUser,
		"database":       currentDB,
		"server_version": serverVersion,
		"extensions":     extensions,
		"pool_settings": envelope{
			"max_open_conns": app.config.db.maxOpenConns,
			"max_idle_conns": app.config.db.maxIdleConns,
			"max_idle_time":  app.config.db.maxIdleTime,
		},
		"pool_stats": envelope{
			"max_open_connections": stats.MaxOpenConnections,
			"open":                 stats.OpenConnections,
			"in_use":               stats.InUse,
			"idle":                 stats.Idle,
			"wait_count":           stats.WaitCount,
			"wait_duration":        stats.WaitDuration.String(),
			"max_idle_closed":      stats.MaxIdleClosed,
			"max_idle_time_closed": stats.MaxIdleTimeClosed,
			"max_lifetime_closed":  stats.MaxLifetimeClosed,
		},
	}

	err = app.writeJSON(w, http.StatusOK, env, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
