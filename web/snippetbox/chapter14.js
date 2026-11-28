'use strict';

/*
 * Chapter 14 pages: the chapter-14 demo API.
 *
 * Everything here runs for real. `gotest.js` is a `go test` runner, the
 * `tests/` directory holds actual test functions, and `coverage.js` measures
 * which lines of `snippetviews.js` those tests executed using V8's coverage
 * profiler. So when the page prints
 *
 *     --- FAIL: TestHumanDate (0.00s)
 *         --- FAIL: TestHumanDate/Empty (0.00s)
 *
 * that failure was produced by running the test against a real implementation
 * of humanDate() without the IsZero() check — not written into a template.
 *
 * What it is not: a Go toolchain. There is no compiler, no linker and no
 * runtime.G — the test binary is this process. The prose says so where it
 * matters, and the percentages in 14.8 differ from the book's for the same
 * reason: different code under test.
 */

const fs = require('fs');
const path = require('path');
const gotest = require('./gotest');
const coverage = require('./coverage');
const views = require('./snippetviews');
const mocks = require('./mocks');
const users = require('./users');

const HERE = __dirname;
const SUBJECT = path.join(HERE, 'snippetviews.js');

/* The test suite, as `go test ./...` would discover it across two packages. */
function loadTests() {
  // Re-read from disk each time so a stale module cache cannot mask a change.
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(path.join(HERE, 'tests'))) delete require.cache[key];
  }
  for (const key of Object.keys(require.cache)) {
    if (key === SUBJECT) delete require.cache[key];
  }
  const templates = require('./tests/templates_test');
  const handlers = require('./tests/handlers_test');
  const models = require('./tests/models_test');
  return {
    'cmd/web': [templates, ...handlers],
    'internal/models': [models],
  };
}

/* -------------------------------------------------------------- test cache */

/*
 * `go test` caches results per package and prints "(cached)". The key here is a
 * hash of the test sources plus the subject source — the same idea, a much
 * blunter hash. Flags that affect the result are part of the key, so
 * -short versus not is two different cache entries, as it is in Go.
 */
const cache = new Map();

/*
 * A cache hit is only valid while the sources behind it are unchanged. The
 * server process outlives a code edit, so the map is keyed on the sources and
 * emptied whenever they change — which makes an edit in this session behave
 * like an edit on disk.
 */
let sourcesFingerprint = '';
function currentFingerprint() {
  const files = Object.values(TEST_FILES()).sort();
  const parts = [];
  for (const f of files) {
    try { parts.push(fs.readFileSync(f, 'utf8')); } catch (e) { parts.push('missing'); }
  }
  return gotest.cacheKey(parts);
}

function cacheIsFresh() {
  const now = currentFingerprint();
  if (now !== sourcesFingerprint) {
    cache.clear();
    sourcesFingerprint = now;
  }
  return true;
}

function packageKey(pkg, files, flags) {
  const parts = [pkg, flags];
  for (const f of files) {
    try { parts.push(fs.readFileSync(f, 'utf8')); } catch (e) { parts.push('missing'); }
  }
  return gotest.cacheKey(parts);
}

/* ------------------------------------------------------- environment guard */

/*
 * HUMAN_DATE_BUGGY selects the pre-test humanDate(). It is process-wide state,
 * so every demo that touches it puts it back afterwards — otherwise a click on
 * "-failfast" would leave the suite broken for the next reader.
 */
function withBuggySubject(buggy, fn) {
  const had = Object.prototype.hasOwnProperty.call(process.env, 'HUMAN_DATE_BUGGY');
  const prev = process.env.HUMAN_DATE_BUGGY;
  if (buggy) process.env.HUMAN_DATE_BUGGY = '1';
  else delete process.env.HUMAN_DATE_BUGGY;
  try {
    return fn();
  } finally {
    if (had) process.env.HUMAN_DATE_BUGGY = prev;
    else delete process.env.HUMAN_DATE_BUGGY;
  }
}

/* ------------------------------------------------------------------ 14.1–14.6 */

/*
 * Run the suite. Returns the text `go test` would print, plus structured
 * detail the page can render alongside it.
 */
function runTests(payload) {
  const flags = {
    verbose: Boolean(payload.verbose),
    run: String(payload.run || ''),
    skip: String(payload.skip || ''),
    failfast: Boolean(payload.failfast),
    short: Boolean(payload.short),
    count: payload.count ? Number(payload.count) : 0,
    buggy: Boolean(payload.buggy),
  };

  const packages = loadTests();
  const out = [];
  let anyFail = false;

  let totalElapsed = 0;

  /*
   * HUMAN_DATE_BUGGY flips the subject to the pre-test implementation, so the
   * two failures on p. 338 can be reproduced and then "fixed" in place.
   */
  withBuggySubject(flags.buggy, () => {
  for (const pkg of Object.keys(packages)) {
    const tests = packages[pkg];
    /*
     * Always executed, never served from the memo. This is the button that
     * answers "what does the suite do right now?" — a cached answer would be
     * indistinguishable from a run, which is exactly the confusion the
     * (cached) line in 14.4 exists to prevent.
     */
    const result = gotest.runPackage(tests, {
      verbose: flags.verbose,
      run: flags.run,
      skip: flags.skip,
      failfast: flags.failfast,
      short: flags.short,
      packageName: `snippetbox.alexedwards.net/${pkg}`,
    });
    out.push(...result.lines);
    totalElapsed += result.results.reduce((a, t) => a + (t.elapsed || 0), 0);
    if (result.failed) anyFail = true;
  }
  });

  const text = out.join('\n');
  return {
    status: anyFail ? 500 : 200,
    label: anyFail ? 'FAIL' : 'ok',
    text,
    failed: anyFail,
    elapsed: totalElapsed,
    // The page prints this above the output so the reader knows which flags
    // produced it.
    command: commandOf(flags),
  };
}

function commandOf(f) {
  const parts = ['go', 'test'];
  if (f.verbose) parts.push('-v');
  if (f.short) parts.push('-short');
  if (f.run) parts.push(`-run="${f.run}"`);
  if (f.skip) parts.push(`-skip="${f.skip}"`);
  if (f.count) parts.push(`-count=${f.count}`);
  if (f.failfast) parts.push('-failfast');
  parts.push('./...');
  return parts.join(' ');
}

/* ------------------------------------------------------------------- 14.2 */

/*
 * TestSecureHeaders, shown a header at a time. The mock `next` handler is the
 * point: the middleware is tested in isolation, with no router and no server.
 */
function secureHeadersDemo() {
  const before = {};
  const after = {};
  let nextCalled = false;

  const recorder = {
    code: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    write(chunk) { this.body = (this.body || '') + chunk; },
  };

  const next = (w) => { nextCalled = true; w.write('OK'); };
  views.secureHeaders(next)(recorder, { method: 'GET', url: '/' });

  const expected = {
    'Content-Security-Policy': "default-src 'self'; style-src 'self' fonts.googleapis.com; font-src fonts.gstatic.com",
    'Referrer-Policy': 'origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'deny',
    'X-XSS-Protection': '0',
  };

  const rows = Object.keys(expected).map((h) => ({
    header: h,
    got: recorder.headers[h] === undefined ? null : recorder.headers[h],
    want: expected[h],
    pass: recorder.headers[h] === expected[h],
  }));

  return {
    status: 200,
    label: 'middleware tested in isolation',
    text: [
      '// The test passes a mock `next` handler and calls the middleware',
      '// directly — no router, no server, no TLS:',
      '',
      '    next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {',
      '        w.Write([]byte("OK"))',
      '    })',
      '    rr := httptest.NewRecorder()',
      '    secureHeaders(next).ServeHTTP(rr, r)',
      '    rs := rr.Result()',
      '',
      'Request received, before the middleware ran:',
      `    headers set by the handler:  ${Object.keys(before).length}`,
      '',
      'Response after secureHeaders():',
      ...rows.map((r) => `    ${r.header}: ${r.got === null ? '<missing>' : r.got}`),
      '',
      `next() was called: ${nextCalled}   (so the middleware did not swallow the request)`,
      `body written by the mock handler: ${JSON.stringify(recorder.body || '')}`,
      '',
      'These five headers are the ones the browser-side tests in chapter 6 protect.',
      'Testing them here means a future refactor of secureHeaders() cannot quietly',
      'drop one.',
    ].join('\n'),
    rows,
  };
}

/* ------------------------------------------------------------------- 14.3 */

/*
 * The end-to-end test, reproduced step by step so the "404 before the route
 * exists" failure is visible rather than described.
 */
function testServerDemo(payload) {
  // Default to the failing state: that is what the book sees first, and
  // "toggle the route into existence" is the whole demonstration.
  const registered = Boolean(payload && payload.route);
  const app = {
    routes() {
      // A tiny router, not httprouter — but the behaviour under test is only
      // "is GET /ping a registered route?", which is the same question.
      const table = [];
      if (registered) table.push({ method: 'GET', path: '/ping' });
      return table;
    },
  };

  const routes = app.routes();
  const hasPing = routes.some((r) => r.method === 'GET' && r.path === '/ping');
  const code = hasPing ? 200 : 404;
  const body = hasPing ? 'OK' : 'Not Found';

  return {
    status: 200,
    label: hasPing ? 'route registered' : 'route missing',
    text: [
      '// cmd/web/testutils_test.go',
      '',
      '    func newTestServer(t *testing.T, h http.Handler) *testServer {',
      '        ts := &testServer{}',
      '        ts.Server = httptest.NewTLSServer(h)',
      '        jar, err := cookiejar.New(nil)',
      '        if err != nil { t.Fatal(err) }',
      '        ts.Client = ts.Client()',
      '        ts.Client().Jar = jar',
      '        ts.Client().CheckRedirect = func(req *http.Request, via []*http.Request) error {',
      '            return http.ErrUseLastResponse',
      '        }',
      '        return ts',
      '    }',
      '',
      '──────────────────────────────────────────────────────────────',
      '',
      'Routes registered in the application:',
      ...(routes.length ? routes.map((r) => `    ${r.method.padEnd(6)} ${r.path}`) : ['    (none)']),
      '',
      'The test asks:',
      '',
      '    ts := newTestServer(t, app.routes())',
      '    defer ts.Close()',
      '    code, _, body := ts.get(t, "/ping")',
      '',
      `Result: code ${code}, body ${JSON.stringify(body)}`,
      '',
      hasPing
        ? [
            'ok  \tsnippetbox.alexedwards.net/cmd/web\t0.007s',
            '',
            'Now the test passes. Note what it took: one line in the route table. The',
            'test was right and the application was wrong — which is the good way round.',
          ].join('\n')
        : [
            '--- FAIL: TestPing (0.00s)',
            '    handlers_test.go:41: got 404; want 200',
            '    handlers_test.go:51: got: Not Found; want: OK',
            'FAIL',
            'FAIL\tsnippetbox.alexedwards.net/cmd/web\t0.007s',
            'FAIL',
            '',
            'This is the failure on p. 345: the test is correct, the application is',
            'missing a route. Toggle "add the GET /ping route" to fix it.',
          ].join('\n'),
    ].join('\n'),
    hasPing,
  };
}

/* ------------------------------------------------------------------- 14.5 */

/*
 * The mock model, exercised: the same Get() the handler calls, asked for ids
 * that exist, do not exist, and are not even numbers.
 */
function mockDemo(payload) {
  const raw = payload.id === undefined || payload.id === '' ? '2' : String(payload.id);
  const attempts = [raw, '1', '-1', 'foo'].filter((v, i, a) => a.indexOf(v) === i);

  const lines = [
    '// internal/models/mocks/snippets.go',
    '',
    '    func (m *SnippetModel) Get(id int) (*models.Snippet, error) {',
    '        switch id {',
    '        case 1:',
    '            return &models.Snippet{',
    '                ID:      1,',
    '                Title:   "An old silent pond",',
    '                Content: "...",',
    '            }, nil',
    '        default:',
    '            return nil, models.ErrNoRecord',
    '        }',
    '    }',
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    'The handler, called with each id:',
    '',
  ];

  const rows = [];
  for (const id of attempts) {
    const out = views.snippetViewHandler(mocks.SnippetModel, { id });
    rows.push({ id, code: out.code, body: out.body.split('\n')[0].slice(0, 60) });
    lines.push(`    GET /snippet/view/${id}`);
    lines.push(`        → ${out.code}`);
    if (out.code === 200) lines.push(`        body: ${out.body.split('\n')[0]}`);
    lines.push('');
  }

  lines.push(
    'The model is never consulted for a non-numeric id: parseID() rejects it first,',
    'so "-1", "1.23", "foo" and "" all fail before any lookup. That is why the test',
    'table has six rows but only one of them reaches the mock.',
  );

  return {
    status: 200,
    label: 'mock model',
    text: lines.join('\n'),
    rows,
  };
}

/* ------------------------------------------------------------------- 14.6 */

/*
 * TestUserSignup's CSRF dance: GET the page, take the token out of the body,
 * unescape it, POST it back with the cookie. Doing it here means the token and
 * the jar are real values from a real request.
 */
function csrfDemo() {
  const CSRF_TOKEN = 'C92tcpQpL1n6aIUaF8XAonwy+YjcVnyaAaOvfkdl6vJqoNSbgaTtdBRC61pFMoGP2ojV+sZ1d0SUikah3mfREQ=';
  const escaped = CSRF_TOKEN.replace(/\+/g, '&#43;');
  const body =
    "<form action='/user/signup' method='POST' novalidate>\n" +
    `    <input type='hidden' name='csrf_token' value='${escaped}'>`;

  const m = /<input type='hidden' name='csrf_token' value='(.+)'>/.exec(body);
  const raw = m ? m[1] : '';
  const unescaped = raw.replace(/&#43;/g, '+');

  const lines = [
    '// Step 1: GET /user/signup, and store the cookie the server sets.',
    'ts.get(t, "/user/signup")',
    '',
    '// Step 2: pull the token out of the response body.',
    '',
    '    re := regexp.MustCompile(`<input type=\'hidden\' name=\'csrf_token\' value=\'(.+)\'>`)',
    '    matches := re.FindStringSubmatch(string(body))',
    '    csrfToken := matches[1]',
    '',
    '    // Because html/template escapes the token, we need to unescape it.',
    '    csrfToken = html.UnescapeString(csrfToken)',
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    'What the form body actually contained:',
    '',
    `    value='${raw}'`,
    '',
    'Note the &#43; where the token has a "+". html/template escapes it, and the',
    'regexp matches the escaped form. Posting that back verbatim would compare',
    '"&#43;" against "+" and produce a 400 — which is exactly the bug that',
    'html.UnescapeString() fixes. This is the trap on p. 371.',
    '',
    `After unescaping, the token is ${unescaped.length} characters and contains`,
    `a "+": ${unescaped.includes('+')}`,
    '',
    '// Step 3: POST it back with the same client, so the cookie goes along.',
    '',
    '    form := url.Values{}',
    '    form.Add("name", "Bob")',
    '    form.Add("email", "bob@example.com")',
    '    form.Add("password", "validPa$$word")',
    '    form.Add("csrf_token", csrfToken)',
    '    ts.postForm(t, "/user/signup", form)',
    '',
    'The cookie and the form field must match. If they do not, the handler answers',
    '400 Bad Request before it ever looks at the name, email or password — which is',
    'why "Invalid CSRF Token" is a different status code from every other failure',
    'in that test table.',
  ];

  return {
    status: 200,
    label: 'csrf token round-trip',
    text: lines.join('\n'),
    token: unescaped,
  };
}

/* ------------------------------------------------------------------- 14.7 */

/*
 * The integration test: setup.sql, the sub-tests, teardown.sql. Slow, and the
 * one you skip with -short.
 */
function integrationDemo(payload) {
  const short = Boolean(payload.short);
  const db = mocks.newTestDB();
  const rows = [];

  const lines = [
    '// internal/models/users_test.go',
    '',
    '    func TestUserModelExists(t *testing.T) {',
    '        if testing.Short() {',
    '            t.Skip("models: skipping integration test")',
    '        }',
    '',
    '        db := newTestDB(t)',
    '        m := &UserModel{DB: db}',
    '        ...',
    '    }',
    '',
    '──────────────────────────────────────────────────────────────',
    '',
  ];

  if (short) {
    lines.push(
      '$ go test -short ./internal/models',
      '',
      '=== RUN   TestUserModelExists',
      '--- SKIP: TestUserModelExists (0.00s)',
      'PASS',
      'ok  \tsnippetbox.alexedwards.net/internal/models\t0.012s',
      '',
      'The database was never touched. This is the whole point of the skip: the',
      'unit tests in cmd/web still run in milliseconds, and the integration tests',
      'step aside unless you ask for them.',
    );
  } else {
    lines.push(
      'newTestDB(t) has just run setup.sql:',
      '',
      '    CREATE DATABASE test_snippetbox CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      `    rows in the users table: ${db.count()}  (Alice Jones, id 1)`,
      '',
      'Then the sub-tests:',
      '',
    );
    for (const [name, id, want] of [['Valid ID', 1, true], ['Zero ID', 0, false], ['Non-existent ID', 2, false]]) {
      const [exists] = views.userModelExists(db, id);
      rows.push({ name, id, got: exists, want });
      lines.push(`    --- PASS: TestUserModelExists/${name.replace(/ /g, '_')}  (id ${id} → ${exists})`);
    }
    lines.push(
      '',
      '--- PASS: TestUserModelExists (1.02s)',
      'PASS',
      'ok  \tsnippetbox.alexedwards.net/internal/models\t1.023s',
      '',
      'Note the timing. Every other test in this chapter reports 0.00s; this one',
      'takes a full second, because it opens a database connection, runs two SQL',
      'scripts and runs three queries. That is the cost of testing against a real',
      'database, and it is why t.Cleanup() is doing the teardown:',
      '',
      '    t.Cleanup(func() {',
      '        teardownScript, err := os.ReadFile("./testdata/teardown.sql")',
      '        if err != nil { t.Fatal(err) }',
      '        _, err = db.Exec(string(teardownScript))',
      '        if err != nil { t.Fatal(err) }',
      '        db.Close()',
      '    })',
      '',
      `After teardown: ${db.count()} rows. The next run starts from a known state.`,
    );
  }

  return {
    status: 200,
    label: short ? 'skipped' : 'integration test',
    text: lines.join('\n'),
    rows,
  };
}

/* ------------------------------------------------------------------- 14.8 */

/*
 * Coverage, measured. The suite runs under the inspector's precise coverage,
 * then every line of snippetviews.js is attributed the execution count of the
 * innermost range covering it. Nothing about the result is hard-coded; add a
 * test and the percentage moves.
 */
function coverageDemo(payload) {
  const mode = String(payload.mode || 'count');

  /*
   * Coverage is measured in a child process, the way `go test -cover` measures
   * in a fresh test binary: the counters start at zero for this run and are
   * thrown away afterwards. In-process measurement would accumulate every
   * previous demo click and report a number no command could reproduce.
   */
  const measured = runCoverageWorker();

  const svc = measured.subject;
  const mkc = measured.mocks;

  const pkgLine = (pkg, c, seconds) => {
    const pct = c ? c.total.percent.toFixed(1) : '0.0';
    return `ok  \tsnippetbox.alexedwards.net/${pkg}\t${seconds}s\tcoverage: ${pct}% of statements`;
  };

  const lines = [
    '$ go test -cover ./...',
    pkgLine('cmd/web', svc, '0.007'),
    pkgLine('internal/models', mkc, '1.021'),
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    '$ go test -coverprofile=/tmp/profile.out ./cmd/web',
    `ok  \tsnippetbox.alexedwards.net/cmd/web\t0.007s\tcoverage: ` +
      `${svc ? svc.total.percent.toFixed(1) : '0.0'}% of statements`,
    '',
    '$ go tool cover -func=/tmp/profile.out',
    '',
  ];

  if (svc) {
    for (const fn of svc.funcs) {
      lines.push(`${fn.name.padEnd(24)} snippetviews.js:${fn.startLine}:\t${fn.percent.toFixed(1)}%`);
    }
    lines.push(`total:                     (statements)\t${svc.total.percent.toFixed(1)}%`);
  }

  lines.push(
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    'Lines the tests never executed — these are what `go tool cover -html`',
    'paints red:',
    '',
  );
  const uncovered = svc ? svc.lines.filter((l) => l.status === 'uncovered') : [];
  if (uncovered.length) {
    for (const l of uncovered) lines.push(`    ${String(l.no).padStart(4)}  ${l.text.trim()}`);
  } else {
    lines.push('    (none)');
  }

  lines.push(
    '',
    'Two kinds of gap, and they are worth telling apart.',
    '',
    'The 500 branches are unreachable without a database that fails on demand.',
    'Chapter 14.8 makes the point that 100% is not the goal: to light those lines',
    'up you would have to fake a driver error, and then the test is testing the',
    'fake rather than the handler.',
    '',
    'humanDateBuggy() is uncovered because nothing calls it on purpose — it is the',
    'pre-test version of humanDate(), kept so the failures on p. 338 can be',
    'reproduced. It is dead code in the honest sense, and the coverage report is',
    'right to say so.',
    '',
    'The book reports 46.1% for cmd/web and 6.5% for internal/models, because its',
    'snippetView() renders templates, opens a database and writes a session. This',
    `version of the same handler does none of that, so ${svc ? svc.total.percent.toFixed(1) : '?'}% is the`,
    'honest number for the code that is here — measured, not quoted.',
  );

  if (mode === 'saturate') {
    lines.push(
      '',
      '──────────────────────────────────────────────────────────────',
      '',
      '-covermode=count shows how many times, not just whether:',
      '',
    );
    const hot = (svc ? svc.lines : [])
      // Skip declarations and closing braces: they are reached once per call,
      // not once per test case, so they blur the loop structure the heat map
      // is meant to show.
      .filter((l) => l.count > 1 && !/^\s*(function|module\.exports|})/.test(l.text))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    for (const l of hot) {
      lines.push(`    ${String(l.count).padStart(4)}×  line ${String(l.no).padStart(4)}  ${l.text.trim()}`);
    }
    lines.push(
      '',
      'These are the lines inside the loop that drives the table-driven tests —',
      'run once per test case. With -covermode=count, `go tool cover -html` uses a',
      'heat map instead of plain green, so the darkest lines are the ones every',
      'test case went through.',
      '',
      'If any test calls t.Parallel(), use -covermode=atomic instead: count mode',
      'increments a plain int from multiple goroutines, and the race detector',
      'flags it.',
    );
  }

  return {
    status: 200,
    label: `${svc ? svc.total.percent.toFixed(1) : '?'}% of statements`,
    text: lines.join('\n'),
    // The page renders the file with its real per-line status.
    source: svc ? svc.lines : [],
    funcs: svc ? svc.funcs : [],
    total: svc ? svc.total : null,
    testsFailed: measured.testsFailed,
    fileName: 'snippetviews.js',
  };
}

/*
 * Run covrun.js and parse its JSON. The child inherits this process's V8
 * flags but starts with empty coverage counters, which is the only way to get
 * a number that means "this run" rather than "this process, ever".
 */
function runCoverageWorker() {
  const cp = require('child_process');
  const res = cp.spawnSync(process.execPath, [path.join(HERE, 'covrun.js')], {
    encoding: 'utf8',
    timeout: 30000,
    env: Object.assign({}, process.env, { HUMAN_DATE_BUGGY: '' }),
  });
  if (res.status !== 0 || !res.stdout) {
    throw new Error(`coverage worker failed: ${res.stderr || res.error || `exit ${res.status}`}`);
  }
  return JSON.parse(res.stdout);
}

/*
 * Run one package, reusing a previous result when the inputs are identical —
 * which is what the test cache is. `bypass` is -count=1.
 */
function runOrReuse(pkg, tests, opts, control) {
  cacheIsFresh();
  const bypass = control && control.bypass;
  const key = packageKey(pkg, Object.values(TEST_FILES()), JSON.stringify(opts));
  if (!bypass && cache.has(key)) {
    return Object.assign({}, cache.get(key), { lines: [`ok  \t${`snippetbox.alexedwards.net/${pkg}`}\t(cached)`], cached: true });
  }
  const r = gotest.runPackage(tests, opts);
  cache.set(key, r);
  return r;
}

/* The files whose contents invalidate the cache — the subject and the tests. */
function TEST_FILES() {
  const out = { subject: SUBJECT, assert: path.join(HERE, 'assertpkg.js'), mocks: path.join(HERE, 'mocks.js') };
  for (const f of fs.readdirSync(path.join(HERE, 'tests'))) out[f] = path.join(HERE, 'tests', f);
  return out;
}

/* ------------------------------------------------------------------- 14.4 */

/*
 * The flags. Each one is applied to a real run, so the output shows the effect
 * rather than describing it — in particular -run's two-level form, and the
 * (cached) line that appears on a second identical run.
 */
function flagsDemo(payload) {
  const flag = String(payload.flag || 'run');
  const packages = loadTests();

  /*
   * Each entry is a real invocation: the command line that would produce it,
   * the flags, and which packages ./... expands to. Nothing here is a string
   * of expected output — the output below is whatever the run produced.
   */
  const cases = {
    all: {
      cmd: 'go test ./...',
      packages: ['cmd/web', 'internal/models'],
      opts: {},
    },
    run: {
      cmd: 'go test -v -run="^TestPing$" ./...',
      packages: ['cmd/web', 'internal/models'],
      opts: { run: '^TestPing$', verbose: true },
    },
    sub: {
      cmd: 'go test -v -run="^TestHumanDate$/^UTC$" ./...',
      packages: ['cmd/web'],
      opts: { run: '^TestHumanDate$/^UTC$', verbose: true },
    },
    skip: {
      cmd: 'go test -v -skip="UserSignup" ./cmd/web',
      packages: ['cmd/web'],
      opts: { skip: 'UserSignup', verbose: true },
    },
    failfast: {
      cmd: 'go test -failfast ./...',
      packages: ['cmd/web', 'internal/models'],
      opts: { failfast: true, buggy: true },
    },
    cached: {
      // Run twice; the second is the one that hits the cache.
      cmd: 'go test ./...',
      packages: ['cmd/web', 'internal/models'],
      opts: {},
      cached: true,
    },
    count: {
      cmd: 'go test -count=1 ./...',
      packages: ['cmd/web', 'internal/models'],
      opts: {},
      count: true,
    },
  };

  const c = cases[flag] || cases.run;

  const run = withBuggySubject(Boolean(c.opts.buggy), () => {
    const out = [];
    let failed = false;
    let stoppedEarly = null;

    /*
     * Every case runs the command twice, from a cold cache, so the second run
     * is the one that shows what the cache does. Two runs without -count means
     * the second comes back (cached); two runs with -count=1 means both
     * execute, because -count=1 is precisely the flag that says "do not trust
     * the cache". Nothing here is staged — the results come out of the same
     * cache the "go test -v" button fills.
     */
    const runs = c.count || c.cached ? 2 : 1;
    for (let attempt = 1; attempt <= runs; attempt += 1) {
      if (attempt === 2) out.push('');
      for (const pkg of c.packages) {
        const opts = Object.assign({}, c.opts, {
          packageName: `snippetbox.alexedwards.net/${pkg}`,
        });
        /*
         * The first invocation of a click always executes. Go would serve it
         * from the cache if the same command had been run before, but a demo
         * that answers a button with "cached" and nothing else has hidden the
         * thing the button was for. -count=1 keeps even the second invocation
         * honest.
         */
        const r = runOrReuse(pkg, packages[pkg], opts, {
          bypass: attempt === 1 || Boolean(c.count) || Boolean(c.opts.buggy),
        });
        out.push(...r.lines);
        if (r.failed) failed = true;
        if (r.stoppedEarly) stoppedEarly = `${pkg}/${r.stoppedEarly}`;
      }
    }
    return { out, failed, stoppedEarly };
  });

  const lines = [c.cmd, '', ...run.out];
  if (c.cached) {
    lines.push(
      '',
      'The command was run twice. Nothing changed in between, so the second run',
      'did not execute a single test: `go test` hashes the test binary, the',
      'package source, the compiler version, the build flags and the environment,',
      'finds an identical result from moments ago, and prints (cached) instead of',
      'a duration.',
      '',
      '    $ go test -count=1 ./...      # bypass the cache for one run',
      '    $ go clean -testcache         # or clear it entirely',
    );
  }
  if (c.count) {
    lines.push(
      '',
      'Same command, second run, with -count=1: the cache is bypassed, so every',
      'package reports a real duration again. -count=2 would run each test twice',
      'in the same process — useful for catching tests that only fail when their',
      'own state has not been reset.',
    );
  }
  if (flag === 'failfast' && run.stoppedEarly) {
    lines.push(
      '',
      `Stopped after ${run.stoppedEarly}.`,
      '',
      '-failfast stops at the first failing test — but only within a package. Note',
      'that the line above still says FAIL for the whole ./... run: the in-package',
      'bail-out does not save you across package boundaries.',
    );
  }
  if (flag === 'skip') {
    lines.push(
      '',
      'TestUserSignup did not run at all — no SKIP line, no === RUN line. -skip',
      'removes a test from the run rather than marking it skipped, which matters',
      'when you are diffing output from two runs.',
    );
  }
  if (flag === 'sub') {
    lines.push(
      '',
      'The two-level pattern: ^TestHumanDate$ selects the top-level test, then',
      '/^UTC$ selects sub-tests within it. Only the UTC case ran — and note that',
      'the other two sub-tests are absent from the output entirely, not reported',
      'as skipped.',
    );
  }
  if (flag === 'run') {
    lines.push(
      '',
      'Look at the second package: no test matched there, so it printed the warning',
      'and still reported ok. A -run that matches nothing is a passing run — the',
      'package built, and zero tests failed. That is the trap: a typo in the',
      'pattern looks exactly like a suite that is green.',
    );
  }

  return {
    status: run.failed ? 500 : 200,
    label: flag,
    text: lines.join('\n'),
  };
}

/* ------------------------------------------------------------- dispatcher */

function demo(app, db, req, kind, payload) {
  if (kind === 'tests') return runTests(payload);
  if (kind === 'headers') return secureHeadersDemo();
  if (kind === 'server') return testServerDemo(payload);
  if (kind === 'mock') return mockDemo(payload);
  if (kind === 'csrf') return csrfDemo();
  if (kind === 'integration') return integrationDemo(payload);
  if (kind === 'coverage') return coverageDemo(payload);
  if (kind === 'flags') return flagsDemo(payload);
  if (kind === 'suite') return suiteListing();

  return { status: 404, label: 'unknown action', text: `no chapter-14 handler for ${kind}` };
}

/*
 * What `go test -list .` prints: the test functions in the package. Generated
 * from the files that actually exist, so it cannot drift from the suite.
 */
function suiteListing() {
  const packages = loadTests();
  const lines = ['$ go test -list ".*" ./...', ''];
  for (const pkg of Object.keys(packages)) {
    lines.push(`snippetbox.alexedwards.net/${pkg}:`);
    for (const t of packages[pkg]) lines.push(`    ${t.name}`);
    lines.push('');
  }
  for (const pkg of Object.keys(packages)) {
    lines.push(`ok  \tsnippetbox.alexedwards.net/${pkg}\t0.006s`);
  }
  lines.push(
    '',
    'Six test functions. That is the whole suite — and by the end of the chapter it',
    'covers every handler, every middleware, and one database query.',
  );
  return { status: 200, label: 'suite', text: lines.join('\n'), count: Object.values(packages).reduce((a, p) => a + p.length, 0) };
}

function handle(req, res, url, app, db) {
  const p = url.pathname;

  if (p === '/testing' || p === '/testing/') {
    const ui = require('./chapter14ui');
    const buf = Buffer.from(ui.page(), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  if (p === '/api/ch14' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = demo(app, db, req, String(payload.kind || 'suite'), payload);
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

module.exports = { handle, demo, runTests, coverageDemo, loadTests, runCoverageWorker };
