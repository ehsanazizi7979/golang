package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/julienschmidt/httprouter"
)

// routesV16 is the book-faithful router for Chapter 16 "Authentication": the chain
// becomes recoverPanic(rateLimit(authenticate(router))) and POST /v1/tokens
// /authentication issues stateful authentication tokens.
func (app *application) routesV16() http.Handler {
	router := httprouter.New()

	// Custom error handlers.
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	// Register the endpoints from the book's routes() listing: healthcheck and the
	// five /v1/movies endpoints plus the user/token endpoints.
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)

	// Register the user authentication endpoints.
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandler)
	router.HandlerFunc(http.MethodPut, "/v1/users/activated", app.activateUserHandler)

	// Add the authentication token endpoint.
	router.HandlerFunc(http.MethodPost, "/v1/tokens/authentication", app.createAuthenticationTokenHandler)

	// Demo-only: expose the authenticated context user (the observable output of the
	// chapter's authenticate() middleware). This endpoint deliberately lives inside
	// the book's chain so it passes through authenticate().
	router.HandlerFunc(http.MethodGet, "/demo/whoami", app.demoWhoamiHandler)

	// Return the router wrapped with the recoverPanic, rateLimit and authenticate
	// middleware, in the order used in the book.
	return app.recoverPanic(app.rateLimit(app.authenticate(router)))
}

// demoWhoamiHandler reports which user the authenticate() middleware attached to the
// request context: either a real user (via Authorization: Bearer) or the AnonymousUser.
func (app *application) demoWhoamiHandler(w http.ResponseWriter, r *http.Request) {
	user := app.contextGetUser(r)

	if user.IsAnonymous() {
		app.writeJSON(w, http.StatusOK, envelope{"user": nil, "anonymous": true}, nil)
		return
	}
	app.writeJSON(w, http.StatusOK, envelope{"user": user, "anonymous": false}, nil)
}

// demoAuthFlowHandler walks the whole chapter 16 flow over HTTP against our own /ch16
// stage router: register a fresh user, mint an authentication token, then call
// /demo/whoami with no header, a valid bearer token, an invalid token and a
// malformed Authorization header. Each internal call is spaced out so the stage's
// rate limiter (2 req/sec, burst 4) never throttles the flow. Demo-only.
func (app *application) demoAuthFlowHandler(w http.ResponseWriter, r *http.Request) {
	client := &http.Client{Timeout: 15 * time.Second}
	steps := []envelope{}
	base := "http://localhost:4000"

	call := func(step, method, path string, body *string, header map[string]string) (int, string) {
		// Space the calls out so each gets a fresh token from the rate limiter.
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

	// 1. Register a fresh user for this flow.
	email := "flow-" + time.Now().Format("150405.000000000") + "@example.com"
	regBody := `{"name":"Flow User","email":"` + email + `","password":"pa55word"}`
	call("register flow user", http.MethodPost, "/ch16/v1/users", &regBody, nil)

	// 2. Mint an authentication token with the correct password.
	tokBody := `{"email":"` + email + `","password":"pa55word"}`
	_, mintResp := call("mint token", http.MethodPost, "/ch16/v1/tokens/authentication", &tokBody, nil)

	// Extract the plaintext token from the response.
	token := ""
	var parsed struct {
		AuthenticationToken struct {
			Token string `json:"token"`
		} `json:"authentication_token"`
	}
	if err := json.Unmarshal([]byte(mintResp), &parsed); err == nil {
		token = parsed.AuthenticationToken.Token
	}

	// 3. Wrong password -> 401 invalid authentication credentials.
	badBody := `{"email":"` + email + `","password":"wrongpass"}`
	call("mint token (wrong password)", http.MethodPost, "/ch16/v1/tokens/authentication", &badBody, nil)

	// 4. Whoami without a header -> AnonymousUser.
	call("whoami (no header)", http.MethodGet, "/ch16/demo/whoami", nil, nil)

	// 5. Whoami with the valid bearer token -> the real user.
	if token != "" {
		call("whoami (valid Bearer)", http.MethodGet, "/ch16/demo/whoami", nil,
			map[string]string{"Authorization": "Bearer " + token})
	} else {
		steps = append(steps, envelope{"step": "whoami (valid Bearer)", "error": "token could not be extracted from the mint response"})
	}

	// 6. Whoami with an invalid bearer token -> 401.
	call("whoami (invalid token)", http.MethodGet, "/ch16/demo/whoami", nil,
		map[string]string{"Authorization": "Bearer XXXXXXXXXXXXXXXXXXXXXXXXXXXX"})

	// 7. Malformed Authorization header -> 401.
	call("whoami (malformed header)", http.MethodGet, "/ch16/demo/whoami", nil,
		map[string]string{"Authorization": "INVALID"})

	// 8. Confirm the tokens table holds the authentication-scope row.
	call("tokens table (authentication scope)", http.MethodGet, "/ch16/demo/tokens", nil, nil)

	app.writeJSON(w, http.StatusOK, envelope{"ok": true, "note": "demo-only scripted chapter 16 flow", "steps": steps}, nil)
}
