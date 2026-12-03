package main

import (
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"
)

// Chapter 20 "Building, Versioning and Quality Control" changes no routes — the
// /ch20 stage reuses the chapter-19 chain (mapped directly in demo.go). What it
// adds is build tooling: the Makefile, the -version flag with burn-in values,
// and quality-control checks. The demo-only endpoints below drive that tooling
// live: they shell out to git/date/go build exactly the way the Makefile does.

// projectDir returns the directory containing the Go module (the server may be
// started from either the repository root or demo/).
func projectDir() string {
	if _, err := os.Stat("demo/go.mod"); err == nil {
		return "demo"
	}
	return "."
}

// runCmd executes one command in the project directory and returns its combined
// output (trimmed) and whether it succeeded.
func runCmd(name string, args ...string) (string, bool) {
	cmd := exec.Command(name, args...)
	cmd.Dir = projectDir()
	out, err := cmd.CombinedOutput()
	return strings.TrimSpace(string(out)), err == nil
}

// gitDescribe mirrors the Makefile's git_description variable.
func gitDescribe() string {
	out, _ := runCmd("git", "describe", "--always", "--dirty", "--tags", "--long")
	return out
}

// currentTime mirrors the Makefile's current_time variable (date --iso-8601=seconds).
func currentTime() string {
	return time.Now().Format("2006-01-02T15:04:05Z07:00")
}

// GET /ch20/demo/build-info — demo-only: show what make build/api would burn
// in, plus the state of any binaries already on disk.
func (app *application) demoBuildInfoHandler(w http.ResponseWriter, r *http.Request) {
	info := envelope{
		"git_description": gitDescribe(),
		"current_time":    currentTime(),
		"linker_flags":    fmt.Sprintf("-s -X main.buildTime=%s -X main.version=%s", currentTime(), gitDescribe()),
		"note":            "demo-only: the same values the Makefile burns into the binary",
	}
	if out, ok := runCmd("git", "log", "-1", "--format=%H %s"); ok {
		info["last_commit"] = out
	}
	for _, p := range []string{"bin/api", "bin/linux_amd64/api"} {
		full := projectDir() + "/" + p
		if st, err := os.Stat(full); err == nil {
			info[p] = fmt.Sprintf("%d bytes", st.Size())
		}
	}
	// If a native binary exists, ask it for its burned-in version.
	if _, err := os.Stat(projectDir() + "/bin/api"); err == nil {
		if out, ok := runCmd("./bin/api", "-version"); ok {
			info["bin_api_version_flag"] = out
		}
	} else {
		info["bin_api_version_flag"] = "not built yet — use POST /ch20/demo/build"
	}
	app.writeJSON(w, http.StatusOK, info, nil)
}

// POST /ch20/demo/build — demo-only: run the Makefile's build/api rule (native
// + cross-compiled linux/amd64) with the burn-in linker flags, then report the
// resulting binary sizes and the -version output.
func (app *application) demoBuildHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		app.methodNotAllowedResponse(w, r)
		return
	}
	start := time.Now()
	current := currentTime()
	gitdesc := gitDescribe()
	ldflags := fmt.Sprintf("-s -X main.buildTime=%s -X main.version=%s", current, gitdesc)

	steps := []envelope{}
	allOK := true

	run := func(label, bin string, env ...string) {
		args := []string{"build", "-ldflags=" + ldflags, "-o=" + bin, "./cmd/api"}
		cmd := exec.Command("go", args...)
		cmd.Dir = projectDir()
		cmd.Env = append(os.Environ(), env...)
		out, err := cmd.CombinedOutput()
		ok := err == nil
		if !ok {
			allOK = false
		}
		steps = append(steps, envelope{
			"step":   label,
			"ok":     ok,
			"output": strings.TrimSpace(string(out)),
		})
	}

	run("native build → ./bin/api", "./bin/api")
	run("cross-compile → ./bin/linux_amd64/api (GOOS=linux GOARCH=amd64)",
		"./bin/linux_amd64/api", "GOOS=linux", "GOARCH=amd64")

	sizes := envelope{}
	for _, p := range []string{"bin/api", "bin/linux_amd64/api"} {
		if st, err := os.Stat(projectDir() + "/" + p); err == nil {
			sizes[p] = st.Size()
		}
	}
	cmd := exec.Command("./bin/api", "-version")
	cmd.Dir = projectDir()
	out, err := cmd.CombinedOutput()
	versionOut, verOK := strings.TrimSpace(string(out)), err == nil
	if !verOK {
		allOK = false
	}

	app.writeJSON(w, http.StatusOK, envelope{
		"ok":              allOK,
		"git_description": gitdesc,
		"build_time":      current,
		"ldflags":         ldflags,
		"steps":           steps,
		"sizes_bytes":     sizes,
		"version_flag":    versionOut,
		"elapsed_ms":      time.Since(start).Milliseconds(),
		"note":            "demo-only: executes the Makefile's build/api rule",
	}, nil)
}

// GET /ch20/demo/audit — demo-only: run the Makefile's audit rule, minus the
// steps this sandbox can't safely/faithfully run (go mod tidy would rewrite
// go.mod offline; staticcheck isn't installed). go mod verify, go fmt, go vet
// and go test -race -vet=off all run for real.
func (app *application) demoAuditHandler(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	steps := []envelope{}
	allOK := true

	add := func(label, name string, args ...string) {
		out, ok := runCmd(name, args...)
		if !ok {
			allOK = false
		}
		steps = append(steps, envelope{"step": label, "ok": ok, "output": out})
	}

	add("go mod verify", "go", "mod", "verify")
	add("go fmt ./...", "go", "fmt", "./...")
	add("go vet ./...", "go", "vet", "./...")
	add("go test -race -vet=off ./...", "go", "test", "-race", "-vet=off", "./...")

	app.writeJSON(w, http.StatusOK, envelope{
		"ok":    allOK,
		"steps": steps,
		"skipped": []string{
			"go mod tidy (would rewrite go.mod/go.sum; not safe offline)",
			"staticcheck ./... (not installed in this sandbox)",
		},
		"elapsed_ms": time.Since(start).Milliseconds(),
		"note":       "demo-only: the book's make audit, adapted for this sandbox",
	}, nil)
}
