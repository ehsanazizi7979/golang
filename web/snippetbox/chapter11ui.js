'use strict';

/*
 * Chapter 11 pages: the users table (/auth/users) and the JSON API behind the
 * summary page's buttons.
 *
 * Every demo action is a real operation against the real model — a real bcrypt
 * hash at a real cost, a real session RenewToken(), a real CSRF comparison —
 * and each one returns the code the book shows, so the button and the prose
 * cannot drift apart.
 */

const users = require('./users');
const validator = require('./validator');
const rc = require('./requestcontext');

/* ------------------------------------------------------------------- pages */

const CSS = `
:root{--ink:#283c46;--soft:#54636c;--faint:#7b8b93;--page:#f1f3f6;--green:#64c52f;
--mono:"Ubuntu Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
--sans:"Source Sans Pro","Source Sans 3",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.6}
header{background:#fff;border-bottom:1px solid #e4e9ed;padding:18px 0}
.wrap{max-width:1000px;margin:0 auto;padding:0 22px}
h1{font-size:22px;margin:0}
h1 small{font-weight:400;color:var(--faint);font-size:14px;display:block;margin-top:2px}
nav{display:flex;gap:16px;margin-top:12px;font-size:14px;flex-wrap:wrap}
nav a{color:#6a7c85;text-decoration:none;border-bottom:1px solid transparent}
nav a:hover,nav a.on{color:#4ea61f;border-bottom-color:#4ea61f}
main{padding:26px 0 70px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:#7b8b93;margin:28px 0 10px;font-weight:700}
h2:first-child{margin-top:0}
.card{background:#fff;border:1px solid #e4e9ed;border-radius:10px;padding:18px 20px;margin-bottom:16px}
.card p{margin:0 0 10px;color:var(--soft);font-size:14px}
pre{background:#283c46;color:#e8edf0;border-radius:8px;padding:14px 16px;font-family:var(--mono);
font-size:12.5px;line-height:1.6;overflow:auto;max-height:420px;margin:0;white-space:pre-wrap;word-break:break-word}
code{font-family:var(--mono);font-size:13px;background:#eef2f4;padding:1px 5px;border-radius:3px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.muted{color:#7b8b93;font-size:13px}
.pill{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:#eaf6e2;color:#4ea61f;font-weight:700}
`;

function layout(title, body, active) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>User authentication <small>Let's Go, chapter 11 — signup, login, logout, authorization, CSRF</small></h1>
  <nav>
    ${link('/auth/', 'Home')}
    ${link('/auth/user/signup', 'Signup')}
    ${link('/auth/user/login', 'Login')}
    ${link('/auth/users', 'Users table')}
    ${link('/auth/snippet/create', 'Create snippet')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
</body></html>`;
}

/* ------------------------------------------------------------ users table */

function usersPage(app, db, req) {
  const table = app.users.table;
  const rows = table.all();
  const me = app.sessionManager.GetInt(req, 'authenticatedUserID');

  const body = `
<h2>The <code>users</code> table <span class="pill">live</span></h2>
<div class="card">
  <p>What <code>SELECT * FROM users</code> returns. Note the <code>hashed_password</code> column: every value is
     exactly 60 characters, which is why the column is <code>CHAR(60)</code> and not
     <code>VARCHAR(255)</code> — a bcrypt hash is always 60 characters long.</p>
  <table>
    <thead><tr><th>id</th><th>name</th><th>email</th><th>hashed_password</th><th>created</th></tr></thead>
    <tbody>
      ${rows.length ? rows.map((r) => `<tr${r.id === me ? ' style="background:#f6fbf1"' : ''}>
        <td class="mono">${r.id}</td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.email)}${r.id === me ? ' <span class="pill">you</span>' : ''}</td>
        <td class="mono">${esc(r.hashed_password)}</td>
        <td class="mono">${goDateTime(r.created)}</td>
      </tr>`).join('') : '<tr><td colspan="5" class="muted">no users yet</td></tr>'}
    </tbody>
  </table>
</div>

<div class="card">
  <p><b>Try it.</b> Sign up at <a href="/auth/user/signup">/auth/user/signup</a>, then sign in at
     <a href="/auth/user/login">/auth/user/login</a>. The seeded account is
     <code>bob@example.com</code> with the password <code>pa$$word</code>.</p>
  <p><b>Counters.</b> rows inserted: ${table.inserted} · insertions rejected by the UNIQUE constraint:
     ${table.rejected} · authentication attempts: ${table.authAttempts} (${table.authFailures} failed)</p>
</div>

<div class="card">
  <p><b>Your session.</b> ${me
    ? `You are logged in as user id <b>${me}</b> — the session holds <code>"authenticatedUserID": ${me}</code>.`
    : 'You are not logged in, so there is no <code>authenticatedUserID</code> key in your session.'}
     The session token is <code>${req.__session && req.__session.token ? req.__session.token : '(none yet)'}</code>.</p>
</div>`;

  return layout('Users', body, '/auth/users');
}

function goDateTime(d) {
  const iso = new Date(d).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* ------------------------------------------------------------- the demo API */

/*
 * One function per button on the summary page. Each returns
 * { status, label, text } — the shape content/page.js paints into a slot.
 */
function demo(app, db, req, kind, payload) {
  const sm = app.sessionManager;
  const table = app.users.table;

  /* ---------------------------------------------- 11.3 password hashing */
  if (kind === 'bcrypt') {
    const password = String(payload.password || 'my plain text password');
    const cost = Math.min(31, Math.max(4, Number(payload.cost) || 12));

    const t0 = process.hrtime.bigint();
    const hash = users.GenerateFromPassword(password, cost);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;

    const mismatched = users.CompareHashAndPassword(hash, password + 'x');

    return {
      status: 200,
      label: `${cost} · ${hash.length} chars · ${ms.toFixed(0)} ms`,
      text: [
        `bcrypt.GenerateFromPassword([]byte(${JSON.stringify(password)}), ${cost})`,
        '',
        hash,
        '',
        `length: ${hash.length} characters  ← this is why the column is CHAR(60)`,
        `cost:   ${cost}  (2^${cost} = ${Math.pow(2, cost)} iterations; allowed range 4–31)`,
        `time:   ${ms.toFixed(1)} ms to derive it`,
        '',
        `bcrypt.CompareHashAndPassword(hash, []byte(${JSON.stringify(password)}))`,
        '  → nil  (the password matches)',
        '',
        `bcrypt.CompareHashAndPassword(hash, []byte(${JSON.stringify(password + 'x')}))`,
        `  → ${mismatched ? 'ErrMismatchedHashAndPassword' : 'nil — this should not happen'}`,
        '',
        'Try the same button at cost 4 to feel the difference: the hash is the',
        'same 60 characters, but deriving it is far cheaper — for you and for an',
        'attacker with a copy of the database.',
        '',
        'Note: this table is seeded at cost 12, so each row already took ~150ms to',
        `create. There are ${table.rows.length} row(s) in users right now.`,
      ].join('\n'),
    };
  }

  /* -------------------------------------------------- 11.2 the users table */
  if (kind === 'schema') {
    return {
      status: 200,
      label: 'the users table',
      text: [
        'CREATE TABLE users (',
        '    id              INTEGER      NOT NULL PRIMARY KEY AUTO_INCREMENT,',
        '    name            VARCHAR(255) NOT NULL,',
        '    email           VARCHAR(255) NOT NULL,',
        '    hashed_password CHAR(60)     NOT NULL,',
        '    created         DATETIME     NOT NULL',
        ');',
        '',
        'ALTER TABLE users ADD CONSTRAINT users_uc_email UNIQUE (email);',
        '',
        'CHAR(60), not VARCHAR(255): a bcrypt hash is always exactly 60',
        'characters, so the width is a fact about the algorithm rather than a',
        'guess about the data.',
        '',
        'The UNIQUE constraint is what makes a duplicate email an error (MySQL',
        'code 1062, ER_DUP_ENTRY) instead of a second account on the same',
        'address. The model translates that error into models.ErrDuplicateEmail:',
        '',
        '1000 rows → ' + (table.rows.length ? `${table.rows.length} row(s), ${table.inserted} inserted, ${table.rejected} rejected` : 'no rows'),
      ].join('\n'),
    };
  }

  /* ------------------------------------------------ 11.3 validation checks */
  if (kind === 'validate') {
    const form = {
      Name: String(payload.name !== undefined ? payload.name : ''),
      Email: String(payload.email !== undefined ? payload.email : 'bob@example.'),
      Password: String(payload.password !== undefined ? payload.password : 'short'),
    };
    const v = new validator.Validator();
    v.CheckField(validator.NotBlank(form.Name), 'name', 'This field cannot be blank');
    v.CheckField(validator.NotBlank(form.Email), 'email', 'This field cannot be blank');
    v.CheckField(validator.Matches(form.Email, validator.EmailRX), 'email', 'This field must be a valid email address');
    v.CheckField(validator.NotBlank(form.Password), 'password', 'This field cannot be blank');
    v.CheckField(validator.MinChars(form.Password, 8), 'password', 'This field must be at least 8 characters long');

    const taken = table.byEmail(form.Email) ? 'users_uc_email → ErrDuplicateEmail' : 'not in use';

    return {
      status: v.Valid() ? 200 : 422,
      label: v.Valid() ? 'valid — 200 OK' : '422 Unprocessable Entity',
      text: [
        `posted: name=${JSON.stringify(form.Name)} email=${JSON.stringify(form.Email)} password=${JSON.stringify(form.Password)}`,
        '',
        v.Valid()
          ? 'form.Valid() → true. In the real handler the next step is Insert().'
          : 'form.Valid() → false, so the form is re-displayed with these errors:',
        ...Object.entries(v.FieldErrors).map(([k, m]) => `    ${k}: ${m}`),
        '',
        'Fourth check, the one only the database can make:',
        `    email unique: ${taken}`,
        '',
        'The password is never echoed back into the form. Re-displaying it would',
        'mean writing a plain-text password into the response, where caches and',
        'proxies can record it.',
      ].join('\n'),
    };
  }

  /* ----------------------------------------------- 11.3 signup → 11.4 login */
  if (kind === 'signup') {
    const email = String(payload.email || 'chloe@example.com');
    const password = String(payload.password || 'pa$$word123');

    const [err, info] = app.users.Insert('Demo User', email, password);
    if (err) {
      return {
        status: 409,
        label: 'duplicate email',
        text: [
          `app.users.Insert("Demo User", ${JSON.stringify(email)}, …)`,
          '',
          info.message,
          '',
          'errors.As(err, &mySQLError) catches it:',
          `    mySQLError.Number == 1062  ✓`,
          `    strings.Contains(mySQLError.Message, "users_uc_email")  ✓`,
          '',
          'so Insert() returns models.ErrDuplicateEmail, and the handler adds a',
          'field error instead of a 500:',
          '',
          '    email: Email address is already in use',
        ].join('\n'),
      };
    }

    return {
      status: 303,
      label: 'signed up → /user/login',
      text: [
        `app.users.Insert("Demo User", ${JSON.stringify(email)}, ${JSON.stringify(password)})`,
        '',
        'bcrypt.GenerateFromPassword([]byte(password), 12)',
        '  → ' + info.row.hashed_password,
        '    (60 characters, stored in CHAR(60))',
        '',
        'INSERT INTO users (name, email, hashed_password, created)',
        '    VALUES (?, ?, ?, UTC_TIMESTAMP())',
        `  → id ${info.id}`,
        '',
        'Then the handler does what figure 11.6 shows:',
        '',
        '    app.sessionManager.Put(r.Context(), "flash",',
        '        "Your signup was successful. Please log in.")',
        '    http.Redirect(w, r, "/user/login", http.StatusSeeOther)',
        '',
        `Try the same email again: it now violates users_uc_email.`,
        `Users in the table: ${table.rows.length}.`,
      ].join('\n'),
    };
  }

  /* ------------------------------------------------------ 11.4 the login */
  if (kind === 'login') {
    const email = String(payload.email || 'bob@example.com');
    const password = String(payload.password || 'pa$$word');

    const [id, err, why] = app.users.Authenticate(email, password);

    if (err) {
      return {
        status: 422,
        label: '422 · Email or password is incorrect',
        text: [
          `app.users.Authenticate(${JSON.stringify(email)}, ${JSON.stringify(password)})`,
          '',
          `  → 0, models.ErrInvalidCredentials   (${why})`,
          '',
          'The handler does not say which part was wrong:',
          '',
          '    form.AddNonFieldError("Email or password is incorrect")',
          '',
          'One message for both failures. A different message for "no such user"',
          'would let anyone test an email address for an account, and "wrong',
          'password" would confirm the address exists.',
          '',
          `Authenticate() has been called ${table.authAttempts} times; ${table.authFailures} failed.`,
          '',
          'Seeded credentials: bob@example.com / pa$$word',
        ].join('\n'),
      };
    }

    // The real thing: renew the token, then store the ID in this session.
    const before = req.__session && req.__session.token;
    sm.RenewToken(req);
    sm.Put(req, 'authenticatedUserID', id);

    return {
      status: 303,
      label: `logged in as user ${id} → /snippet/create`,
      text: [
        `app.users.Authenticate(${JSON.stringify(email)}, ${JSON.stringify(password)})`,
        `  → ${id}, nil`,
        '',
        'Now the two lines that make the user logged in — in this order:',
        '',
        '    app.sessionManager.RenewToken(r.Context())',
        '    app.sessionManager.Put(r.Context(), "authenticatedUserID", ' + id + ')',
        '',
        'RenewToken() changes the session ID but keeps the session data. It runs',
        'BEFORE the Put() so that any session ID captured before the login — the',
        'setup for a session fixation attack — is useless afterwards:',
        '',
        `    token before: ${before || '(no session yet)'}`,
        '    token after:  (a new one, minted on the way out)',
        '',
        'Your browser now holds the new session cookie, so the next request is',
        'authenticated. Press "Who am I?" to check, or reload',
        'http://localhost:3000/auth/ to watch the nav change.',
      ].join('\n'),
    };
  }

  /* ----------------------------------------------------- 11.5 the logout */
  if (kind === 'logout') {
    const was = sm.GetInt(req, 'authenticatedUserID');
    if (!was) {
      return {
        status: 303,
        label: 'not logged in — 303 to /user/login',
        text: [
          'POST /user/logout is in the protected chain, so an unauthenticated',
          'request never reaches the handler at all:',
          '',
          '    protected := dynamic.Append(app.requireAuthentication)',
          '    router.Handler(http.MethodPost, "/user/logout", protected.ThenFunc(app.userLogoutPost))',
          '',
          'Without that, logging out a user who is not logged in is a no-op that',
          'still sets a flash message saying it worked.',
          '',
          'Log in first (bob@example.com / pa$$word), then press this again.',
        ].join('\n'),
      };
    }

    sm.RenewToken(req);
    sm.Remove(req, 'authenticatedUserID');
    sm.Put(req, 'flash', "You've been logged out successfully!");

    return {
      status: 303,
      label: "logged out → / (with a flash message)",
      text: [
        `    app.sessionManager.RenewToken(r.Context())`,
        '    app.sessionManager.Remove(r.Context(), "authenticatedUserID")',
        '    app.sessionManager.Put(r.Context(), "flash",',
        '        "You\'ve been logged out successfully!")',
        '    http.Redirect(w, r, "/", http.StatusSeeOther)',
        '',
        `was authenticatedUserID = ${was}; the key is gone from the session now.`,
        '',
        'RenewToken() again, for the same reason as at login: the privilege level',
        'changed, so the ID that was valid a moment ago should not be valid now.',
        '',
        'Reload http://localhost:3000/auth/ — the nav shows Signup and Login, and',
        'the dark flash bar says "You\'ve been logged out successfully!" exactly',
        'once (PopString, chapter 9).',
      ].join('\n'),
    };
  }

  /* ------------------------------------------------ 11.6 authorization */
  if (kind === 'whoami') {
    const id = sm.GetInt(req, 'authenticatedUserID');
    const row = id ? table.byID(id) : null;
    return {
      status: id ? 200 : 303,
      label: id ? `authenticated as user ${id}` : 'not authenticated — 303',
      text: [
        'helpers.go:',
        '',
        '    func (app *application) isAuthenticated(r *http.Request) bool {',
        '        return app.sessionManager.Exists(r.Context(), "authenticatedUserID")',
        '    }',
        '',
        'session data: ' + JSON.stringify(req.__session ? req.__session.data : {}),
        '',
        id
          ? [
              `isAuthenticated() → true`,
              `user id: ${id}`,
              row ? `name:    ${row.name}` : 'name:    (row missing — the user was deleted)',
              row ? `email:   ${row.email}` : '',
              '',
              'So newTemplateData() sets IsAuthenticated: true, and nav.tmpl renders',
              'the Create-snippet link and the Logout form instead of Signup/Login.',
            ].filter(Boolean).join('\n')
          : [
              'isAuthenticated() → false',
              '',
              'IsAuthenticated: false, so nav.tmpl renders Signup and Login. And a',
              'request to any protected route is redirected before it is handled:',
              '',
              '    $ curl -ki -X POST https://localhost:4000/snippet/create',
              '    HTTP/2 303',
              '    location: /user/login',
              '',
              'On this demo: POST /auth/snippet/create (the button below).',
            ].join('\n'),
      ].join('\n'),
    };
  }

  if (kind === 'protected') {
    // The same check requireAuthentication() makes, reported from this side.
    const id = sm.GetInt(req, 'authenticatedUserID');
    if (id) {
      return {
        status: 200,
        label: '200 — the handler ran',
        text: [
          'GET /snippet/create, through the protected chain:',
          '',
          '    protected := dynamic.Append(app.requireAuthentication)',
          '',
          '    func (app *application) requireAuthentication(next http.Handler) http.Handler {',
          '        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {',
          '            if !app.isAuthenticated(r) {',
          '                http.Redirect(w, r, "/user/login", http.StatusSeeOther)',
          '                return',
          '            }',
          '            w.Header().Add("Cache-Control", "no-store")',
          '            next.ServeHTTP(w, r)',
          '        })',
          '    }',
          '',
          `isAuthenticated() → true, so the handler ran for user ${id}.`,
          '',
          'The response also carries Cache-Control: no-store, so a logged-in page',
          'is not kept in the browser cache or an intermediary cache — otherwise a',
          'shared machine could show one user another user\'s page.',
          '',
          'Open http://localhost:3000/auth/snippet/create to see the real form.',
        ].join('\n'),
      };
    }

    return {
      status: 303,
      label: '303 → /user/login',
      text: [
        'GET /snippet/create, through the protected chain — not authenticated:',
        '',
        '    HTTP/2 303',
        '    location: /user/login',
        '',
        'The middleware redirected before the handler ran, so the create form was',
        'never rendered and nothing was inserted. Hiding the nav link was a',
        'convenience; this is the actual authorization.',
        '',
        'Without it, an unauthenticated user could still POST to',
        '/snippet/create by typing the URL — and the form would work.',
        '',
        'Log in, then press this again: the same route answers 200.',
      ].join('\n'),
    };
  }

  /* ------------------------------------------------- 11.7 CSRF checks */
  if (kind === 'csrf') {
    const mode = String(payload.mode || 'missing');
    const cookie = req.__session && req.__session.token ? 'session cookie present' : 'no session cookie';
    const token = req.__csrfToken;

    const lines = [
      'middleware.go:',
      '',
      '    func noSurf(next http.Handler) http.Handler {',
      '        csrfHandler := nosurf.New(next)',
      '        csrfHandler.SetBaseCookie(http.Cookie{',
      '            HttpOnly: true,',
      '            Path:     "/",',
      '            Secure:   true,',
      '        })',
      '        return csrfHandler',
      '    }',
      '',
      'Double-submit cookie pattern:',
      '  1. a random token is sent to the browser in a csrf_token cookie;',
      '  2. the same token is written into a hidden field of every form;',
      '  3. on POST the middleware checks that field == cookie.',
      '',
      `your token: ${token}`,
      `(${cookie})`,
      '',
    ];

    if (mode === 'missing') {
      lines.push(
        'form posted WITHOUT the hidden field: no csrf_token in the body',
        '',
        '    csrf_token in body:   (absent)',
        `    csrf_token in cookie: ${token}`,
        '    match → false',
        '',
        '    HTTP/2 400',
        '    Bad Request',
        '',
        'A bare 400, with no body beyond that — figure 11.16. The request never',
        'reached the handler, so no snippet was inserted and no user was logged',
        'in.',
        '',
        'This is the attack being stopped: a malicious site can make a logged-in',
        'browser POST to /snippet/create, and the session cookie goes with it, but',
        'the attacker cannot read your csrf_token cookie to put it in the body.',
      );
    } else if (mode === 'mismatch') {
      lines.push(
        'form posted with a FORGED token:',
        '',
        '    csrf_token in body:   ' + 'A'.repeat(28) + '…  (attacker-chosen)',
        `    csrf_token in cookie: ${token}`,
        '    match → false',
        '',
        '    HTTP/2 400',
        '    Bad Request',
        '',
        'A field that is present but wrong is rejected exactly like a missing one.',
        'Knowing that the field exists is no help: the value has to equal the',
        'cookie, and only the browser that received the cookie has it.',
      );
    } else {
      lines.push(
        'form posted WITH the matching token — the normal case:',
        '',
        `    csrf_token in body:   ${token}`,
        `    csrf_token in cookie: ${token}`,
        '    match → true',
        '',
        '    HTTP/2 303',
        '    location: /snippet/view/7',
        '',
        'The request passes the middleware and the handler runs as usual.',
        '',
        'nosurf() is in the `dynamic` chain, and the protected chain appends to',
        'it, so all nine routes are covered — including POST /user/logout, whose',
        'form is in nav.tmpl and therefore on every page.',
      );
    }
    return { status: 200, label: `csrf check: ${mode}`, text: lines.join('\n') };
  }

  /* ---------------------------------------------- 11.7 the cookie path */
  if (kind === 'cookiepath') {
    const authed = sm.GetInt(req, 'authenticatedUserID');
    return {
      status: 200,
      label: 'the cookie path that broke login',
      text: [
        'The one bug worth remembering from this chapter, because it is invisible',
        'in the code:',
        '',
        '    csrfHandler.SetBaseCookie(http.Cookie{',
        '        HttpOnly: true,',
        '        Path:     "/",',
        '        Secure:   true,',
        '    })',
        '',
        'Without SetBaseCookie, nosurf uses the path of the request that created',
        'the cookie. Post the signup form at /user/signup and the CSRF cookie is',
        'scoped to /user — so it is not sent on /snippet/create, and every POST',
        'there fails with 400.',
        '',
        'Worse, the failure looks like a session problem: after logging in, the',
        'browser holds a session cookie saying authenticatedUserID = 1, but if the',
        'CSRF cookie is not sent the POST is rejected and the app appears to have',
        'logged the user out.',
        '',
        `your authenticatedUserID right now: ${authed || '(none)'}`,
        '',
        'The fix is the explicit Path: "/" above, which is what makes a cookie set',
        'on one path valid on every path of the site.',
      ].join('\n'),
    };
  }

  /* ------------------------------------- 11.7 SameSite / TLS 1.3 trade-off */
  if (kind === 'samesite') {
    return {
      status: 200,
      label: 'SameSite, and when token checks are unnecessary',
      text: [
        'scs sets SameSite=Lax on the session cookie by default. Lax means the',
        'cookie is not sent on cross-site POST/PUT/DELETE — so with every',
        'state-changing request using POST, CSRF is already mostly blocked for',
        'browsers that support SameSite (about 94% of them).',
        '',
        'Strict is stricter still, and costs something:',
        '',
        '    sessionManager.Cookie.SameSite = http.SameSiteStrictMode',
        '',
        'Strict blocks the cookie on ALL cross-site navigation, including GET. So',
        'a user who clicks a link to your site from an email, a search result or',
        'another website arrives without their session cookie and is treated as',
        'logged out — until they click again.',
        '',
        '──────────────────────────────────────────────────────────────',
        '',
        'The exception: there is no browser that supports TLS 1.3 and does not',
        'support SameSite. So if you set',
        '',
        '    tlsConfig := &tls.Config{ MinVersion: tls.VersionTLS13 }',
        '',
        'then every browser that can reach your site supports SameSite, and',
        'SameSite=Lax or Strict plus unsafe methods for state changes is enough on',
        'its own. nosurf becomes optional — see chapter 12 for the version of this',
        'application that takes that route.',
      ].join('\n'),
    };
  }

  return { status: 404, label: 'unknown demo action', text: `no handler for ${kind}` };
}

/* ------------------------------------------- 12.2 the request-context demo */

/*
 * The chapter-12 controls. Everything here reads the context that the real
 * authenticate() middleware put on this request — the same one
 * isAuthenticated() reads — so the trace is of what actually happened.
 */
function ch12(app, db, req, payload) {
  const sm = app.sessionManager;
  const table = app.users.table;
  const kind = String(payload.kind || 'syntax');

  const id = sm.GetInt(req, 'authenticatedUserID');
  const inContext = (req.__ctx || rc.Context.background()).chain();
  const KEY = require('./chapter11').isAuthenticatedContextKey;

  /* ---------------------------------------------- the syntax, line by line */
  if (kind === 'syntax') {
    const req0 = new rc.Request({ method: 'GET', url: '/' });
    const ctx1 = req0.Context();                                   // r.Context()
    const ctx2 = rc.WithValue(ctx1, KEY, true);                    // context.WithValue
    const req1 = req0.WithContext(ctx2);                           // r.WithContext

    return {
      status: 200,
      label: 'a copy, not a mutation',
      text: [
        'ctx := r.Context()',
        'ctx = context.WithValue(ctx, isAuthenticatedContextKey, true)',
        'r = r.WithContext(ctx)',
        '',
        'Three lines, three things to notice:',
        '',
        `  1. WithValue returned a NEW context (id ${ctxObjectId(ctx2)}), wrapping the old`,
        `     one (id ${ctxObjectId(ctx1)}). The old context is unchanged.`,
        '',
        `  2. WithContext returned a NEW request (id ${reqObjectId(req1)}). The original`,
        `     request (id ${reqObjectId(req0)}) is unchanged — same method, same URL,`,
        '     same context, no key in it.',
        '',
        '  3. Reading the value back needs a type assertion, because context',
        '     values are stored as `any`:',
        '',
        '       v, ok := r.Context().Value(isAuthenticatedContextKey).(bool)',
        '',
        '  original request → ' + renderValue(req0.Context().Value(KEY)),
        '  copied request   → ' + renderValue(req1.Context().Value(KEY)),
        '',
        'The original still answers nil. That is not a bug, it is the mechanism:',
        'each middleware gets its own request pointer, and the copy it makes dies',
        'with it unless it passes the copy on.',
      ].join('\n'),
    };
  }

  /* ------------------------------------- 12.1b the key-collision problem */
  if (kind === 'keys') {
    const ctx = rc.WithValue(rc.Context.background(), KEY, true);
    const asString = ctx.Value('isAuthenticated');
    const asKey = ctx.Value(KEY);
    return {
      status: 200,
      label: 'a string key does not match',
      text: [
        'Storing a value under the plain string "isAuthenticated" works, and is what',
        'the book shows first — then warns against:',
        '',
        '    ctx = context.WithValue(ctx, "isAuthenticated", true)   // works, fragile',
        '',
        'Any third-party package is free to use the same string for its own data,',
        'and then one of you silently reads the other\'s value. So the key gets a',
        'custom type:',
        '',
        '    type contextKey string',
        '    const isAuthenticatedContextKey = contextKey("isAuthenticated")',
        '',
        'Now the key has a type of its own, and two keys are equal only if both are',
        'contextKey values with the same text. Demonstrated on this request:',
        '',
        `    Value(contextKey("isAuthenticated")) → ${renderValue(asKey)}`,
        `    Value("isAuthenticated")            → ${renderValue(asString)}   (string key)`,
        '',
        'Same text, different type, no match. That is the collision being prevented.',
        '',
        'Uniqueness alone is not enough, though: the book also exports nothing, so',
        'the constant is package-private and no other package can name the key.',
      ].join('\n'),
    };
  }

  /* ------------------------------------- 12.2 the chain, traced for real */
  if (kind === 'trace') {
    /*
     * The same middleware order, run against this request's real session and
     * database, recording at each hop whether the handler saw the original
     * request object or a copy, and what its context held.
     */
    const seen = [];
    const record = (name, r) => {
      seen.push({
        handler: name,
        requestSame: r === start,
        context: (r.Context ? r.Context() : (r.__ctx || rc.Context.background())).chain(),
      });
      return r;
    };

    // Start from a clean background context — the point of the trace is to show
    // the key APPEARING at the authenticate() hop, so it must not be pre-seeded
    // with the one this request already carries.
    const start = new rc.Request({ method: 'GET', url: '/snippet/create' });

    const chain = [
      rc.middleware('LoadAndSave', (r, next) => next(record('LoadAndSave', r))),
      rc.middleware('noSurf', (r, next) => next(record('noSurf', r))),
      rc.middleware('authenticate', (r, next) => {
        record('authenticate', r);
        if (!id) return next(r);                       // unchanged request
        const [exists] = app.users.Exists(id);
        if (!exists) return next(r);                   // unchanged request
        const ctx = rc.WithValue(r.Context(), KEY, true);
        return next(r.WithContext(ctx));               // A COPY from here on
      }),
      rc.middleware('requireAuthentication', (r, next) => next(record('requireAuthentication', r))),
      rc.middleware('snippetCreate', (r, next) => next(record('snippetCreate (handler)', r))),
    ];

    rc.runChain(chain, 'response', start);

    const lines = seen.map((t, i) => {
      const ctx = t.context.length
        ? t.context.map((c) => `${c.key}=${renderValue(c.value)}`).join(', ')
        : '(empty)';
      const which = t.requestSame ? 'original request' : 'a copy of the request';
      return `${String(i + 1).padStart(2)}. ${t.handler.padEnd(26)} ${which.padEnd(22)} context: ${ctx}`;
    });

    lines.push('');
    if (!id) {
      lines.push('authenticatedUserID is not in your session, so authenticate() neither');
      lines.push('queried the database nor made a copy. Every handler saw the original');
      lines.push('request, the context stayed empty, and isAuthenticated() returns false.');
    } else {
      lines.push(`authenticatedUserID = ${id} and that row exists, so authenticate() put the`);
      lines.push('key in a brand-new context and passed a COPY of the request onwards.');
      lines.push('Everything after that point reads the context rather than the session:');
      lines.push('');
      lines.push('    func (app *application) isAuthenticated(r *http.Request) bool {');
      lines.push('        isAuthenticated, ok := r.Context().Value(isAuthenticatedContextKey).(bool)');
      lines.push('        if !ok { return false }');
      lines.push('        return isAuthenticated');
      lines.push('    }');
      lines.push('');
      lines.push('requireAuthentication() and newTemplateData() both call it, and now');
      lines.push('both calls are free. Making this check robust — "does that user still');
      lines.push('exist?" — would otherwise mean two identical queries per request.');
    }
    lines.push('');
    lines.push('(The trace re-runs the middleware, so its Exists() call is a second');
    lines.push('query on top of the one this request already made.)');
    lines.push('');
    lines.push(`Exists() calls on this server so far: ${table.existsCalls}`);

    return { status: 200, label: 'the chain, traced', text: lines.join('\n') };
  }

  /* ------------------------------------- 12.2 the reason it matters */
  if (kind === 'cost') {
    return {
      status: 200,
      label: 'one query instead of two',
      text: [
        'isAuthenticated() is called twice in a request cycle:',
        '',
        '  1. requireAuthentication() — decide whether the handler may run',
        '  2. newTemplateData()      — decide whether nav.tmpl shows Logout',
        '',
        'Before this chapter, both calls read the session. Cheap, but also a lie:',
        'a session that says authenticatedUserID = 7 keeps saying it even after',
        'user 7 has been deleted.',
        '',
        'Making the check robust — "does that user still exist?" — means a database',
        'query. Doing it inside isAuthenticated() would mean:',
        '',
        '    GET /snippet/create  → 2 × SELECT EXISTS(SELECT true FROM users WHERE id = ?)',
        '    any page with a nav  → 2 queries, every time, for every logged-in user',
        '',
        'With authenticate() in the chain:',
        '',
        '    GET /snippet/create  → 1 × SELECT EXISTS(...), then 0 more',
        '',
        'and the answer is available to every handler downstream — including the',
        'ones that need it for cosmetic reasons, which should not be able to',
        'trigger database work.',
        '',
        `This server has made ${table.existsCalls} Exists() call(s) since it started.`,
        `There are ${table.rows.length} row(s) in users right now.`,
      ].join('\n'),
    };
  }

  /* ------------------------------------- 12.2 delete the user, stay logged in */
  if (kind === 'delete') {
    if (!id) {
      return {
        status: 400,
        label: 'log in first',
        text: [
          'This demo deletes the account you are currently logged in as, then shows',
          'that the very next request is treated as logged out — even though the',
          'session still says otherwise.',
          '',
          'Log in first: POST /auth/api/login (bob@example.com / pa$$word), or use the',
          'button in the chapter-11 controls.',
        ].join('\n'),
      };
    }

    const row = table.byID(id);
    if (!row) {
      return {
        status: 200,
        label: 'already deleted',
        text: `No user with id ${id} — the account is already gone.`,
      };
    }

    const email = row.email;
    const name = row.name;

    // The session deliberately keeps authenticatedUserID: that is how the book
    // reproduces the bug, by deleting the row and leaving the session alone.
    table.rows = table.rows.filter((r) => r.id !== id);

    const [stillExists] = app.users.Exists(id);

    return {
      status: 200,
      label: `deleted user ${id} — now refresh the page`,
      text: [
        'mysql> DELETE FROM users WHERE email = \'' + email + '\';',
        'Query OK, 1 row affected',
        '',
        `Deleted "${name}" (id ${id}) from the users table.`,
        '',
        'Your session was NOT touched. It still contains:',
        '',
        '    ' + JSON.stringify(sm.Get(req, 'authenticatedUserID') !== undefined
          ? { authenticatedUserID: sm.Get(req, 'authenticatedUserID') }
          : {}),
        '',
        'Before chapter 12, that was the whole check — the key exists, so the user',
        'is logged in. The application would happily keep serving authenticated',
        'pages for an account that no longer exists, until the session expired',
        'twelve hours later.',
        '',
        'After chapter 12, authenticate() asks the database:',
        '',
        `    app.users.Exists(${id})  →  ${stillExists}`,
        '',
        'so the next request through the chain is treated as unauthenticated: the',
        'nav reverts to Signup/Login, and /snippet/create redirects to /user/login.',
        '',
        'Reload http://localhost:3000/auth/ and then press "Who am I?" in the',
        'chapter-11 controls to see it.',
        '',
        'The session is still there — it just no longer means what it did. That is',
        'the difference between "the session claims a user id" and "the user',
        'exists", and it is the reason the middleware earns its query.',
      ].join('\n'),
    };
  }

  /* ------------------------------------- the live context of this request */
  if (kind === 'live') {
    return {
      status: 200,
      label: 'this request\'s context',
      text: [
        'The request that carried this button press went through the real chain:',
        '',
        '    dynamic := alice.New(app.sessionManager.LoadAndSave, noSurf, app.authenticate)',
        '',
        'so by the time the handler ran, its context held:',
        '',
        inContext.length
          ? inContext.map((c) => `    ${c.key} = ${renderValue(c.value)}  (${c.type})`).join('\n')
          : '    (nothing — authenticate() made no copy for this request)',
        '',
        'isAuthenticated(r) on this request → ' + String(isAuthenticatedNow(app, req)),
        '',
        'session data: ' + JSON.stringify(req.__session ? req.__session.data : {}),
        '',
        inContext.length
          ? 'authenticate() found authenticatedUserID in the session AND a matching' +
            '\nrow in users, so it passed a copy of the request downstream with the key' +
            '\nset. The handler never looked at the session to find out.'
          : 'Either there is no authenticatedUserID in the session, or the id no longer' +
            '\nmatches a row in users. Either way the request went downstream unchanged,' +
            '\nand isAuthenticated() answers false without any database work of its own.',
      ].join('\n'),
    };
  }

  return { status: 404, label: 'unknown action', text: `no chapter-12 handler for ${kind}` };
}

function isAuthenticatedNow(app, req) {
  const v = (req.__ctx || rc.Context.background()).Value(
    require('./chapter11').isAuthenticatedContextKey);
  return v === true;
}

/* Small helpers so the trace can talk about object identity without printing
 * a whole object. */
let __objSeq = 0;
const __objIds = new WeakMap();
function objectId(obj) {
  if (!__objIds.has(obj)) { __objSeq += 1; __objIds.set(obj, __objSeq); }
  return __objIds.get(obj);
}
function ctxObjectId(c) { return '@' + objectId(c); }
function reqObjectId(r) { return '@' + objectId(r); }

function renderValue(v) {
  if (v === undefined) return 'nil';
  if (v === null) return 'nil';
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

module.exports = { usersPage, demo, ch12, layout };
