package main

import (
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/julienschmidt/httprouter"
	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
)

// ============================================================================
// Chapter 14 stage (under the demo-only /ch14 prefix). The chapter's endpoint
// delta is on top of the chapter-13 chain:
//
//   - POST /v1/users returns 202 Accepted and sends the welcome email as a
//     *background* task (cmd/api/users.go, the book's final listing) — and the
//     server now waits for background tasks to complete during graceful
//     shutdown (server.go).
//
//   - Demo-only additions: GET /demo/emails (inspect welcome emails delivered
//     to the local SMTP catcher) and GET /ch14/demo/bg-shutdown (observe the
//     "completing background tasks" sequence on SIGTERM in a child process).
// ============================================================================

// routesV14 returns the chapter-14 router: the book's endpoints plus the
// chapter-13 registration endpoint (now the background-emailing version), all
// wrapped with recoverPanic() and rateLimit() exactly as the book's routes()
// method does by this point in the book.
func (app *application) routesV14() http.Handler {
	router := httprouter.New()
	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)
	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandler)
	router.HandlerFunc(http.MethodGet, "/v1/movies", app.listMoviesHandlerV9)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	router.HandlerFunc(http.MethodPatch, "/v1/movies/:id", app.updateMovieHandlerV8)
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)
	// Add the route for the POST /v1/users endpoint (the chapter-14 version — see
	// registerUserHandlerV14 below; the shared cmd/api/users.go holds the current
	// chapter-15 version).
	router.HandlerFunc(http.MethodPost, "/v1/users", app.registerUserHandlerV14)

	return app.recoverPanic(app.rateLimit(router))
}

// registerUserHandlerV14 is the chapter-14 version of the registration handler: it
// sends the plain welcome email (no activation token yet) as a background task and
// returns 202 Accepted. The chapter-14 welcome template is kept as a legacy file
// (user_welcome_v14.tmpl — demo-only) because the shared user_welcome.tmpl evolves
// with the book in chapter 15.
func (app *application) registerUserHandlerV14(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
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
	err = user.Password.Set(input.Password)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	v := validator.New()
	if data.ValidateUser(v, user); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	err = app.models.Users.Insert(user)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrDuplicateEmail):
			v.AddError("email", "a user with this email address already exists")
			app.failedValidationResponse(w, r, v.Errors)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}
	app.background(func() {
		// DEMO-ONLY: optional delay (see users.go) for the background-shutdown demo.
		if d := os.Getenv("GREENLIGHT_MAIL_DELAY"); d != "" {
			if dur, err := time.ParseDuration(d); err == nil {
				time.Sleep(dur)
			}
		}
		err = app.mailer.Send(user.Email, "user_welcome_v14.tmpl", user)
		if err != nil {
			app.logger.PrintError(err, nil)
		}
	})
	err = app.writeJSON(w, http.StatusAccepted, envelope{"user": user}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
