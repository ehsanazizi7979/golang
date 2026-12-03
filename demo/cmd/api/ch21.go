package main

import (
	"encoding/json"
	"expvar"
	"fmt"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"

	"github.com/julienschmidt/httprouter"
)

// Chapter 21 "Deployment and Hosting" changes no application routes — the
// deployment story is entirely Makefile rules, remote/ files and Caddy. What it
// does assume (see the deployment terminals on pp. 531–545) is the book's
// current healthcheck response: a JSON envelope with nested system_info (the
// form the handler has had since chapters 2–3, which earlier demo stages never
// adopted). The /ch21 stage therefore serves the book-faithful JSON version.

// healthcheckJSONHandler is the book's final healthcheckHandler (envelope with
// system_info) — the response shown by every chapter-21 deployment terminal.
func (app *application) healthcheckJSONHandler(w http.ResponseWriter, r *http.Request) {
	env := envelope{
		"status": "available",
		"system_info": map[string]string{
			"environment": app.config.env,
			"version":     version,
		},
	}
	err := app.writeJSON(w, http.StatusOK, env, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// routesV21 is identical to the chapter-19 chain (ch21 adds no routes or
// middleware) except that GET /v1/healthcheck responds with the book's JSON
// envelope instead of the chapter-1 plain text.
func (app *application) routesV21() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckJSONHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.requirePermission("movies:read", app.listMoviesHandlerV9))
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.requirePermission("movies:write", app.createMovieHandlerV7))
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.requirePermission("movies:read", app.showMovieHandlerV7))
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.requirePermission("movies:write", app.updateMovieHandlerV8))
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.requirePermission("movies:write", app.deleteMovieHandlerV7))
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandler)
	router.HandlerFunc(http.MethodPut, "/v1/users/activated", app.activateUserHandler)
	router.HandlerFunc(http.MethodPost, "/v1/tokens/authentication", app.createAuthenticationTokenHandler)
	router.Handler(http.MethodGet, "/debug/vars", expvar.Handler())

	return app.metrics(app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router)))))
}

// GET /ch21/demo/caddyfile — demo-only: return the book's final Caddyfile
// (remote/production/Caddyfile) exactly as it is deployed by
// make production/configure/caddyfile.
func (app *application) demoCaddyfileHandler(w http.ResponseWriter, r *http.Request) {
	caddyfile := `# Set the email address that should be used to contact you if there is a problem with
# your TLS certificates.
{
  email you@example.com
}
# Remove the http:// prefix from your site address.
greenlight.alexedwards.net {
  respond /debug/* "Not Permitted" 403
  reverse_proxy localhost:4000
}`
	app.writeJSON(w, http.StatusOK, envelope{
		"caddyfile":   caddyfile,
		"file":        "remote/production/Caddyfile",
		"deployed_by": "make production/configure/caddyfile",
		"rules": []string{
			`respond /debug/* "Not Permitted" 403 — block the metrics endpoint`,
			"reverse_proxy localhost:4000 — forward everything else to the API",
			"automatic HTTPS via Let's Encrypt once the http:// prefix is removed",
		},
		"note": "demo-only: the file the book uploads to /etc/caddy/Caddyfile",
	}, nil)
}

// GET /ch21/demo/headers — demo-only: echo the request headers as the
// application sees them. Reached through /ch21/proxy/... it proves the proxy
// added X-Forwarded-For — the header the chapter-20 realip-based rate limiter
// reads when Caddy sits in front of the API (the book's exact setup).
func (app *application) demoHeadersHandler(w http.ResponseWriter, r *http.Request) {
	app.writeJSON(w, http.StatusOK, envelope{
		"path":            r.URL.Path,
		"remote_addr":     r.RemoteAddr,
		"x_forwarded_for": r.Header.Get("X-Forwarded-For"),
		"x_real_ip":       r.Header.Get("X-Real-IP"),
		"note":            "demo-only: headers as seen by the handler; x_forwarded_for is added by the /ch21/proxy mini-reverse-proxy (Caddy stand-in)",
	}, nil)
}

// demoCaddyProxyHandler implements the book's Caddyfile as an in-process mini
// reverse proxy, reachable at /ch21/proxy/<path>:
//
//	respond /debug/* "Not Permitted" 403
//	reverse_proxy localhost:4000
//
// Requests are forwarded to this server's /ch21 stage (the stand-in for the
// production binary), and — just like Caddy — Go's ReverseProxy appends an
// X-Forwarded-For header with the client IP, which realip.FromRequest() (ch20)
// then reads for rate limiting.
func (app *application) demoCaddyProxyHandler(w http.ResponseWriter, r *http.Request) {
	target := strings.TrimPrefix(r.URL.Path, "/ch21/proxy")
	if target == "" {
		target = "/"
	}
	// Caddyfile rule 1: block the metrics endpoint before it reaches the app.
	if strings.HasPrefix(target, "/debug/") {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusForbidden)
		_, _ = io.WriteString(w, "Not Permitted")
		return
	}
	// Caddyfile rule 2: reverse_proxy — forward to the /ch21 stage (the
	// production app stand-in) on this server.
	r.URL.Path = "/ch21" + target
	proxy := httputil.NewSingleHostReverseProxy(&url.URL{
		Scheme: "http",
		Host:   fmt.Sprintf("127.0.0.1:%d", app.config.port),
	})
	proxy.ServeHTTP(w, r)
}

// POST /ch21/demo/proxy-flow — demo-only: scripted walkthrough of the
// deployment chapter's story — healthcheck through the proxy (JSON envelope),
// the X-Forwarded-For evidence, the /debug/* 403 block, auth on the proxied
// API, and a rate-limit burst through the proxy (the limiter keys on the
// forwarded client IP via realip).
func (app *application) demoProxyFlowHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	base := fmt.Sprintf("http://127.0.0.1:%d", app.config.port)
	steps := []envelope{}
	ok := true

	// get performs a GET, optionally retrying while the shared rate-limit
	// bucket refills (rps=2, so a retry every 500ms should get a token).
	get := func(label, path string, attempts int) (int, string) {
		status := 0
		body := ""
		for i := 0; i < attempts; i++ {
			if i > 0 {
				time.Sleep(500 * time.Millisecond)
			}
			resp, err := http.Get(base + path)
			if err != nil {
				steps = append(steps, envelope{"step": label, "ok": false, "error": err.Error()})
				ok = false
				return 0, ""
			}
			b, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			status, body = resp.StatusCode, string(b)
			if status != http.StatusTooManyRequests {
				break
			}
		}
		return status, body
	}

	// Step 1: the book's production healthcheck, through the proxy.
	s, b := get("proxy GET /v1/healthcheck → JSON system_info", "/ch21/proxy/v1/healthcheck", 4)
	s1ok := s == 200 && strings.Contains(b, "system_info") && strings.Contains(b, "available")
	steps = append(steps, envelope{"step": "proxy GET /v1/healthcheck → JSON system_info", "ok": s1ok, "status": s})
	if !s1ok {
		ok = false
	}
	time.Sleep(600 * time.Millisecond)

	// Step 2: X-Forwarded-For evidence (headers echoed after the proxy).
	s, b = get("proxied request carries X-Forwarded-For", "/ch21/proxy/demo/headers", 2)
	var hdrs envelope
	xff := ""
	if err := json.Unmarshal([]byte(b), &hdrs); err == nil {
		xff, _ = hdrs["x_forwarded_for"].(string)
	}
	s2ok := s == 200 && xff != ""
	steps = append(steps, envelope{"step": "proxied request carries X-Forwarded-For", "ok": s2ok, "x_forwarded_for": xff, "status": s})
	if !s2ok {
		ok = false
	}

	// Step 3: Caddyfile respond rule — /debug/* blocked with 403.
	s, _ = get("Caddyfile blocks /debug/* with 403", "/ch21/proxy/debug/vars", 1)
	s3ok := s == 403
	steps = append(steps, envelope{"step": "Caddyfile blocks /debug/* with 403", "ok": s3ok, "status": s})
	if !s3ok {
		ok = false
	}
	time.Sleep(600 * time.Millisecond)

	// Step 4: the proxied API still enforces authentication (401 anon).
	s, _ = get("proxied /v1/movies requires auth → 401", "/ch21/proxy/v1/movies", 3)
	s4ok := s == 401
	steps = append(steps, envelope{"step": "proxied /v1/movies requires auth → 401", "ok": s4ok, "status": s})
	if !s4ok {
		ok = false
	}
	time.Sleep(600 * time.Millisecond)

	// Step 5: burst through the proxy — the limiter (keyed by the forwarded
	// IP via realip) trips with 429s. Burst=4 < 6, so at least two 429s are
	// guaranteed regardless of the starting bucket level.
	statuses := []int{}
	for i := 0; i < 6; i++ {
		resp, err := http.Get(base + "/ch21/proxy/v1/healthcheck")
		if err != nil {
			ok = false
			continue
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		statuses = append(statuses, resp.StatusCode)
	}
	late429 := 0
	for _, st := range statuses {
		if st == 429 {
			late429++
		}
	}
	s5ok := late429 >= 1
	steps = append(steps, envelope{"step": "burst ×6 through proxy → rate-limited", "ok": s5ok, "statuses": statuses, "count_429": late429})
	if !s5ok {
		ok = false
	}

	app.writeJSON(w, http.StatusOK, envelope{
		"ok":    ok,
		"steps": steps,
		"note":  "demo-only: Caddyfile semantics (respond403 + reverse_proxy) running in-process; the proxy targets the /ch21 stage, which stands in for the production binary",
	}, nil)
}
