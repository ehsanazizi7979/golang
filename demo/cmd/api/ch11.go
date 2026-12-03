package main

import (
	"fmt"
	"net/http"

	"github.com/julienschmidt/httprouter"
)

// ============================================================================
// Chapter 11 stage (under the demo-only /ch11 prefix). The book's chapter 11
// changes no endpoint behavior — its work is the rateLimit() middleware added
// to the chain in routes(): return app.recoverPanic(app.rateLimit(router)).
// This stage exposes the full set of book endpoints with exactly that chain,
// so per-IP rate limiting can be exercised live alongside the other stages.
// ============================================================================

// routesV11 returns the chapter-11 router: the book's endpoints wrapped with
// recoverPanic() *and* rateLimit(), in the book's order.
func (app *application) routesV11() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)

	// Wrap the router with the middleware chain — exactly as the book's routes()
	// method does in chapter 11.
	return app.recoverPanic(app.rateLimit(router))
}

// DEMO-ONLY: reproduces the book's shell loop — six rapid requests at this
// stage's healthcheck endpoint, returning just the status codes so the
// burst-then-429 pattern is visible in one click. (The requests are made from
// the server itself, so they share the 127.0.0.1 client bucket.)
func (app *application) demoBurstHandler(w http.ResponseWriter, r *http.Request) {
	target := fmt.Sprintf("http://127.0.0.1:%d/ch11/v1/healthcheck", app.config.port)
	statuses := make([]int, 0, 6)
	for i := 0; i < 6; i++ {
		resp, err := http.Get(target)
		if err != nil {
			app.serverErrorResponse(w, r, err)
			return
		}
		resp.Body.Close()
		statuses = append(statuses, resp.StatusCode)
	}
	env := envelope{
		"requests": 6,
		"statuses": statuses,
		"note": "first 4 succeed (burst), then 429 Too Many Requests until " +
			"the bucket refills at 2 tokens/sec (limiter: 2 rps, burst 4)",
	}
	if err := app.writeJSON(w, http.StatusOK, env, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
