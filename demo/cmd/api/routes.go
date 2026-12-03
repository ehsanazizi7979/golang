package main

import (
	"net/http"

	"github.com/julienschmidt/httprouter"
)

// In chapter 10 the routes() method returns a http.Handler instead of a
// *httprouter.Router, so that the router can be wrapped with middleware.
// NOTE (demo-only): the plain paths below intentionally keep the chapter-2 handler
// set (the demo's stages carry the later chapters' endpoints) — the book's chapter-10
// routes() lists the full endpoint set; the /ch10 stage has exactly that.
func (app *application) routes() http.Handler {
	// Initialize a new httprouter router instance.
	router := httprouter.New()

	// Register the relevant methods, URL patterns and handler functions for our
	// endpoints using the HandlerFunc() method. Note that http.MethodGet and
	// http.MethodPost are constants which equate to the strings "GET" and "POST"
	// respectively.
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandler)

	// Wrap the router with the rateLimit() middleware. This should come after our
	// panic recovery middleware (so that any panics in rateLimit() are recovered),
	// but otherwise we want it to be used as early as possible to prevent unnecessary
	// work for our server.
	return app.recoverPanic(app.rateLimit(router))
}
