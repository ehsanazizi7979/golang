package main

import (
	"errors"
	"expvar"
	"github.com/julienschmidt/httprouter"
	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
	"net/http"
	"time"
)

func (app *application) routesV22() http.Handler {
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
	router.HandlerFunc(http.MethodPut, "/v1/users/password", app.updateUserPasswordV22)
	router.HandlerFunc(http.MethodPost, "/v1/tokens/password-reset", app.requestResetV22)
	router.HandlerFunc(http.MethodPost, "/v1/tokens/activation", app.requestActivationV22)
	router.Handler(http.MethodGet, "/debug/vars", expvar.Handler())

	return app.metrics(app.recoverPanic(app.enableCORS(app.rateLimit(app.authenticate(router)))))
}

// The appendix's optional stateful-token workflows are isolated to /ch22.
func (app *application) requestResetV22(w http.ResponseWriter, r *http.Request) {
	app.issueEmailTokenV22(w, r, true)
}
func (app *application) requestActivationV22(w http.ResponseWriter, r *http.Request) {
	app.issueEmailTokenV22(w, r, false)
}
func (app *application) issueEmailTokenV22(w http.ResponseWriter, r *http.Request, reset bool) {
	var input struct {
		Email string `json:"email"`
	}
	if err := app.readJSON(w, r, &input); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	v := validator.New()
	data.ValidateEmail(v, input.Email)
	if !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	user, err := app.models.Users.GetByEmail(input.Email)
	if err != nil {
		if errors.Is(err, data.ErrRecordNotFound) {
			v.AddError("email", "no matching email address found")
			app.failedValidationResponse(w, r, v.Errors)
		} else {
			app.serverErrorResponse(w, r, err)
		}
		return
	}
	if reset && !user.Activated {
		v.AddError("email", "user account must be activated")
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	if !reset && user.Activated {
		v.AddError("email", "user has already been activated")
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	scope, ttl, template, key, message := data.ScopeActivation, 3*24*time.Hour, "token_activation.tmpl", "activationToken", "an email will be sent to you containing activation instructions"
	if reset {
		scope, ttl, template, key, message = data.ScopePasswordReset, 45*time.Minute, "token_password_reset.tmpl", "passwordResetToken", "an email will be sent to you containing password reset instructions"
	}
	token, err := app.models.Tokens.New(user.ID, ttl, scope)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	app.background(func() {
		if err := app.mailer.Send(user.Email, template, map[string]interface{}{key: token.Plaintext}); err != nil {
			app.logger.PrintError(err, nil)
		}
	})
	if err = app.writeJSON(w, http.StatusAccepted, envelope{"message": message}, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
func (app *application) updateUserPasswordV22(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Password string `json:"password"`
		Token    string `json:"token"`
	}
	if err := app.readJSON(w, r, &input); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	v := validator.New()
	data.ValidatePasswordPlaintext(v, input.Password)
	data.ValidateTokenPlaintext(v, input.Token)
	if !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}
	user, err := app.models.Users.GetForToken(data.ScopePasswordReset, input.Token)
	if err != nil {
		if errors.Is(err, data.ErrRecordNotFound) {
			v.AddError("token", "invalid or expired password reset token")
			app.failedValidationResponse(w, r, v.Errors)
		} else {
			app.serverErrorResponse(w, r, err)
		}
		return
	}
	if err = user.Password.Set(input.Password); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	if err = app.models.Users.Update(user); err != nil {
		if errors.Is(err, data.ErrEditConflict) {
			app.editConflictResponse(w, r)
		} else {
			app.serverErrorResponse(w, r, err)
		}
		return
	}
	if err = app.models.Tokens.DeleteAllForUser(data.ScopePasswordReset, user.ID); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}
	if err = app.writeJSON(w, http.StatusOK, envelope{"message": "your password was successfully reset"}, nil); err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
