package main

import (
	"net/http"

	"github.com/julienschmidt/httprouter"
	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
)

// ============================================================================
// Chapter 13 stage (under the demo-only /ch13 prefix). The chapter's endpoint
// delta is the new POST /v1/users registration endpoint on top of the
// chapter-12 middleware chain.
// ============================================================================

// registerUserHandlerV13 is the chapter-13 version of the registration handler:
// synchronous — it writes the user record and returns 201 Created only after
// everything (in chapter 14, including the welcome email) has completed. The
// shared cmd/api/users.go holds the current (chapter-14) version.
func (app *application) registerUserHandlerV13(w http.ResponseWriter, r *http.Request) {
	// Create an anonymous struct to hold the expected data from the request body.
	var input struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	// Parse the request body into the anonymous struct.
	err := app.readJSON(w, r, &input)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	user := &data.User{
		Name:      input.Name,
		Email:     input.Email,
		Activated: false,
	}
	// Use the Password.Set() method to generate and store the hashed and plaintext
	// passwords.
	err = user.Password.Set(input.Password)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	v := validator.New()
	// Validate the user struct and return the error messages to the client if any of
	// the checks fail.
	if data.ValidateUser(v, user); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	// Insert the user data into the database.
	err = app.models.Users.Insert(user)
	if err != nil {
		switch {
		case err == data.ErrDuplicateEmail:
			v.AddError("email", "a user with this email address already exists")
			app.failedValidationResponse(w, r, v.Errors)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}
	// Write a JSON response containing the user data along with a 201 Created status
	// code.
	err = app.writeJSON(w, http.StatusCreated, envelope{"user": user}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// routesV13 returns the chapter-13 router: the book's endpoints plus
// POST /v1/users (the synchronous chapter-13 handler), wrapped with
// recoverPanic() and rateLimit() exactly as the book's routes() method does by
// this point in the book.
func (app *application) routesV13() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)
	// Add the route for the POST /v1/users endpoint.
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandlerV13)

	return app.recoverPanic(app.rateLimit(router))
}
