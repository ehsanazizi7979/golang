package main

// ============================================================================
// Chapter 7 stage: CRUD Operations. The V7-suffixed handlers are the book's
// final chapter-7 state (movies.go/routes.go), suffixed so they can coexist
// with the earlier stages in this demo process. The demo-only pieces are the
// seed/reset helpers at the bottom (the book seeds its four sample movies by
// hand with curl).
// ============================================================================

import (
	"errors"
	"fmt"
	"net/http"
	"sync"

	"github.com/julienschmidt/httprouter"

	"greenlight.alexedwards.net/internal/data"
	"greenlight.alexedwards.net/internal/validator"
)

// POST /v1/movies — book p.143: real Insert(), Location header, 201 Created.
func (app *application) createMovieHandlerV7(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Title   string       `json:"title"`
		Year    int32        `json:"year"`
		Runtime data.Runtime `json:"runtime"`
		Genres  []string     `json:"genres"`
	}

	err := app.readJSON(w, r, &input)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// Note that the movie variable contains a *pointer* to a Movie struct.
	movie := &data.Movie{
		Title:   input.Title,
		Year:    input.Year,
		Runtime: input.Runtime,
		Genres:  input.Genres,
	}

	v := validator.New()
	if data.ValidateMovie(v, movie); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}

	// Call the Insert() method on our movies model, passing in a pointer to the
	// validated movie struct. This will create a record in the database and update the
	// movie struct with the system-generated information.
	err = app.models.Movies.Insert(movie)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// When sending a HTTP response, we want to include a Location header to let the
	// client know which URL they can find the newly-created resource at.
	headers := make(http.Header)
	headers.Set("Location", fmt.Sprintf("/v1/movies/%d", movie.ID))

	// Write a JSON response with a 201 Created status code, the movie data in the
	// response body, and the Location header.
	err = app.writeJSON(w, http.StatusCreated, envelope{"movie": movie}, headers)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// GET /v1/movies/:id — book pp.150: real Get() with ErrRecordNotFound → 404.
func (app *application) showMovieHandlerV7(w http.ResponseWriter, r *http.Request) {
	id, err := app.readIDParam(r)
	if err != nil {
		app.notFoundResponse(w, r)
		return
	}

	// Call the Get() method to fetch the data for a specific movie. We also need to
	// use the errors.Is() function to check if it returns a data.ErrRecordNotFound
	// error, in which case we send a 404 Not Found response to the client.
	movie, err := app.models.Movies.Get(id)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrRecordNotFound):
			app.notFoundResponse(w, r)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}

	err = app.writeJSON(w, http.StatusOK, envelope{"movie": movie}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// PUT /v1/movies/:id — book pp.155: full replacement + version increment.
func (app *application) updateMovieHandlerV7(w http.ResponseWriter, r *http.Request) {
	// Extract the movie ID from the URL.
	id, err := app.readIDParam(r)
	if err != nil {
		app.notFoundResponse(w, r)
		return
	}

	// Fetch the existing movie record from the database, sending a 404 Not Found
	// response to the client if we couldn't find a matching record.
	movie, err := app.models.Movies.Get(id)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrRecordNotFound):
			app.notFoundResponse(w, r)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}

	// Declare an input struct to hold the expected data from the client.
	var input struct {
		Title   string       `json:"title"`
		Year    int32        `json:"year"`
		Runtime data.Runtime `json:"runtime"`
		Genres  []string     `json:"genres"`
	}

	// Read the JSON request body data into the input struct.
	err = app.readJSON(w, r, &input)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// Copy the values from the request body to the appropriate fields of the movie
	// record.
	movie.Title = input.Title
	movie.Year = input.Year
	movie.Runtime = input.Runtime
	movie.Genres = input.Genres

	// Validate the updated movie record, sending the client a 422 Unprocessable Entity
	// response if any checks fail.
	v := validator.New()
	if data.ValidateMovie(v, movie); !v.Valid() {
		app.failedValidationResponse(w, r, v.Errors)
		return
	}

	// Pass the updated movie record to our new Update() method.
	err = app.models.Movies.Update(movie)
	if err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// Write the updated movie record in a JSON response.
	err = app.writeJSON(w, http.StatusOK, envelope{"movie": movie}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// DELETE /v1/movies/:id — book p.161: RowsAffected-based delete + message.
func (app *application) deleteMovieHandlerV7(w http.ResponseWriter, r *http.Request) {
	// Extract the movie ID from the URL.
	id, err := app.readIDParam(r)
	if err != nil {
		app.notFoundResponse(w, r)
		return
	}

	// Delete the movie from the database, sending a 404 Not Found response to the
	// client if there isn't a matching record.
	err = app.models.Movies.Delete(id)
	if err != nil {
		switch {
		case errors.Is(err, data.ErrRecordNotFound):
			app.notFoundResponse(w, r)
		default:
			app.serverErrorResponse(w, r, err)
		}
		return
	}

	// Return a 200 OK status code along with a success message.
	err = app.writeJSON(w, http.StatusOK, envelope{"message": "movie successfully deleted"}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}

// Chapter 7 stage router: the book's routes() after CRUD is complete. (The book's
// final listing on p.162 prints MethodPatch for updateMovieHandler, but every other
// reference in the chapter — the endpoint tables, the PUT demo, the p.157 listing —
// uses PUT, so PUT it is.)
func (app *application) routesV7() *httprouter.Router {
	router := httprouter.New()

	router.NotFound = http.HandlerFunc(app.notFoundResponse)
	router.MethodNotAllowed = http.HandlerFunc(app.methodNotAllowedResponse)

	router.HandlerFunc(http.MethodGet, "/v1/healthcheck", app.healthcheckHandlerV3)
	router.HandlerFunc(http.MethodPost, "/v1/movies", app.createMovieHandlerV7)
	router.HandlerFunc(http.MethodGet, "/v1/movies/:id", app.showMovieHandlerV7)
	// Add the route for the PUT /v1/movies/:id endpoint.
	router.HandlerFunc(http.MethodPut, "/v1/movies/:id", app.updateMovieHandlerV7)
	// Add the route for the DELETE /v1/movies/:id endpoint.
	router.HandlerFunc(http.MethodDelete, "/v1/movies/:id", app.deleteMovieHandlerV7)

	return router
}

// ============================================================================
// DEMO-ONLY seed/reset helpers. In the book the four sample movies are created
// by running three extra curl commands by hand (pp.144–145). Here we seed the
// same four records automatically (so the buttons below work immediately) and
// expose a reset endpoint, because clicking DELETE twice in a demo would
// otherwise leave the stage empty.
// ============================================================================

var demoSeedOnce sync.Once

// demoSeedIfEmpty runs once per process: if the movies table is empty (fresh
// database, or everything was deleted), restore the book's four records.
func (app *application) demoSeedIfEmpty() {
	demoSeedOnce.Do(func() {
		if app.demoDB == nil {
			return
		}
		var n int
		if err := app.demoDB.QueryRow("SELECT count(*) FROM movies").Scan(&n); err != nil {
			return
		}
		if n == 0 {
			if err := app.demoSeed(); err != nil {
				app.logger.PrintError(fmt.Errorf("demo: seed failed: %v", err), nil)
			}
		}
	})
}

// demoSeed restores the book's four sample movies (Moana, Black Panther,
// Deadpool, The Breakfast Club) using the model's own Insert() method, with the
// id sequence restarted so the records get ids 1–4 like in the book.
func (app *application) demoSeed() error {
	if _, err := app.demoDB.Exec("DELETE FROM movies"); err != nil {
		return err
	}
	if _, err := app.demoDB.Exec("ALTER SEQUENCE movies_id_seq RESTART WITH 1"); err != nil {
		return err
	}
	seed := []*data.Movie{
		{Title: "Moana", Year: 2016, Runtime: 107, Genres: []string{"animation", "adventure"}},
		{Title: "Black Panther", Year: 2018, Runtime: 134, Genres: []string{"action", "adventure"}},
		{Title: "Deadpool", Year: 2016, Runtime: 108, Genres: []string{"action", "comedy"}},
		{Title: "The Breakfast Club", Year: 1986, Runtime: 96, Genres: []string{"drama"}},
	}
	for _, movie := range seed {
		if err := app.models.Movies.Insert(movie); err != nil {
			return err
		}
	}
	return nil
}

// POST /ch7/demo/reset — wipe and reseed the four sample movies.
func (app *application) demoResetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	if app.demoDB == nil {
		app.errorResponse(w, r, http.StatusServiceUnavailable, "no database connection pool")
		return
	}

	if err := app.demoSeed(); err != nil {
		app.serverErrorResponse(w, r, err)
		return
	}

	// Read the fresh records back so the response shows their real ids/timestamps.
	movies := []envelope{}
	for id := int64(1); id <= 4; id++ {
		movie, err := app.models.Movies.Get(id)
		if err != nil {
			app.serverErrorResponse(w, r, err)
			return
		}
		movies = append(movies, envelope{"movie": movie})
	}

	err := app.writeJSON(w, http.StatusOK, envelope{
		"message": "movies table reset to the book's four sample records",
		"movies":  movies,
	}, nil)
	if err != nil {
		app.serverErrorResponse(w, r, err)
	}
}
