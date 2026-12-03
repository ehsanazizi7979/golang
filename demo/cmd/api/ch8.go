package main

// ============================================================================
// Chapter 8 stage: Advanced CRUD Operations. The V8 update handler supports
// partial updates with pointer fields and PATCH (instead of PUT), and returns
// 409 on optimistic-locking conflicts. The shared model layer in internal/data
// has been upgraded in place — exactly as the book does it — with 3-second
// context timeouts on every query and the version-checked UPDATE.
//
// Demo-only pieces: /ch8/demo/edit-conflict (deterministic two-client race
// demo), /ch8/demo/timeout (the pg_sleep + 3s deadline demonstration) and the
// /ch8/demo/reset alias.
// ============================================================================

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/julienschmidt/httprouter"

	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
)

// PATCH /v1/movies/:id — book pp.165–167: partial updates via pointer fields.
func (app *application) updateMovieHandlerV8(w http.ResponseWriter, r *http.Request) {
	id, err := app.readIDParam(r)
	if err != nil {
		app.notFoundResponse(w, r)
		return
	}

	// Retrieve the movie record as normal.
	movie, err := app.models.Movies.Get(id)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrRecordNotFound):
			app.notFoundResponse(w, r)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}

	// Use pointers for the Title, Year and Runtime fields.
	var input struct {
		Title   *string       `json:"title"`
		Year    *int32        `json:"year"`
		Runtime *data.Runtime `json:"runtime"`
		Genres  []string      `json:"genres"`
	}

	// Decode the JSON as normal.
	err = app.readJSON(w, r, &input)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// If the input.Title value is nil then we know that no corresponding "title"
	// key/value pair was provided in the JSON request body. So we move on and leave
	// the movie record unchanged. Otherwise, we update the movie record with the new
	// title value. Importantly, because input.Title is now a pointer to a string, we
	// need to dereference the pointer using the * operator to get the underlying
	// value before assigning it to our movie record.
	if input.Title != nil {
		movie.Title = *input.Title
	}
	// We also do the same for the other fields in the input struct.
	if input.Year != nil {
		movie.Year = *input.Year
	}
	if input.Runtime != nil {
		movie.Runtime = *input.Runtime
	}
	if input.Genres != nil {
		movie.Genres = input.Genres // Note that we don't need to dereference a slice.
	}

	v := validator.New()
	if data.ValidateMovie(v, movie); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}

	// Intercept any ErrEditConflict error and call the new editConflictResponse()
	// helper.
	err = app.models.Movies.Update(movie)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrEditConflict):
			app.editConflictResponse(w, r)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}

	err = app.writeJSON(w, http.StatusOK, envelope{"movie": movie}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// Chapter 8 stage router: PATCH replaces PUT for the update endpoint.
func (app *application) routesV8() *httprouter.Router {
	router := httprouter.New()

	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandlerV3)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	// Require a PATCH request, rather than PUT.
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)

	return router
}

// ----------------------------------------------------------------------------
// DEMO-ONLY: deterministic optimistic-locking demonstration. Runs the book's
// Alice/Bob scenario server-side: both "clients" fetch the same record (same
// version), a barrier releases them together, both call Update() — the first
// succeeds, the second hits WHERE version = N and gets ErrEditConflict.
// ----------------------------------------------------------------------------
func (app *application) demoEditConflictHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	if app.demoDB == nil {
		app.errorResponse(w, r, http.StatusServiceUnavailable, "no database connection pool")
		return
	}

	// Make sure movie id 4 (The Breakfast Club) exists — restore the seed if not.
	if _, err := app.models.Movies.Get(4); err != nil {
		if errors.Is(err, data.ErrRecordNotFound) {
			if serr := app.demoSeed(); serr != nil {
				app.serverErrorResponse(w, r, serr)
				return
			}
		} else {
			app.serverErrorResponse(w, r, err)
			return
		}
	}

	var (
		reads, writes  sync.WaitGroup
		start          = make(chan struct{})
		errA, errB     error
		afterA, afterB data.Movie
	)

	// Client A: correct the runtime to 97 mins.
	reads.Add(1)
	writes.Add(1)
	go func() {
		defer writes.Done()
		movie, err := app.models.Movies.Get(4)
		if err != nil {
			errA = err
			reads.Done()
			return
		}
		movie.Runtime = 97
		reads.Done() // the read (at version N) is complete
		<-start      // wait until both clients have read the same version
		errA = app.models.Movies.Update(movie)
		afterA = *movie
	}()

	// Client B: add the 'comedy' genre.
	reads.Add(1)
	writes.Add(1)
	go func() {
		defer writes.Done()
		movie, err := app.models.Movies.Get(4)
		if err != nil {
			errB = err
			reads.Done()
			return
		}
		movie.Genres = []string{"comedy", "drama"}
		reads.Done()
		<-start
		errB = app.models.Movies.Update(movie)
		afterB = *movie
	}()

	reads.Wait()  // both Get() calls have completed at the same version...
	close(start)  // ...then both Update() calls run; the version check decides
	writes.Wait() // ...and both have finished

	result := func(err error, m data.Movie, label string) envelope {
		if err == nil {
			return envelope{"client": label, "result": "200 OK — update applied", "movie": m}
		}
		if errors.Is(err, data.ErrEditConflict) {
			return envelope{"client": label, "result": "409 Conflict — edit conflict", "error": err.Error()}
		}
		return envelope{"client": label, "result": "error", "error": err.Error()}
	}

	env := envelope{
		"scenario": "Alice (runtime → 97 mins) and Bob (genres += comedy) both read version N, then update concurrently",
		"client_a": result(errA, afterA, "A (runtime)"),
		"client_b": result(errB, afterB, "B (genres)"),
		"note":     "exactly one update wins; the loser gets ErrEditConflict → 409, and no data is silently lost",
	}

	if err := app.writeJSON(w, http.StatusOK, env, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// ----------------------------------------------------------------------------
// DEMO-ONLY: the book's pg_sleep(10) + 3-second context deadline demonstration
// (the final model state has timeouts on every query; this endpoint reproduces
// the long-running-query case so you can watch it cancel).
// ----------------------------------------------------------------------------
func (app *application) demoTimeoutHandler(w http.ResponseWriter, r *http.Request) {
	if app.demoDB == nil {
		app.errorResponse(w, r, http.StatusServiceUnavailable, "no database connection pool")
		return
	}

	// Mimic a long-running query: PostgreSQL will sleep for 10 seconds...
	// ...but our context deadline is only 3 seconds away.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	var dummy []byte
	err := app.demoDB.QueryRowContext(ctx, "SELECT pg_sleep(10)").Scan(&dummy)
	if err != nil {
		// The context timeout fires first: pq cancels the statement, PostgreSQL
		// replies "canceling statement due to user request", and the client gets a
		// 500 — exactly what the book shows. (The log line lands in /demo/logs.)
		app.serverErrorResponse(w, r, err)
		// DEMO-ONLY housekeeping: the canceled connection can be handed back to the
		// pool in a bad state, which would make the *next* request fail with
		// "driver: bad connection". Ping once so database/sql discards it now,
		// keeping the rest of the demo endpoints unaffected.
		_ = app.demoDB.Ping()
		return
	}

	// Unreachable in practice (the sleep is longer than the deadline).
	err = app.writeJSON(w, http.StatusOK, envelope{"result": "query completed"}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
