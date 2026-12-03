package main

import (
	"fmt"
	"net/http"
	"os"   // DEMO-ONLY import
	"time" // DEMO-ONLY import
)

// Declare a handler which writes a plain-text response with information about the
// application status, operating environment and version.
func (app *application) healthcheckHandler(w http.ResponseWriter, r *http.Request) {
	// DEMO-ONLY: the chapter-12 book demonstration adds a 4-second sleep to this
	// handler (p.273) so an in-flight request can be observed completing during a
	// graceful shutdown. Here we gate the delay behind an environment variable so
	// only the child process spawned by /ch12/demo/shutdown is slowed down — the
	// live demo server answers instantly as usual.
	if d := os.Getenv("GREENLIGHT_HEALTHCHECK_DELAY"); d != "" {
		if dur, err := time.ParseDuration(d); err == nil {
			time.Sleep(dur)
		}
	}
	fmt.Fprintln(w, "status: available")
	fmt.Fprintf(w, "environment: %s\n", app.config.env)
	fmt.Fprintf(w, "version: %s\n", version)
}
