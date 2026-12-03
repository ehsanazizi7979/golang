package main

// ============================================================================
// DEMO-ONLY FILE — chapter 3 stage of the live demo. The book evolves the SAME
// handler names over time (healthcheckHandler, showMovieHandler, routes()); here
// the chapter-3 versions are suffixed with V3 so the chapter-2 stage can keep
// running alongside them. The code itself is taken verbatim from the book's
// chapter 3, with only those renames.
//
// Requests to /ch3/... are dispatched to this stage's router (see demo.go).
// ============================================================================

import (
	"net/http"
	"time"

	"github.com/julienschmidt/httprouter"
	"greenlight.alexedwards.net/internal/data"
)

// Chapter 3 version of healthcheckHandler (final state after §3.4/§3.6).
func (app *application) healthcheckHandlerV3(w http.ResponseWriter, r *http.Request) {
	// Declare an envelope map containing the data for the response. Notice that the way
	// we've constructed this means the environment and version data will now be nested
	// under a system_info key in the JSON response.
	env := envelope{
		"status": "available",
		"system_info": map[string]string{
			"environment": app.config.env,
			"version":     version,
		},
	}

	err := app.writeJSON(w, http.StatusOK, env, nil)
	if err != nil {
		// Use the new serverErrorResponse() helper.
		app.serverErrorResponse(w, r, err)
	}
}

// Chapter 3 version of showMovieHandler (final state after §3.3–§3.6).
func (app *application) showMovieHandlerV3(w http.ResponseWriter, r *http.Request) {
	id, err := app.readIDParam(r)
	if err != nil {
		// Use the new notFoundResponse() helper.
		app.notFoundResponse(w, r)
		return
	}

	movie := data.Movie{
		ID:        id,
		CreatedAt: time.Now(),
		Title:     "Casablanca",
		Runtime:   102,
		Genres:    []string{"drama", "romance", "war"},
		Version:   1,
	}

	// Create an envelope{"movie": movie} instance and pass it to writeJSON(), instead
	// of passing the plain movie struct.
	err = app.writeJSON(w, http.StatusOK, envelope{"movie": movie}, nil)
	if err != nil {
		// Use the new serverErrorResponse() helper.
		app.serverErrorResponse(w, r, err)
	}
}

// Chapter 3 version of routes() — note the custom NotFound and MethodNotAllowed
// handlers, which make httprouter send JSON errors instead of plain text.
// (createMovieHandler is unchanged by the book in this chapter, so it is reused
// directly.)
func (app *application) routesV3() *httprouter.Router {
	router := httprouter.New()

	// Convert the notFoundResponse() helper to a http.Handler using the
	// http.HandlerFunc() adapter, and then set it as the custom error handler for 404
	// Not Found responses.
	router.NotFound = http.HandlerFunc(app.notFoundResponse)

	// Likewise, convert the methodNotAllowedResponse() helper to a http.Handler and set
	// it as the custom error handler for 405 Method Not Allowed responses.
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandlerV3)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV3)

	return router
}
