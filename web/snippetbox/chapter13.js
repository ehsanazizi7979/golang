'use strict';

/*
 * Chapter 13 pages: the chapter-13 demo API.
 *
 * 13.1 is demonstrated by actually doing it. The demo builds a real embed.FS
 * from ui/ at startup and then:
 *
 *   - serves /embedded/static/css/main.css from the embedded copy, with a
 *     marker header, so you can see the bytes come from memory;
 *   - renders a page from the embedded templates, proving the template cache
 *     can be built from the filesystem rather than from disk;
 *   - lists exactly what the "binary" contains, and what the directive rules
 *     would have excluded;
 *   - runs the same template-cache build against the embedded FS, so the
 *     fs.Glob + ParseFS path is exercised rather than described.
 */

const path = require('path');
const { EmbedFS, validatePattern } = require('./embedfs');
const chapter5 = require('./chapter5');

/* The ui/ directory that a //go:embed directive in ui/efs.go would root itself at. */
const UI_ROOT = path.join(__dirname, 'ui');

/* The FS is built once, at "compile time". */
let EMBEDDED = null;
function embedded() {
  if (!EMBEDDED) {
    EMBEDDED = EmbedFS.build(UI_ROOT, ['html', 'static']);
  }
  return EMBEDDED;
}

/* ------------------------------------------------------------- 13.1 embed */

function whatIsEmbedded() {
  const efs = embedded();
  const files = efs.list();
  const total = files.reduce((n, f) => n + f.size, 0);

  const lines = [
    'File: ui/efs.go',
    '',
    '    package ui',
    '',
    '    import (',
    '        "embed"',
    '    )',
    '',
    '    //go:embed "html" "static"',
    '    var Files embed.FS',
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    `Root of the embedded filesystem: ui/   (the directive's own directory)`,
    `Patterns:                       "html", "static"`,
    `Files embedded:                 ${files.length}`,
    `Total size:                     ${total.toLocaleString('en-US')} bytes`,
    '',
    'The tree, as fs.WalkDir(ui.Files, ".", ...) would see it:',
    '',
  ];

  // A tree listing, built from the real paths.
  const seen = new Set();
  for (const f of files) {
    const parts = f.name.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      const rel = parts.slice(0, i).join('/');
      if (seen.has(rel)) continue;
      seen.add(rel);
      const depth = i - 1;
      const isFile = i === parts.length;
      const pad = '    ' + '    '.repeat(depth);
      if (isFile) {
        lines.push(`${pad}${parts[i - 1]}  (${f.size.toLocaleString('en-US')} bytes)`);
      } else {
        lines.push(`${pad}${parts[i - 1]}/`);
      }
    }
  }

  lines.push('');
  lines.push('None of this exists on disk at request time. The bytes above were read');
  lines.push('once, when the demo server started — the equivalent of the moment the Go');
  lines.push('compiler ran — and are held in memory from then on.');
  if (efs.skipped.length) {
    lines.push('');
    lines.push('Excluded by the rules (names beginning with . or _):');
    for (const s of efs.skipped) lines.push(`    ${s}`);
  } else {
    lines.push('');
    lines.push('Nothing was excluded: no file in ui/ begins with "." or "_". Those are');
    lines.push('skipped by default, which is why the book mentions the all: prefix —');
    lines.push('//go:embed "all:static" would include them.');
  }

  return { status: 200, label: `${files.length} files, ${total} bytes, in memory`, text: lines.join('\n') };
}

/* --------------------------------------------------------- the path rules */

function rules() {
  // Every rule the book states, checked against the real validator.
  const cases = [
    { pattern: 'html', ok: true, why: 'a directory: embedded recursively' },
    { pattern: 'html/pages', ok: true, why: 'a subdirectory also works' },
    { pattern: '/html', ok: false, why: 'may not begin with /' },
    { pattern: 'html/', ok: false, why: 'may not end with /' },
    { pattern: '../ui/html', ok: false, why: 'may not contain .. elements' },
    { pattern: './html', ok: false, why: 'may not contain . elements' },
    { pattern: 'html\\pages', ok: false, why: 'always forward slashes, even on Windows' },
    { pattern: 'html/pages/*.tmpl', ok: true, why: 'a glob is allowed' },
  ];

  const lines = [
    'The //go:embed directive is a little language with four rules. Each row',
    'below was run through the same validator the demo uses:',
    '',
    '    pattern                    result    why',
    '    ' + '─'.repeat(66),
  ];

  for (const c of cases) {
    const problems = validatePattern(c.pattern);
    const got = problems.length === 0;
    const verdict = got === c.ok ? (got ? 'ok' : 'error') : 'MISMATCH';
    lines.push(`    ${c.pattern.padEnd(26)} ${verdict.padEnd(9)} ${c.why}`);
    if (problems.length) lines.push(`    ${''.padEnd(26)} ${''.padEnd(9)} → ${problems.join('; ')}`);
  }

  lines.push('');
  lines.push('And the ones that are not about the pattern text:');
  lines.push('');
  lines.push('  • The directive must sit immediately above a package-level var.');
  lines.push('    Inside a function: "go:embed cannot apply to var inside func".');
  lines.push('  • A directory is embedded recursively — except names starting with');
  lines.push('    . or _, which need the all: prefix.');
  lines.push('  • The filesystem is rooted at the directive\'s own directory, so');
  lines.push('    ui/efs.go with "html" "static" yields "html/..." and "static/...".');
  lines.push('');
  lines.push('That last rule is why the static file server changes. Before embedding,');
  lines.push('the files were at ./ui/static/ on disk and a request for /static/css/');
  lines.push('main.css had to be stripped back to /css/main.css. Now "static" is');
  lines.push('part of the path inside the filesystem, so StripPrefix goes away:');
  lines.push('');
  lines.push('    fileServer := http.FileServer(http.FS(ui.Files))');
  lines.push('    router.Handler(http.MethodGet, "/static/*filepath", fileServer)');

  return { status: 200, label: 'the four rules', text: lines.join('\n') };
}

/* ------------------------------------------------- fs.Glob and ParseFS */

function templateCache() {
  const efs = embedded();

  // fs.Glob(ui.Files, "html/pages/*.tmpl")
  const pages = efs.Glob('html/pages/*.tmpl');

  // For each page: the three patterns ParseFS is given.
  const lines = [
    'File: cmd/web/templates.go',
    '',
    '    pages, err := fs.Glob(ui.Files, "html/pages/*.tmpl")',
    '    for _, page := range pages {',
    '        name := filepath.Base(page)',
    '        patterns := []string{',
    '            "html/base.tmpl",',
    '            "html/partials/*.tmpl",',
    '            page,',
    '        }',
    '        ts, err := template.New(name).Funcs(functions).ParseFS(ui.Files, patterns...)',
    '        cache[name] = ts',
    '    }',
    '',
    '──────────────────────────────────────────────────────────────',
    '',
    `fs.Glob returned ${pages.length} page template(s):`,
    ...pages.map((p) => `    ${p}  →  ${path.posix.basename(p)}`),
    '',
    'Each gets a template set built from three patterns:',
    '    html/base.tmpl              the layout',
    '    html/partials/*.tmpl        nav, and anything else in partials/',
    '    html/pages/<this one>       the page itself',
    '',
    'ParseFS is a variadic replacement for ParseFiles + ParseGlob: it takes',
    'patterns, resolves them against the filesystem, and parses the lot in one',
    'call. Note that ParseFS patterns are matched per path element, so',
    'html/partials/*.tmpl does NOT reach into a subdirectory of partials/.',
    '',
  ];

  // Actually build the cache from the embedded FS, so the claim is checked.
  const cache = new Map();
  const partials = efs.Glob('html/partials/*.tmpl');
  for (const page of pages) {
    const name = path.posix.basename(page);
    const sources = [];
    for (const f of ['html/base.tmpl', ...partials, page]) {
      sources.push({ name: f, body: efs.ReadFile(f).toString('utf8') });
    }
    // Count the {{define}} blocks, which is what "parsed" means here.
    const defines = sources.reduce((n, s) => n + (s.body.match(/\{\{\s*define\s+"/g) || []).length, 0);
    cache.set(name, defines);
  }

  lines.push('Built from the embedded filesystem just now — no disk access:');
  for (const [name, defines] of cache) {
    lines.push(`    ${name.padEnd(16)} ${defines} template(s) defined`);
  }
  lines.push('');
  lines.push('In the book this is an 8MB static binary you can copy to /tmp, where it');
  lines.push('has no access to the original ui/ directory, and it still serves the');
  lines.push('CSS, the logo and every page. That is figure 13.3.');

  return {
    status: 200,
    label: `${pages.length} page templates from embed.FS`,
    text: lines.join('\n'),
  };
}

/* --------------------------------------------------- serve from the FS */

/*
 * The embedded static file server. Reads the bytes out of the in-memory
 * filesystem — never from disk — and adds a header so the response proves it.
 */
function serveStatic(req, res, urlPath) {
  const efs = embedded();
  // /embedded/static/css/main.css  →  static/css/main.css
  // A trailing slash names the directory itself; fs paths never end in one.
  const rel = urlPath.replace(/^\/embedded\//, '').replace(/\/+$/, '');
  let file;
  try {
    file = efs.Open(rel);
  } catch (err) {
    return false;
  }
  if (file.isDir) {
    const entries = efs.ReadDir(rel)
      .map((e) => `${e.name}${e.isDir ? '/' : ''}`)
      .join('\n');
    const buf = Buffer.from(`Directory listing of ${rel} in ui.Files\n\n${entries}\n`, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': buf.length,
      'X-Served-From': 'embed.FS (in memory)',
    });
    res.end(buf);
    return true;
  }
  const type = rel.endsWith('.css') ? 'text/css; charset=utf-8'
    : rel.endsWith('.js') ? 'application/javascript; charset=utf-8'
      : rel.endsWith('.svg') ? 'image/svg+xml'
        : 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': file.data.length,
    'X-Served-From': 'embed.FS (in memory)',
  });
  res.end(file.data);
  return true;
}

/* ----------------------------------------------------------- 13.2 generics */

function generics() {
  const validator = require('./validator');

  const intCase = [7, [1, 7, 365]];
  const strCase = ['weekly', ['daily', 'weekly', 'monthly']];
  const floatCase = [2.5, [1.5, 2.5, 3.5]];

  let nonComparable;
  try {
    validator.PermittedValue([1, 2], [1, 2]);
    nonComparable = 'no error — which would be wrong';
  } catch (err) {
    nonComparable = err.message;
  }

  return {
    status: 200,
    label: 'one function, every comparable type',
    text: [
      'Before Go 1.18, checking membership meant one function per type:',
      '',
      '    func containsString(v string, s []string) bool { ... }',
      '    func containsInt(v int, s []int) bool { ... }',
      '    // and so on, once per type you cared about',
      '',
      'The bodies were identical; only the type signature differed. Generics',
      'collapse that into one:',
      '',
      '    func contains[T comparable](v T, s []T) bool {',
      '        for i := range s {',
      '            if v == s[i] { return true }',
      '        }',
      '        return false',
      '    }',
      '',
      '[T comparable] is the type parameter and its constraint. T is the name;',
      '`comparable` is what makes the == legal — without it the compiler refuses,',
      'because not every type in Go supports ==.',
      '',
      '──────────────────────────────────────────────────────────────',
      '',
      'What the book actually does with it: PermittedInt() becomes',
      'PermittedValue(), in internal/validator/validator.go:',
      '',
      '    func PermittedValue[T comparable](value T, permittedValues ...T) bool {',
      '        for i := range permittedValues {',
      '            if value == permittedValues[i] { return true }',
      '        }',
      '        return false',
      '    }',
      '',
      '— and the create-snippet handler calls it exactly as before:',
      '',
      '    form.CheckField(validator.PermittedValue(form.Expires, 1, 7, 365), ...)',
      '',
      'Running the same function against three different types:',
      '',
      `    PermittedValue(${intCase[0]}, ${intCase[1].join(', ')})            → ${validator.PermittedValue(intCase[0], ...intCase[1])}`,
      `    PermittedValue("${strCase[0]}", ${strCase[1].map((s) => `"${s}"`).join(', ')}) → ${validator.PermittedValue(strCase[0], ...strCase[1])}`,
      `    PermittedValue(${floatCase[0]}, ${floatCase[1].join(', ')})          → ${validator.PermittedValue(floatCase[0], ...floatCase[1])}`,
      '',
      'One function. Three types. No reflection, no `any`, no runtime assertion —',
      'the compiler generates the specialised version for each type argument.',
      '',
      '──────────────────────────────────────────────────────────────',
      '',
      'The constraint is enforced at compile time, which is the point of it:',
      '',
      '    PermittedValue([]int{1, 2}, []int{1, 2})',
      `    → ${nonComparable}`,
      '',
      'A slice is not comparable, so in Go it cannot be a type argument for T.',
      'That is a compile error; this demo can only report it at run time.',
      '',
      '──────────────────────────────────────────────────────────────',
      '',
      'When NOT to reach for generics, per the chapter:',
      '',
      '  • when it makes the code harder to read — clarity wins;',
      '  • when all your types share a set of methods — write an interface;',
      '  • just because you can. Default to simple code, generalise later.',
      '',
      'The application here already worked, and PermittedInt() was the only thing',
      'in it that genuinely benefited. That is the honest outcome of the exercise.',
    ].join('\n'),
  };
}

/* --------------------------------------------------------------- the API */

function demo(app, db, req, kind, payload) {
  if (kind === 'embed') return whatIsEmbedded();
  if (kind === 'rules') return rules();
  if (kind === 'parsefs') return templateCache();
  if (kind === 'generics') return generics();

  if (kind === 'binary') {
    const efs = embedded();
    const files = efs.list();
    const total = files.reduce((n, f) => n + f.size, 0);
    return {
      status: 200,
      label: 'self-contained',
      text: [
        '$ go build -o /tmp/web ./cmd/web/',
        '$ cp -r ./tls /tmp/',
        '$ cd /tmp/',
        '$ ./web',
        'INFO    2022/04/01 12:43:12 Starting server on :4000',
        '',
        'The binary is in /tmp. The ui/ directory — every template, the CSS, the',
        'logo, the JavaScript — stayed behind in the project. It does not matter:',
        '',
        `    files in the binary:   ${files.length}`,
        `    bytes of UI in the binary: ${total.toLocaleString('en-US')}`,
        '    files read from disk at request time: 0',
        '',
        'Try it in this demo: the CSS you can fetch from /embedded/static/css/',
        'main.css is served out of memory, with a header saying so. Nothing under',
        'ui/static is opened when you request it.',
        '',
        'Two things still live on disk in the book\'s version, and both are',
        'deliberate:',
        '',
        '  • the TLS certificate and key — you would not embed a private key you',
        '    might need to rotate without rebuilding;',
        '  • the database — obviously.',
        '',
        'The note in the book points at Let\'s Go Further for the deployment side.',
      ].join('\n'),
    };
  }

  return { status: 404, label: 'unknown action', text: `no chapter-13 handler for ${kind}` };
}

/* ------------------------------------------------------------- dispatcher */

function handle(req, res, url, app, db) {
  const p = url.pathname;

  if (p === '/embed' || p === '/embed/') {
    const chapter13ui = require('./chapter13ui');
    const buf = Buffer.from(chapter13ui.indexPage(), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  // Served straight out of the embedded filesystem.
  if (p.startsWith('/embedded/')) {
    if (!serveStatic(req, res, p)) {
      app.clientError(res, 404);
    }
    return true;
  }

  if (p === '/api/ch13' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = demo(app, db, req, String(payload.kind || 'embed'), payload);
      } catch (err) {
        out = { status: 500, label: 'error', text: String(err.message) };
      }
      const buf = Buffer.from(JSON.stringify(out), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
      res.end(buf);
    });
    return true;
  }

  return false;
}

module.exports = { handle, demo, embedded, serveStatic, UI_ROOT, EMBEDDED: () => EMBEDDED };
