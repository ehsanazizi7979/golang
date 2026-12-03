package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/julienschmidt/httprouter"
)

// ============================================================================
// Chapter 15 stage (under the demo-only /ch15 prefix). The chapter's endpoint
// delta is on top of the chapter-14 chain:
//
//   - PUT /v1/users/activated — activateUserHandler (cmd/api/users.go): the
//     user submits the plaintext activation token from their welcome email.
//   - Registration now generates a cryptographically-secure activation token
//     (crypto/rand → base32, SHA-256 hash stored in the new tokens table) and
//     includes it in the welcome email.
//
//   - Demo-only additions: GET /ch15/demo/activate-flow (scripted end-to-end
//     activation: register → read token from the catcher inbox → activate →
//     repeat-use rejected → DB state) and GET /ch15/demo/tokens (inspect the
//     tokens table, like the book's psql SELECT * FROM tokens).
// ============================================================================

// routesV15 returns the chapter-15 router: the book's endpoints plus the
// registration endpoint (chapter-15 final: activation token + background
// email) and the new PUT /v1/users/activated endpoint, all wrapped with
// recoverPanic() and rateLimit() exactly as the book's routes() method does
// by this point in the book.
func (app *application) routesV15() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)
	// Add the routes for the POST /v1/users and PUT /v1/users/activated endpoints.
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandler)
	router.HandlerFunc(http.MethodPut, "/v1/users/activated", app.activateUserHandler)

	return app.recoverPanic(app.rateLimit(router))
}

// tokenPattern matches the 26-character base32 activation token inside a
// captured welcome email body.
var tokenPattern = regexp.MustCompile(`"token":\s*"([A-Z2-7]{26})"`)

// flowStep is one recorded step of the demo activation flow.
type flowStep struct {
	Step   string      `json:"step"`
	Status int         `json:"status,omitempty"`
	Detail string      `json:"detail,omitempty"`
	Body   interface{} `json:"body,omitempty"`
}

// demoTokensHandler (GET /ch15/demo/tokens) returns the contents of the tokens
// table — the demo equivalent of the book's `SELECT * FROM tokens` psql output.
func (app *application) demoTokensHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	rows, err := app.demoDB.QueryContext(ctx,
		`SELECT encode(hash, 'hex'), user_id, expiry, scope FROM tokens ORDER BY user_id, scope`)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	defer rows.Close()
	var tokens []map[string]interface{}
	for rows.Next() {
		var hash string
		var userID int64
		var expiry time.Time
		var scope string
		if err := rows.Scan(&hash, &userID, &expiry, &scope); err != nil {
			app.serverErrorResponse(w, r, err)
			return
		}
		tokens = append(tokens, map[string]interface{}{
			"hash":    "\\x" + hash,
			"user_id": userID,
			"expiry":  expiry,
			"scope":   scope,
		})
	}
	if err := rows.Err(); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	if tokens == nil {
		tokens = []map[string]interface{}{}
	}
	app.writeJSON(w, http.StatusOK, envelope{"tokens": tokens}, nil)
}

// appendTokensStep queries the tokens table and appends the current rows as a
// demo step (helper for demoActivateFlowHandler).
func (app *application) appendTokensStep(r *http.Request, add func(flowStep), label string) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	rows, err := app.demoDB.QueryContext(ctx,
		`SELECT encode(hash, 'hex'), user_id, expiry, scope FROM tokens ORDER BY user_id`)
	if err != nil {
		add(flowStep{Step: label, Detail: "error: " + err.Error()})
		return
	}
	defer rows.Close()
	var list []map[string]interface{}
	for rows.Next() {
		var hash string
		var userID int64
		var expiry time.Time
		var scope string
		if err := rows.Scan(&hash, &userID, &expiry, &scope); err != nil {
			continue
		}
		list = append(list, map[string]interface{}{
			"hash": "\\x" + hash, "user_id": userID, "expiry": expiry, "scope": scope,
		})
	}
	if list == nil {
		list = []map[string]interface{}{}
	}
	add(flowStep{Step: label, Body: map[string]interface{}{"count": len(list), "rows": list}})
}

// demoActivateFlowHandler (GET /ch15/demo/activate-flow) runs the chapter's
// whole activation workflow end-to-end against this same server, exactly as a
// client would: register a brand-new user, read the plaintext token out of the
// welcome email captured by the SMTP catcher, activate the user with it, prove
// the token is single-use, and show the resulting database state. DEMO-ONLY.
func (app *application) demoActivateFlowHandler(w http.ResponseWriter, r *http.Request) {
	var steps []flowStep
	add := func(s flowStep) { steps = append(steps, s) }

	base := fmt.Sprintf("http://127.0.0.1:%d", app.config.port)

	// Step 1: register a brand-new user (unique email so the flow can be re-run).
	email := fmt.Sprintf("faith-%d@example.com", time.Now().UnixNano())
	body := fmt.Sprintf(`{"name": "Faith Smith", "email": %q, "password": "pa55word"}`, email)
	req, err := http.NewRequest(http.MethodPost, base+"/ch15/v1/users", strings.NewReader(body))
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		add(flowStep{Step: "register", Detail: "error: " + err.Error()})
		app.writeJSON(w, http.StatusOK, envelope{"steps": steps}, nil)
		return
	}
	var regBody interface{}
	_ = json.NewDecoder(resp.Body).Decode(&regBody)
	_ = resp.Body.Close()
	add(flowStep{Step: "register POST /ch15/v1/users", Status: resp.StatusCode, Body: regBody})
	if resp.StatusCode != http.StatusAccepted {
		app.writeJSON(w, http.StatusOK, envelope{"steps": steps,
			"hint": "registration failed (a 429 here means the rate limiter — pause and retry)"}, nil)
		return
	}

	// Step 2: wait for the background welcome email to land in the catcher inbox
	// and extract the plaintext activation token from it.
	var token string
	var mailTo, mailSubject string
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		emailInbox.Lock()
		for i := len(emailInbox.mails) - 1; i >= 0; i-- {
			m := emailInbox.mails[i]
			found := false
			for _, to := range m.To {
				if to == email {
					found = true
					break
				}
			}
			if !found {
				continue
			}
			if match := tokenPattern.FindStringSubmatch(m.Body); match != nil {
				token = match[1]
				mailTo = strings.Join(m.To, ",")
				mailSubject = m.Subject
			}
			break
		}
		emailInbox.Unlock()
		if token != "" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if token == "" {
		add(flowStep{Step: "welcome email", Detail: "no email with an activation token arrived within 5s"})
		app.writeJSON(w, http.StatusOK, envelope{"steps": steps}, nil)
		return
	}
	add(flowStep{Step: "welcome email captured", Detail: fmt.Sprintf("to=%s subject=%q token=%s", mailTo, mailSubject, token)})

	// Step 3: show the tokens table — one activation row, expiry = now + 3 days.
	app.appendTokensStep(r, add, "tokens table after registration (1 row, expiry +3 days)")

	// Step 4: activate the user with the plaintext token from the email.
	req, _ = http.NewRequest(http.MethodPut, base+"/ch15/v1/users/activated",
		strings.NewReader(fmt.Sprintf(`{"token": %q}`, token)))
	req.Header.Set("Content-Type", "application/json")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		add(flowStep{Step: "activate", Detail: "error: " + err.Error()})
		app.writeJSON(w, http.StatusOK, envelope{"steps": steps}, nil)
		return
	}
	var actBody interface{}
	_ = json.NewDecoder(resp.Body).Decode(&actBody)
	_ = resp.Body.Close()
	add(flowStep{Step: "activate PUT /ch15/v1/users/activated", Status: resp.StatusCode, Body: actBody})

	// Step 5: repeat the same request — the token has been deleted, so it must fail.
	req, _ = http.NewRequest(http.MethodPut, base+"/ch15/v1/users/activated",
		strings.NewReader(fmt.Sprintf(`{"token": %q}`, token)))
	req.Header.Set("Content-Type", "application/json")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		add(flowStep{Step: "activate again", Detail: "error: " + err.Error()})
		app.writeJSON(w, http.StatusOK, envelope{"steps": steps}, nil)
		return
	}
	var repeatBody interface{}
	_ = json.NewDecoder(resp.Body).Decode(&repeatBody)
	_ = resp.Body.Close()
	add(flowStep{Step: "activate again with the same token (single-use)", Status: resp.StatusCode, Body: repeatBody})

	// Step 6: show the tokens table is now empty, and the users row has
	// activated = true with version bumped to 2.
	app.appendTokensStep(r, add, "tokens table after activation (token deleted)")

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	var activated bool
	var version int
	err = app.demoDB.QueryRowContext(ctx,
		`SELECT activated, version FROM users WHERE email = $1`, email).Scan(&activated, &version)
	if err != nil {
		add(flowStep{Step: "users table", Detail: "error: " + err.Error()})
	} else {
		add(flowStep{Step: "users table row", Detail: fmt.Sprintf("email=%s activated=%t version=%d", email, activated, version)})
	}

	app.writeJSON(w, http.StatusOK, envelope{"steps": steps}, nil)
}
