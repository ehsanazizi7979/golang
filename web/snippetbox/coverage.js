'use strict';

/*
 * `go test -cover` for chapter 14.8 — but measured, not asserted.
 *
 * Go instruments the source and counts executed statements. Node can do the
 * same thing through V8's precise coverage, which reports, per function, a set
 * of byte ranges and how many times each was executed. Those ranges nest, and
 * a range with a count of 0 inside one with a count of 5 is exactly a branch
 * that the tests never reached.
 *
 * So: run the test suite with coverage on, paint every byte with its count
 * (innermost range wins), then attribute each line of the subject file to the
 * count at its first non-space character. That gives the same green/amber/red
 * line colouring that `go tool cover -html` produces, and the percentage is
 * covered-lines over instrumented-lines — not a number anyone typed in.
 *
 * What this is *not*: Go's own instrumentation. Go counts statements as the
 * compiler sees them; this counts lines. The percentages differ from the
 * book's (46.1% / 6.5% there) because the code differs — snippetbox here has
 * no template rendering, no database driver, no session store. The shapes and
 * the gaps are the same.
 */

const fs = require('fs');
const path = require('path');
const inspector = require('inspector');

/* ------------------------------------------------------- source analysis */

function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i += 1) {
    if (src.charCodeAt(i) === 10) starts.push(i + 1);
  }
  const lineOf = (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo;                                   // 0-based
  };
  return { starts, lineOf };
}

// A line is "instrumented" if it could carry a statement: not blank, and not
// purely a comment. Go's tool does this properly with a parser; this is the
// line-based equivalent, and it is why the totals here read a little high.
function isStatementLine(text) {
  const t = text.trim();
  if (!t) return false;
  if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t.startsWith('*/')) return false;
  return true;
}

/* ------------------------------------------------------------- painting */

function paint(src, functions) {
  const counts = new Uint32Array(src.length + 1);
  const ranges = [];
  for (const fn of functions) {
    for (const r of fn.ranges) ranges.push(r);
  }
  // Outermost first, so that inner ranges overwrite their parents. V8's
  // ranges are properly nested, so this ordering is unambiguous.
  ranges.sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
  for (const r of ranges) {
    const end = Math.min(r.endOffset, src.length);
    for (let i = r.startOffset; i < end; i += 1) counts[i] = r.count;
  }
  return counts;
}

/* --------------------------------------------------------- the profiler */

/*
 * Run `thunk` under precise coverage and return the coverage for the files
 * whose absolute paths are in `targets`.
 */
function measure(targets, thunk) {
  const session = new inspector.Session();
  session.connect();
  post(session, 'Profiler.enable');
  post(session, 'Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  let result = null;
  try {
    thunk();
  } finally {
    result = post(session, 'Profiler.takePreciseCoverage');
    post(session, 'Profiler.stopPreciseCoverage');
    post(session, 'Profiler.disable');
    session.disconnect();
  }

  const norm = (u) => String(u).replace(/^file:\/\//, '');
  const wanted = targets.map((t) => path.resolve(t));
  const out = [];
  for (const script of (result && result.result) || []) {
    const file = norm(script.url);
    const match = wanted.findIndex((w) => file === w || file.endsWith(path.basename(w)));
    if (match === -1) continue;
    out.push({ file: wanted[match], script });
  }
  return out;
}

// inspector.Session#post is asynchronous in signature but synchronous in
// effect for these calls; this wrapper turns it into a plain return value.
function post(session, method, params) {
  let done = false;
  let payload = null;
  let failure = null;
  session.post(method, params || {}, (err, res) => {
    done = true;
    if (err) failure = err; else payload = res;
  });
  if (!done) {
    // Should not happen for Profiler.*, but fail loudly rather than return
    // a half-built result.
    throw new Error(`coverage: inspector call ${method} did not complete synchronously`);
  }
  if (failure) throw failure;
  return payload;
}

/* ------------------------------------------------------------ reporting */

/**
 * Coverage for one file, as `go tool cover` would describe it.
 *
 * Returns:
 *   total     { statements, covered, percent }
 *   funcs     [{ name, startLine, endLine, statements, covered, percent }]
 *   lines     [{ no, text, count, status }]   status: 'covered' | 'uncovered' | 'none'
 */
function fileCoverage(file, functions) {
  const src = fs.readFileSync(file, 'utf8');
  const { starts, lineOf } = lineIndex(src);
  const counts = paint(src, functions);
  const rawLines = src.split('\n');

  const lines = rawLines.map((text, i) => {
    if (!isStatementLine(text)) {
      return { no: i + 1, text, count: 0, status: 'none' };
    }
    // Count at the first non-space character: the byte that starts the
    // statement, which is what the count array is keyed on.
    const indent = text.length - text.trimStart().length;
    const offset = starts[i] + indent;
    const count = counts[Math.min(offset, src.length)];
    return { no: i + 1, text, count, status: count > 0 ? 'covered' : 'uncovered' };
  });

  /*
   * Go instruments statements inside functions, not package-level declarations:
   * `var x = 1` at the top of a file is not counted, so a file cannot be marked
   * down for its own import block. The equivalent here is to attribute only
   * lines that fall inside a function's span; everything else — the 'use
   * strict', the require() calls, module.exports — is 'none'.
   */
  /*
   * A function that never ran has no coverage at all — V8 omits it from the
   * report rather than reporting a count of 0 — so the spans alone would leave
   * its body looking like uninstrumented code. Parse the declarations as well.
   */
  const declRe = /^\s*(?:async\s+)?function\s+([A-Za-z0-9_$]+)/;
  const declared = [];
  rawLines.forEach((text, i) => {
    if (declRe.test(text)) declared.push(i);
  });
  const spans = functions
    .filter((fn) => fn.functionName)
    .map((fn) => [lineOf(fn.ranges[0].startOffset), lineOf(fn.ranges[0].endOffset)]);
  for (const start of declared) {
    if (spans.some(([a, b]) => start >= a && start <= b)) continue;
    // Walk to the closing brace of the declaration.
    let depth = 0;
    let end = start;
    for (let i = start; i < rawLines.length; i += 1) {
      for (const ch of rawLines[i]) {
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
      }
      if (depth === 0 && i > start) { end = i; break; }
      if (depth === 0 && i === start && rawLines[i].includes('}')) { end = i; break; }
    }
    spans.push([start, end]);
  }
  const inFunction = (i) => spans.some(([a, b]) => i >= a && i <= b);
  for (const l of lines) {
    if (l.status !== 'none' && !inFunction(l.no - 1)) {
      l.status = 'none';
      l.count = 0;
    }
  }

  const statementLines = lines.filter((l) => l.status !== 'none');
  const covered = statementLines.filter((l) => l.status === 'covered').length;

  /*
   * Per-function percentages, which is what `go tool cover -func` prints. The
   * function's own span is the range from its declaration to its closing
   * brace; lines inside it are attributed to it.
   */
  const funcs = [];
  for (const fn of functions) {
    const name = fn.functionName || '(anonymous)';
    if (!name || name === '') continue;                    // module top level
    const start = lineOf(fn.ranges[0].startOffset);
    const end = lineOf(fn.ranges[0].endOffset);
    const own = statementLines.filter((l) => l.no - 1 >= start && l.no - 1 <= end);
    if (!own.length) continue;
    const c = own.filter((l) => l.status === 'covered').length;
    funcs.push({
      name,
      startLine: start + 1,
      endLine: end + 1,
      statements: own.length,
      covered: c,
      percent: (100 * c) / own.length,
    });
  }
  // Sorting by position reproduces the order `go tool cover -func` prints.
  funcs.sort((a, b) => a.startLine - b.startLine);

  return {
    lines,
    funcs,
    total: {
      statements: statementLines.length,
      covered,
      percent: statementLines.length ? (100 * covered) / statementLines.length : 0,
    },
  };
}

/**
 * The text of a cover profile, in the format -coverprofile=/tmp/profile.out
 * writes: mode: count, then one line per basic block.
 *
 *     mode: count
 *     snippetbox.alexedwards.net/cmd/web/handlers.go:24.30,27.2 1 1
 *
 * Here a "block" is a line, which keeps the profile readable in the demo while
 * preserving the shape go tool cover expects to parse.
 */
function profileText(pkgPath, baseName, coverage) {
  const out = ['mode: count'];
  for (const l of coverage.lines) {
    if (l.status === 'none') continue;
    out.push(`${pkgPath}/${baseName}:${l.no}.1,${l.no}.2 1 ${l.count}`);
  }
  return out.join('\n');
}

module.exports = { measure, fileCoverage, profileText, paint, isStatementLine, lineIndex };
