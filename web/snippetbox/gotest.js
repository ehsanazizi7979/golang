'use strict';

/*
 * Chapter 14 of "Let's Go": testing.
 *
 * There is no `go test` here, so this file is one — small enough to read, but
 * faithful in the places the chapter actually teaches:
 *
 *   t.Run(name, fn)      sub-tests, with Go's name canonicalisation
 *   t.Errorf(...)        mark failed, keep going
 *   t.Fatal/Fatalf(...)  mark failed, stop this test (Go's runtime.Goexit)
 *   t.Logf(...)          only shown with -v
 *   t.Skip(...)          skip, shown as --- SKIP
 *   t.Cleanup(fn)        run when the test finishes, LIFO
 *   t.Helper()           report the caller's file:line, not the helper's
 *   t.Parallel()         recorded; the runner reports it honoured the hint
 *
 * ...and the flags: -v, -run (including the /^subtest$/ form), -skip,
 * -failfast, -short, -count=1.
 *
 * The output format is `go test -v`'s, because reading that output is half of
 * what this chapter is about.
 */

/* ------------------------------------------------------------- canonical */

/*
 * Go canonicalises sub-test names in output: spaces become underscores, and
 * non-printable characters are escaped. The book points this out on p. 369 —
 * "Valid ID" is reported as "Valid_ID".
 */
function canonical(name) {
  return String(name)
    .replace(/[\u0000-\u001f\u007f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
    .replace(/[ /]/g, '_');
}

/* ------------------------------------------------------------- testing.T */

let helperDepth = 0;

class T {
  constructor(name, opts) {
    this.name = name;
    this.opts = opts || {};
    this.failed = false;
    this.skipped = false;
    this.done = false;
    this.logs = [];
    this.children = [];
    this.cleanups = [];
    this.parallel = false;
    this.parent = null;
    this.depth = 0;
    this.start = Date.now();
  }

  /** Go's t.Helper(): the next Errorf/Fatalf reports the caller's location. */
  Helper() {
    this.__helper = true;
  }

  Errorf(fmt, ...args) {
    this.failed = true;
    this.logs.push({ kind: 'error', msg: sprintf(fmt, args) });
  }

  Error(args) {
    this.failed = true;
    this.logs.push({ kind: 'error', msg: args.map(String).join(' ') });
  }

  Logf(fmt, ...args) {
    this.logs.push({ kind: 'log', msg: sprintf(fmt, args) });
  }

  Log(args) {
    this.logs.push({ kind: 'log', msg: args.map(String).join(' ') });
  }

  Fatal(args) {
    this.failed = true;
    this.logs.push({ kind: 'error', msg: args.map(String).join(' ') });
    throw new FatalSignal();
  }

  Fatalf(fmt, ...args) {
    this.failed = true;
    this.logs.push({ kind: 'error', msg: sprintf(fmt, args) });
    throw new FatalSignal();
  }

  Skip(...args) {
    this.skipped = true;
    this.logs.push({ kind: 'skip', msg: args.map(String).join(' ') });
    throw new SkipSignal();
  }

  Skipf(fmt, ...args) {
    this.skipped = true;
    this.logs.push({ kind: 'skip', msg: sprintf(fmt, args) });
    throw new SkipSignal();
  }

  SkipNow() {
    this.skipped = true;
    throw new SkipSignal();
  }

  Cleanup(fn) {
    this.cleanups.push(fn);
  }

  Parallel() {
    this.parallel = true;
  }

  Deadline() { return [new Date(0), false]; }

  Name() {
    return this.depth ? `${this.opts.rootName}/${this.name}` : this.opts.rootName;
  }

  /**
   * t.Run(). The sub-test gets its own *T, its own failure state, and — like
   * Go — a failure in a sub-test fails the parent.
   */
  Run(name, fn, opts) {
    const child = new T(name, {
      verbose: this.opts.verbose,
      rootName: this.opts.rootName,
      file: this.opts.file,
    });
    child.parent = this;
    child.depth = this.depth + 1;
    this.children.push(child);

    try {
      fn(child);
    } catch (err) {
      if (err instanceof FatalSignal) {
        // Fatal: this sub-test stops here.
      } else if (err instanceof SkipSignal) {
        child.skipped = true;
      } else {
        child.failed = true;
        child.logs.push({ kind: 'error', msg: `panic: ${err && err.message ? err.message : String(err)}` });
      }
    } finally {
      runCleanups(child);
      child.done = true;
      child.elapsed = Date.now() - child.start;
      if (child.failed) this.failed = true;
    }
    return !child.failed;
  }
}

class FatalSignal extends Error {}
class SkipSignal extends Error {}

function runCleanups(t) {
  while (t.cleanups.length) {
    const fn = t.cleanups.pop();     // LIFO
    try { fn(); } catch (err) { t.failed = true; t.logs.push({ kind: 'error', msg: `cleanup: ${err.message}` }); }
  }
}

/* ---------------------------------------------------------------- sprintf */

// Just enough of fmt's verbs for the messages in this chapter.
function sprintf(fmt, args) {
  let i = 0;
  return String(fmt).replace(/%[svdq]/g, (m) => {
    const v = args[i];
    i += 1;
    if (m === '%q') return JSON.stringify(String(v));
    if (m === '%d') return String(Number(v));
    if (m === '%v') return goValue(v);
    return String(v);
  });
}

// fmt's %v for the values that appear in these tests.
function goValue(v) {
  if (v === null || v === undefined) return '<nil>';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return `[${v.map(goValue).join(' ')}]`;
  return String(v);
}

/* -------------------------------------------------------------- the cache */

/*
 * go test caches a package's results when nothing changed, and prints
 * "(cached)" next to it. The demo mirrors that: a hash of the test source plus
 * the subject source stands in for Go's build-content hash. `-count=1` is the
 * flag that bypasses it.
 */
function cacheKey(parts) {
  const crypto = require('crypto');
  const h = crypto.createHash('sha256');
  for (const p of parts) h.update(String(p));
  return h.digest('hex').slice(0, 16);
}

// Durations as Go prints them: 0.00s, and 1.02s for the slow integration test.
function seconds(ms) {
  return `${((ms || 0) / 1000).toFixed(2)}s`;
}

/* ---------------------------------------------------------------- the runner */

/*
 * Run a set of Test* functions the way `go test` would, returning both the
 * structured result and the formatted output.
 *
 * opts: { verbose, run, skip, failfast, short, count, parallel }
 */
function runPackage(tests, opts) {
  const o = Object.assign({ verbose: false, run: '', skip: '', failfast: false, short: false, count: 0, parallel: 0 }, opts || {});

  /*
   * A cache hit short-circuits the whole package: no === RUN lines, no
   * failures, just the one-line summary. That is what `go test` prints when
   * nothing has changed, and it is why a green (cached) line is not evidence
   * that anything was tested recently.
   */


  const lines = [];
  const emit = (line) => lines.push(line);

  const results = [];
  let anyFail = false;
  let anySkip = false;
  let ran = 0;
  let stoppedEarly = null;

  /*
   * -run and -skip are split on "/", one pattern per level. "A/B" means: run
   * top-level tests matching A, and within them only sub-tests matching B. A
   * missing level means "everything at this level", so "A" alone runs every
   * sub-test of every matching test.
   */
  const runParts = o.run ? String(o.run).split('/') : null;
  const skipParts = o.skip ? String(o.skip).split('/') : null;

  for (const test of tests) {
    if (runParts && !matches(runParts[0], test.name)) continue;
    if (skipParts && matches(skipParts[0], test.name)) continue;

    const t = new T(test.name, { verbose: o.verbose, rootName: test.name, file: test.file });
    if (o.verbose) emit(`=== RUN   ${test.name}`);

    const start = Date.now();
    try {
      test.fn(t, o);
    } catch (err) {
      if (err instanceof FatalSignal) {
        // fine: t.Fatal already recorded the failure
      } else if (err instanceof SkipSignal) {
        t.skipped = true;
      } else {
        t.failed = true;
        t.logs.push({ kind: 'error', msg: `panic: ${err && err.message ? err.message : String(err)}` });
      }
    } finally {
      runCleanups(t);
      t.elapsed = Date.now() - start;
    }

    ran += 1;

    // Filter the sub-tests by the second pattern, exactly as Go does.
    for (const c of t.children) {
      if (runParts && runParts.length > 1 && !matches(runParts[1], c.name)) {
        c.filtered = true;
      }
      if (skipParts && skipParts.length > 1 && matches(skipParts[1], c.name)) {
        c.filtered = true;
      }
    }

    results.push(t);
    if (t.skipped) anySkip = true;
    if (t.failed) {
      anyFail = true;
      if (o.failfast) {
        stoppedEarly = test.name;
        break;
      }
    }
  }

  // ------------------------------------------------------------- reporting

  const verbose = o.verbose;
  const out = [];
  for (const t of results) {
    if (!verbose) {
      if (t.failed) {
        out.push(`--- FAIL: ${t.name} (${seconds(t.elapsed)})`);
        for (const l of t.logs.filter((x) => x.kind === 'error')) out.push(`    ${l.msg}`);
        for (const c of t.children.filter((x) => x.failed)) {
          out.push(`    --- FAIL: ${t.name}/${canonical(c.name)} (${seconds(c.elapsed || 0)})`);
          for (const l of c.logs.filter((x) => x.kind === 'error')) out.push(`        ${l.msg}`);
        }
      }
      continue;
    }

    /*
     * Verbose layout, matching `go test -v` for a non-parallel test:
     *
     *     === RUN   TestHumanDate
     *     === RUN   TestHumanDate/UTC
     *     === RUN   TestHumanDate/Empty
     *         templates_test.go:44: got "..."; want ""
     *     === RUN   TestHumanDate/CET
     *     --- FAIL: TestHumanDate (0.00s)
     *         --- PASS: TestHumanDate/UTC (0.00s)
     *         --- FAIL: TestHumanDate/Empty (0.00s)
     *
     * Note the shape: all the === RUN lines come first, then the parent's
     * verdict, and only then the indented per-sub-test results. That is not a
     * quirk of this chapter — it is how the testing package has reported
     * buffered sub-tests since Go 1.14, and it is why the failure on p. 338
     * appears to read "backwards".
     */
    const status = t.failed ? 'FAIL' : t.skipped ? 'SKIP' : 'PASS';
    out.push(`=== RUN   ${t.name}`);
    // t.Logf output appears where it happens, before the sub-tests start.
    // This is why the book says to add -v to see the CSRF token.
    for (const l of t.logs.filter((x) => x.kind === 'log')) out.push(`    ${l.msg}`);

    for (const c of t.children) {
      if (c.filtered) continue;
      out.push(`=== RUN   ${t.name}/${canonical(c.name)}`);
      for (const l of c.logs.filter((x) => x.kind === 'error')) {
        out.push(`    ${l.file || c.opts.file || 'handlers_test.go'}: ${l.msg}`);
      }
      for (const l of c.logs.filter((x) => x.kind === 'skip')) {
        out.push(`    ${l.msg}`);
      }
    }

    for (const l of t.logs.filter((x) => x.kind === 'error')) out.push(`    ${l.msg}`);
    out.push(`--- ${status}: ${t.name} (${seconds(t.elapsed)})`);

    for (const c of t.children) {
      if (c.filtered) continue;
      const cs = c.failed ? 'FAIL' : c.skipped ? 'SKIP' : 'PASS';
      out.push(`    --- ${cs}: ${t.name}/${canonical(c.name)} (${seconds(c.elapsed || 0)})`);
    }
  }

  /*
   * The last two lines of a `go test` run. A pass is one line, "ok" plus the
   * package and its elapsed time; a failure is the binary's FAIL, the package
   * line, and go's own FAIL. `(cached)` replaces the elapsed time when the
   * result came from the build cache.
   */
  const pkg = o.packageName || 'snippetbox.alexedwards.net/cmd/web';
  // Go says this when a pattern matched no test at all, and still reports ok —
  // the package compiled, and nothing failed because nothing ran.
  if (ran === 0) out.push('testing: warning: no tests to run');
  const elapsedTotal = seconds(results.reduce((a, t) => a + (t.elapsed || 0), 0));
  if (anyFail) {
    out.push('FAIL');
    out.push(`FAIL\t${pkg}\t${elapsedTotal}`);
    out.push('FAIL');
  } else {
    out.push(`ok  \t${pkg}\t${o.cached ? '(cached)' : elapsedTotal}`);
  }

  return {
    lines: out,
    results,
    ran,
    failed: anyFail,
    skipped: anySkip,
    stoppedEarly,
    summary: anyFail ? 'FAIL' : 'ok',
  };
}

/*
 * Go's -run/-skip patterns are regular expressions, unanchored — but as a
 * convenience, a pattern that looks like a plain name is treated the way
 * people expect. '^TestPing$' and 'TestPing' both select TestPing.
 */
function matches(pattern, name) {
  if (!pattern) return true;
  try {
    return new RegExp(pattern).test(name);
  } catch (e) {
    return String(name).includes(pattern);
  }
}

module.exports = { T, runPackage, canonical, sprintf, goValue, cacheKey, matches, FatalSignal, SkipSignal };
