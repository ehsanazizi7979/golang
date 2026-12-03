'use strict';

/*
 * internal/assert — chapter 14.1, 14.3 and 14.7.
 *
 *   func Equal[T comparable](t *testing.T, actual, expected T)
 *   func StringContains(t *testing.T, actual, expectedSubstring string)
 *   func NilError(t *testing.T, actual error)
 *
 * The first one is generic, which is the payoff of section 13.2: one assertion
 * helper for every comparable type, instead of one per type. The constraint is
 * documented and enforced the same way PermittedValue() enforces it — a
 * non-comparable actual value is a programming error, not a failing test.
 *
 * All three call t.Helper() first, and that is the detail worth reproducing
 * properly: without it, every failure would point at assert.js. With it, Go
 * reports the file and line of the code that called Equal() — which is the
 * line in handlers_test.go that you actually want to look at.
 */

const path = require('path');

/*
 * t.Helper() marks the calling function as a helper, so the reported location
 * is its caller's. Here the stack is walked to the first frame outside this
 * file, which is exactly the semantics: the frame after the helper.
 */
function siteOf(t) {
  const stack = new Error().stack.split('\n').slice(1);
  const frames = stack
    .map((line) => /\(?([^()\s]+):(\d+):\d+\)?$/.exec(line.trim()))
    .filter(Boolean)
    .map((m) => ({ file: m[1], line: Number(m[2]) }))
    // Drop this module: those are the helper frames t.Helper() hides.
    .filter((f) => !f.file.endsWith(`${path.sep}assert.js`) && !f.file.endsWith('assertpkg.js'))
    .filter((f) => !f.file.startsWith('node:'));

  // Prefer the *_test.js frame — that is the one a Go report would show.
  const testFrame = frames.find((f) => f.file.includes('_test.js'));
  const chosen = testFrame || frames[0];
  if (!chosen) return 'unknown:0';
  return `${path.basename(chosen.file)}:${chosen.line}`;
}

/** Report an assertion failure through the test, at the caller's location. */
function report(t, message) {
  t.Helper();
  const site = siteOf(t);
  // Go prints the location after the message, e.g.
  //   templates_test.go:44: got "..." ; want "..."
  t.logs.push({ kind: 'error', msg: `${message}`, file: site });
  t.failed = true;
}

function isComparable(v) {
  return v === null || (typeof v !== 'object' && typeof v !== 'function' && typeof v !== 'symbol');
}

/**
 * assert.Equal(t, actual, expected) — generic over T comparable.
 *
 *     func Equal[T comparable](t *testing.T, actual, expected T) {
 *         t.Helper()
 *         if actual != expected {
 *             t.Errorf("got: %v; want: %v", actual, expected)
 *         }
 *     }
 */
function Equal(t, actual, expected) {
  t.Helper();
  if (!isComparable(actual) || !isComparable(expected)) {
    throw new TypeError('assert: Equal: type is not comparable (T is constrained to comparable)');
  }
  // Go's == on two different concrete types is a compile error; here a type
  // mismatch is reported rather than silently coerced.
  if (typeof actual !== typeof expected) {
    report(t, `got: ${goValue(actual)} (${typeof actual}); want: ${goValue(expected)} (${typeof expected})`);
    return;
  }
  if (actual !== expected) {
    report(t, `got: ${goValue(actual)}; want: ${goValue(expected)}`);
  }
}

function StringContains(t, actual, expectedSubstring) {
  t.Helper();
  if (!String(actual).includes(expectedSubstring)) {
    report(t, `got: ${JSON.stringify(truncate(actual))}; expected to contain: ${JSON.stringify(expectedSubstring)}`);
  }
}

function NilError(t, actual) {
  t.Helper();
  if (actual !== null && actual !== undefined) {
    report(t, `got: ${errorString(actual)}; expected: nil`);
  }
}

function NotNilError(t, actual) {
  t.Helper();
  if (actual === null || actual === undefined) {
    report(t, 'got: nil; expected: an error');
  }
}

/* --------------------------------------------------------------- helpers */

function goValue(v) {
  if (v === null || v === undefined) return '<nil>';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  return String(v);
}

function errorString(e) {
  if (e && e.sentinel) return e.message;
  return e && e.message ? e.message : String(e);
}

// Bodies are long; a Go failure message on a 4KB HTML body would be unreadable,
// so the demo truncates the *reported* value while still searching the whole
// string.
function truncate(s, n) {
  const str = String(s);
  return str.length > (n || 300) ? `${str.slice(0, n || 300)}…` : str;
}

module.exports = { Equal, StringContains, NilError, NotNilError, siteOf, goValue, truncate };
