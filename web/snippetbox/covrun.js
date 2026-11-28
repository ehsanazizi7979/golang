'use strict';

/*
 * The coverage worker. `go test -cover` runs the package's tests in a fresh
 * test binary, so the counts it reports are for that run and nothing else.
 * V8's coverage counters are process-wide and accumulate across every call in
 * the process, so measuring in the web server would have counted the clicks
 * that came before — which is how a demo ends up with a "96.6%" that no
 * command ever printed.
 *
 * So: fork a process, run the suite exactly once under the profiler, print the
 * JSON, exit. This file is never loaded by the server.
 */

const path = require('path');
const coverage = require('./coverage');
const gotest = require('./gotest');
const chapter14 = require('./chapter14');

const HERE = __dirname;
const SUBJECT = path.join(HERE, 'snippetviews.js');

delete process.env.HUMAN_DATE_BUGGY;

const packages = chapter14.loadTests();
const all = [];
for (const pkg of Object.keys(packages)) all.push(...packages[pkg]);

let result;
const measured = coverage.measure([SUBJECT, path.join(HERE, 'mocks.js')], () => {
  result = gotest.runPackage(all, {});
});

const sv = measured.find((m) => m.file.endsWith('snippetviews.js'));
const mk = measured.find((m) => m.file.endsWith('mocks.js'));

const out = {
  testsFailed: result.failed,
  subject: sv ? coverage.fileCoverage(sv.file, sv.script.functions) : null,
  mocks: mk ? coverage.fileCoverage(mk.file, mk.script.functions) : null,
};

process.stdout.write(JSON.stringify(out));
process.exit(0);
