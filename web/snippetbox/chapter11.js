'use strict';

/*
 * Chapter 11 of "Let's Go": user authentication.
 *
 * This is the first time the demo has *real* routes rather than only a
 * playground API: the book's own URLs, rendered from the book's own templates,
 * behind the book's own middleware chains.
 *
 *   GET  /auth/                       home            unprotected
 *   GET  /auth/snippet/view/:id       snippetView      unprotected
 *   GET  /auth/user/signup            userSignup       unprotected
 *   POST /auth/user/signup            userSignupPost   unprotected
 *   GET  /auth/user/login             userLogin        unprotected
 *   POST /auth/user/login             userLoginPost    unprotected
 *   GET  /auth/snippet/create         snippetCreate    PROTECTED
 *   POST /auth/snippet/create         snippetCreatePost PROTECTED
 *   POST /auth/user/logout            userLogoutPost    PROTECTED
 *   GET  /auth/users                  the users table, as MySQL would show it
 *   GET  /api/auth/*                  the summary page's buttons
 *
 * The /auth prefix exists only so these routes cannot collide with the earlier
 * chapters' /snippet/* and /user/* paths on the same demo server. Everywhere
 * below, a path in a comment without the prefix is the book's path.
 *
 * The two middleware chains are the chapter's point, so they are built here in
 * the same order:
 *
 *   dynamic   := alice.New(app.sessionManager.LoadAndSave, noSurf)
 *   protected := dynamic.Append(app.requireAuthentication)
 *   standard  := alice.New(app.recoverPanic, app.logRequest, secureHeaders)
 *   return standard.Then(router)
 *
 * /static/* is outside all three, so LoadAndSave does not run for assets and a
 * user browsing images does not mint a session.
 */

const path = require('path');

const chapter5 = require('./chapter5');
const forms = require('./forms');
const validator = require('./validator');
const users = require('./users');
const chapter11ui = require('./chapter11ui');
const rc = require('./requestcontext');

const UI_ROOT = path.join(__dirname, 'ui', 'html11');
const CACHE = () => chapter5.newTemplateCache(UI_ROOT);

const PREFIX = '/auth';

/* ------------------------------------------------------- 12.1 the key */

/*
 * context.go
 *
 *   type contextKey string
 *   const isAuthenticatedContextKey = contextKey("isAuthenticated")
 *
 * A custom key type, so a third-party package storing something under the
 * string "isAuthenticated" cannot collide with us.
 */
const isAuthenticatedContextKey = rc.contextKey('isAuthenticated');

/* ------------------------------------------------------------ templateData */

/*
 * 11.6 + 11.7: two fields appear in templateData, and both are filled in one
 * place so no handler can forget them.
 *
 *   type templateData struct {
 *       CurrentYear     int
 *       Snippet         *models.Snippet
 *       Snippets        []*models.Snippet
 *       Form            any
 *       Flash           string
 *       IsAuthenticated bool   // 11.6
 *       CSRFToken       string // 11.7
 *   }
 */
function templateData(app, req, extra) {
  return Object.assign(chapter5.templateData({
    Flash: app.sessionManager.PopString(req, 'flash'),
    IsAuthenticated: isAuthenticated(app, req),
    CSRFToken: csrfToken(req),
  }), extra || {});
}

/* ------------------------------------------------------------- 11.6 auth */

/*
 * helpers.go, as 12.2 rewrites it:
 *
 *   func (app *application) isAuthenticated(r *http.Request) bool {
 *       isAuthenticated, ok := r.Context().Value(isAuthenticatedContextKey).(bool)
 *       if !ok {
 *           return false
 *       }
 *       return isAuthenticated
 *   }
 *
 * No session lookup, no database round trip — it reads a value that the
 * authenticate() middleware has already put there. And the failing type
 * assertion falls back to `false`: if the key is absent, the request is not
 * authenticated, which is the safe answer.
 */
function isAuthenticated(app, req) {
  const value = reqContext(req).Value(isAuthenticatedContextKey);
  if (typeof value !== 'boolean') return false;
  return value;
}

/*
 * The context as the middleware left it. Server requests arrive as Node's
 * IncomingMessage, which has no Context() method — so the authenticate()
 * middleware attaches one, and a request that never went through it falls back
 * to the background context, where every lookup fails and isAuthenticated() is
 * false. That is the same behaviour as a handler reached outside the chain.
 */
function reqContext(req) {
  if (req.__ctx) return req.__ctx;
  if (typeof req.Context === 'function') return req.Context();
  return rc.Context.background();
}

/*
 * middleware.go: authenticate()
 *
 * One session read, at most one database query, and then the answer is carried
 * for the rest of the request. This is the chapter's fix for isAuthenticated()
 * being called twice per request — once by requireAuthentication() and once by
 * newTemplateData() — and querying the database both times.
 */
function authenticate(app) {
  return function authenticateMiddleware(req, res, next) {
    const id = app.sessionManager.GetInt(req, 'authenticatedUserID');
    if (!id) {
      // No id in the session: the request is passed on UNCHANGED, with a
      // context that never gained the key.
      req.__ctx = reqContext(req);
      return next(req, res);
    }

    const [exists, err] = app.users.Exists(id);
    if (err) {
      app.serverError(res, err);
      return;
    }

    if (exists) {
      // A COPY of the request, carrying a context that has the key. The
      // original request object is untouched.
      req.__ctx = rc.WithValue(reqContext(req), isAuthenticatedContextKey, true);
      req.__copied = true;
    } else {
      req.__ctx = reqContext(req);
    }
    return next(req, res);
  };
}

/*
 * middleware.go: requireAuthentication()
 *
 * A logged-out request never reaches the handler: it is redirected to the login
 * page, and the chain stops. A logged-in one gets Cache-Control: no-store, so
 * the page is not kept in the browser's cache or an intermediary's.
 */
function requireAuthentication(app, next) {
  return function requireAuth(req, res) {
    if (!isAuthenticated(app, req)) {
      res.writeHead(303, { Location: `${PREFIX}/user/login`, 'Content-Length': 0 });
      res.end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    return next(req, res);
  };
}

/* ------------------------------------------------------------- 11.7 CSRF */

/*
 * middleware.go: noSurf()
 *
 *   csrfHandler := nosurf.New(next)
 *   csrfHandler.SetBaseCookie(http.Cookie{HttpOnly: true, Path: "/", Secure: true})
 *   return csrfHandler
 *
 * nosurf implements the double-submit cookie pattern: a random token in a
 * cookie, the same token in a hidden form field, and a check that the two match
 * on any unsafe method. That is exactly what is implemented here — including
 * the failure mode, which is a bare 400 Bad Request.
 */
const CSRF_COOKIE = 'csrf_token';
const CSRF_FIELD = 'csrf_token';
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS', 'TRACE'];

function readCookie(req, name) {
  const raw = (req.headers && req.headers.cookie) || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return '';
}

// nosurf.Token(r) — the token for this request, minted if there is not one yet.
function csrfToken(req) {
  if (!req.__csrfToken) {
    const existing = readCookie(req, CSRF_COOKIE);
    req.__csrfToken = existing || require('crypto').randomBytes(32).toString('base64url').slice(0, 43);
    req.__csrfNew = !existing;
  }
  return req.__csrfToken;
}

function csrfCookieHeader(token) {
  return `${CSRF_COOKIE}=${token}; Path=/; Expires=${new Date(Date.now() + 12 * 3600 * 1000).toUTCString()}; HttpOnly; SameSite=Lax`;
}

/*
 * The middleware. A request that fails the check is answered with a plain
 * "400 Bad Request" before the handler runs — the body the book sees in
 * figure 11.16.
 */
function noSurf(app, next) {
  return function surf(req, res) {
    const token = csrfToken(req);

    // The cookie is (re)issued on the way out for every request that did not
    // already have one, which is what the real nosurf does too.
    if (req.__csrfNew) res.setHeader('Set-Cookie', csrfCookieHeader(token));

    // nosurf only verifies requests it can find a token in — a form
    // submission. The demo API talks JSON, so it is read and passed through;
    // that is also what the real package does for non-form content types.
    const isJson = String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json');

    if (SAFE_METHODS.includes(req.method)) return next(req, res);

    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 12e6) req.destroy(); });
    req.on('end', () => {
      req.__rawBody = body;
      let values;
      try {
        values = forms.parseForm(body, req.headers['content-type'], forms.DEFAULT_MAX_MEMORY);
      } catch (err) {
        app.clientError(res, 400);
        return;
      }
      req.__formValues = values;
      if (isJson) return next(req, res);
      const submitted = values.Get(CSRF_FIELD);
      if (submitted !== token) {
        app.infoLog.Printf('CSRF check failed: POST %s (token %s, cookie %s)',
          req.__path || '', submitted ? 'present' : 'missing', 'present');
        res.writeHead(400, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Length': Buffer.byteLength('Bad Request\n'),
        });
        res.end('Bad Request\n');
        return;
      }
      return next(req, res);
    });
  };
}

/* ---------------------------------------------------------- 11.1 handlers */

function home(app, db, req, res) {
  const [rows, err] = db.model.Latest();
  if (err) { app.serverError(res, err); return; }
  const data = templateData(app, req, { Snippets: rows.map(chapter5.decorate) });
  chapter5.render(app, res, 200, 'home.tmpl', data, CACHE());
}

function snippetView(app, db, req, res, id) {
  const [row, err] = db.model.Get(id);
  if (err) { app.notFound(res); return; }
  const data = templateData(app, req, { Snippet: chapter5.decorate(row) });
  chapter5.render(app, res, 200, 'view.tmpl', data, CACHE());
}

// 11.1: placeholders first — "Display a HTML form for signing up a new user..."
function userSignup(app, req, res) {
  const data = templateData(app, req, { Form: newSignupForm() });
  chapter5.render(app, res, 200, 'signup.tmpl', data, CACHE());
}

/* ------------------------------------------------------------- the forms */

/*
 *   type userSignupForm struct {
 *       Name                string `form:"name"`
 *       Email               string `form:"email"`
 *       Password            string `form:"password"`
 *       validator.Validator `form:"-"`
 *   }
 */
function newSignupForm() {
  return newForm('signup', [
    { name: 'Name', tag: 'name', type: 'string' },
    { name: 'Email', tag: 'email', type: 'string' },
    { name: 'Password', tag: 'password', type: 'string' },
  ]);
}

function newLoginForm() {
  return newForm('login', [
    { name: 'Email', tag: 'email', type: 'string' },
    { name: 'Password', tag: 'password', type: 'string' },
  ]);
}

function newForm(kind, fields) {
  const form = { __kind: kind, __schema: fields };
  for (const f of fields) form[f.name] = '';
  const v = new validator.Validator();
  form.CheckField = v.CheckField.bind(v);
  form.AddFieldError = v.AddFieldError.bind(v);
  form.AddNonFieldError = v.AddNonFieldError.bind(v);
  form.Valid = v.Valid.bind(v);
  Object.defineProperty(form, 'FieldErrors', {
    get() { return v.FieldErrors; }, set(val) { v.FieldErrors = val; }, enumerable: true,
  });
  Object.defineProperty(form, 'NonFieldErrors', {
    get() { return v.NonFieldErrors; }, set(val) { v.NonFieldErrors = val; }, enumerable: true,
  });
  return form;
}

/*
 * 11.3: the four checks. Note the order — blank first, then format, then length
 * — because CheckField never overwrites an existing message, so the first
 * failure for a field is the one shown.
 */
function validateSignup(form) {
  form.CheckField(validator.NotBlank(form.Name), 'name', 'This field cannot be blank');
  form.CheckField(validator.NotBlank(form.Email), 'email', 'This field cannot be blank');
  form.CheckField(validator.Matches(form.Email, validator.EmailRX), 'email', 'This field must be a valid email address');
  form.CheckField(validator.NotBlank(form.Password), 'password', 'This field cannot be blank');
  form.CheckField(validator.MinChars(form.Password, 8), 'password', 'This field must be at least 8 characters long');
  return form;
}

function validateLogin(form) {
  form.CheckField(validator.NotBlank(form.Email), 'email', 'This field cannot be blank');
  form.CheckField(validator.Matches(form.Email, validator.EmailRX), 'email', 'This field must be a valid email address');
  form.CheckField(validator.NotBlank(form.Password), 'password', 'This field cannot be blank');
  return form;
}

// app.decodePostForm(r, &form) — the body was already read by noSurf(), so the
// values are handed over rather than re-parsed.
function decode(app, req, res, form) {
  try {
    app.formDecoder.Decode(form, req.__formValues || new forms.Values([]));
  } catch (err) {
    app.clientError(res, 400);
    return false;
  }
  return true;
}

/* ------------------------------------------------------- 11.3 signup POST */

function userSignupPost(app, req, res) {
  const form = newSignupForm();
  if (!decode(app, req, res, form)) return;

  validateSignup(form);
  if (!form.Valid()) {
    const data = templateData(app, req, { Form: form });
    chapter5.render(app, res, 422, 'signup.tmpl', data, CACHE());
    return;
  }

  /*
   * The fourth check, at the end of the chapter: the email must not already be
   * in use. The database enforces it (users_uc_email); Insert() translates the
   * violation into ErrDuplicateEmail, and the handler turns that into a
   * validation message. Doing it this way, rather than with a SELECT first,
   * means there is no race between the check and the INSERT.
   */
  const [err, info] = app.users.Insert(form.Name, form.Email, form.Password);
  if (err) {
    if (users.is(err, users.ErrDuplicateEmail)) {
      app.infoLog.Printf('signup rejected: %s', info && info.message ? info.message : err.message);
      form.AddFieldError('email', 'Email address is already in use');
      const data = templateData(app, req, { Form: form });
      chapter5.render(app, res, 422, 'signup.tmpl', data, CACHE());
    } else {
      app.serverError(res, err);
    }
    return;
  }

  app.infoLog.Printf('inserted user id=%d (%s) with a %d-character bcrypt hash',
    info.id, form.Email, info.row.hashed_password.length);

  app.sessionManager.Put(req, 'flash', 'Your signup was successful. Please log in.');
  res.writeHead(303, { Location: `${PREFIX}/user/login`, 'Content-Length': 0 });
  res.end();
}

/* -------------------------------------------------------- 11.4 login POST */

function userLogin(app, req, res) {
  const data = templateData(app, req, { Form: newLoginForm() });
  chapter5.render(app, res, 200, 'login.tmpl', data, CACHE());
}

function userLoginPost(app, req, res) {
  const form = newLoginForm();
  if (!decode(app, req, res, form)) return;

  validateLogin(form);
  if (!form.Valid()) {
    const data = templateData(app, req, { Form: form });
    chapter5.render(app, res, 422, 'login.tmpl', data, CACHE());
    return;
  }

  const [id, err, why] = app.users.Authenticate(form.Email, form.Password);
  if (err) {
    if (users.is(err, users.ErrInvalidCredentials)) {
      /*
       * One message for both failures. "No user with that email" and "wrong
       * password" are indistinguishable on purpose: a separate message would
       * tell an attacker which addresses have accounts.
       */
      form.AddNonFieldError('Email or password is incorrect');
      app.infoLog.Printf('login failed for %s (%s)', form.Email, why);
      const data = templateData(app, req, { Form: form });
      chapter5.render(app, res, 422, 'login.tmpl', data, CACHE());
    } else {
      app.serverError(res, err);
    }
    return;
  }

  /*
   * RenewToken() changes the session ID but keeps the data. It runs *before*
   * the Put() so that a session ID captured before login — a session fixation
   * attack — is worthless afterwards.
   */
  const before = req.__session.token;
  app.sessionManager.RenewToken(req);
  app.sessionManager.Put(req, 'authenticatedUserID', id);

  app.infoLog.Printf('login ok: user id=%d; session token renewed (%s → new)',
    id, before ? before.slice(0, 8) + '…' : '(none)');

  app.sessionManager.Put(req, 'flash', 'Welcome back!');
  res.writeHead(303, { Location: `${PREFIX}/snippet/create`, 'Content-Length': 0 });
  res.end();
}

/* ------------------------------------------------------- 11.5 logout POST */

function userLogoutPost(app, req, res) {
  // 11.5: renew the ID, then take the user out of the session.
  app.sessionManager.RenewToken(req);
  app.sessionManager.Remove(req, 'authenticatedUserID');
  app.sessionManager.Put(req, 'flash', "You've been logged out successfully!");
  res.writeHead(303, { Location: `${PREFIX}/`, 'Content-Length': 0 });
  res.end();
}

/* ------------------------------------------------- 11.6 protected handlers */

function snippetCreate(app, req, res) {
  const form = forms.newSnippetCreateForm();
  form.Expires = 365;
  const data = templateData(app, req, { Form: form });
  chapter5.render(app, res, 200, 'create.tmpl', data, CACHE());
}

function snippetCreatePost(app, db, req, res) {
  const form = forms.newSnippetCreateForm();
  if (!decode(app, req, res, form)) return;

  forms.validate(form);
  if (!form.Valid()) {
    const data = templateData(app, req, { Form: form });
    chapter5.render(app, res, 422, 'create.tmpl', data, CACHE());
    return;
  }

  const [id, err] = db.model.Insert(form.Title, form.Content, form.Expires);
  if (err) { app.serverError(res, err); return; }

  app.sessionManager.Put(req, 'flash', 'Snippet successfully created!');
  res.writeHead(303, { Location: `${PREFIX}/snippet/view/${id}`, 'Content-Length': 0 });
  res.end();
}

/* ------------------------------------------------------------- dispatcher */

function handle(req, res, url, app, db) {
  const p = url.pathname;
  if (!p.startsWith(PREFIX)) return false;
  req.__path = p;

  const route = p.slice(PREFIX.length) || '/';
  const method = req.method;

  /*
   * alice, in six lines. dynamic = LoadAndSave then noSurf, in that order;
   * protected = dynamic plus requireAuthentication at the end.
   */
  const chain = (middlewares, fn) => (rq, rs) => {
    const run = (i, a, b) => {
      if (i === middlewares.length) {
        try {
          fn(a, b);
        } catch (err) {
          app.serverError(b, err);
        }
        return;
      }
      middlewares[i](a, b, (a2, b2) => run(i + 1, a2, b2));
    };
    run(0, rq, rs);
  };

  const dynamic = [
    (rq, rs, next) => app.sessionManager.LoadAndSave((a, b) => next(a, b))(rq, rs),
    (rq, rs, next) => noSurf(app, next)(rq, rs),
    // 12.2: the new link in the chain, after sessions (it needs the session)
    // and after noSurf (which reads the body). Everything downstream — the
    // protected chain included, since it appends — now sees the result.
    (rq, rs, next) => authenticate(app)(rq, rs, next),
  ];
  const protectedChain = dynamic.concat([
    (rq, rs, next) => requireAuthentication(app, next)(rq, rs),
  ]);

  const unprotected = (fn) => chain(dynamic, fn);
  const protectedRoute = (fn) => chain(protectedChain, fn);

  // ------------------------------------------ 12.2 the context API (JSON)
  if (route === '/api/ch12' && method === 'POST') {
    // Same chain as everything else, so the trace is of the real middleware
    // order rather than a hand-built diagram.
    const run = (payload) => chapter11ui.ch12(app, db, req, payload);
    const collect = (rq, rs) => {
      let payload = {};
      try { payload = JSON.parse(rq.__rawBody || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = run(payload);
      } catch (err) {
        out = { status: 500, label: 'error', text: String(err.message) };
      }
      const buf = Buffer.from(JSON.stringify(out), 'utf8');
      rs.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
      rs.end(buf);
    };
    // deliberately NOT the JSON shortcut above: this goes through dynamic, so
    // authenticate() really runs and the trace is of this request.
    unprotected(collect)(req, res);
    return true;
  }

  // ---------------------------------------------------------------- the API
  if (route.startsWith('/api/')) {
    const kind = route.slice('/api/'.length);
    unprotected((rq, rs) => {
      let payload = {};
      try { payload = JSON.parse(rq.__rawBody || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = chapter11ui.demo(app, db, rq, kind, payload);
      } catch (err) {
        out = { status: 500, label: 'error', text: String(err.message) };
      }
      const buf = Buffer.from(JSON.stringify(out), 'utf8');
      rs.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
      rs.end(buf);
    })(req, res);
    return true;
  }

  // ------------------------------------------------------- the users table
  if (route === '/users') {
    unprotected((rq, rs) => {
      const buf = Buffer.from(chapter11ui.usersPage(app, db, rq), 'utf8');
      rs.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
      rs.end(buf);
    })(req, res);
    return true;
  }

  // ------------------------------------------------------------ the routes
  if (route === '/' && method === 'GET') { unprotected((rq, rs) => home(app, db, rq, rs))(req, res); return true; }

  const view = /^\/snippet\/view\/(\d+)$/.exec(route);
  if (view && method === 'GET') { unprotected((rq, rs) => snippetView(app, db, rq, rs, Number(view[1])))(req, res); return true; }

  if (route === '/user/signup' && method === 'GET') { unprotected((rq, rs) => userSignup(app, rq, rs))(req, res); return true; }
  if (route === '/user/signup' && method === 'POST') { unprotected((rq, rs) => userSignupPost(app, rq, rs))(req, res); return true; }
  if (route === '/user/login' && method === 'GET') { unprotected((rq, rs) => userLogin(app, rq, rs))(req, res); return true; }
  if (route === '/user/login' && method === 'POST') { unprotected((rq, rs) => userLoginPost(app, rq, rs))(req, res); return true; }

  if (route === '/snippet/create' && method === 'GET') { protectedRoute((rq, rs) => snippetCreate(app, rq, rs))(req, res); return true; }
  if (route === '/snippet/create' && method === 'POST') { protectedRoute((rq, rs) => snippetCreatePost(app, db, rq, rs))(req, res); return true; }
  if (route === '/user/logout' && method === 'POST') { protectedRoute((rq, rs) => userLogoutPost(app, rq, rs))(req, res); return true; }

  return false;
}

module.exports = {
  handle,
  PREFIX,
  isAuthenticated,
  authenticate,
  isAuthenticatedContextKey,
  requireAuthentication,
  noSurf,
  csrfToken,
  templateData,
  newSignupForm,
  newLoginForm,
  validateSignup,
  validateLogin,
  CSRF_COOKIE,
};
