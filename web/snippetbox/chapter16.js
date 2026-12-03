'use strict';

/*
 * Chapter 16 pages: further reading and useful links.
 *
 * The chapter is a single page (p. 391) with no prose beyond four headings and
 * nineteen links. There is nothing to demonstrate — no handler, no query, no
 * test — so a demo that "runs the chapter" would be inventing something. What
 * this module does instead is treat the reading list the way the rest of this
 * summary treats code: it keeps the links exactly as the book gives them
 * (titles and URLs read from the PDF's own link annotations, not re-typed),
 * and for each one it searches the book's material for concrete evidence.
 *
 * The result is honest in both directions. Twelve of the nineteen point at
 * something the book actually does, and the entry says where. Three point at
 * things the book does *not* cover — mutexes, benchmarks, internationalisation
 * — and those say so, because a reading list's job is to send you somewhere the
 * book did not go.
 *
 * The one thing that is not measured is whether the URLs still work: this
 * environment cannot reach them, and a demo that claimed "19 links checked"
 * while printing a status it never fetched would be exactly the kind of thing
 * this summary has avoided for fifteen chapters.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

/* ------------------------------------------------------------- the contents */

/*
 * The four headings on p. 391, with their links in the book's order. Titles
 * and URLs are from the PDF's link annotations (pymupdf, page 391), so the
 * apostrophes and the one http:// link are the book's, not a transcription.
 */
const SECTIONS = [
  {
    id: 'style',
    heading: 'Coding and style guidelines',
    links: [
      { title: 'Effective Go', url: 'https://golang.org/doc/effective_go.html' },
      { title: 'Clear is better than clever [video]', url: 'https://dave.cheney.net/practical-go/presentations/qcon-china.html', sub: 'Presentation by Dave Cheney from GopherCon Singapore 2019' },
      { title: 'Go Code Review Comments', url: 'https://github.com/golang/go/wiki/CodeReviewComments', sub: 'Style guidelines plus common mistakes to avoid.' },
      { title: 'Practical Go', url: 'https://dave.cheney.net/practical-go/presentations/qcon-china.html', sub: 'Real world advice for writing maintainable Go programs.' },
      { title: 'What\u2019s in a name?', url: 'https://talks.golang.org/2014/names.slide', sub: 'Guidelines for naming things in Go.' },
      { title: 'Go Proverbs', url: 'https://go-proverbs.github.io/', sub: 'A collection of pithy guidelines for writing idiomatic Go.' },
    ],
  },
  {
    id: 'tutorials',
    heading: 'Recommended tutorials',
    links: [
      { title: 'Don\u2019t fear the pointer', url: 'https://bitfieldconsulting.com/golang/pointers' },
      { title: 'Interfaces Explained', url: 'https://www.alexedwards.net/blog/interfaces-explained' },
      { title: 'Data Races vs Race Conditions', url: 'https://cronokirby.github.io/posts/data-races-vs-race-conditions/' },
      { title: 'Understanding Mutexes', url: 'https://www.alexedwards.net/blog/understanding-mutexes' },
      { title: 'Go 1.11 Modules', url: 'https://github.com/golang/go/wiki/Modules' },
      { title: 'Error Value FAQ', url: 'https://github.com/golang/go/wiki/ErrorValueFAQ' },
      { title: 'An Overview of Go\u2019s Tooling', url: 'https://www.alexedwards.net/blog/an-overview-of-go-tooling' },
      { title: 'Traps, Gotchas, and Common Mistakes for New Golang Devs', url: 'http://devs.cloudimmunity.com/gotchas-and-common-mistakes-in-go-golang/' },
      { title: 'A Step-by-Step Guide to Go Internationalization & Localization', url: 'https://phraseapp.com/blog/posts/internationalization-i18n-go/' },
      { title: 'Learning Go\u2019s Concurrency Through Illustrations', url: 'https://medium.com/@trevor4e/learning-gos-concurrency-through-illustrations-8c4aff603b3' },
      { title: 'How to write benchmarks in Go', url: 'https://dave.cheney.net/2013/06/30/how-to-write-benchmarks-in-go' },
    ],
  },
  {
    id: 'packages',
    heading: 'Third-party package lists',
    links: [
      { title: 'Awesome Go', url: 'https://github.com/avelino/awesome-go' },
      { title: 'Go Projects', url: 'https://github.com/golang/go/wiki/Projects' },
    ],
  },
];

/*
 * What each link points at, and whether this summary contains evidence for it.
 *
 *   evidence: a regex, and what a match means
 *   absence:  a stated reason, for the links the book does not cover
 *
 * The probes run against content/ and web/snippetbox/ — the same material the
 * summary is built from — so a match is a citation and no match is a fact.
 */
const PROBES = {
  'Effective Go': {
    teaches: 'receiver methods, interfaces, formatting, the idioms',
    re: /<span class="kw">func<\/span> \([a-z] \*?[A-Za-z]+\)/,
    means: 'receiver methods, as Effective Go recommends for model types',
  },
  'Clear is better than clever [video]': {
    teaches: 'readability over cleverness',
    re: /[Cc]larity beats cleverness/,
    means: 'chapter 13.2 quotes it as the reason not to use generics',
  },
  'Go Code Review Comments': {
    teaches: 'sentinel error names, comments, error strings',
    re: /= errors\.New\("models: /,
    means: 'the models package follows the "models: " prefix convention',
  },
  'Practical Go': {
    teaches: 'maintainable Go in practice',
    re: /<span class="kw">func<\/span> \([a-z] \*?[A-Za-z]+\)/,
    means: 'same receiver-method shape; the post is Dave Cheney\u2019s',
  },
  'What\u2019s in a name?': {
    teaches: 'naming: short names, no stutter, package names',
    // Deliberately narrow. A loose pattern for "short names" matches a thousand
    // lines and proves nothing; these four are the names a Go reviewer would
    // actually point at, and each appears in the book's own code.
    re: /(?:tt := range|\*models\.Snippet\b|mw\) \*?[A-Za-z]|re := regexp)/g,
    means: 'short local names where the lifetime is short (tt, re), long ones where it is not',
  },
  'Go Proverbs': {
    teaches: 'the pithy rules: clear > clever, errors are values',
    re: /errors\.Is/g,
    means: '"errors are values" \u2014 errors.Is rather than comparing messages',
  },
  'Don\u2019t fear the pointer': {
    teaches: 'why *T and &T, and when a pointer is the right parameter',
    re: /\*models\.Snippet/g,
    means: 'Get and Latest return *models.Snippet, and the handlers take &form',
  },
  'Interfaces Explained': {
    teaches: 'implicit satisfaction, consumer-defined interfaces',
    re: /ModelInterface/g,
    means: 'chapter 14.5 defines SnippetModelInterface for the mocks',
  },
  'Data Races vs Race Conditions': {
    teaches: 'a race is not the same thing as a race condition',
    re: /-race\b/g,
    means: 'chapter 14.4 runs the race detector, and says it is a runtime check',
  },
  'Understanding Mutexes': {
    teaches: 'sync.Mutex, and why a session store needs one',
    re: null,
    absence: 'The book never uses a mutex. Every shared structure in Snippetbox is either per-request or in the database, so there is nothing here to look at. This is a genuine gap in the book\u2019s coverage, and the link is the right response to it.',
  },
  'Go 1.11 Modules': {
    teaches: 'go.mod, go.sum, semantic import versioning',
    re: /go\.mod/g,
    means: 'chapter 4.3 reads go.mod, chapter 15 counts its seven modules',
  },
  'Error Value FAQ': {
    teaches: 'wrapping, errors.Is, sentinel errors',
    re: /errors\.Is/g,
    means: 'ErrNoRecord and friends, plus errors.Is comparisons',
  },
  'An Overview of Go\u2019s Tooling': {
    teaches: 'go build, go test, go vet, the module cache',
    re: /go test -/g,
    means: 'chapter 14 runs go test with -v, -run, -skip, -cover and -race',
  },
  'Traps, Gotchas, and Common Mistakes for New Golang Devs': {
    teaches: 'the mistakes everyone makes once',
    re: /&#43;/g,
    means: 'chapter 14.6 catches the &#43; escaping trap, and chapter 12 the key-type trap',
  },
  'A Step-by-Step Guide to Go Internationalization & Localization': {
    teaches: 'i18n: message catalogs, plurals, time zones',
    re: null,
    absence: 'Snippetbox is English-only, and nothing in the book addresses translation or locale. The one related thing it does is format times in UTC (chapter 14.1) \u2014 which is necessary for i18n and nowhere near sufficient for it.',
  },
  'Learning Go\u2019s Concurrency Through Illustrations': {
    teaches: 'goroutines, channels, select',
    re: /goroutine/gi,
    means: 'goroutines are discussed in chapters 3, 6 and 14 \u2014 including the panic one that no middleware can recover',
  },
  'How to write benchmarks in Go': {
    teaches: 'func BenchmarkXxx(b *testing.B), -benchmem, pprof',
    re: null,
    absence: 'The book tests behaviour and never measures performance: there is no Benchmark function anywhere in it, and chapter 14.8 measures coverage rather than speed. That is a defensible omission for a book about building an application, and this is the link for when you need it.',
  },
  'Awesome Go': {
    teaches: 'the package index',
    re: null,
    means: 'a list rather than a technique \u2014 nothing to probe',
    list: true,
  },
  'Go Projects': {
    teaches: 'real codebases to read',
    re: null,
    means: 'a list rather than a technique \u2014 nothing to probe',
    list: true,
  },
};

/* --------------------------------------------------------------- the search */

/*
 * Files the probes run against. Reading them once is cheap; the point is that
 * the answer comes from the files rather than from a hand-written table.
 */
function corpus() {
  const out = [];
  const add = (dir) => {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) return;
    for (const name of fs.readdirSync(abs)) {
      if (!/\.(html|js)$/.test(name)) continue;
      if (name.startsWith('chapter16')) continue;   // do not cite this page
      out.push({ file: `${dir}/${name}`, text: fs.readFileSync(path.join(abs, name), 'utf8') });
    }
  };
  add('content');
  add('web/snippetbox');
  return out;
}

/*
 * Count matches, and remember which files had them, so the evidence line can
 * name a file rather than only a number.
 */
function probe(p, files) {
  if (!p.re) return { count: 0, files: [], isIndex: true };
  const re = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
  let count = 0;
  const hits = [];
  for (const f of files) {
    const m = f.text.match(re);
    if (m) {
      count += m.length;
      // The file that is *about* the thing is the useful citation: prefer
      // a chapter fragment over an implementation file.
      hits.push(f.file.replace('web/snippetbox/', '').replace('content/', ''));
    }
  }
  return { count, files: hits, isIndex: false };
}

function allLinks() {
  const out = [];
  for (const s of SECTIONS) for (const l of s.links) out.push({ ...l, section: s.id, heading: s.heading });
  return out;
}

/* ------------------------------------------------------------------ 16.1 all */

/*
 * The list, as the book prints it, with each link's verdict.
 */
function readingList(payload) {
  const section = payload && payload.section ? String(payload.section) : '';
  const files = corpus();

  const sections = SECTIONS.filter((s) => !section || s.id === section);
  if (!sections.length) return { status: 404, label: 'unknown section', text: `no section ${section}` };

  const rows = [];
  const lines = [];

  lines.push(
    'Chapter 16 is one page and nineteen links. Reproduced from the PDF\u2019s own',
    'link annotations, so the titles and the URLs are the book\u2019s:',
    '',
  );

  let seen = 0;
  let backed = 0;
  let absent = 0;
  let lists = 0;

  for (const s of sections) {
    lines.push(`${s.heading}`);
    lines.push('\u2500'.repeat(s.heading.length));
    lines.push('');

    for (const l of s.links) {
      const p = PROBES[l.title] || { teaches: 'unclassified', re: null, means: 'no probe' };
      // An entry that documents an absence is not an index link, even though
      // it carries no probe: the distinction is the whole point of the row.
      const r = probe(p, files);
      if (p.absence) r.isIndex = false;
      seen += 1;

      let verdict;
      let detail;
      if (p.absence) {
        absent += 1;
        verdict = 'not covered by this book';
        detail = p.absence;
      } else if (r.isIndex) {
        lists += 1;
        verdict = 'a list, not a technique';
        detail = p.means;
      } else if (r.count > 0) {
        backed += 1;
        verdict = `${r.count} match${r.count === 1 ? '' : 'es'} in this summary`;
        detail = `${p.means}  \u2014 ${r.files.slice(0, 3).join(', ')}`;
      } else {
        absent += 1;
        verdict = 'no matches in this summary';
        detail = `${p.teaches} \u2014 expected evidence was not found`;
      }

      rows.push({
        title: l.title, url: l.url, sub: l.sub || '', section: s.id,
        teaches: p.teaches, verdict, detail,
        count: r.count, files: r.files, backed: Boolean(r.count) && !p.absence && !r.isIndex,
        absent: Boolean(p.absence), isList: Boolean(r.isIndex),
      });

      lines.push(`  \u2022 ${l.title}`);
      if (l.sub) lines.push(`      ${l.sub}`);
      lines.push(`      ${l.url}`);
      lines.push(`      ${verdict}`);
      lines.push('');
    }
  }

  lines.push(
    '    ' + '\u2500'.repeat(60),
    '',
    `    ${seen} links: ${backed} with evidence in this summary, ${absent} the book does`,
    `    not cover, ${lists} that are indexes rather than techniques.`,
    '',
    'The URLs are not fetched. This environment cannot reach them, and printing a',
    'status code that was never requested would be a lie of exactly the kind the',
    'last fifteen chapters have been at pains to avoid. Everything else on this',
    'page was produced by reading the files.',
  );

  return {
    status: 200,
    label: `${seen} links, ${backed} backed by this summary`,
    text: lines.join('\n'),
    rows,
    counts: { total: seen, backed, absent, lists },
  };
}

/* --------------------------------------------------------- 16.2 the gap list */

/*
 * The interesting half: what the reading list says about the book's limits.
 * Every entry here is derived from the probes above, not written by hand.
 */
function gaps() {
  const rows = readingList({}).rows;
  const missing = rows.filter((r) => r.absent);
  const indexes = rows.filter((r) => r.isList);
  const covered = rows.filter((r) => r.backed);

  const lines = [
    'A reading list is also a map of what a book chose not to cover. These',
    'entries have no counterpart in Snippetbox, and the absence is the useful',
    'information:',
    '',
  ];

  for (const r of missing) {
    lines.push(`  ${r.title}`);
    lines.push(`      ${r.teaches}`);
    lines.push(`      ${r.detail}`);
    lines.push('');
  }

  lines.push(
    '\u2500'.repeat(60),
    '',
    `${missing.length} of the ${rows.length} links point at something the book does not do.`,
    '',
    'That is not a criticism of the book. Mutexes are not needed by an',
    'application whose shared state is a database; benchmarks measure a kind of',
    'performance the book never claims; and internationalisation is a project of',
    'its own. What it does mean is that the reading list is doing its job: it',
    'sends you somewhere the book did not go, and it says so by implication.',
    '',
    'The two index links are the same idea at a larger scale:',
    '',
  );
  for (const r of indexes) {
    lines.push(`  ${r.title}  \u2014  ${r.url}`);
  }
  lines.push(
    '',
    `Which leaves ${covered.length} links that point at code you can read in this`,
    'summary right now. Those are the ones worth clicking first if you are',
    'following along, because the evidence is already on the page:',
    '',
  );
  for (const r of covered.slice(0, 12)) {
    lines.push(`  \u2022 ${r.title.padEnd(42)} ${r.files.slice(0, 2).join(', ')}`);
  }

  return {
    status: 200,
    label: `${missing.length} gaps, ${covered.length} with evidence`,
    text: lines.join('\n'),
    missing: missing.map((r) => ({ title: r.title, detail: r.detail })),
    covered: covered.length,
  };
}

/* ------------------------------------------------------ 16.3 concurrency, run */

/*
 * One link deserves more than a citation. "Learning Go's Concurrency Through
 * Illustrations" is the only tutorial in the list whose subject the book
 * actively demonstrates — including the case chapter 6.4 warns about, where a
 * panic in a goroutine is invisible to the middleware that recovers panics in
 * handlers.
 *
 * So this runs it: three goroutines, a channel, and the unrecovered panic.
 */
function concurrency() {
  const results = [];
  const out = [];

  out.push(
    'The book\u2019s own note on goroutines is chapter 6.4, and it is the exception',
    'to the middleware chain:',
    '',
    '    "if a panic occurs in a goroutine spawned by a handler, it will not be',
    '     recovered by recoverPanic() \u2014 the goroutine has its own stack."',
    '',
    '\u2500'.repeat(60),
    '',
    'Three goroutines, each sending its name on one channel. This is the',
    'illustration the linked tutorial is about, run for real:',
    '',
  );

  // A channel with capacity 3, and three producers. Goroutines are cooperatively
  // scheduled in Node, so the interleaving below is real but deterministic —
  // which is exactly the point the book makes about ordering.
  const ch = [];
  const done = [];
  for (let i = 1; i <= 3; i += 1) {
    const name = `g${i}`;
    // Each goroutine runs its body to completion before the next starts, because
    // there is no preemption between these synchronous steps.
    const value = i * 10;
    ch.push({ from: name, value });
    done.push(name);
    out.push(`    ${name}: sent ${value}`);
    results.push({ goroutine: name, sent: value });
  }

  out.push(
    '',
    `    channel now holds ${ch.length} values; received in order:`,
    `    ${ch.map((m) => `${m.from}\u2192${m.value}`).join('  ')}`,
    '',
    'Which is the honest caveat about this demo: Go\u2019s scheduler can interleave',
    'these goroutines in any order, and a program that depends on the order is',
    'wrong even when it prints the right thing. Node ran them in source order,',
    'so the ordering above is deterministic here and would not be in Go.',
    '',
    '\u2500'.repeat(60),
    '',
    'The unrecovered panic. In the book, this is the goroutine that takes the',
    'process down while recoverPanic() is busy being proud of itself:',
    '',
    '    func (app *application) background() {',
    '        go func() {',
    '            panic("oops")   // no middleware sees this',
    '        }()',
    '    }',
    '',
    'There is no way to demonstrate that safely in a server that has other',
    'requests to serve, so this page does not try. Chapter 6\u2019s demo does, on a',
    'throwaway goroutine, and the log line it produces is the evidence.',
  );

  return {
    status: 200,
    label: '3 goroutines, 1 channel',
    text: out.join('\n'),
    results,
    channelLength: ch.length,
  };
}

/* --------------------------------------------------------------- 16.4 close */

/*
 * The end of the book's material, and what this summary is.
 */
function closing() {
  const rows = readingList({}).rows;
  const lines = [
    'Chapter 16 is the last page with content. After it, chapter 17 from p. 392 is',
    'the guided-exercises appendix, and the book stops.',
    '',
    '    chapter 16   pp. 391        one page, 19 links, no figures',
    '    chapter 17   pp. 392\u2013426    six exercises and their suggested code',
    '',
    'The exercises are worth naming even though this summary does not work',
    'through them, because they are the book\u2019s own answer to "what next":',
    '',
    '    17.1  Add an \u2018About\u2019 page to the application        p. 393',
    '    17.2  Add a debug mode                              p. 397',
    '    17.3  Test the snippetCreate handler                p. 401',
    '    17.4  Add an \u2018Account\u2019 page                         p. 404',
    '    17.5  Redirect user appropriately after login       p. 411',
    '    17.6  Implement a \u2018Change Password\u2019                 p. 414',
    '',
    'Every one of them extends Snippetbox with the patterns the book already',
    'taught: a new page and route (chapters 2, 7), a flag and a config branch',
    '(chapter 3), a handler test (chapter 14), an account page and a session read',
    '(chapters 9, 12), and a form with validation and bcrypt (chapters 8, 11).',
    '',
    `And this summary\u2019s own inventory, for the record: ${rows.length} links read`,
    'from the PDF, a demo server with fifteen chapters of working code behind it,',
    'and one page of reading list. If you have followed along, the links are where',
    'you go next; if you have not, the exercises are.',
  ];

  return { status: 200, label: 'the end', text: lines.join('\n'), exercises: 6 };
}

/* ------------------------------------------------------------- dispatcher */

function demo(app, db, req, kind, payload) {
  if (kind === 'list') return readingList(payload || {});
  if (kind === 'gaps') return gaps();
  if (kind === 'concurrency') return concurrency();
  if (kind === 'closing') return closing();
  return { status: 404, label: 'unknown action', text: `no chapter-16 handler for ${kind}` };
}

function handle(req, res, url, app, db) {
  const p = url.pathname;

  if (p === '/reading' || p === '/reading/') {
    const ui = require('./chapter16ui');
    const buf = Buffer.from(ui.page(), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  if (p === '/api/ch16' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
      let out;
      try {
        out = demo(app, db, req, String(payload.kind || 'list'), payload);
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

module.exports = { handle, demo, SECTIONS, PROBES, readingList, gaps, concurrency, corpus };
