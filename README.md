# golang — Go books + a chapters 1–15 study page

Reference PDFs for Go, plus a self-contained HTML summary of **chapters 1–15 of _Let's Go_**
(Alex Edwards, 2nd ed.) and a live Snippetbox demo server.

## What's here

| Path | What it is |
| --- | --- |
| `chapter-one.html` | The deliverable: chapters 1–16 summary, with all 73 images and the code samples **embedded** (open it directly, no server needed) |
| `content/chapter1.html` | Chapter 1 text fragment (Introduction, Prerequisites) |
| `content/chapter2.html` | Chapter 2 text fragment (Foundations, sections 2.1–2.9) |
| `content/chapter3.html` | Chapter 3 text fragment (Configuration and error handling, 3.1–3.5 — no figures) |
| `content/chapter4.html` | Chapter 4 text fragment (Database-driven responses, 4.1–4.9) |
| `content/chapter5.html` | Chapter 5 text fragment (Dynamic HTML templates, 5.1–5.6) |
| `content/chapter6.html` | Chapter 6 text fragment (Middleware, 6.1–6.5) |
| `content/chapter7.html` | Chapter 7 text fragment (Advanced routing, 7.1–7.2) |
| `content/chapter8.html` | Chapter 8 text fragment (Processing forms, 8.1–8.6) |
| `content/chapter9.html` | Chapter 9 text fragment (Stateful HTTP, 9.1–9.3) |
| `content/chapter10.html` | Chapter 10 text fragment (Security improvements, 10.1–10.4) |
| `content/chapter11.html` | Chapter 11 text fragment (User authentication, 11.1–11.7) |
| `content/chapter12.html` | Chapter 12 text fragment (Using request context, 12.1–12.2 — no figures) |
| `content/chapter13.html` | Chapter 13 text fragment (Optional Go features, 13.1–13.2) |
| `content/chapter14.html` | Chapter 14 text fragment (Testing, 14.1–14.8) |
| `content/chapter15.html` | Chapter 15 text fragment (Conclusion, 15.1–15.2 — two pages) |
| `content/chapter16.html` | Chapter 16 text fragment (Further reading — one page, nineteen links, no figures) |
| `content/page.js` | The summary page's script (demo buttons for every chapter, live badges, Go highlighting) |
| `build_chapter1.py` | Rebuilds `chapter-one.html` from the PDF and the chapter fragments |
| `web/server.js` | Dependency-free Node server: the book's routes live, plus the pages below |
| `web/snippetbox/` | The book's actual project tree: `ui/html/*.tmpl`, `ui/static/{css,img,js}`, plus `app.js` (flags, leveled loggers, app struct), `chapter3.js` (config/logging demo pages), `models.js` (an in-memory `snippets` table with the chapter's `SnippetModel`), `chapter4.js` (the SQL playground), `template.js` (a working `html/template`), `chapter5.js` (the template demo pages), `middleware.js` (the chapter-6 chain, real and traced), `chapter6.js`, `httprouter.js` (a working httprouter), `chapter7.js`, `validator.js` and `forms.js` (the chapter-8 `Validator` and the go-playground decoder, with `ParseForm`/`MaxBytesReader` semantics), `chapter8.js`/`chapter8ui.js` (the create form, Post-Redirect-Get and the form pipeline page), `session.js` (an `alexedwards/scs`-shaped session manager with an inspectable `sessions` table), `chapter9.js`/`chapter9ui.js` (sessions, flash messages, `/sessions`), and `tlsinfo.js`/`chapter10.js`/`chapter10ui.js` (real RSA key generation, TLS settings, socket-level timeout and HTTP-to-HTTPS probes, `/security`), and `users.js`/`chapter11.js`/`chapter11ui.js` (a `users` table with a `UNIQUE(email)` constraint, a 60-character bcrypt-format hashing helper at a real cost, the book's `/auth/*` routes with signup, login, logout, `requireAuthentication` and a double-submit CSRF check, `/auth/users`), and `requestcontext.js` (a small but real `context.Context` — `WithValue` copying, chained lookups, custom key types — plus the chapter-12 `authenticate()` middleware and `Exists()` check that decide authentication once per request), and `embedfs.js`/`chapter13.js`/`chapter13ui.js` (a real `embed.FS` built from `ui/` at start-up, with `//go:embed` path rules enforced, `fs.Glob`/`ParseFS` template loading, and the embedded static file server at `/embedded/*`), and `gotest.js`/`coverage.js`/`covrun.js`/`snippetviews.js`/`assertpkg.js`/`mocks.js`/`tests/`/`chapter14.js`/`chapter14ui.js` (a small but faithful `go test`: `t.Run` sub-tests with Go's name canonicalisation, `Errorf`/`Fatal`/`Skip`/`Cleanup`/`Helper`, `-run`/`-skip` two-level patterns, the result cache, and coverage measured with V8's inspector in a forked process), `chapter15.js`/`chapter15ui.js` (the conclusion's dependency audit: for each of the seven modules in the book's `go.mod`, the substitute in this repository is executed — the router routes, the session manager issues a cookie and reads it back, the decoder rejects a bad integer, bcrypt hashes at cost 12 — and the one module with no substitute says so), and `chapter16.js`/`chapter16ui.js` (the reading list: the nineteen links are read from the PDF's own link annotations, and each one is marked *backed* by searching this summary's files for its subject, or *not covered* with the reason — mutexes, benchmarks and i18n are the three gaps; the URLs are never fetched, and the page says so) |
| `assets/` | The chapter-1 figures (`snippetbox-app.png`, `book-cover.png`) |
| `assets/ch2/` | The 14 chapter-2 figures, cropped from pp. 13–56 at 150 dpi |
| `assets/ch4/` | The 5 chapter-4 figures, cropped from pp. 92–120 at 150 dpi |
| `assets/ch5/` | The 9 chapter-5 figures, cropped from pp. 128–160 at 150 dpi |
| `assets/ch6/` | The chapter-6 figure (Firefox CSP console), p. 170 |
| `assets/ch7/` | The chapter-7 figure (a clean URL), p. 188 |
| `assets/ch8/` | The 8 chapter-8 figures, cropped from pp. 193–213 at 150 dpi |
| `assets/ch9/` | The 5 chapter-9 figures, cropped from pp. 225–240 at 150 dpi |
| `assets/ch10/` | The 5 chapter-10 figures, cropped from pp. 244–250 at 150 dpi |
| `assets/ch11/` | The 17 chapter-11 figures, cropped from pp. 263–311 at 150 dpi |
| `assets/ch13/` | The 3 chapter-13 figures, cropped from pp. 325–328 at 150 dpi |
| `assets/ch14/` | The 2 chapter-14 figures (the coverage report, HTML and count views), pp. 387–388 |
| `assets/ch15/` | The chapter-15 figure (the *Let's Go Further* cover), p. 390 |

## Run the live demo

```sh
node web/server.js          # http://localhost:3000/console
```

| URL | |
| --- | --- |
| `/summary` | The chapters 1–15 HTML summary (`chapter-one.html`) |
| `/logs` | Live `INFO`/`ERROR` stream from the custom loggers (chapter 3.2) |
| `/config` | The command-line flags this server parsed (chapter 3.1) |
| `/break` | Toggle the deliberate missing-template error (chapters 3.3/3.4) |
| `/console` | Request console — chapter 1: press a button, get a real HTTP response |
| `/home` | Templated home page — `base` + `nav` + `main`, rendered from the real `.tmpl` files |
| `/templates` | The same page with every template file shown beside it |
| `/static/` | `http.FileServer` + `StripPrefix` equivalent: listings, MIME types, 301/304/206 |
| `/book` | Chapter index page |
| `/showcase` | The "Create a new snippet" page rebuilt from the book's screenshot |
| `/routes` | Route table from section 2.3 + `main.go` |
| `/` | `Hello from Snippetbox` (raw text, exactly as chapter 2.2) |
| `/snippet/view?id=7` | Query-string handling (chapter 2.5) |
| `/snippet/create` | POST → `Insert()` → 303 to `/snippet/view?id=N`; anything else → 405 + `Allow: POST` (chapters 2.4, 4.6) |
| `/db` | SQL playground: `?` parameters vs. interpolation, `Exec()`, the connection pool (chapter 4) |
| `/db/transaction` | Begin → two statements → Rollback, with the all-or-nothing guarantee (chapter 4.9) |
| `/snippet/view?id=1` | The `%+v` struct dump from figure 4.3 (chapter 4.7) |
| `/snippets` | The `Latest()` dump from figure 4.5 (chapter 4.8) |
| `/newsnippets` | The home page rendered from the real `home.tmpl` (chapter 5.2/5.3) |
| `/newsnippets/view?id=1` | The snippet page from `view.tmpl` with `humanDate` (chapter 5.6) |
| `/tplx` | Template playground: edit a template, run it (chapter 5.2) |
| `/tplx/escape` | `html/template` vs `text/template` escaping (chapter 5.1) |
| `/tplx/error` | The two-stage render and the `len nil` runtime error (chapter 5.4) |
| `/middleware` | The chain executed link by link, with the five security headers (chapter 6) |
| `/middleware/panic` | Panic recovery: empty reply vs. a proper 500 (chapter 6.4) |
| `/middleware/alice` | `alice.New(...).Then(mux)` and named chains (chapter 6.5) |
| `/router` | The route table, plus a probe that asks the real matcher (chapter 7) |
| `/clean`, `/clean/snippet/view/1` | The same app on httprouter: clean URLs, 405 + `Allow`, custom 404 (chapter 7.2) |
| `/forms` | The form pipeline: `ParseForm` → `Decode` → `CheckField` ×4 → `Valid()` → insert/redirect, plus the raw `r.Form` vs `r.PostForm` dump (chapter 8) |
| `/newsnippet/create` | The real `create.tmpl`: `GET` renders it with `expires=365`; `POST` inserts and 303s, or re-renders with 422 (chapters 8.1–8.6) |
| `/newsnippet`, `/newsnippet/view/1` | The templated home and view pages at their chapter-8 URLs, nav including *Create snippet* — now behind the session middleware, so a created snippet shows a flash message once |
| `/sessions` | `SELECT * FROM sessions`: every live session's token, data and expiry (chapter 9.2) |
| `/api/session/state` | What your own cookie's session currently holds |
| `/security` | The chapter-10 playground: certificate generation, TLS settings, a real slow-client probe (chapter 10) |
| `/auth/` | The book's home page at last: the nav changes with your login state (chapter 11.6) |
| `/auth/user/signup`, `/auth/user/login` | The real signup and login forms, validating, hashing at bcrypt cost 12, and renewing the session token (chapters 11.3–11.4) |
| `/auth/snippet/create` | Behind `requireAuthentication`: 303 to the login page when logged out, the form when not (chapter 11.6) |
| `/auth/users` | `SELECT * FROM users`: the 60-character hashes, and which row is you |
| `/api/auth/*` | The chapter-11 demo API (bcrypt timing, validation, CSRF checks) behind the summary page's buttons |
| `/embed` | What a `//go:embed` binary would contain: every file, its byte size, and a fetch link (chapter 13.1) |
| `/embedded/*` | The same static files, served from **memory** with `X-Served-From: embed.FS` — compare with `/static/*` |
| `POST /api/ch13` | The chapter-13 demo API: the FS listing, the directive's rules, `ParseFS`, and the generic `PermittedValue` |
| `/testing` | A test runner in the browser: the suite, its failures, the flags and a line-by-line coverage report (chapter 14) |
| `POST /api/ch14` | The chapter-14 demo API: real test runs, flag runs, mocks, the CSRF round-trip and measured coverage |
| `/conclusion` | The seven dependencies, an audit that replaces each one and runs it, and an index of the whole demo (chapter 15) |
| `POST /api/ch15` | The chapter-15 demo API: the module count, the standard-library list, and one proof per dependency |
| `/reading` | The book's reading list, as the PDF gives it: nineteen links in three groups, each marked backed / not covered / index (chapter 16) |
| `POST /api/ch16` | The chapter-16 demo API: the list by section, the three gaps, the concurrency demo, and the closing inventory |
| `/api/ch12` → `POST /auth/api/ch12` | The chapter-12 demo API: the context trace, key-type comparison, and **deleting your own account** to watch the session keep claiming a user who no longer exists |

Sign in with **`bob@example.com` / `pa$$word`** — the account is seeded through the same
`UserModel.Insert()` path the signup form uses.

### Command-line flags

The server implements the flag set from chapter 3.1, including `-help`:

```sh
node web/server.js -addr=:4000 -static-dir=./web/snippetbox/ui/static
node web/server.js -help
```

## Rebuild the summary

```sh
pip install pymupdf
python3 build_chapter1.py
```

The builder asserts that each source page still contains the text it summarises, and refuses
to run if an image placeholder is unresolved or unused.

## Source

`Let's Go [Alex Edwards].pdf` — chapter 1 on pp. 6–10 (Introduction, Conventions,
Prerequisites), chapter 2 on pp. 11–61 (Foundations, 2.1–2.9), chapter 3 on pp. 62–85
(Configuration and error handling, 3.1–3.5; this chapter contains no figures) and chapter 4
on pp. 86–126 (Database-driven responses, 4.1–4.9) and chapter 5 on pp. 127–161 (Dynamic HTML
templates, 5.1–5.6), chapter 6 on pp. 162–179 (Middleware, 6.1–6.5), chapter 7 on pp. 180–192 (Advanced routing, 7.1–7.2), chapter 8 on pp. 193–224 (Processing forms, 8.1–8.6) chapter 9 on pp. 225–241 (Stateful HTTP, 9.1–9.3), chapter 10 on pp. 242–259 (Security improvements, 10.1–10.4)
chapter 11 on pp. 260–312 (User authentication, 11.1–11.7), chapter 12 on pp. 313–320
(Using request context, 12.1–12.2; like chapter 3, it contains no figures), chapter 13 on pp. 321–332
(Optional Go features, 13.1–13.2), chapter 14 on pp. 333–388 (Testing, 14.1–14.8 — the longest chapter in
the book, and the only one whose figures are coverage reports), chapter 15 on pp. 389–390 (Conclusion) and
chapter 16 on p. 391 (Further reading and useful links — one page, nineteen links, no figures).
Chapter 16 is the last page of prose; chapter 17 from p. 392 is the guided-exercises appendix, which this
summary deliberately stops before. The summary
paraphrases the text; the figures and code samples are embedded for study.
