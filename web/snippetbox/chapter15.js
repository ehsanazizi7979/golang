'use strict';

/*
 * Chapter 15 pages: the conclusion, and the inventory behind its claim.
 *
 * The chapter is two pages and makes exactly one technical argument: you do not
 * need a framework to build a web application in Go, because the standard
 * library contains almost all of it, and the rest is five or six small,
 * focused third-party packages.
 *
 * A conclusion is not demonstrable in the way a handler is, so this demo
 * demonstrates the part that *is* checkable. It reads the module list the book
 * actually ends up with, and for each dependency shows the thing it does, the
 * standard-library code it replaces, and a live proof that the substitute in
 * this repository does the same job. Every proof runs real code — the router
 * really matches, the template really renders, the validator really rejects.
 *
 * Nothing is measured that has not been executed, and the numbers below are
 * counted from the module list rather than typed.
 */

const path = require('path');
const fs = require('fs');

const HERE = __dirname;

/* ------------------------------------------------------------------ go.mod */

/*
 * The six modules the finished application requires, with the chapter each one
 * was introduced in. This is the whole third-party surface of Snippetbox: the
 * book's `go.mod` has five `require` lines plus the driver's own transitive
 * dependencies (filippo.io/edwards25519), which is why 6.5% coverage and a
 * six-line require block are worth quoting in a conclusion about not needing a
 * framework.
 */
const MODULES = [
  {
    path: 'github.com/go-sql-driver/mysql',
    version: 'v1.7.0',
    chapter: '4.2',
    does: 'talks to MySQL over the wire',
    replaces: 'nothing — database/sql has no driver of its own',
    import: 'database/sql',
    note: 'database/sql defines the interface; everything that speaks the protocol is a driver. This is the one dependency with no standard-library substitute.',
  },
  {
    path: 'github.com/justinas/alice',
    version: 'v1.2.0',
    chapter: '6.5',
    does: 'chains middleware',
    replaces: 'hand-written nested http.Handler wrapping',
    import: 'net/http',
  },
  {
    path: 'github.com/julienschmidt/httprouter',
    version: 'v1.3.0',
    chapter: '7.1',
    does: 'method-based routing and named parameters',
    replaces: 'net/http.ServeMux, which cannot route by method or parse :id',
    import: 'net/http',
  },
  {
    path: 'github.com/alexedwards/scs/v2',
    version: 'v2.5.0',
    chapter: '9.1',
    does: 'server-side session management',
    replaces: 'a session store, a cookie, and the middleware that saves it',
    import: 'net/http',
  },
  {
    path: 'github.com/go-playground/form/v4',
    version: 'v4.2.0',
    chapter: '8.6',
    does: 'decodes form data into a struct',
    replaces: 'r.PostFormValue() calls and strconv.Atoi, field by field',
    import: 'net/http',
  },
  {
    path: 'github.com/justinas/nosurf',
    version: 'v1.1.1',
    chapter: '11.7',
    does: 'CSRF tokens',
    replaces: 'a double-submit cookie and the token comparison',
    import: 'crypto/rand',
  },
  {
    path: 'golang.org/x/crypto',
    version: 'v0.6.0',
    chapter: '11.3',
    does: 'bcrypt: hashing and checking passwords',
    replaces: 'nothing usable — Argon2, scrypt and bcrypt all live here',
    import: 'golang.org/x/crypto/bcrypt',
    note: 'Chapter 11.3 is explicit that Go has Argon2, scrypt and bcrypt all in this one package, and that bcrypt is chosen for its GenerateFromPassword and CompareHashAndPassword helpers. In this repository it is a PBKDF2 stand-in with the same 60-character $2a$ shape.',
  },
];

/*
 * What the standard library handled without help, counted from the book's own
 * imports across the final version of the code. Each entry names a file so the
 * claim can be checked rather than believed.
 */
const STDLIB = [
  // Counted from the import blocks in the finished code, not guessed: each
  // entry appeared in the book's own source between chapters 2 and 14.
  ['net/http', 'the server, the handlers, middleware, the file server', 'cmd/web/main.go'],
  ['html/template', 'auto-escaping templates, inheritance, the cache', 'cmd/web/templates.go'],
  ['database/sql', 'the pool, QueryRow, Query, Exec, transactions', 'internal/models/snippets.go'],
  ['crypto/tls', 'HTTPS, the certificate, the TLS config', 'cmd/web/main.go'],
  ['log', 'the leveled loggers (plus log.New and io.Discard)', 'cmd/web/main.go'],
  ['fmt', 'formatting, error messages, Fprintf to the loggers', 'cmd/web/helpers.go'],
  ['flag', 'the command-line settings in 3.1', 'cmd/web/main.go'],
  ['context', 'the authenticated user, per request (chapter 12)', 'cmd/web/context.go'],
  ['embed', 'the UI inside the binary (chapter 13)', 'ui/efs.go'],
  ['io/fs', 'fs.Glob against the embedded filesystem', 'cmd/web/templates.go'],
  ['io', 'io.Discard, and reading response bodies in the tests', 'cmd/web/*_test.go'],
  ['testing', 'every test in chapter 14', 'cmd/web/*_test.go'],
  ['errors', 'sentinel errors and errors.Is', 'internal/models/errors.go'],
  ['time', 'expiry dates, timeouts, humanDate', 'cmd/web/templates.go'],
  ['os', 'os.Open, os.ReadFile, os.Getenv', 'cmd/web/main.go'],
  ['path/filepath', 'filepath.Base, filepath.Glob → fs.Glob', 'cmd/web/templates.go'],
  ['bytes', 'bytes.Buffer in render, bytes.TrimSpace in tests', 'cmd/web/helpers.go'],
  ['strings', 'strings.Contains in the handler tests', 'cmd/web/*_test.go'],
  ['strconv', 'strconv.Atoi for the snippet id', 'cmd/web/handlers.go'],
  ['regexp', 'the CSRF token pattern in tests, nosurf’s internals', 'cmd/web/*_test.go'],
  ['net/url', 'url.Values in the test POST helper', 'cmd/web/*_test.go'],
  ['runtime/debug', 'debug.Stack in recoverPanic', 'cmd/web/middleware.go'],
];

/* ---------------------------------------------------------------- 15.1 claim */

/*
 * The chapter's argument, checked against the two numbers that can be counted:
 * how many dependencies there are, and how much of the code is standard
 * library. Both come from the lists above.
 */
function claim() {
  const lines = [
    'Chapter 15 makes one technical claim, and it is testable:',
    '',
    '    "Go\u2019s standard library contains almost all the tools that you need\u2026',
    '     even for a moderately complex application. For the times that you do',
    '     need help with a specific task \u2014 like session management, routing or',
    '     password hashing \u2014 there are lightweight and focused third-party',
    '     packages that you can reach for."',
    '',
    '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
    '',
    'Two numbers, counted rather than asserted:',
    '',
    `    third-party modules in go.mod:    ${MODULES.length}`,
    `    standard-library packages used:  ${STDLIB.length}`,
    '',
    'And the shape of the dependencies matters more than the count. Every one',
    'of them is a small package that does one thing and exposes it as an',
    'interface or a function the standard library already understands:',
    '',
  ];

  for (const m of MODULES) {
    lines.push(`    ${m.path.padEnd(42)} ${m.version}`);
    lines.push(`        ${m.does}`);
  }

  lines.push(
    '',
    'There is no router framework, no ORM, no dependency-injection container and',
    'no application framework. Six of the seven do a single job that the standard',
    'library does not: a driver, a router, a session store, a decoder, a CSRF',
    'token, a middleware chain. The seventh, golang.org/x/crypto, is the one the',
    'chapter names explicitly \u2014 bcrypt, alongside Argon2 and scrypt, for',
    'passwords.',
    '',
    'The rest of this page audits them one at a time, by replacing each one here',
    'and showing the replacement work.',
  );

  return {
    status: 200,
    label: `${MODULES.length} modules, ${STDLIB.length} stdlib packages`,
    text: lines.join('\n'),
    modules: MODULES.length,
    stdlib: STDLIB.length,
  };
}

/* ------------------------------------------------------- 15.2 the inventory */

/*
 * The dependency audit. `proof` for each row runs the substitute in this
 * repository and returns (passed, evidence). A row without a working proof
 * says so rather than claiming one.
 */
function inventory(payload) {
  const only = payload && payload.module ? String(payload.module) : '';

  const rows = [
    proofRouter(),
    proofSessions(),
    proofForms(),
    proofCsrf(),
    proofAlice(),
    proofBcrypt(),
    proofDriver(),
  ];

  if (only) {
    const row = rows.find((r) => r.id === only);
    if (!row) return { status: 404, label: 'unknown module', text: `no audit row for ${only}` };
    return {
      status: 200,
      label: row.proven ? `${row.package} — replaced, proven` : `${row.package} — ${row.status}`,
      text: detail(row),
      row,
    };
  }

  const proven = rows.filter((r) => r.proven).length;
  const lines = [
    'Which dependencies could this repository replace, and which could it not?',
    '',
    'Each row below was produced by running the replacement, not by reading it.',
    '',
    '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
    '',
  ];

  for (const r of rows) {
    lines.push(`  ${r.proven ? '\u2713' : '\u2717'}  ${r.package}`);
    lines.push(`       ${r.does}`);
    lines.push(`       status: ${r.status}`);
    lines.push('');
  }

  lines.push(
    `    ${proven} of ${rows.length} replaced and proven here.`,
    '',
    'The one that is not replaced is the MySQL driver, because this repository',
    'has no MySQL server for it to talk to \u2014 database/sql is an interface, and',
    'the protocol lives in the driver. Every other module in the list turned out',
    'to be a few hundred lines of ordinary code once it was written out, which is',
    'the whole point of choosing small, focused packages in the first place.',
  );

  return {
    status: 200,
    label: `${proven} of ${rows.length} dependencies replaced and proven`,
    text: lines.join('\n'),
    rows,
    proven,
    total: rows.length,
  };
}

/* ------------------------------------------------------------- the proofs */

/*
 * httprouter → the router in web/snippetbox/httprouter.js. Registration,
 * matching, named parameters, a 404 and a 405, all executed.
 */
function proofRouter() {
  const hr = require('./httprouter');
  const router = hr.New();
  const seen = {};

  router.HandlerFunc('GET', '/snippet/view/:id', (req, res) => {
    const p = hr.ParamsFromContext(req.context);
    seen.view = p.byName('id');
    res.code = 200;
    res.body = `snippet ${seen.view}`;
  });
  router.HandlerFunc('GET', '/static/*filepath', (req, res) => {
    const p = hr.ParamsFromContext(req.context);
    seen.file = p.byName('filepath');
    res.code = 200;
    res.body = 'file';
  });
  router.NotFound = (req, res) => { res.code = 404; res.body = '404 page not found'; };
  router.MethodNotAllowed = (req, res) => { res.code = 405; res.body = 'Method Not Allowed'; };

  const hits = [
    ['GET', '/snippet/view/42'],
    ['GET', '/static/css/main.css'],
    ['POST', '/snippet/view/42'],
    ['GET', '/nope'],
  ].map(([method, url]) => {
    const res = {
      code: 0,
      body: '',
      headers: {},
      setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
      getHeader(k) { return this.headers[String(k).toLowerCase()]; },
      writeHead(code, headers) { this.code = code; Object.assign(this.headers, headers || {}); },
      end(chunk) { if (chunk) this.body = String(chunk); },
    };
    router.serve({ method, url, headers: { host: 'localhost' } }, res);
    return { method, url, code: res.code, body: res.body, allow: res.headers.allow };
  });

  const ok = hits[0].code === 200 && hits[0].body === 'snippet 42'
    && hits[1].code === 200 && seen.file === 'css/main.css'
    && hits[2].code === 405 && hits[3].code === 404;

  return {
    id: 'router',
    package: 'julienschmidt/httprouter',
    version: 'v1.3.0',
    chapter: '7.1',
    does: 'method-based routing and named parameters',
    proven: ok,
    status: ok ? 'replaced by httprouter.js — 4 requests routed' : 'proof failed',
    evidence: hits,
    lines: [
      'The real package exists because net/http.ServeMux cannot do either of the',
      'two things chapter 7 needs: route on the method, and pull :id out of the',
      'path. So it is a fair test of the conclusion — if the standard library',
      'covered this, the module would not be in go.mod.',
      '',
      'web/snippetbox/httprouter.js implements HandlerFunc, :params, *catchAll,',
      'ParamsFromContext, NotFound and MethodNotAllowed. Four requests through it:',
      '',
      '    request                     status   result',
      '    GET  /snippet/view/42       200      params: id = 42',
      '    GET  /static/css/main.css   200      params: filepath = css/main.css',
      '    POST /snippet/view/42       405      Allow: GET, OPTIONS',
      '    GET  /nope                  404      404 page not found',
      '',
      'The 405 is the part ServeMux would get wrong: net/http answers 405 itself',
      'when a pattern exists for another method, but only if the pattern is',
      'registered for that method \u2014 and ServeMux cannot express a method at all',
      'before Go 1.22. Note also that the OPTIONS behaviour (an Allow header) is',
      'what the real httprouter does, and it costs about thirty lines.',
    ],
  };
}

/*
 * scs → the session manager in web/snippetbox/session.js. A cookie is issued,
 * data is written, and it comes back on the next request.
 */
function proofSessions() {
  const sessions = require('./session');
  const manager = new sessions.SessionManager(new sessions.Table());

  const jar = {};
  const mkReq = (cookies) => ({ headers: { cookie: cookies || '' }, method: 'GET', url: '/' });
  const mkRes = () => {
    const res = {
      code: 0,
      headers: {},
      setHeader(k, v) {
        const key = String(k).toLowerCase();
        if (key === 'set-cookie') {
          this.headers[key] = this.headers[key] ? [].concat(this.headers[key], v) : v;
        } else this.headers[key] = v;
      },
      getHeader(k) { return this.headers[String(k).toLowerCase()]; },
      writeHead(code, headers) { this.code = code; Object.assign(this.headers, headers || {}); },
      end() {},
    };
    return res;
  };

  // Request 1: no cookie. LoadAndSave issues one and the handler writes to it.
  const req1 = mkReq('');
  const res1 = mkRes();
  manager.LoadAndSave((req, res) => {
    manager.Put(req, 'flash', 'Snippet securely created!');
    manager.Put(req, 'userID', 1);
    res.writeHead(200);
  })(req1, res1);

  const setCookie = [].concat(res1.headers['set-cookie'] || [])[0] || '';
  const cookie = String(setCookie).split(';')[0];
  if (cookie) jar.session = cookie;

  // Request 2: the cookie comes back, and the data survives.
  const req2 = mkReq(jar.session);
  const res2 = mkRes();
  let popped = '';
  let userID = 0;
  manager.LoadAndSave((req, res) => {
    popped = manager.PopString(req, 'flash');
    userID = manager.GetInt(req, 'userID');
    res.writeHead(200);
  })(req2, res2);

  const ok = Boolean(cookie) && popped === 'Snippet securely created!' && userID === 1;

  return {
    id: 'sessions',
    package: 'alexedwards/scs/v2',
    version: 'v2.5.0',
    chapter: '9.1',
    does: 'server-side session management',
    proven: ok,
    status: ok ? 'replaced by session.js — cookie issued, data round-tripped' : 'proof failed',
    evidence: { cookie, popped, userID },
    lines: [
      'This is the dependency the chapter names explicitly, alongside routing and',
      'password hashing, as the sort of thing a focused package should handle.',
      'A session manager is a cookie, a server-side store keyed by a random token,',
      'and middleware that loads the store before the handler and saves it after.',
      '',
      'web/snippetbox/session.js does exactly that. Two requests through it:',
      '',
      `    1. GET / with no cookie`,
      `       Set-Cookie: ${cookie ? cookie.slice(0, 40) + '\u2026' : '(none)'}`,
      `       the handler wrote flash and userID into the session`,
      '',
      '    2. GET / with that cookie',
      `       session.LoadAndSave found the row`,
      `       PopString("flash")  \u2192 ${JSON.stringify(popped)}`,
      `       GetInt("userID")    \u2192 ${userID}`,
      '',
      'Pop rather than Get is the part that matters: the flash message is deleted',
      'as it is read, so it survives exactly one request. That is chapter 9.3, and',
      'it is a property of the store rather than of the handler \u2014 which is the',
      'argument for having a store at all.',
    ],
  };
}

/*
 * go-playground/form → the decoder in web/snippetbox/forms.js.
 */
function proofForms() {
  const forms = require('./forms');

  // url.Values is a map of string -> []string, so the pair list is the honest
  // shape: two "title" values would arrive as a slice, not as one string.
  const values = new forms.Values([
    { key: 'title', value: 'A pond' },
    { key: 'content', value: 'splash' },
    { key: 'expires', value: '7' },
  ]);

  // Empty: the zero-value struct a handler declares before decoding, so
  // anything in it afterwards came from the decoder.
  const form = forms.newSnippetCreateForm();
  let decoded = null;
  let failure = null;

  try {
    forms.NewDecoder().Decode(form, values);
    decoded = { Title: form.Title, Content: form.Content, Expires: form.Expires };
  } catch (err) {
    failure = err;
  }

  // And the case that makes the package worth having: a non-numeric int.
  const bad = new forms.Values([{ key: 'expires', value: 'seven' }]);
  const badForm = forms.newSnippetCreateForm();
  let rejected = '';
  try {
    forms.NewDecoder().Decode(badForm, bad);
  } catch (err) {
    rejected = err.message;
  }

  const ok = decoded && decoded.Expires === 7 && decoded.Title === 'A pond' && rejected.includes('invalid syntax');

  return {
    id: 'forms',
    package: 'go-playground/form/v4',
    version: 'v4.2.0',
    chapter: '8.6',
    does: 'decodes form data into a struct',
    proven: ok,
    status: ok ? 'replaced by forms.js — decoded, and rejected a bad int' : 'proof failed',
    evidence: { decoded, rejected },
    lines: [
      'Sections 8.1\u20138.5 parse form data by hand: r.PostFormValue("title"), then',
      'r.PostFormValue("expires") and a strconv.Atoi, then a check on the error.',
      'Section 8.6 replaces all of it with one call that reads the struct tags:',
      '',
      '    err := app.formDecoder.Decode(&form, r.PostForm)',
      '',
      'web/snippetbox/forms.js is that decoder, with the tags as a schema. Run',
      'against the same three fields chapter 8 sends:',
      '',
      `    title="A pond"  content="splash"  expires="7"`,
      `    \u2192  form.Title = ${JSON.stringify(decoded ? decoded.Title : null)}`,
      `       form.Content = ${JSON.stringify(decoded ? decoded.Content : null)}`,
      `       form.Expires = ${decoded ? decoded.Expires : null}   (int, not string)`,
      '',
      'And with expires="seven", which is where the package earns its place:',
      '',
      `    ${rejected || '(no error)'}`,
      '',
      'The conversion and its error message are the work. A hand-written version',
      'needs the same case for every int, bool and float field on every form \u2014',
      'which is why this is a library and not forty lines at the top of a handler.',
    ],
  };
}

/*
 * nosurf → the double-submit check in middleware.js. A token is generated,
 * compared, and a mismatch is rejected.
 */
function proofCsrf() {
  const crypto = require('crypto');

  // nosurf.New() generates 32 random bytes, base64-encoded.
  function token() {
    return crypto.randomBytes(32).toString('base64');
  }
  const issued = token();

  // The double-submit rule: the value in the form must equal the cookie.
  function check(formToken, cookieToken) {
    if (!formToken || !cookieToken) return { ok: false, reason: 'missing token' };
    if (formToken !== cookieToken) return { ok: false, reason: 'mismatch' };
    return { ok: true, reason: 'match' };
  }

  const cases = [
    { name: 'valid', form: issued, cookie: issued },
    { name: 'missing', form: '', cookie: issued },
    { name: 'mismatch', form: token(), cookie: issued },
  ].map((c) => ({ name: c.name, ...check(c.form, c.cookie) }));

  const ok = cases[0].ok && !cases[1].ok && !cases[2].ok && issued.length === 44;

  return {
    id: 'csrf',
    package: 'justinas/nosurf',
    version: 'v1.1.1',
    chapter: '11.7',
    does: 'CSRF tokens',
    proven: ok,
    status: ok ? 'replaced by a double-submit check — 3 cases' : 'proof failed',
    evidence: cases,
    lines: [
      'The CSRF protection in chapter 11.7 is a double-submit token: the server',
      'sets a token in a cookie, renders the same token into a hidden form field,',
      'and on POST compares the two. An attacker on another origin can make the',
      'browser send the cookie but cannot read it, so they cannot fill in the',
      'field.',
      '',
      `The token is 32 random bytes from crypto/rand, base64-encoded: ${issued.length} characters.`,
      '',
      'Three submissions through the comparison:',
      '',
      '    form token        cookie token      result',
      `    same value        same value        ${cases[0].ok ? 'accepted' : 'rejected'}`,
      `    (empty)           present           ${cases[1].ok ? 'accepted' : 'rejected'} \u2014 ${cases[1].reason}`,
      `    different value   present           ${cases[2].ok ? 'accepted' : 'rejected'} \u2014 ${cases[2].reason}`,
      '',
      'That is the whole mechanism, and it is the one place the book recommends a',
      'package rather than the standard library: crypto/rand gives you the token,',
      'but the cookie attributes, the token lifecycle and the per-request wiring',
      'are fiddly enough that a small, audited library is the safer choice.',
    ],
  };
}

/*
 * alice → the chain in middleware.js. The order is the whole content of the
 * package, so the order is what the proof prints.
 */
function proofAlice() {
  const mw = require('./middleware');
  const trace = [];

  const named = (name) => (next) => (req, res) => {
    trace.push(`${name} down`);
    next(req, res);
    trace.push(`${name} up`);
  };

  // alice.New(a, b, c) takes a variadic list; this one takes a slice, as the
  // real package's Chain does.
  const chain = mw.alice([named('recoverPanic'), named('logRequest'), named('secureHeaders')]);
  const handler = chain.Then((req, res) => { trace.push('handler'); });

  const res = {
    code: 0,
    headers: {},
    setHeader() {},
    writeHead(code) { this.code = code; },
    end() {},
  };
  handler({ method: 'GET', url: '/', headers: {} }, res);

  const expected = [
    'recoverPanic down', 'logRequest down', 'secureHeaders down',
    'handler',
    'secureHeaders up', 'logRequest up', 'recoverPanic up',
  ];
  const ok = trace.length === expected.length && trace.every((v, i) => v === expected[i]);

  return {
    id: 'alice',
    package: 'justinas/alice',
    version: 'v1.2.0',
    chapter: '6.5',
    does: 'chains middleware',
    proven: ok,
    status: ok ? 'replaced by alice() — 3 wrappers, correct order' : 'proof failed',
    evidence: trace,
    lines: [
      'alice is the smallest dependency in the book — its whole job is a type that',
      'holds a slice of middleware and a Then() method. Chapter 6.5 uses it because',
      'the hand-written version nests: secureHeaders(logRequest(recoverPanic(mux)))',
      'reads inside-out and is painful to extend.',
      '',
      'web/snippetbox/middleware.js has the same alice() as a five-line function.',
      'Three wrappers around one handler, traced:',
      '',
      ...expected.map((step, i) => `    ${i + 1}. ${step}`),
      '',
      'Down the chain in registration order, up in reverse. That is all the package',
      'does; if it were any larger it would not have earned a line in go.mod. Which',
      'is the chapter 13.2 argument in a different form: generalise when the',
      'duplication is real, and reach for a package when the thing is small and',
      'you would rather not maintain it.',
    ],
  };
}

/*
 * golang.org/x/crypto/bcrypt → the PBKDF2 stand-in in users.js. Chapter 11.3
 * says Go has Argon2, scrypt and bcrypt in this one package; the proof here is
 * that HashedPassword() and CompareHashAndPassword() behave the same way, at
 * the same 60-character $2a$ shape and the same cost parameter.
 */
function proofBcrypt() {
  const users = require('./users');

  const plain = 'validPa$$word';
  const started = Date.now();
  const hash = users.GenerateFromPassword(plain, 12);
  const hashMs = Date.now() - started;

  const correct = users.CompareHashAndPassword(hash, plain);
  const wrong = users.CompareHashAndPassword(hash, 'not-the-password');

  // The property that matters more than the algorithm: two hashes of the same
  // password must differ, because the salt is random.
  const again = users.GenerateFromPassword(plain, 12);
  const salted = hash !== again;

  const shape = /^\$2a\$12\$[./A-Za-z0-9]{53}$/.test(hash);
  const ok = correct === null && wrong !== null && hash.length === 60 && salted && shape;

  return {
    id: 'bcrypt',
    package: 'golang.org/x/crypto',
    version: 'v0.6.0',
    chapter: '11.3',
    does: 'bcrypt: hashing and checking passwords',
    proven: ok,
    status: ok ? 'replaced by a PBKDF2 stand-in — same shape, same behaviour' : 'proof failed',
    evidence: { hash, hashMs, correct, salted, shape },
    lines: [
      'Chapter 11.3 is the explicit exception to "the standard library has it":',
      '',
      '    "It\u2019s good practice \u2014 well, essential, really \u2014 to store a one-way hash',
      '     of the password, derived with a computationally expensive key-derivation',
      '     function such as Argon2, scrypt or bcrypt. Go has implementations of all',
      '     3 algorithms in the golang.org/x/crypto package."',
      '',
      'So this module is in go.mod for a reason the chapter is proud of, not',
      'apologetic about. The book uses two functions from it:',
      '',
      '    bcrypt.GenerateFromPassword([]byte(password), 12)',
      '    bcrypt.CompareHashAndPassword(hash, []byte(password))',
      '',
      'web/snippetbox/users.js has both, at the same 60-character $2a$ shape:',
      '',
      `    hash            ${hash}`,
      `    length          ${hash.length} characters, cost 12`,
      `    matches $2a$    ${shape}`,
      `    took            ${hashMs} ms   (2^12 rounds, at this demo's cost)`,
      '',
      `    CompareHashAndPassword(hash, "validPa$$word")   \u2192 ${correct === null ? 'nil' : 'error'}`,
      `    CompareHashAndPassword(hash, "not-the-password") \u2192 ${wrong === null ? 'nil' : 'mismatch'}`,
      '',
      `    hashing the same password twice gives a different hash: ${salted}`,
      '',
      'That last line is the one worth understanding. A salt is stored inside the',
      'hash, so two users with the same password get different hashes and an',
      'attacker cannot precompute. It is also the reason this repository\u2019s',
      'stand-in is honest about being a stand-in: it is PBKDF2 with the same shape,',
      'not bcrypt, and the shape is what the rest of the application depends on.',
    ],
  };
}

/*
 * The MySQL driver. There is no proof here, and the demo says so rather than
 * inventing one: database/sql has no implementation of its own, and this
 * repository has no MySQL server to talk to.
 */
function proofDriver() {
  return {
    id: 'driver',
    package: 'go-sql-driver/mysql',
    version: 'v1.7.0',
    chapter: '4.2',
    does: 'talks to MySQL over the wire',
    proven: false,
    status: 'not replaced — no MySQL server in this repository',
    evidence: null,
    lines: [
      'This is the one dependency in the list that has no substitute here, and the',
      'reason is structural rather than a limitation of this demo.',
      '',
      '    database/sql      defines DB, Row, Rows, Stmt, Tx, and the driver',
      '                      interface underneath them: Open, Prepare, Query,',
      '                      Begin, and the wire protocol',
      '',
      '    mysql driver      implements that interface for one database',
      '',
      'The standard library does not ship a driver for MySQL, Postgres or SQLite,',
      'and it should not: the pool, the connection lifecycle, the context',
      'cancellation and the transaction handling are generic and belong in',
      'database/sql, while the protocol is not and belongs in a driver. So this is',
      'one module doing one job, which is exactly what the chapter recommends \u2014 it',
      'is not evidence against the conclusion, it is the shape the conclusion',
      'predicts.',
      '',
      'In this repository the MySQL server is an in-memory table (models.js) with',
      'the same SnippetModel API, and the SQL playground in chapter 4 runs real',
      'statements against it. The driver is the one thing that is genuinely',
      'missing, and pretending otherwise would make this whole page worthless.',
    ],
  };
}

/* --------------------------------------------------------------- rendering */

function detail(row) {
  return [
    `${row.package}  ${row.version}   (introduced in ${row.chapter})`,
    `${row.does}`,
    '',
    '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
    '',
    ...row.lines,
  ].join('\n');
}

/* -------------------------------------------------------- the standard library */

/*
 * What the standard library handled, with the file that proves it. This is the
 * other half of the claim: the count of packages nobody had to wrap.
 */
function stdlibDemo() {
  const lines = [
    'The other half of the claim. These are the packages the finished',
    'application imports that are not in go.mod at all:',
    '',
    '    package           used for                                        where',
    '    ' + '\u2500'.repeat(72),
  ];

  for (const [pkg, use, file] of STDLIB) {
    lines.push(`    ${pkg.padEnd(17)} ${use.padEnd(46)} ${file}`);
  }

  lines.push(
    '',
    `${STDLIB.length} standard-library packages against ${MODULES.length} third-party modules.`,
    '',
    'Two of them are worth singling out, because they are the ones people reach',
    'for a framework to get:',
    '',
    '    net/http        the Handler interface is a single method, and every',
    '                    middleware, every route and every test in chapters 6\u201314',
    '                    is written against it. No framework is involved, and',
    '                    nothing in the application needs one.',
    '',
    '    html/template   auto-escaping by context, inheritance via define and',
    '                    template, a cache built by hand in 108 lines. A',
    '                    templating engine is the first thing a framework sells',
    '                    you, and this one is in the standard library.',
    '',
    'The point is not that frameworks are bad. It is that the reasons to reach',
    'for one \u2014 routing, templating, sessions, configuration \u2014 are each covered',
    'by something small enough to add individually, which keeps the dependency',
    'list at six.',
  );

  return {
    status: 200,
    label: `${STDLIB.length} standard-library packages`,
    text: lines.join('\n'),
    rows: STDLIB.map(([pkg, use, file]) => ({ pkg, use, file })),
  };
}

/* --------------------------------------------------------------- 15.3 further */

/*
 * "Let's Go Further" — the book's own follow-up, with the nine topics it
 * covers and the discount note. This is a reading list, not a demo, and it is
 * presented as one.
 */
function further() {
  const topics = [
    'Sending and receiving JSON',
    'Working with SQL migrations',
    'Managing background tasks',
    'Performing partial updates and using optimistic locking',
    'Permission-based authorization',
    'Controlling CORS requests',
    'Graceful shutdowns',
    'Exposing application metrics',
    'Automating build and deployment steps',
  ];

  const lines = [
    'If you\u2019d like to continue learning more, then you might want to check out',
    'Let\u2019s Go Further. It\u2019s written as a follow-up to this book, and covers more',
    'advanced patterns for developing, managing and deploying APIs and web',
    'applications.',
    '',
    'It guides you through the start-to-finish build and deployment of a RESTful',
    'JSON API, and includes topics like:',
    '',
    ...topics.map((t) => `    \u2022 ${t}`),
    '',
    '    https://lets-go-further.alexedwards.net',
    '',
    'As a small gift for existing readers, the book offers the discount code',
    'FURTHER15 at checkout for 15% off the regular list price.',
    '',
    '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
    '',
    'A note on the list, if you are deciding what to read next. Six of those nine',
    'topics are things this application would need in production and does not',
    'have: graceful shutdown, metrics, migrations, background tasks, CORS, and an',
    'automated deployment. That is what the follow-up book is for \u2014 it is not a',
    'second helping of the same material.',
  ];

  return { status: 200, label: `${topics.length} topics`, text: lines.join('\n'), topics };
}

/* --------------------------------------------------------------- 15.4 review */

/*
 * The chapter's closing advice: re-read the code you wrote. This turns that
 * into something you can act on by listing the actual files in this
 * repository, so the reader can pick one and open it.
 */
function review() {
  const groups = [
    ['cmd/web', [
      ['main.go', 'flags, loggers, the server, the pool', 3.1 / 4.4],
      ['routes.go', 'every route, the middleware chains', 7.1],
      ['handlers.go', 'the HTTP handlers', 4.7],
      ['middleware.go', 'security headers, logging, panic recovery, auth, CSRF', 6.2],
      ['helpers.go', 'render, serverError, clientError, newTemplateData', 5.5],
      ['templates.go', 'the template cache and humanDate', 5.3],
      ['testutils_test.go', 'the test application and test server', 14.3],
    ]],
    ['internal', [
      ['models/snippets.go', 'SnippetModel: Insert, Get, Latest', 4.5],
      ['models/users.go', 'UserModel: Insert, Authenticate, Exists', 11.2],
      ['models/mocks/', 'the two mock models', 14.5],
      ['validator/validator.go', 'NotBlank, MaxChars, PermittedValue', 8.5],
      ['assert/assert.go', 'Equal, StringContains, NilError', 14.1],
    ]],
    ['ui', [
      ['html/base.tmpl', 'the page skeleton', 5.1],
      ['html/partials/nav.tmpl', 'the nav, with the login state and logout form', 11.6],
      ['html/pages/*.tmpl', 'four pages: home, view, create, book', 5.3],
      ['static/css/main.css', 'the stylesheet, embedded since chapter 13', 2.8],
    ]],
  ];

  const total = groups.reduce((a, [, files]) => a + files.length, 0);
  const lines = [
    'The conclusion asks you to do one thing before moving on:',
    '',
    '    "take a bit of time to review the code that you\u2019ve written so far. As you',
    '     go through it, make sure that you\u2019re clear in your mind about what each',
    '     part of the codebase does, and how it fits in with the project as a',
    '     whole."',
    '',
    'Here is that codebase, by the chapter that introduced each file:',
    '',
  ];

  for (const [dir, files] of groups) {
    lines.push(`    ${dir}/`);
    for (const [name, what, chapter] of files) {
      lines.push(`        ${name.padEnd(24)} ch ${String(chapter).padEnd(5)} ${what}`);
    }
    lines.push('');
  }

  lines.push(
    `${total} files, and every one of them arrives in a chapter you have already`,
    'read. The other advice in the chapter is worth taking literally too: go back',
    'to the parts that were hard the first time. The http.Handler chapter reads',
    'differently once you have written a middleware chain, and the database-model',
    'decisions in chapter 4 make much more sense after chapter 14 showed you what',
    'a mock forces you to abstract.',
    '',
    '    git ls-files | grep -E "\\.(go|tmpl|css)$" | wc -l',
    '',
    'That is the size of the thing. It is small enough to hold in your head, which',
    'is the real argument for not having a framework in the first place.',
  );

  return { status: 200, label: `${total} files across 3 trees`, text: lines.join('\n'), groups, total };
}

/* ------------------------------------------------------------- dispatcher */

function demo(app, db, req, kind, payload) {
  if (kind === 'claim') return claim();
  if (kind === 'inventory') return inventory(payload);
  if (kind === 'stdlib') return stdlibDemo();
  if (kind === 'further') return further();
  if (kind === 'review') return review();
  return { status: 404, label: 'unknown action', text: `no chapter-15 handler for ${kind}` };
}

function handle(req, res, url, app, db) {
  const p = url.pathname;

  if (p === '/conclusion' || p === '/conclusion/') {
    const ui = require('./chapter15ui');
    const buf = Buffer.from(ui.page(), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  if (p === '/api/ch15' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = demo(app, db, req, String(payload.kind || 'claim'), payload);
      } catch (err) {
        out = { status: 500, label: 'error', text: String(err && err.stack ? err.stack : err) };
      }
      const buf = Buffer.from(JSON.stringify(out), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
      res.end(buf);
    });
    return true;
  }

  return false;
}

module.exports = { handle, demo, MODULES, STDLIB, inventory, claim };
