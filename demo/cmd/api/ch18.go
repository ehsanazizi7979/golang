package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/julienschmidt/httprouter"
)

// The demo-only /ch18/* stage wires the book's final CORS chain around the current API:
//
//	return app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router))))
//
// The demo-only /ch18/demo/cors-flow endpoint then drives scripted cross-origin requests
// against that chain (trusted and untrusted origins, simple and preflight) and reports
// the Access-Control / Vary headers a web browser would act on.

// routesV18 returns the chapter 18 routes: the full chapter 17 endpoint set, wrapped in
// the final enableCORS() middleware chain from the book.
func (app *application) routesV18() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.requirePermission("movies:read", app.listMoviesHandlerV9))
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.requirePermission("movies:write", app.createMovieHandlerV7))
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.requirePermission("movies:read", app.showMovieHandlerV7))
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.requirePermission("movies:write", app.updateMovieHandlerV8))
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.requirePermission("movies:write", app.deleteMovieHandlerV7))
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandler)
	router.HandlerFunc(http.MethodPut, "/v1/users/activated", app.activateUserHandler)
	router.HandlerFunc(http.MethodPost, "/v1/tokens/authentication", app.createAuthenticationTokenHandler)

	// Add the enableCORS() middleware — deliberately positioned early in the chain, as
	// the book explains, so that even rate-limited responses carry the CORS headers.
	return app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router))))
}

// GET /ch18/demo/origins — demo-only: return the -cors-trusted-origins list the API
// was started with.
func (app *application) demoOriginsHandler(w http.ResponseWriter, r *http.Request) {
	app.writeJSON(w, http.StatusOK, envelope{
		"trusted_origins": app.config.cors.trustedOrigins,
	}, nil)
}

// demoCORSFlowHandler replays the chapter's cross-origin scenarios against the real
// /ch18 stage chain using an in-process HTTP client that sets Origin (and preflight)
// headers — exactly the headers a browser would send — and reports the CORS headers
// from each response.
func (app *application) demoCORSFlowHandler(w http.ResponseWriter, r *http.Request) {
	client := &http.Client{Timeout: 45 * time.Second}
	base := fmt.Sprintf("http://127.0.0.1:%d", app.config.port)
	trusted := "http://localhost:9000"
	untrusted := "http://localhost:9002"

	type corsResult struct {
		Label        string `json:"label"`
		Method       string `json:"method"`
		Path         string `json:"path"`
		OriginSent   string `json:"origin_sent"`
		ACRMSent     string `json:"acrm_sent,omitempty"`
		Status       int    `json:"status"`
		Expect       int    `json:"expect"`
		AllowOrigin  string `json:"access_control_allow_origin,omitempty"`
		AllowMethods string `json:"access_control_allow_methods,omitempty"`
		AllowHeaders string `json:"access_control_allow_headers,omitempty"`
		Vary         string `json:"vary,omitempty"`
		BodyExcerpt  string `json:"body_excerpt,omitempty"`
		OK           bool   `json:"ok"`
	}
	type probe struct {
		label           string
		method          string
		path            string
		origin          string // "" = no Origin header
		acrm            string // Access-Control-Request-Method (preflight only)
		acrh            string // Access-Control-Request-Headers (preflight only)
		auth            string // Bearer token ("" = none)
		body            string // JSON request body ("" = none)
		expect          int    // expected status code
		expectACAO      string // expected Access-Control-Allow-Origin ("" = must be absent)
		expectPreflight bool   // true → Access-Control-Allow-Methods/Headers must be set
	}

	// call performs one request against the /ch18 stage and returns status, CORS
	// headers and a body excerpt.
	call := func(p probe) (int, string, string, string, string, string, error) {
		time.Sleep(600 * time.Millisecond) // stay under the stage's 2 rps rate limit
		hdr := http.Header{}
		if p.origin != "" {
			hdr.Set("Origin", p.origin)
		}
		if p.acrm != "" {
			hdr.Set("Access-Control-Request-Method", p.acrm)
		}
		if p.acrh != "" {
			hdr.Set("Access-Control-Request-Headers", p.acrh)
		}
		if p.auth != "" {
			hdr.Set("Authorization", "Bearer "+p.auth)
		}
		var reader io.Reader
		if p.body != "" {
			hdr.Set("Content-Type", "application/json")
			reader = bytes.NewReader([]byte(p.body))
		}
		req, err := http.NewRequest(p.method, base+p.path, reader)
		if err != nil {
			return 0, "", "", "", "", "", err
		}
		req.Header = hdr
		resp, err := client.Do(req)
		if err != nil {
			return 0, "", "", "", "", "", err
		}
		defer resp.Body.Close()
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		ex := strings.Join(strings.Fields(string(respBody)), " ")
		if len(ex) > 90 {
			ex = ex[:90] + "…"
		}
		return resp.StatusCode,
			resp.Header.Get("Access-Control-Allow-Origin"),
			resp.Header.Get("Access-Control-Allow-Methods"),
			resp.Header.Get("Access-Control-Allow-Headers"),
			strings.Join(resp.Header.Values("Vary"), ", "),
			ex, nil
	}

	// Setup: reset tables (exact-path, no CORS chain), then register alice so the
	// credentialed probes have a real account and Bearer token.
	setup := func(step, method, path, body string) (int, string, error) {
		time.Sleep(600 * time.Millisecond)
		var reader io.Reader
		if body != "" {
			reader = bytes.NewReader([]byte(body))
		}
		req, err := http.NewRequest(method, base+path, reader)
		if err != nil {
			return 0, "", err
		}
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := client.Do(req)
		if err != nil {
			return 0, "", err
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		if resp.StatusCode >= 300 {
			return resp.StatusCode, string(b), fmt.Errorf("%s: status %d", step, resp.StatusCode)
		}
		return resp.StatusCode, string(b), nil
	}

	if _, _, err := setup("reset", http.MethodPost, "/ch18/demo/reset", ""); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	aliceReg := `{"name":"Alice Jones","email":"alice@example.com","password":"pa55word"}`
	if _, _, err := setup("register alice", http.MethodPost, "/ch18/v1/users", aliceReg); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	// Activate alice and grant movies:read using the chapter 17 seed (the book's
	// psql statements), so the credentialed GET probe passes requireActivatedUser.
	if _, _, err := setup("seed permissions", http.MethodPost, "/ch17/demo/seed", ""); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// The credentialed GET probe needs a Bearer token minted up front.
	tokBody := `{"email":"alice@example.com","password":"pa55word"}`
	_, rawTok, err := setup("mint alice token", http.MethodPost, "/ch18/v1/tokens/authentication", tokBody)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	var tok struct {
		AuthenticationToken struct {
			Token string `json:"token"`
		} `json:"authentication_token"`
	}
	if err := json.Unmarshal([]byte(rawTok), &tok); err != nil || tok.AuthenticationToken.Token == "" {
		app.serverErrorResponse(w, r, fmt.Errorf("mint alice token: %v", err))
		return
	}
	aliceToken := tok.AuthenticationToken.Token

	probes := []probe{
		{"simple GET from a trusted origin", http.MethodGet, "/ch18/v1/healthcheck", trusted, "", "", "", "", http.StatusOK, trusted, false},
		{"simple GET from an untrusted origin", http.MethodGet, "/ch18/v1/healthcheck", untrusted, "", "", "", "", http.StatusOK, "", false},
		{"simple GET with no Origin header", http.MethodGet, "/ch18/v1/healthcheck", "", "", "", "", "", http.StatusOK, "", false},
		{"preflight OPTIONS from a trusted origin", http.MethodOptions, "/ch18/v1/tokens/authentication", trusted, "POST", "content-type", "", "", http.StatusOK, trusted, true},
		{"preflight OPTIONS from an untrusted origin (router auto-OPTIONS, no CORS approval)", http.MethodOptions, "/ch18/v1/tokens/authentication", untrusted, "POST", "content-type", "", "", http.StatusOK, "", false},
		{"OPTIONS without Access-Control-Request-Method — not identified as a preflight", http.MethodOptions, "/ch18/v1/tokens/authentication", trusted, "", "", "", "", http.StatusOK, trusted, false},
		{"real POST (the request after a successful preflight)", http.MethodPost, "/ch18/v1/tokens/authentication", trusted, "", "", "", tokBody, http.StatusCreated, trusted, false},
		{"credentialed GET with a Bearer token", http.MethodGet, "/ch18/v1/movies", trusted, "", "", aliceToken, "", http.StatusOK, trusted, false},
	}

	results := make([]corsResult, 0, len(probes))
	allOK := true
	for _, p := range probes {
		status, allowOrigin, allowMethods, allowHeaders, vary, excerpt, err := call(p)
		if err != nil {
			app.serverErrorResponse(w, r, err)
			return
		}
		res := corsResult{
			Label:        p.label,
			Method:       p.method,
			Path:         p.path,
			OriginSent:   p.origin,
			ACRMSent:     p.acrm,
			Status:       status,
			Expect:       p.expect,
			AllowOrigin:  allowOrigin,
			AllowMethods: allowMethods,
			AllowHeaders: allowHeaders,
			Vary:         vary,
			BodyExcerpt:  excerpt,
		}
		// Browser-style verdicts: the response must carry exactly the CORS approval the
		// probe expects — a trusted origin gets its origin reflected (plus methods +
		// headers on a preflight), anything else must get NO Access-Control-Allow-Origin
		// at all, which is what makes the browser block JavaScript from reading it.
		res.OK = status == p.expect && allowOrigin == p.expectACAO
		if res.OK && p.expectPreflight {
			res.OK = allowMethods == "OPTIONS, PUT, PATCH, DELETE" &&
				allowHeaders == "Authorization, Content-Type"
		} else if res.OK {
			res.OK = allowMethods == "" && allowHeaders == ""
		}
		if !res.OK {
			allOK = false
		}
		results = append(results, res)
	}

	app.writeJSON(w, http.StatusOK, envelope{
		"trusted_origins": app.config.cors.trustedOrigins,
		"chain":           "recoverPanic(enableCORS(rateLimit(authenticate(router))))",
		"ok":              allOK,
		"steps":           results,
		"note":            "demo-only: scripted cross-origin requests against the /ch18 stage",
	}, nil)
}
