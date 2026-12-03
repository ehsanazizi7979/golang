'use strict';

/*
 * The chapter-16 page: /reading.
 *
 * A reading list is not something you demonstrate, so this page does the one
 * useful thing available: it shows the nineteen links with the evidence behind
 * each one, and it is honest about the three the book does not cover.
 *
 * The links are real anchors, opening the actual URLs the book gives. They are
 * not fetched by the demo — see the note at the foot of the page.
 */

const chapter16 = require('./chapter16');

const CSS = `
:root{--ink:#283c46;--soft:#54636c;--faint:#7b8b93;--page:#f1f3f6;--green:#64c52f;
--mono:"Ubuntu Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
--sans:"Source Sans Pro","Source Sans 3",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.6}
header{background:#fff;border-bottom:1px solid #e4e9ed;padding:18px 0}
.wrap{max-width:1040px;margin:0 auto;padding:0 22px}
h1{font-size:22px;margin:0}
h1 small{font-weight:400;color:var(--faint);font-size:14px;display:block;margin-top:2px}
nav{display:flex;gap:16px;margin-top:12px;font-size:14px;flex-wrap:wrap}
nav a{color:#6a7c85;text-decoration:none;border-bottom:1px solid transparent}
nav a:hover,nav a.on{color:#4ea61f;border-bottom-color:#4ea61f}
main{padding:26px 0 70px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:#7b8b93;margin:30px 0 10px;font-weight:700}
h2:first-child{margin-top:0}
.card{background:#fff;border:1px solid #e4e9ed;border-radius:10px;padding:18px 20px;margin-bottom:16px}
.card p{margin:0 0 10px;color:var(--soft);font-size:14px}
.card p:last-child{margin-bottom:0}
pre{background:#283c46;color:#e8edf0;border-radius:8px;padding:14px 16px;font-family:var(--mono);
font-size:12.5px;line-height:1.62;overflow:auto;max-height:520px;margin:0;white-space:pre-wrap;word-break:break-word}
code{font-family:var(--mono);font-size:13px;background:#eef2f4;padding:1px 5px;border-radius:3px}
a{color:#3f7d18}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td .sub{display:block;color:#7b8b93;font-size:12.5px;margin-top:2px}
.muted{color:#7b8b93;font-size:13px}
.pill{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:#eaf6e2;color:#4ea61f;font-weight:700}
.pill.gap{background:#fdf3e3;color:#a8720a}
.pill.idx{background:#eef2f4;color:#6a7c85}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
button{font:inherit;font-size:13px;padding:6px 13px;border-radius:7px;border:1px solid #cfd8de;background:#fff;
color:var(--ink);cursor:pointer}
button:hover{border-color:#9fb3bd}
button.on{background:#283c46;border-color:#283c46;color:#fff}
.ev{font-family:var(--mono);font-size:11.5px;color:#7b8b93}
`;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function layout(title, body, active) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>Further reading <small>Let's Go, chapter 16 — nineteen links, and what the book did not cover</small></h1>
  <nav>
    ${link('/reading', 'The list')}
    ${link('/reading#gaps', 'The gaps')}
    ${link('/conclusion', 'Conclusion')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
<script>/*__SCRIPT__*/</script>
</body></html>`;
}

function indexPage() {
  const data = chapter16.demo(null, null, null, 'list', {});
  const rows = data.rows;
  const counts = data.counts;

  const sectionTitle = {
    style: 'Coding and style guidelines',
    tutorials: 'Recommended tutorials',
    packages: 'Third-party package lists',
  };

  const table = ['style', 'tutorials', 'packages'].map((id) => {
    const group = rows.filter((r) => r.section === id);
    const body = group.map((r) => {
      let pill = '<span class="pill">backed</span>';
      if (r.absent) pill = '<span class="pill gap">not covered</span>';
      else if (r.isList) pill = '<span class="pill idx">index</span>';
      const ev = r.backed
        ? `<span class="ev">${esc(r.files.slice(0, 3).join(', '))}</span>`
        : (r.absent ? `<span class="ev">no counterpart in the book</span>` : '<span class="ev">&mdash;</span>');
      return `<tr>
        <td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>
            ${r.sub ? `<span class="sub">${esc(r.sub)}</span>` : ''}</td>
        <td>${esc(r.teaches)}</td>
        <td>${pill}<br>${ev}</td>
      </tr>`;
    }).join('');

    return `<h2>${esc(sectionTitle[id])}</h2>
      <div class="card">
        <table>
          <thead><tr><th>link</th><th>what it teaches</th><th>evidence here</th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
  }).join('');

  const body = `
<h2>The list, with the receipts</h2>
<div class="card">
  <p>Chapter 16 is a single page: four headings, nineteen links, no prose and no figures. The
     titles and URLs below are read from the PDF's own link annotations rather than re-typed,
     so they are the book's — including the one <code>http://</code> URL and the apostrophes.</p>
  <p>Each link gets a verdict, and the verdicts come from searching this summary's own files:
     <b>${counts.backed}</b> point at something the book actually does (and the row names the file),
     <b>${counts.absent}</b> point at something it does not, and <b>${counts.lists}</b> are indexes
     rather than techniques.</p>
  <p class="muted">The URLs are <b>not</b> fetched — see the note at the foot of this page.</p>
</div>

${table}

<h2 id="gaps">The gaps</h2>
<div class="card">
  <p>Three of the nineteen links point at things Snippetbox never does. That is the most
     informative part of the page: a reading list is also a map of what a book chose to leave out.</p>
  <div class="btns">
    <button data-demo="gaps" class="on">Show the three gaps</button>
    <button data-demo="concurrency">Goroutines, run</button>
    <button data-demo="closing">The end of the book</button>
  </div>
  <pre id="out">loading…</pre>
</div>

<h2>Chapter 17, for the record</h2>
<div class="card">
  <p>After this page the book stops being prose. Chapter 17, from p. 392, is six guided
     exercises with suggested code — they extend Snippetbox with the patterns the previous
     fifteen chapters taught, and this summary does not work through them.</p>
  <pre id="close">loading…</pre>
</div>`;

  return layout('Further reading', body, '/reading');
}

const SCRIPT = `
(function(){
  function post(p){
    return fetch('/api/ch16', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify(p)}).then(function(r){ return r.json(); });
  }
  function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function paint(el, text){ el.textContent = text; }

  document.querySelectorAll('[data-demo]').forEach(function(b){
    b.addEventListener('click', function(){
      document.querySelectorAll('[data-demo]').forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      var out = document.getElementById('out');
      out.textContent = 'reading…';
      post({kind: b.getAttribute('data-demo')}).then(function(r){ paint(out, r.text); });
    });
  });

  post({kind:'gaps'}).then(function(r){ paint(document.getElementById('out'), r.text); });
  post({kind:'closing'}).then(function(r){ paint(document.getElementById('close'), r.text); });
})();
`;

function page() {
  return indexPage().replace('/*__SCRIPT__*/', SCRIPT);
}

module.exports = { indexPage, page, layout, SCRIPT };
