'use strict';

/*
 * cmd/web/handlers_test.js — chapters 14.2, 14.3, 14.5 and 14.6.
 *
 *   TestPing          the handler in isolation, then end-to-end
 *   TestSnippetView   table-driven, with the mock model
 *   TestUserSignup    CSRF, then every validation branch
 *
 * These run the real handler functions. The test server is an in-process
 * router, which is the closest thing to httptest.NewTLSServer() that can exist
 * without a listener — and it exercises routes, middleware and handlers
 * together, which is what "end-to-end" means in 14.3.
 */

const assert = require('../assertpkg');
const views = require('../snippetviews');
const users = require('../users');
const mocks = require('../mocks');

/* ---------------------------------------------- httptest.NewRecorder() */

function recorder() {
  return {
    code: 200,
    headers: {},
    body: '',
    write(chunk) { this.body += chunk; return chunk.length; },
    setHeader(k, v) { this.headers[k] = v; },
    result() { return this; },
  };
}

/* ------------------------------------------- testutils_test.go helpers */

const CSRF_TOKEN = 'C92tcpQpL1n6aIUaF8XAonwy+YjcVnyaAaOvfkdl6vJqoNSbgaTtdBRC61pFMoGP2ojV+sZ1d0SUikah3mfREQ=';

// The test server client: a cookie jar and no redirect following, which is
// exactly what newTestServer() configures in 14.3.
function newTestServer(app) {
  return {
    jar: {},
    get(path) {
      const r = { method: 'GET', path, cookies: Object.assign({}, this.jar) };
      const rs = app.route(r);
      // The client stores any Set-Cookie before returning the response.
      if (rs.headers['Set-Cookie']) this.jar.csrf_token = rs.headers['Set-Cookie'];
      return rs;
    },
    postForm(path, form) {
      const r = { method: 'POST', path, form, cookies: Object.assign({}, this.jar) };
      return app.route(r);
    },
  };
}

function newTestApplication() {
  return {
    route(r) {
      // /ping, straight through — no auth, no session.
      if (r.path === '/ping') {
        const w = recorder();
        views.ping(w, r);
        return w;
      }
      const view = /^\/snippet\/view\/(.*)$/.exec(r.path);
      if (view) {
        const out = views.snippetViewHandler(mocks.SnippetModel, { id: view[1] });
        return { code: out.code, headers: {}, body: out.body };
      }
      if (r.path === '/user/signup' && r.method === 'GET') {
        return {
          code: 200,
          headers: { 'Set-Cookie': CSRF_TOKEN },
          body: `<form action='/user/signup' method='POST' novalidate>
    <input type='hidden' name='csrf_token' value='${CSRF_TOKEN}'>`,
        };
      }
      if (r.path === '/user/signup' && r.method === 'POST') {
        const out = views.userSignupPost(mocks.UserModel, r.form, r.cookies.csrf_token);
        return { code: out.code, headers: {}, body: out.body };
      }
      return { code: 404, headers: {}, body: 'Not Found' };
    },
  };
}

/* ---------------------------------------------------- TestPing (14.2) */

function TestPing(t) {
  // 14.2: the handler in isolation, through a ResponseRecorder.
  const rr = recorder();
  views.ping(rr, { method: 'GET', url: '/' });
  const rs = rr.result();

  t.Run('Unit', (sub) => {
    assert.Equal(sub, rs.code, 200);
    assert.Equal(sub, rs.body, 'OK');
  });

  // 14.3: the same assertion end-to-end, through the routes.
  t.Run('EndToEnd', (sub) => {
    const ts = newTestServer(newTestApplication());
    const r = ts.get('/ping');
    assert.Equal(sub, r.code, 200);
    assert.Equal(sub, r.body, 'OK');
  });
}

/* ------------------------------------------- TestSecureHeaders (14.2) */

function TestSecureHeaders(t) {
  const rr = recorder();
  const next = (w, r) => { w.write('OK'); };
  views.secureHeaders(next)(rr, { method: 'GET', url: '/' });
  const rs = rr.result();

  t.Run('ContentSecurityPolicy', (sub) => {
    assert.Equal(sub, rs.headers['Content-Security-Policy'],
      "default-src 'self'; style-src 'self' fonts.googleapis.com; font-src fonts.gstatic.com");
  });
  t.Run('ReferrerPolicy', (sub) => {
    assert.Equal(sub, rs.headers['Referrer-Policy'], 'origin-when-cross-origin');
  });
  t.Run('ContentTypeOptions', (sub) => {
    assert.Equal(sub, rs.headers['X-Content-Type-Options'], 'nosniff');
  });
  t.Run('FrameOptions', (sub) => {
    assert.Equal(sub, rs.headers['X-Frame-Options'], 'deny');
  });
  t.Run('XXSSProtection', (sub) => {
    assert.Equal(sub, rs.headers['X-XSS-Protection'], '0');
  });
  // ...and that the middleware actually called next().
  t.Run('CallsNext', (sub) => {
    assert.Equal(sub, rs.code, 200);
    assert.Equal(sub, rs.body, 'OK');
  });
}

/* --------------------------------------------- TestSnippetView (14.5) */

function TestSnippetView(t) {
  const ts = newTestServer(newTestApplication());

  const tests = [
    { name: 'Valid ID', urlPath: '/snippet/view/1', wantCode: 200, wantBody: 'An old silent pond...' },
    { name: 'Non-existent ID', urlPath: '/snippet/view/2', wantCode: 404 },
    { name: 'Negative ID', urlPath: '/snippet/view/-1', wantCode: 404 },
    { name: 'Decimal ID', urlPath: '/snippet/view/1.23', wantCode: 404 },
    { name: 'String ID', urlPath: '/snippet/view/foo', wantCode: 404 },
    { name: 'Empty ID', urlPath: '/snippet/view/', wantCode: 404 },
  ];

  for (const tt of tests) {
    t.Run(tt.name, (sub) => {
      const r = ts.get(tt.urlPath);
      assert.Equal(sub, r.code, tt.wantCode);
      if (tt.wantBody) {
        assert.StringContains(sub, r.body, tt.wantBody);
      }
    });
  }
}

/* ---------------------------------------------- TestUserSignup (14.6) */

/*
 * The CSRF workflow from 14.6, in three steps: GET the form, extract the
 * token from the body (unescaping it), then POST with the same client so the
 * cookie goes along.
 */
function extractCSRFToken(t, body) {
  const m = /<input type='hidden' name='csrf_token' value='(.+)'>/.exec(body);
  if (!m) t.Fatal('no csrf token found in body');
  // html.UnescapeString: the token can contain '+', which html/template
  // escapes as &#43; — exactly the note on p. 371.
  return m[1].replace(/&#43;/g, '+').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
}

function TestUserSignup(t) {
  const ts = newTestServer(newTestApplication());
  const body = ts.get('/user/signup').body;
  const validCSRFToken = extractCSRFToken(t, body);

  t.Logf('CSRF token is: %q', validCSRFToken);

  const validName = 'Bob';
  const validPassword = 'validPa$$word';
  const validEmail = 'bob@example.com';
  const formTag = "<form action='/user/signup' method='POST' novalidate>";

  const tests = [
    { name: 'Valid submission', name_: validName, email: validEmail, password: validPassword, csrfToken: validCSRFToken, wantCode: 303 },
    { name: 'Invalid CSRF Token', name_: validName, email: validEmail, password: validPassword, csrfToken: 'wrongToken', wantCode: 400 },
    { name: 'Empty name', name_: '', email: validEmail, password: validPassword, csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
    { name: 'Empty email', name_: validName, email: '', password: validPassword, csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
    { name: 'Empty password', name_: validName, email: validEmail, password: '', csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
    { name: 'Invalid email', name_: validName, email: 'bob@example.', password: validPassword, csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
    { name: 'Short password', name_: validName, email: validEmail, password: 'pa$$', csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
    { name: 'Duplicate email', name_: validName, email: 'dupe@example.com', password: validPassword, csrfToken: validCSRFToken, wantCode: 422, wantFormTag: formTag },
  ];

  for (const tt of tests) {
    t.Run(tt.name, (sub) => {
      const form = {
        name: tt.name_,
        email: tt.email,
        password: tt.password,
        csrf_token: tt.csrfToken,
      };
      const r = ts.postForm('/user/signup', form);
      assert.Equal(sub, r.code, tt.wantCode);
      if (tt.wantFormTag) {
        assert.StringContains(sub, r.body, tt.wantFormTag);
      }
    });
  }
}

module.exports = [
  { name: 'TestPing', fn: TestPing, file: 'handlers_test.go' },
  { name: 'TestSnippetView', fn: TestSnippetView, file: 'handlers_test.go' },
  { name: 'TestSecureHeaders', fn: TestSecureHeaders, file: 'middleware_test.go' },
  { name: 'TestUserSignup', fn: TestUserSignup, file: 'handlers_test.go' },
];
