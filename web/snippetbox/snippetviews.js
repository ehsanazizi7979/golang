'use strict';

/*
 * The application code under test in chapter 14. This is the *subject*, kept
 * separate from the tests so that coverage has something to measure: a
 * statement here is "covered" if a test ran it and "not covered" if it never
 * did — which is what the green and red in `go tool cover -html` mean.
 *
 * The functions are the book's, reduced to what can exist without MySQL:
 *
 *   humanDate(t)                     cmd/web/templates.go    (14.1)
 *   ping(w, r)                       cmd/web/handlers.go     (14.2)
 *   secureHeaders(next)              cmd/web/middleware.go   (14.2)
 *   snippetViewHandler(...)          cmd/web/handlers.go     (14.5)
 *   userSignupPost(...)              cmd/web/handlers.go     (14.6)
 *   userModelExists(...)             internal/models         (14.7)
 */

const users = require('./users');

/* -------------------------------------------------- 14.1 humanDate */

/*
 * The book's function, and it is worth quoting because the test in 14.1 is
 * what turned it into this:
 *
 *     func humanDate(t time.Time) string {
 *         if t.IsZero() { return "" }              // added by the test
 *         return t.UTC().Format("02 Jan 2006 at 15:04")
 *     }
 *
 * The two lines marked "added by the test" are there because TestHumanDate
 * failed on the Empty and CET cases first.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Go's layout string "02 Jan 2006 at 15:04", applied to a wall-clock struct
// {year, month, day, hour, minute} — which is all Format() ever looks at.
function format(layout, wall) {
  const pad = (n, w) => String(n).padStart(w || 2, '0');
  return layout
    .replace('2006', pad(wall.year, 4))
    .replace('Jan', wall.month && MONTHS[wall.month - 1] ? MONTHS[wall.month - 1] : 'Jan')
    .replace('02', pad(wall.day))
    .replace('15', pad(wall.hour))
    .replace('04', pad(wall.minute));
}

function humanDate(t) {
  if (t === null || t === undefined) return '';
  // time.Time.IsZero()                                    <- added by the test
  if (t.isZero) return '';
  // t.UTC() then Format("02 Jan 2006 at 15:04")           <- .UTC() added too
  return format('02 Jan 2006 at 15:04', t.utc());
}

/*
 * The version from *before* the tests, kept so the demo can show the two
 * failures the book gets on p. 338 — a zero time formatting as
 * "01 Jan 0001 at 00:00", and a CET time not being converted to UTC.
 */
function humanDateBuggy(t) {
  // No .UTC() — Format() renders the wall clock of the time's own location.
  // For a CET value that is 10:15 local, the output reads 10:15, not 09:15.
  // For the zero time it reads 01 Jan 0001 at 00:00 instead of "".
  return format('02 Jan 2006 at 15:04', t.wall());
}

/* -------------------------------------------------- 14.2 ping */

// func ping(w http.ResponseWriter, r *http.Request) { w.Write([]byte("OK")) }
function ping(w, r) {
  w.write('OK');
}

/* -------------------------------------------------- 14.2 secureHeaders */

/*
 * The five headers from chapter 6, as the middleware under test. It takes a
 * handler and returns a handler, which is why the test can pass it a mock and
 * then call ServeHTTP() on the result.
 */
function secureHeaders(next) {
  return function secureHeadersHandler(w, r) {
    w.setHeader('Content-Security-Policy',
      "default-src 'self'; style-src 'self' fonts.googleapis.com; font-src fonts.gstatic.com");
    w.setHeader('Referrer-Policy', 'origin-when-cross-origin');
    w.setHeader('X-Content-Type-Options', 'nosniff');
    w.setHeader('X-Frame-Options', 'deny');
    w.setHeader('X-XSS-Protection', '0');
    return next(w, r);
  };
}

/* -------------------------------------------------- 14.5 snippetView */

/*
 * The handler the mocked SnippetModel exists for. Its branches are what the
 * table-driven test in 14.5 walks through: a valid id, a missing record, and
 * every shape of bad id.
 */
function snippetViewHandler(model, params) {
  const id = parseID(params.id);
  if (id === null) {
    return { code: 404, body: 'Not Found' };
  }
  const [snippet, err] = model.Get(id);
  if (err) {
    if (err.sentinel === 'ErrNoRecord') {
      return { code: 404, body: 'Not Found' };
    }
    return { code: 500, body: 'Internal Server Error' };
  }
  return { code: 200, body: `<h1>${snippet.Title}</h1><pre>${snippet.Content}</pre>` };
}

/*
 * strconv.Atoi + the id < 1 guard. Returns null for anything that is not a
 * positive integer — which is how "-1", "1.23", "foo" and "" all end up as 404
 * without the model being consulted at all.
 */
function parseID(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw);
  if (!/^[+-]?\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 1) return null;
  return n;
}

/* -------------------------------------------------- 14.6 userSignupPost */

/*
 * The signup handler, with the CSRF check first — because that ordering is
 * what makes the "Invalid CSRF Token" test expect a 400 rather than a 422.
 *
 * `token` is what arrived in the form; `csrfCookie` is what the session holds.
 */
function userSignupPost(userModel, form, csrfCookie) {
  if (form.csrf_token !== csrfCookie) {
    return { code: 400, body: 'Bad Request' };
  }

  const errors = {};
  if (!String(form.name || '').trim()) errors.name = 'This field cannot be blank';
  if (!String(form.email || '').trim()) errors.email = 'This field cannot be blank';
  else if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(form.email)) {
    errors.email = 'This field must be a valid email address';
  }
  if (!String(form.password || '').trim()) errors.password = 'This field cannot be blank';
  else if ([...String(form.password)].length < 8) errors.password = 'This field must be at least 8 characters long';

  if (Object.keys(errors).length) {
    return { code: 422, body: `<form action='/user/signup' method='POST' novalidate>${JSON.stringify(errors)}` };
  }

  const [err] = userModel.Insert(form.name, form.email, form.password);
  if (err) {
    if (users.is(err, users.ErrDuplicateEmail)) {
      return {
        code: 422,
        body: "<form action='/user/signup' method='POST' novalidate>" +
              '{"email":"Email address is already in use"}',
      };
    }
    return { code: 500, body: 'Internal Server Error' };
  }
  return { code: 303, body: '' };
}

/* -------------------------------------------------- 14.7 Exists */

// UserModel.Exists(), as the integration test exercises it against a table
// that has been set up and torn down around each sub-test.
function userModelExists(table, id) {
  if (id === 0) return [false, null];
  const row = table.byID(id);
  if (!row) return [false, null];
  return [true, null];
}

module.exports = {
  humanDate,
  humanDateBuggy,
  ping,
  secureHeaders,
  snippetViewHandler,
  parseID,
  userSignupPost,
  userModelExists,
};
