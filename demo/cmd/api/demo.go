package main

// ============================================================================
// DEMO-ONLY FILE — this is NOT part of the book. It exists so the chapter-1/2
// summary page can be served by the same program as the book's API, and so the
// page can show a live server log. Everything here is clearly namespaced
// "demo*". The book's own files (main.go, routes.go, healthcheck.go, movies.go,
// helpers.go) are unchanged apart from the single Handler line marked in
// main.go.
// ============================================================================

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// demoLog is an in-memory ring buffer of recent log lines, exposed at
// GET /demo/logs so the summary page can display a live server console.
var demoLog = struct {
	sync.Mutex
	lines []string
}{}

const demoLogMax = 200

func appendDemoLog(s string) {
	for _, line := range strings.Split(s, "\n") {
		line = strings.TrimRight(line, "\r")
		if line == "" {
			continue
		}
		demoLog.Lock()
		demoLog.lines = append(demoLog.lines, line)
		if len(demoLog.lines) > demoLogMax {
			demoLog.lines = demoLog.lines[len(demoLog.lines)-demoLogMax:]
		}
		demoLog.Unlock()
	}
}

// demoLogWriter receives everything the book's logger writes (via the
// io.MultiWriter tee in main.go), so log lines like "starting development server
// on :4000" and "database connection pool established" show up in /demo/logs
// while still going to the real console.
type demoLogWriter struct{}

func (demoLogWriter) Write(p []byte) (int, error) {
	appendDemoLog(string(p))
	return len(p), nil
}

// demoWrap adds request logging, serves the summary page at "/", and dispatches
// requests under the demo-only /ch3/ and /ch4/ prefixes to those stages of the API
// (everything else runs the chapter-2 code, exactly as the book left it).
func (app *application) demoWrap(h http.Handler) http.Handler {
	// Build the chapter-3, chapter-4 and chapter-5 routers once at startup. (Chapter 5
	// changes no handlers, so its stage behaves exactly like chapter 4's — but the
	// prefix is available so the demo can mirror the book's progression.)
	// Chapter 19's chain is shared with /ch20. (It used to be critical that
	// this happened only once — metrics() registers its expvar variables at
	// chain-build time and a duplicate registration panics — but metrics() now
	// reuses existing registrations via expvarRegisterInt/expvarRegisterMap, so each stage may
	// build its own chain; see /ch21 below.)
	ch19 := app.routesV19()
	// Chapter 21's chain: identical routes, but GET /v1/healthcheck answers
	// with the book's JSON envelope (the form every deployment terminal shows).
	ch21 := app.routesV21()
	stages := map[string]http.Handler{
		"/ch3": app.routesV3(),
		"/ch4": app.routesV4(),
		"/ch5": app.routesV4(),
		// Chapter 6 adds no handler changes either (its work is in migration
		// files), so the stage behaves exactly like chapters 4/5.
		"/ch6": app.routesV4(),
		// Chapter 7 is the first stage with new handler behavior: real CRUD
		// against the movies table (create → 201 + Location, fetch → 404s,
		// update → version increment, delete).
		"/ch7": app.routesV7(),
		// Chapter 8: partial updates via PATCH with pointer fields, and
		// optimistic-locking conflicts answered with 409.
		"/ch8": app.routesV8(),
		// Chapter 9: GET /v1/movies with filtering, full-text search, sorting
		// and pagination.
		"/ch9": app.routesV9(),
		// Chapter 10: the full endpoint set wrapped with the recoverPanic()
		// middleware, plus demo-only panic/error endpoints inside the recovered
		// router. (The structured logger itself is process-wide — see main.go.)
		"/ch10": app.routesV10(),
		// Chapter 11: same endpoints as ch10, but the chain gains the
		// rateLimit() middleware — per-IP token-bucket limiting (2 rps,
		// burst 4 by default, configurable via flags).
		"/ch11": app.routesV11(),
		// Chapter 12 adds no endpoint changes — its work is the app.serve()
		// refactor and graceful-shutdown signal handling (process-wide, in
		// server.go) — so the stage reuses the chapter-11 chain.
		"/ch12": app.routesV11(),
		// Chapter 13: POST /v1/users registration on top of the ch12 chain.
		"/ch13": app.routesV13(),
		// Chapter 14: same endpoint set, but POST /v1/users returns 202 Accepted and
		// sends the welcome email as a background task.
		"/ch14": app.routesV14(),
		// Chapter 15: registration now also generates an activation token (included
		// in the welcome email), plus the new PUT /v1/users/activated endpoint.
		"/ch15": app.routesV15(),
		// Chapter 16: POST /v1/tokens/authentication issues stateful authentication
		// tokens, and the chain gains the authenticate() middleware (anonymous or
		// Bearer-authenticated context user).
		"/ch16": app.routesV16(),
		// Chapter 17: the five /v1/movies endpoints are wrapped with
		// requirePermission("movies:read"/"movies:write"), which chains through
		// requireActivatedUser() → requireAuthenticatedUser().
		"/ch17": app.routesV17(),
		// Chapter 18: same endpoints, but the chain gains the enableCORS() middleware
		// (early in the chain so even rate-limited responses carry CORS headers), and
		// the server is started with -cors-trusted-origins for the /ch18 CORS matrix.
		"/ch18": app.routesV18(),
		// Chapter 19: same endpoints plus GET /debug/vars (expvar.Handler()), with
		// the new metrics() middleware outermost — it tallies requests, responses,
		// processing time and per-status counts for everything on this stage.
		"/ch19": ch19,
		// Chapter 20 adds no route changes — its work is the Makefile, the
		// -version flag, burn-in build values, vendoring and the audit rule —
		// so the stage reuses the chapter-19 chain (same instance, see above).
		"/ch20": ch19,
		// Chapter 21 is the deployment chapter: same routes as ch19, but the
		// healthcheck responds with the book's JSON system_info envelope.
		"/ch21": ch21,
		"/ch22": app.routesV22(),
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Chapter 21's mini reverse proxy (the in-process Caddyfile): every
		// /ch21/proxy/<path> request is handled here — before the stage
		// dispatch — by the respond/reverse_proxy rules in ch21.go.
		if strings.HasPrefix(r.URL.Path, "/ch21/proxy/") {
			app.demoCaddyProxyHandler(w, r)
			return
		}
		// Demo-only routes handled before the book's router:
		switch r.URL.Path {
		case "/":
			app.serveSummary(w, r)
			return
		case "/demo/logs":
			app.demoLogsHandler(w, r)
			return
		case "/ch5/demo/db":
			app.demoDBHandler(w, r)
			return
		case "/ch6/demo/migrations":
			app.demoMigrationsHandler(w, r)
			return
		case "/ch7/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch8/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch8/demo/edit-conflict":
			app.demoEditConflictHandler(w, r)
			return
		case "/ch8/demo/timeout":
			app.demoTimeoutHandler(w, r)
			return
		case "/ch9/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch10/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch11/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch11/demo/burst":
			app.demoBurstHandler(w, r)
			return
		case "/ch12/demo/reset":
			app.demoResetHandler(w, r)
			return
		case "/ch12/demo/shutdown":
			app.demoGracefulShutdownHandler(w, r)
			return
		case "/ch12/demo/sigkill":
			app.demoSigkillHandler(w, r)
			return
		case "/ch13/demo/reset":
			app.demoUsersResetHandler(w, r)
			return
		case "/demo/emails":
			app.demoEmailsHandler(w, r)
			return
		case "/ch14/demo/reset":
			app.demoUsersResetHandler(w, r)
			return
		case "/ch14/demo/bg-shutdown":
			app.demoBgShutdownHandler(w, r)
			return
		case "/ch14/demo/bg-shutdown/status":
			app.demoBgShutdownStatusHandler(w, r)
			return
		case "/ch15/demo/reset":
			app.demoUsersResetHandler(w, r)
			return
		case "/ch15/demo/tokens":
			app.demoTokensHandler(w, r)
			return
		case "/ch15/demo/activate-flow":
			app.demoActivateFlowHandler(w, r)
			return
		case "/ch16/demo/reset":
			app.demoUsersResetHandler(w, r)
			return
		case "/ch16/demo/tokens":
			app.demoTokensHandler(w, r)
			return
		case "/ch16/demo/auth-flow":
			app.demoAuthFlowHandler(w, r)
			return
		case "/ch17/demo/reset":
			app.demoResetV17Handler(w, r)
			return
		case "/ch17/demo/seed":
			app.demoSeedPermissionsHandler(w, r)
			return
		case "/ch17/demo/permissions":
			app.demoPermissionsHandler(w, r)
			return
		case "/ch17/demo/authz-flow":
			app.demoAuthzFlowHandler(w, r)
			return
		case "/ch18/demo/reset":
			app.demoResetV17Handler(w, r)
			return
		case "/ch18/demo/cors-flow":
			app.demoCORSFlowHandler(w, r)
			return
		case "/ch18/demo/origins":
			app.demoOriginsHandler(w, r)
			return
		case "/ch19/demo/reset":
			app.demoMetricsResetHandler(w, r)
			return
		case "/ch19/demo/summary":
			app.demoMetricsSummaryHandler(w, r)
			return
		case "/ch19/demo/metrics-flow":
			app.demoMetricsFlowHandler(w, r)
			return
		case "/ch20/demo/build-info":
			app.demoBuildInfoHandler(w, r)
			return
		case "/ch20/demo/build":
			app.demoBuildHandler(w, r)
			return
		case "/ch20/demo/audit":
			app.demoAuditHandler(w, r)
			return
		case "/ch21/demo/caddyfile":
			app.demoCaddyfileHandler(w, r)
			return
		case "/ch21/demo/proxy-flow":
			app.demoProxyFlowHandler(w, r)
			return
		case "/ch21/demo/headers":
			app.demoHeadersHandler(w, r)
			return
		}

		// DEMO-ONLY: restore the book's four sample movies on first request if the
		// table is empty (the book seeds them by hand with curl).
		app.demoSeedIfEmpty()

		start := time.Now()
		sw := &demoStatusWriter{ResponseWriter: w, status: http.StatusOK}
		origPath := r.URL.Path

		dispatched := false
		for prefix, stageHandler := range stages {
			if strings.HasPrefix(origPath, prefix+"/") {
				// Rewrite the URL, stripping the stage prefix, then dispatch to the
				// stage's router.
				r2 := *r
				u := *r.URL
				u.Path = strings.TrimPrefix(origPath, prefix)
				if u.Path == "" {
					u.Path = "/"
				}
				r2.URL = &u
				stageHandler.ServeHTTP(sw, &r2)
				dispatched = true
				break
			}
		}
		if !dispatched {
			h.ServeHTTP(sw, r)
		}

		appendDemoLog(fmt.Sprintf("%s %s -> %d (%s)",
			r.Method, origPath, sw.status, time.Since(start).Round(time.Millisecond)))
	})
}

type demoStatusWriter struct {
	http.ResponseWriter
	status int
}

func (w *demoStatusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// serveSummary reads the summary HTML from disk on every request, so edits to
// the file show up immediately on refresh.
func (app *application) serveSummary(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	for _, path := range []string{
		"chapters-1-2-summary.html",
		"../chapters-1-2-summary.html",
		"../../chapters-1-2-summary.html",
	} {
		if data, err := os.ReadFile(path); err == nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(data)
			return
		}
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusInternalServerError)
	w.Write([]byte("summary HTML not found — run from the repository root\n"))
}

// demoLogsHandler exposes the captured log lines as plain text.
func (app *application) demoLogsHandler(w http.ResponseWriter, r *http.Request) {
	demoLog.Lock()
	out := strings.Join(demoLog.lines, "\n")
	demoLog.Unlock()
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	if out == "" {
		out = "(no log output yet)"
	}
	w.Write([]byte(out + "\n"))
}

// ----------------------------------------------------------------------------
// DEMO-ONLY chapter-12 demonstrations. Graceful shutdown is about signals to the
// *server process*, and stopping the live demo server would break this page — so
// each endpoint spawns a short-lived CHILD instance of this same binary on a
// side port, performs the book's signal experiment against it, and returns the
// child's captured log. The live demo server is never signalled.
// ----------------------------------------------------------------------------

// spawnDemoChild starts a child instance of this binary on the given port,
// optionally with a healthcheck delay, and waits until its listener is up.
func spawnDemoChild(port int, extraEnv []string) (*exec.Cmd, *bytes.Buffer, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, nil, err
	}
	cmd := exec.Command(exe, "-port", fmt.Sprintf("%d", port))
	cmd.Env = append(os.Environ(), extraEnv...)
	var logBuf bytes.Buffer
	cmd.Stdout = &logBuf
	cmd.Stderr = &logBuf
	if err := cmd.Start(); err != nil {
		return nil, nil, err
	}
	// Safety net: never leave an orphan child behind.
	success := false
	defer func() {
		if !success {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	// Wait (max 5s) for the child's TCP listener to accept connections.
	deadline := time.Now().Add(5 * time.Second)
	for {
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 250*time.Millisecond)
		if err == nil {
			conn.Close()
			break
		}
		if time.Now().After(deadline) {
			return nil, nil, fmt.Errorf("child did not start: %s", logBuf.String())
		}
		time.Sleep(100 * time.Millisecond)
	}
	success = true
	return cmd, &logBuf, nil
}

// demoGracefulShutdownHandler reproduces the book's chapter-12 demonstration
// (pp.273–274): start a child API, fire a deliberately slow healthcheck request
// (the book's 4-second sleep), then send SIGTERM while it is in flight. The
// child logs "shutting down server", lets the request finish, logs "stopped
// server" and exits cleanly — all of which comes back in the response.
func (app *application) demoGracefulShutdownHandler(w http.ResponseWriter, r *http.Request) {
	// The child runs this same binary with the book's 4-second healthcheck delay
	// enabled (GREENLIGHT_HEALTHCHECK_DELAY is the demo-only switch for the
	// sleep the book adds to healthcheckHandler on p.273).
	cmd, logBuf, err := spawnDemoChild(4100, []string{"GREENLIGHT_HEALTHCHECK_DELAY=4s"})
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	waited := false
	defer func() {
		if !waited {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()

	// Fire the healthcheck request in the background — it will take ~4 seconds.
	type inflight struct {
		status int
		err    error
	}
	resCh := make(chan inflight, 1)
	go func() {
		resp, err := http.Get("http://127.0.0.1:4100/v1/healthcheck")
		if err != nil {
			resCh <- inflight{0, err}
			return
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		resCh <- inflight{resp.StatusCode, nil}
	}()
	// Give the request time to reach the handler and start sleeping.
	time.Sleep(500 * time.Millisecond)

	// Send SIGTERM — the catchable signal the book uses to trigger shutdown.
	if err := cmd.Process.Signal(syscall.SIGTERM); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// Wait for the child to exit gracefully (5s grace period + margin).
	waitCh := make(chan error, 1)
	go func() { waitCh <- cmd.Wait() }()
	var waitErr error
	select {
	case waitErr = <-waitCh:
		waited = true
	case <-time.After(12 * time.Second):
		cmd.Process.Kill()
		waitErr = <-waitCh
		waited = true
	}

	// Collect the in-flight request's outcome.
	var inflightResult inflight
	select {
	case inflightResult = <-resCh:
	case <-time.After(8 * time.Second):
		inflightResult = inflight{0, fmt.Errorf("no response")}
	}

	env := envelope{
		"signal": "terminated",
		"child_exit": func() string {
			if waitErr != nil {
				return waitErr.Error()
			}
			return "exit status 0 (clean)"
		}(),
		"in_flight_request": envelope{
			"status": inflightResult.status,
			"note":   "the healthcheck completed AFTER shutdown began — the client still got its response",
		},
		"child_log": strings.Split(strings.TrimRight(logBuf.String(), "\n"), "\n"),
		"note": "child API on :4100 ran the book's demo: slow healthcheck + SIGTERM → " +
			"\"shutting down server\" → 5s grace → request finishes → \"stopped server\"",
	}
	if err := app.writeJSON(w, http.StatusOK, env, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// demoSigkillHandler demonstrates the contrast from chapter 12.1: SIGKILL is
// NOT catchable, so the child dies instantly — no "shutting down server" log,
// no graceful anything. (The book's `pkill -SIGKILL api` shows `signal: killed`.)
func (app *application) demoSigkillHandler(w http.ResponseWriter, r *http.Request) {
	cmd, logBuf, err := spawnDemoChild(4101, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	waited := false
	defer func() {
		if !waited {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()

	// SIGKILL cannot be intercepted by the application.
	if err := cmd.Process.Signal(syscall.SIGKILL); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	waitErr := cmd.Wait()
	waited = true

	exit := "exit status 0"
	if waitErr != nil {
		exit = waitErr.Error() // "signal: killed"
	}
	env := envelope{
		"signal":               "killed",
		"child_exit":           exit,
		"shutting_down_logged": strings.Contains(logBuf.String(), "shutting down server"),
		"child_log":            strings.Split(strings.TrimRight(logBuf.String(), "\n"), "\n"),
		"note": "SIGKILL is not catchable: no \"shutting down server\" entry, no grace " +
			"period, no \"stopped server\" — the process simply vanishes",
	}
	if err := app.writeJSON(w, http.StatusOK, env, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// DEMO-ONLY: empties the users table so registration can be demonstrated (and
// re-demonstrated) from a clean slate — the book has no such endpoint; it just
// starts with an empty table.
func (app *application) demoUsersResetHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if _, err := app.demoDB.ExecContext(ctx, "DELETE FROM users"); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	// Reset the id sequence so the first registered user is id 1, like the book.
	if _, err := app.demoDB.ExecContext(ctx, "ALTER SEQUENCE users_id_seq RESTART WITH 1"); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	app.writeJSON(w, http.StatusOK, envelope{
		"message": "users table emptied and id sequence reset to 1",
	}, nil)
}

// ============================================================================
// Chapter 14 demo-only: built-in SMTP catcher + welcome-email inbox +
// background-shutdown (SIGTERM) demonstration.
// ============================================================================

// emailCapture is a single message captured by the built-in SMTP catcher.
type emailCapture struct {
	ReceivedAt time.Time `json:"received_at"`
	From       string    `json:"from"`
	To         []string  `json:"to"`
	Subject    string    `json:"subject"`
	Body       string    `json:"body"`
}

var emailInbox = struct {
	sync.Mutex
	mails []emailCapture
}{}

// startSMTPCatcher runs a minimal in-process SMTP server that captures messages
// for GET /demo/emails. DEMO-ONLY: Mailtrap (the book's SMTP provider) is not
// reachable from this sandbox, so the live demo server is launched with
// GREENLIGHT_SMTP_CATCHER=1 and -smtp-host 127.0.0.1 -smtp-port 2525.
func (app *application) startSMTPCatcher() {
	ln, err := net.Listen("tcp", "127.0.0.1:2525")
	if err != nil {
		app.logger.PrintError(fmt.Errorf("smtp catcher: %w", err), nil)
		return
	}
	app.logger.PrintInfo("smtp catcher started", map[string]string{"addr": ln.Addr().String()})
	for {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		go app.handleSMTPConn(conn)
	}
}

// handleSMTPConn speaks enough SMTP for go-mail to deliver a message: EHLO
// (advertising neither STARTTLS nor AUTH, so go-mail keeps the connection plain
// and skips authentication), MAIL FROM / RCPT TO / DATA / QUIT.
func (app *application) handleSMTPConn(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(15 * time.Second))
	rw := bufio.NewReadWriter(bufio.NewReader(conn), bufio.NewWriter(conn))
	reply := func(format string, args ...interface{}) {
		fmt.Fprintf(rw, format+"\r\n", args...)
		_ = rw.Flush()
	}
	reply("220 greenlight SMTP catcher ready")
	var (
		from    string
		to      []string
		dataMsg []string
		inData  bool
	)
	for {
		line, err := rw.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		upper := strings.ToUpper(line)
		switch {
		case inData:
			if line == "." {
				inData = false
				app.recordEmail(from, to, dataMsg)
				dataMsg = nil
				reply("250 OK: message accepted for delivery")
			} else if strings.HasPrefix(line, "..") {
				dataMsg = append(dataMsg, line[1:])
			} else {
				dataMsg = append(dataMsg, line)
			}
		case strings.HasPrefix(upper, "EHLO"), strings.HasPrefix(upper, "HELO"):
			reply("250-greenlight SMTP catcher")
			reply("250 8BITMIME")
		case strings.HasPrefix(upper, "MAIL FROM:"):
			from = strings.TrimSpace(line[len("MAIL FROM:"):])
			if i := strings.Index(from, ">"); i >= 0 {
				from = from[:i]
			}
			from = strings.Trim(from, "<")
			if i := strings.IndexAny(from, " "); i >= 0 {
				from = from[:i]
			}
			reply("250 OK")
		case strings.HasPrefix(upper, "RCPT TO:"):
			to = append(to, strings.Trim(strings.TrimSpace(line[len("RCPT TO:"):]), "<>"))
			reply("250 OK")
		case strings.HasPrefix(upper, "DATA"):
			inData = true
			reply("354 End data with <CR><LF>.<CR><LF>")
		case upper == "QUIT":
			reply("221 bye")
			return
		case upper == "RSET":
			from, to, dataMsg, inData = "", nil, nil, false
			reply("250 OK")
		case upper == "NOOP":
			reply("250 OK")
		default:
			reply("500 error: command not recognized")
		}
	}
}

// recordEmail stores a captured message (headers + body) in the inbox.
func (app *application) recordEmail(from string, to []string, lines []string) {
	subject := ""
	bodyStart := 0
	for i, line := range lines {
		if line == "" {
			bodyStart = i + 1
			break
		}
		if len(line) > 8 && strings.EqualFold(line[:8], "Subject:") {
			subject = strings.TrimSpace(line[8:])
		}
	}
	mail := emailCapture{
		ReceivedAt: time.Now().UTC(),
		From:       from,
		To:         append([]string(nil), to...),
		Subject:    subject,
		Body:       qpDecode(strings.Join(lines[bodyStart:], "\n")),
	}
	emailInbox.Lock()
	emailInbox.mails = append(emailInbox.mails, mail)
	if len(emailInbox.mails) > 100 {
		emailInbox.mails = emailInbox.mails[len(emailInbox.mails)-100:]
	}
	emailInbox.Unlock()
	app.logger.PrintInfo("email captured", map[string]string{
		"to":      strings.Join(to, ","),
		"subject": subject,
	})
}

// demoEmailsHandler (GET /demo/emails) returns every message captured by the
// SMTP catcher, newest last.
func (app *application) demoEmailsHandler(w http.ResponseWriter, r *http.Request) {
	emailInbox.Lock()
	defer emailInbox.Unlock()
	mails := make([]emailCapture, len(emailInbox.mails))
	copy(mails, emailInbox.mails)
	app.writeJSON(w, http.StatusOK, envelope{"emails": mails}, nil)
}

// ---------------------------------------------------------------------------
// Background-shutdown demo: start a fresh API process, register a user (which
// kicks off the welcome email as a background task), then SIGTERM it and record
// the child's log so the "completing background tasks" sequence can be watched.
// The child dials this process's SMTP catcher, so the email lands in
// GET /demo/emails too.
// ---------------------------------------------------------------------------

var bgDemo = struct {
	sync.Mutex
	running  bool
	started  time.Time
	finished time.Time
	log      []string
}{}

func (app *application) demoBgShutdownHandler(w http.ResponseWriter, r *http.Request) {
	bgDemo.Lock()
	if bgDemo.running {
		started := bgDemo.started
		bgDemo.Unlock()
		app.writeJSON(w, http.StatusConflict, map[string]interface{}{
			"status":     "running",
			"started_at": started,
			"hint":       "poll GET /ch14/demo/bg-shutdown/status",
		}, nil)
		return
	}
	bgDemo.running = true
	bgDemo.started = time.Now()
	bgDemo.log = nil
	bgDemo.Unlock()

	go app.runBgShutdownDemo()
	app.writeJSON(w, http.StatusAccepted, map[string]interface{}{
		"status":     "starting",
		"started_at": time.Now().UTC(),
		"hint":       "poll GET /ch14/demo/bg-shutdown/status for the child process log",
	}, nil)
}

func (app *application) demoBgShutdownStatusHandler(w http.ResponseWriter, r *http.Request) {
	bgDemo.Lock()
	defer bgDemo.Unlock()
	if bgDemo.running {
		app.writeJSON(w, http.StatusOK, map[string]interface{}{
			"status":     "running",
			"started_at": bgDemo.started,
		}, nil)
		return
	}
	app.writeJSON(w, http.StatusOK, map[string]interface{}{
		"status":     "complete",
		"started_at": bgDemo.started,
		"finished":   bgDemo.finished,
		"log":        bgDemo.log,
	}, nil)
}

func (app *application) runBgShutdownDemo() {
	keep := func(entry string) bool {
		for _, needle := range []string{"starting server", "caught signal",
			"shutting down server", "completing background tasks", "stopped server",
			"email captured", "\"level\":\"ERROR\""} {
			if strings.Contains(entry, needle) {
				return true
			}
		}
		return false
	}
	finish := func(log []string) {
		bgDemo.Lock()
		bgDemo.log = append(bgDemo.log, log...)
		bgDemo.running = false
		bgDemo.finished = time.Now()
		bgDemo.Unlock()
	}
	record := func(msg string) {
		bgDemo.Lock()
		bgDemo.log = append(bgDemo.log, msg)
		bgDemo.Unlock()
	}

	// Locate this running binary and pick a free port for the child.
	exe, err := os.Executable()
	if err != nil {
		finish([]string{"error: " + err.Error()})
		return
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		finish([]string{"error: " + err.Error()})
		return
	}
	port := l.Addr().(*net.TCPAddr).Port
	_ = l.Close()

	// The child sends its welcome email to THIS process's SMTP catcher, and sleeps
	// briefly before sending so we can SIGTERM it mid-flight (the delay is injected
	// via the demo-only GREENLIGHT_MAIL_DELAY environment variable).
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe,
		"-port", strconv.Itoa(port),
		"-smtp-host", "127.0.0.1",
		"-smtp-port", "2525",
		"-smtp-username=",
		"-smtp-password=",
	)
	var logBuf bytes.Buffer
	cmd.Stdout = &logBuf
	cmd.Stderr = &logBuf
	// The child must NOT run its own SMTP catcher (this process owns :2525); it
	// only dials it. Everything else is inherited.
	childEnv := make([]string, 0, len(os.Environ())+2)
	for _, e := range os.Environ() {
		if strings.HasPrefix(e, "GREENLIGHT_SMTP_CATCHER=") {
			continue
		}
		childEnv = append(childEnv, e)
	}
	cmd.Env = append(childEnv, "GREENLIGHT_MAIL_DELAY=2s", "GREENLIGHT_DEMO_STAGE=14")
	if err := cmd.Start(); err != nil {
		finish([]string{"error starting child: " + err.Error()})
		return
	}

	// Wait for the child to come up, then register a user (202 Accepted; the welcome
	// email is now a background task inside the child).
	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	up := false
	for i := 0; i < 50; i++ {
		resp, err := http.Get(base + "/v1/healthcheck")
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				up = true
				break
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	if !up {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
		finish([]string{"error: child server did not start", logBuf.String()})
		return
	}
	email := fmt.Sprintf("dave-%d@example.com", time.Now().UnixNano())
	body := fmt.Sprintf(`{"name":"Dave Smith","email":%q,"password":"pa55word"}`, email)
	resp, err := http.Post(base+"/v1/users", "application/json", strings.NewReader(body))
	if err != nil {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
		finish([]string{"error registering user in child: " + err.Error()})
		return
	}
	_ = resp.Body.Close()
	record(fmt.Sprintf("POST /v1/users in child -> %d (email sent in background with a 2s delay)", resp.StatusCode))

	// Give the child a moment to dispatch the background goroutine, then SIGTERM it
	// — exactly the demo the book describes for chapter 14.
	time.Sleep(500 * time.Millisecond)
	_ = cmd.Process.Signal(syscall.SIGTERM)
	_ = cmd.Wait()

	// Keep only the interesting log lines from the child.
	var lines []string
	for _, line := range strings.Split(logBuf.String(), "\n") {
		line = strings.TrimRight(line, "\r")
		if line == "" {
			continue
		}
		if keep(line) {
			lines = append(lines, line)
		}
	}
	finish(lines)
}

// qpDecode removes quoted-printable transport encoding (soft line breaks and
// =XX escapes) so captured email bodies are readable in /demo/emails. The
// multipart boundary lines and MIME part headers are left intact — this is a
// raw capture, not a rendered email client.
func qpDecode(s string) string {
	s = strings.ReplaceAll(s, "=\n", "")
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		if s[i] == '=' && i+2 < len(s) {
			if v, err := strconv.ParseUint(s[i+1:i+3], 16, 8); err == nil {
				b.WriteByte(byte(v))
				i += 2
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}
