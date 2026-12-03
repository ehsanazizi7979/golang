package main

// ============================================================================
// DEMO-ONLY FILE — chapter 4 stage of the live demo. The book keeps evolving the
// same createMovieHandler/routes names; here the chapter-4 versions are suffixed
// with V4 so the chapter-2 and chapter-3 stages can keep running alongside. The
// code itself is taken verbatim from the book's chapter 4 (final state).
//
// Requests to /ch4/... are dispatched to this stage's router (see demo.go).
// ============================================================================

import (
	"fmt"
	"net/http"

	"github.com/julienschmidt/httprouter"
	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
)

// Chapter 4 version of createMovieHandler (final state after §4.1–§4.5).
func (app *application) createMovieHandlerV4(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Title   string       `json:"title"`
		Year    int32        `json:"year"`
		Runtime data.Runtime `json:"runtime"` // Make this field a data.Runtime type.
		Genres  []string     `json:"genres"`
	}

	err := app.readJSON(w, r, &input)
	if err != nil {
		// Use the new badRequestResponse() helper.
		app.badRequestResponse(w, r, err)
		return
	}

	// Copy the values from the input struct to a new Movie struct.
	movie := &data.Movie{
		Title:   input.Title,
		Year:    input.Year,
		Runtime: input.Runtime,
		Genres:  input.Genres,
	}

	// Initialize a new Validator.
	v := validator.New()

	// Call the ValidateMovie() function and return a response containing the errors if
	// any of the checks fail.
	if data.ValidateMovie(v, movie); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}

	// Dump the contents of the input struct in a HTTP response. (This is exactly how
	// the book ends the chapter-4 handler — the enveloped 201 Created response only
	// arrives in a later chapter, once movies are stored in the database.)
	fmt.Fprintf(w, "%+v\n", input)
}

// Chapter 4 stage router: identical to the chapter-3 stage, except that
// POST /v1/movies now runs the full JSON-decoding/validation handler.
func (app *application) routesV4() *httprouter.Router {
	router := httprouter.New()

	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandlerV3)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV4)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV3)

	return router
}
