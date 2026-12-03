package main

import (
	"errors"
	"net/http"

	"github.com/julienschmidt/httprouter"
)

// ============================================================================
// Chapter 10 stage (under the demo-only /ch10 prefix). The book's chapter 10
// changes no endpoint behavior — its work is the structured logger in
// internal/jsonlog, the main.go/errors.go integration and the recoverPanic()
// middleware wrapping the router. This stage therefore exposes the full set of
// book endpoints (the ch7/ch8/ch9 handlers) wrapped with that middleware, so
// the panic-recovery behavior can be exercised live.
// ============================================================================

// routesV10 returns the chapter-10 router: the book's endpoints (routes.go,
// p.245) plus demo-only panic/error endpoints registered INSIDE the recovered
// router so the middleware can catch them.
func (app *application) routesV10() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)

	// DEMO-ONLY: endpoints used to demonstrate the middleware.
	router.HandlerFunc(http.MethodGet, "/demo/panic", app.ch10PanicHandler)
	router.HandlerFunc(http.MethodGet, "/demo/error", app.ch10ErrorHandler)

	// Wrap the router with the panic recovery middleware — exactly as the book's
	// routes() method does in chapter 10.
	return app.recoverPanic(router)
}

// DEMO-ONLY: panics on purpose. The recoverPanic() middleware catches it,
// sets "Connection: close", and answers with the regular JSON 500 — while the
// custom logger records an ERROR entry (with stack trace) in the server log.
func (app *application) ch10PanicHandler(w http.ResponseWriter, r *http.Request) {
	panic("something went wrong")
}

// DEMO-ONLY: a handler that returns a runtime error instead of panicking.
// serverErrorResponse() logs it via logError() — now with the request method
// and URL attached as structured properties — and sends the client a 500.
func (app *application) ch10ErrorHandler(w http.ResponseWriter, r *http.Request) {
	app.serverErrorResponse(w, r, errors.New("something went wrong"))
}
