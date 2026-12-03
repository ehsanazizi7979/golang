package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/julienschmidt/httprouter"
	"github.com/lib/pq"
)

// routesV17 is the book-faithful router for Chapter 17 "Permission-based
// Authorization": the five /v1/movies endpoints are wrapped with
// requirePermission("movies:read"/"movies:write", ...), which chains through
// requireActivatedUser() → requireAuthenticatedUser() before reaching the handler.
func (app *application) routesV17() http.Handler {
	router := httprouter.New()

	// Custom error handlers.
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)

	// Use the requirePermission() middleware on each of the /v1/movies** endpoints,
	// passing in the required permission code as the first parameter.
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.requirePermission("movies:read", app.listMoviesHandlerV9))
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.requirePermission("movies:write", app.createMovieHandlerV7))
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.requirePermission("movies:read", app.showMovieHandlerV7))
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.requirePermission("movies:write", app.updateMovieHandlerV8))
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.requirePermission("movies:write", app.deleteMovieHandlerV7))

	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandler)
	router.HandlerFunc(http.MethodPut, "/v1/users/activated", app.activateUserHandler)
	router.HandlerFunc(http.MethodPost, "/v1/tokens/authentication", app.createAuthenticationTokenHandler)

	return app.recoverPanic(app.rateLimit(app.authenticate(router)))
}

// POST /ch17/demo/reset — demo-only: empty the users table (cascading to
// users_permissions) and restore the four sample movies so /v1/movies/1 exists.
func (app *application) demoResetV17Handler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if _, err := app.demoDB.ExecContext(ctx, "DELETE FROM users"); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	if _, err := app.demoDB.ExecContext(ctx, "ALTER SEQUENCE users_id_seq RESTART WITH 1"); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	if err := app.demoSeed(); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	app.writeJSON(w, http.StatusOK, envelope{
		"message": "users emptied (users_permissions cascaded) and movies restored to the book's four samples",
	}, nil)
}

// POST /ch17/demo/seed — demo-only: run the book's psql setup from the 17.4
// demonstration (activate alice + faith — faith is already active in the book's
// walkthrough — grant every user movies:read, grant faith movies:write). The
// INSERTs use ON CONFLICT DO NOTHING so the endpoint can be clicked repeatedly;
// the composite primary key still enforces one row per user/permission pair.
func (app *application) demoSeedPermissionsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	steps := []envelope{}

	res, err := app.demoDB.ExecContext(ctx,
		`UPDATE users SET activated = true WHERE email IN ('alice@example.com', 'faith@example.com')`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	n, _ := res.RowsAffected()
	steps = append(steps, envelope{"statement": "UPDATE users SET activated = true WHERE email IN (alice, faith)", "rows_affected": n})

	res, err = app.demoDB.ExecContext(ctx, `
		INSERT INTO users_permissions
		SELECT id, (SELECT id FROM permissions WHERE code = 'movies:read') FROM users
		ON CONFLICT DO NOTHING`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	n, _ = res.RowsAffected()
	steps = append(steps, envelope{"statement": "INSERT read permission for all users", "rows_affected": n})

	// SELECT form instead of the book's VALUES(...subquery...) so that a missing
	// faith@example.com yields zero rows rather than a NOT NULL violation (the
	// book assumes she already exists from earlier chapters).
	res, err = app.demoDB.ExecContext(ctx, `
		INSERT INTO users_permissions
		SELECT users.id, permissions.id
		FROM users, permissions
		WHERE users.email = 'faith@example.com' AND permissions.code = 'movies:write'
		ON CONFLICT DO NOTHING`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	n, _ = res.RowsAffected()
	steps = append(steps, envelope{"statement": "INSERT write permission for faith", "rows_affected": n})

	app.writeJSON(w, http.StatusOK, envelope{"ok": true, "note": "demo-only: the book runs these statements via psql", "steps": steps}, nil)
}

// GET /ch17/demo/permissions — demo-only: the book's array_agg listing (extended
// with all users, activated or not, via LEFT JOINs so auto-granted permissions on
// registration are visible too).
func (app *application) demoPermissionsHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	rows, err := app.demoDB.QueryContext(ctx, `
		SELECT users.email, users.activated, COALESCE(array_agg(permissions.code), '{}')
		FROM users
		LEFT JOIN users_permissions ON users_permissions.user_id = users.id
		LEFT JOIN permissions ON users_permissions.permission_id = permissions.id
		GROUP BY users.email, users.activated
		ORDER BY users.email`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	defer rows.Close()

	type row struct {
		Email       string   `json:"email"`
		Activated   bool     `json:"activated"`
		Permissions []string `json:"permissions"`
	}
	list := []row{}
	for rows.Next() {
		var (
			email string
			act   bool
			perms []string
		)
		if err := rows.Scan(&email, &act, pq.Array(&perms)); err != nil {
			app.serverErrorResponse(w, r, err)
			return
		}
		if perms == nil {
			perms = []string{}
		}
		list = append(list, row{Email: email, Activated: act, Permissions: perms})
	}
	if err := rows.Err(); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	app.writeJSON(w, http.StatusOK, envelope{"users": list}, nil)
}

// GET /ch17/demo/authz-flow — demo-only scripted walk of the whole chapter over
// HTTP: reset, register alice/faith, run the book's permission seed, then prove
// every branch of the middleware chain (200 read, 403 not-permitted, 403 inactive,
// 401 anonymous, write success) plus the 17.5 auto-grant on registration. Calls
// are spaced so the stage's rate limiter never throttles the flow.
func (app *application) demoAuthzFlowHandler(w http.ResponseWriter, r *http.Request) {
	client := &http.Client{Timeout: 45 * time.Second}
	steps := []envelope{}
	base := "http://localhost:4000"

	call := func(step, method, path string, body *string, header map[string]string) (int, string) {
		time.Sleep(600 * time.Millisecond)
		var reader io.Reader
		if body != nil {
			reader = bytes.NewReader([]byte(*body))
		}
		req, err := http.NewRequest(method, base+path, reader)
		if err != nil {
			steps = append(steps, envelope{"step": step, "error": err.Error()})
			return 0, ""
		}
		req.Header.Set("Content-Type", "application/json")
		for k, v := range header {
			req.Header.Set(k, v)
		}
		resp, err := client.Do(req)
		if err != nil {
			steps = append(steps, envelope{"step": step, "error": err.Error()})
			return 0, ""
		}
		defer resp.Body.Close()
		bodyText, _ := io.ReadAll(resp.Body)
		steps = append(steps, envelope{
			"step":   step,
			"method": method,
			"path":   path,
			"status": resp.StatusCode,
			"body":   string(bodyText),
		})
		return resp.StatusCode, string(bodyText)
	}

	mint := func(step, email string) string {
		b := `{"email":"` + email + `","password":"pa55word"}`
		_, resp := call(step, http.MethodPost, "/ch17/v1/tokens/authentication", &b, nil)
		var parsed struct {
			AuthenticationToken struct {
				Token string `json:"token"`
			} `json:"authentication_token"`
		}
		if err := json.Unmarshal([]byte(resp), &parsed); err == nil {
			return parsed.AuthenticationToken.Token
		}
		return ""
	}

	authz := func(tok string) map[string]string {
		return map[string]string{"Authorization": "Bearer " + tok}
	}

	// 1-2. Reset users + movies.
	call("reset (users + movies)", http.MethodPost, "/ch17/demo/reset", nil, nil)

	// 3-4. Register the book's two users.
	aliceReg := `{"name":"Alice Smith","email":"alice@example.com","password":"pa55word"}`
	call("register alice", http.MethodPost, "/ch17/v1/users", &aliceReg, nil)
	faithReg := `{"name":"Faith Jones","email":"faith@example.com","password":"pa55word"}`
	call("register faith", http.MethodPost, "/ch17/v1/users", &faithReg, nil)

	// 5. The book's psql setup: activate both, read-for-all, faith write.
	call("seed permissions (book psql)", http.MethodPost, "/ch17/demo/seed", nil, nil)

	// 6-7. Mint tokens.
	aliceTok := mint("mint alice token", "alice@example.com")
	faithTok := mint("mint faith token", "faith@example.com")

	// 8. Alice (activated, movies:read) can fetch.
	call("GET /v1/movies/1 as alice → 200", http.MethodGet, "/ch17/v1/movies/1", nil, authz(aliceTok))

	// 9. Alice lacks movies:write → 403 notPermitted.
	call("DELETE /v1/movies/1 as alice → 403", http.MethodDelete, "/ch17/v1/movies/1", nil, authz(aliceTok))

	// 10. Faith has movies:write → 200 (movie deleted).
	call("DELETE /v1/movies/1 as faith → 200", http.MethodDelete, "/ch17/v1/movies/1", nil, authz(faithTok))

	// 11-12. 17.5: a brand-new user is auto-granted movies:read, but isn't activated.
	carolReg := `{"name":"Carol White","email":"carol@example.com","password":"pa55word"}`
	call("register carol (17.5 auto-grant)", http.MethodPost, "/ch17/v1/users", &carolReg, nil)
	carolTok := mint("mint carol token", "carol@example.com")

	// 13. Carol: authenticated but not activated → 403 inactiveAccount.
	call("GET /v1/movies/1 as carol → 403", http.MethodGet, "/ch17/v1/movies/1", nil, authz(carolTok))

	// 14. Anonymous → 401 authenticationRequired.
	call("GET /v1/movies/1 anonymous → 401", http.MethodGet, "/ch17/v1/movies/1", nil, nil)

	// 15. The permission table listing.
	call("permissions dump", http.MethodGet, "/ch17/demo/permissions", nil, nil)

	app.writeJSON(w, http.StatusOK, envelope{"ok": true, "note": "demo-only scripted chapter 17 flow", "steps": steps}, nil)
}
