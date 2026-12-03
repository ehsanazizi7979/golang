package main

import (
	"bytes"
	"encoding/json"
	"expvar"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/julienschmidt/httprouter"
)

// routesV19 is the book-faithful router for Chapter 19 "Metrics": the current
// endpoint set plus GET /debug/vars (expvar.Handler()), with the new metrics()
// middleware at the very start of the chain:
//
//	app.metrics(app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router)))))
//
// The demo-only /ch19/demo/* endpoints live in the exact-path switch in demo.go
// (outside this chain), so scripted flows aren't counted or rate-limited by the
// stage they are measuring.
func (app *application) routesV19() http.Handler {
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

	// Register a new GET /debug/vars endpoint pointing to the expvar handler.
	router.Handler(http.MethodGet, "/debug/vars", expvar.Handler())

	// Use the new metrics() middleware at the start of the chain.
	return app.metrics(app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router)))))
}

// expvarInt reads one of the chapter-19 integer metrics (0 if missing).
func expvarInt(name string) int64 {
	if v := expvar.Get(name); v != nil {
		if i, ok := v.(*expvar.Int); ok {
			return i.Value()
		}
	}
	return 0
}

// expvarStatusMap snapshots the total_responses_sent_by_status map.
func expvarStatusMap() map[string]int64 {
	out := map[string]int64{}
	if v := expvar.Get("total_responses_sent_by_status"); v != nil {
		if m, ok := v.(*expvar.Map); ok {
			m.Do(func(kv expvar.KeyValue) {
				if i, ok := kv.Value.(*expvar.Int); ok {
					out[kv.Key] = i.Value()
				}
			})
		}
	}
	return out
}

// expvarRaw returns the JSON encoding of any expvar value (or null).
func expvarRaw(name string) []byte {
	if v := expvar.Get(name); v != nil {
		return []byte(v.String())
	}
	return []byte("null")
}

// GET /ch19/demo/summary — demo-only: a friendly view of the expvar metrics plus
// the derived figures from the book's "Calculating additional metrics" note.
func (app *application) demoMetricsSummaryHandler(w http.ResponseWriter, r *http.Request) {
	received := expvarInt("total_requests_received")
	sent := expvarInt("total_responses_sent")
	processing := expvarInt("total_processing_time_μs")
	var avg int64
	if received > 0 {
		avg = processing / received
	}
	app.writeJSON(w, http.StatusOK, envelope{
		// version is an *expvar.String and goroutines/timestamp are expvar.Func
		// values, so they are embedded as raw JSON rather than read as Ints.
		"version":                        json.RawMessage(expvarRaw("version")),
		"goroutines":                     json.RawMessage(expvarRaw("goroutines")),
		"database":                       json.RawMessage(expvarRaw("database")),
		"total_requests_received":        received,
		"total_responses_sent":           sent,
		"total_processing_time_μs":       processing,
		"total_responses_sent_by_status": expvarStatusMap(),
		"derived": envelope{
			"in_flight":                     received - sent,
			"avg_processing_μs_per_request": avg,
			"note":                          "derived per the book's Additional Information in 19.3",
		},
	}, nil)
}

// POST /ch19/demo/reset — demo-only: zero the three integer counters and every
// key in the status map (expvar has no built-in reset, so we add the negation).
func (app *application) demoMetricsResetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	for _, name := range []string{"total_requests_received", "total_responses_sent", "total_processing_time_μs"} {
		if v := expvar.Get(name); v != nil {
			if i, ok := v.(*expvar.Int); ok {
				i.Set(0)
			}
		}
	}
	// Collect first — expvar.Map.Do holds a lock, so we must not Add() inside it.
	type pair struct {
		key string
		val int64
	}
	var pairs []pair
	if v := expvar.Get("total_responses_sent_by_status"); v != nil {
		if m, ok := v.(*expvar.Map); ok {
			m.Do(func(kv expvar.KeyValue) {
				if i, ok := kv.Value.(*expvar.Int); ok {
					pairs = append(pairs, pair{kv.Key, i.Value()})
				}
			})
		}
	}
	if v := expvar.Get("total_responses_sent_by_status"); v != nil {
		if m, ok := v.(*expvar.Map); ok {
			for _, p := range pairs {
				m.Add(p.key, -p.val)
			}
		}
	}
	app.writeJSON(w, http.StatusOK, envelope{
		"message":                        "metrics zeroed (version/goroutines/database/timestamp publishes are process-wide and stay)",
		"total_requests_received":        expvarInt("total_requests_received"),
		"total_responses_sent":           expvarInt("total_responses_sent"),
		"total_responses_sent_by_status": expvarStatusMap(),
	}, nil)
}

// GET /ch19/demo/metrics-flow — demo-only: drive a representative mix of
// requests through the /ch19 stage (including a deliberate rate-limit burst)
// and report how the expvar metrics moved, exactly the way the book inspects
// them before/after running `hey`.
func (app *application) demoMetricsFlowHandler(w http.ResponseWriter, r *http.Request) {
	client := &http.Client{Timeout: 30 * time.Second}
	base := fmt.Sprintf("http://127.0.0.1:%d", app.config.port)

	type snap struct {
		Received   int64            `json:"total_requests_received"`
		Sent       int64            `json:"total_responses_sent"`
		Processing int64            `json:"total_processing_time_μs"`
		StatusMap  map[string]int64 `json:"total_responses_sent_by_status"`
	}
	take := snap{
		Received:   expvarInt("total_requests_received"),
		Sent:       expvarInt("total_responses_sent"),
		Processing: expvarInt("total_processing_time_μs"),
		StatusMap:  expvarStatusMap(),
	}

	call := func(step, method, path string, body string, pace bool) (int, error) {
		if pace {
			time.Sleep(600 * time.Millisecond) // stay under the stage's 2 rps rate limit
		}
		var reader io.Reader
		if body != "" {
			reader = bytes.NewReader([]byte(body))
		}
		req, err := http.NewRequest(method, base+path, reader)
		if err != nil {
			return 0, err
		}
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := client.Do(req)
		if err != nil {
			return 0, err
		}
		defer resp.Body.Close()
		io.Copy(io.Discard, resp.Body)
		return resp.StatusCode, nil
	}

	type result struct {
		Step   string `json:"step"`
		Method string `json:"method"`
		Path   string `json:"path"`
		Status int    `json:"status"`
		Expect int    `json:"expect"`
		OK     bool   `json:"ok"`
	}
	var results []result
	run := func(step, method, path, body string, pace bool, expect int) {
		status, err := call(step, method, path, body, pace)
		ok := err == nil && status == expect
		results = append(results, result{step, method, path, status, expect, ok})
	}

	// A representative mix — one of each status the book's screenshots show,
	// then a rapid burst that trips the chapter-11 rate limiter for 429s.
	run("healthy request", http.MethodGet, "/ch19/v1/healthcheck", "", true, http.StatusOK)
	run("unknown route", http.MethodGet, "/ch19/no-such-route", "", true, http.StatusNotFound)
	run("anonymous movies list", http.MethodGet, "/ch19/v1/movies", "", true, http.StatusUnauthorized)
	run("invalid registration body", http.MethodPost, "/ch19/v1/users", "{}", true, http.StatusUnprocessableEntity)
	burstStatuses := []int{}
	for i := 0; i < 8; i++ {
		status, err := call("burst", http.MethodGet, "/ch19/v1/healthcheck", "", false)
		if err != nil {
			status = 0
		}
		burstStatuses = append(burstStatuses, status)
	}
	burstOK := false
	for _, st := range burstStatuses {
		if st == http.StatusTooManyRequests {
			burstOK = true
		}
	}
	results = append(results, result{
		"burst of 8 rapid requests (rate limiter → 429s)",
		http.MethodGet, "/ch19/v1/healthcheck", burstStatuses[0], http.StatusTooManyRequests, burstOK,
	})

	after := snap{
		Received:   expvarInt("total_requests_received"),
		Sent:       expvarInt("total_responses_sent"),
		Processing: expvarInt("total_processing_time_μs"),
		StatusMap:  expvarStatusMap(),
	}

	totalCalls := int64(len(results) - 1 + 8) // paced steps + the burst
	allOK := true
	for _, res := range results {
		if !res.OK {
			allOK = false
		}
	}
	if after.Received-take.Received != totalCalls || after.Sent-take.Sent != totalCalls {
		allOK = false
	}
	if after.Processing <= take.Processing {
		allOK = false
	}
	// The status map must now include every status this flow produced.
	for _, code := range []string{"200", "404", "401", "422"} {
		if after.StatusMap[code] == 0 {
			allOK = false
		}
	}
	if !burstOK {
		allOK = false
	}

	var avgAfter int64
	if after.Received > 0 {
		avgAfter = after.Processing / after.Received
	}

	app.writeJSON(w, http.StatusOK, envelope{
		"ok":     allOK,
		"chain":  "metrics(recoverPanic(enableCORS(rateLimit(authenticate(router)))))",
		"before": take,
		"steps":  results,
		"after":  after,
		"deltas": envelope{
			"total_requests_received":               after.Received - take.Received,
			"total_responses_sent":                  after.Sent - take.Sent,
			"total_processing_time_μs":              after.Processing - take.Processing,
			"avg_processing_μs_per_request_overall": avgAfter,
		},
		"note": "demo-only: metrics() counts every request through the /ch19 stage chain",
	}, nil)
}
