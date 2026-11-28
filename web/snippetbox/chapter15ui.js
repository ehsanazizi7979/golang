'use strict';

/*
 * The chapter-15 page: /conclusion.
 *
 * The chapter is two pages long, and it argues rather than demonstrates. So
 * the page does the demonstrable half of the argument: it lists the seven
 * modules the finished application depends on, and lets you audit each one by
 * running the replacement in this repository.
 *
 * It is also the end of the book, so the page doubles as an index of what the
 * demo server contains — every chapter from 1 to 14 is reachable from here.
 */

const chapter15 = require('./chapter15');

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
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.muted{color:#7b8b93;font-size:13px}
.pill{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:#eaf6e2;color:#4ea61f;font-weight:700}
.pill.no{background:#fdeceb;color:#c0392b}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
button{font:inherit;font-size:13px;padding:6px 13px;border-radius:7px;border:1px solid #cfd8de;background:#fff;
color:var(--ink);cursor:pointer}
button:hover{border-color:#9fb3bd}
button.on{background:#283c46;border-color:#283c46;color:#fff}
.ok{color:#4ea61f;font-weight:700}
.no{color:#c0392b;font-weight:700}
ul.plain{margin:0;padding-left:18px;color:var(--soft);font-size:14px}
ul.plain li{margin-bottom:4px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}
.grid a{display:block;padding:9px 12px;background:#f7f9fa;border:1px solid #e7edf0;border-radius:7px;
color:var(--ink);text-decoration:none;font-size:13px}
.grid a:hover{border-color:#9fb3bd;background:#fff}
.grid a b{display:block;font-size:12px;color:#7b8b93;font-weight:600;text-transform:uppercase;letter-spacing:.05em}
`;

function layout(title, body, active) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>Conclusion <small>Let's Go, chapter 15 — and the end of the book</small></h1>
  <nav>
    ${link('/conclusion', 'The inventory')}
    ${link('/conclusion#stdlib', 'Standard library')}
    ${link('/auth/', 'The app')}
    ${link('/testing', 'Tests')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
<script>/*__SCRIPT__*/</script>
</body></html>`;
}

function indexPage() {
  const inv = chapter15.demo(null, null, null, 'inventory', {});

  const rows = (inv.rows || []).map((r) => `<tr>
      <td class="mono">${r.package}</td>
      <td class="mono">${r.chapter}</td>
      <td>${r.does}</td>
      <td>${r.proven ? '<span class="ok">replaced</span>' : '<span class="no">not replaced</span>'}</td>
      <td><button data-mod="${r.id}">audit</button></td>
    </tr>`).join('');

  const chapters = [
    ['1', 'Introduction', '/console'],
    ['2', 'Foundations', '/home'],
    ['3', 'Configuration', '/security#flags'],
    ['4', 'Database', '/sql'],
    ['5', 'Templates', '/templates'],
    ['6', 'Middleware', '/middleware'],
    ['7', 'Routing', '/router'],
    ['8', 'Forms', '/newsnippet/create'],
    ['9', 'Sessions', '/sessions'],
    ['10', 'Security', '/security'],
    ['11', 'Authentication', '/auth/users'],
    ['12', 'Context', '/auth/'],
    ['13', 'Optional Go', '/embed'],
    ['14', 'Testing', '/testing'],
  ].map(([n, name, href]) => `<a href="${href}"><b>chapter ${n}</b>${name}</a>`).join('');

  const body = `
<h2>The claim</h2>
<div class="card">
  <p>Chapter 15 is two pages, and it makes one argument: you do not need a framework. The
     finished application has <b>${inv.total}</b> third-party modules, and six of them are
     small enough to have been rewritten here. This page audits each one by running the
     replacement, so the claim is checkable rather than asserted.</p>
  <div class="btns">
    <button data-demo="claim" class="on">The count, from go.mod</button>
    <button data-demo="stdlib">The standard library's half</button>
    <button data-demo="further">Let's Go Further</button>
    <button data-demo="review">Review the code</button>
  </div>
  <pre id="out">loading…</pre>
</div>

<h2 id="inventory">The dependency audit</h2>
<div class="card">
  <p>Each row was produced by executing the replacement in this repository — the router
     routed, the session manager issued a cookie and read it back, the decoder rejected a
     bad integer. Nothing below is a claim about code that was not run.</p>
  <table>
    <thead><tr><th>module</th><th>ch</th><th>what it does</th><th>status</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="muted" style="margin-top:12px">${inv.label}</p>
  <div class="btns" style="margin:12px 0 0">
    <button data-mod="all">audit all of them</button>
  </div>
  <pre id="audit" style="margin-top:12px">click a row's audit button</pre>
</div>

<h2 id="stdlib">What the standard library did</h2>
<div class="card">
  <p>Twenty-two standard-library packages against seven modules. The ones that matter most
     are <code>net/http</code> — a single-method interface that every handler, middleware and
     test in the book is written against — and <code>html/template</code>, which is the
     templating engine a framework would otherwise sell you.</p>
  <pre id="stdlib">loading…</pre>
</div>

<h2>Everything in the demo</h2>
<div class="card">
  <p>All fourteen chapters live on this server. Every page below runs the code from the
     chapter it belongs to:</p>
  <div class="grid">${chapters}</div>
</div>`;

  return layout('Conclusion', body, '/conclusion');
}

const SCRIPT = `
(function(){
  function post(payload){
    return fetch('/api/ch15', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)}).then(function(r){ return r.json(); });
  }
  function esc(s){
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function paint(el, text){
    el.innerHTML = text.split('\\n').map(function(line){
      var cls = '';
      if (/^\\s*\\u2713/.test(line)) cls = 'ok';
      else if (/^\\s*\\u2717/.test(line)) cls = 'no';
      return cls ? '<span class="'+cls+'">'+esc(line)+'</span>' : esc(line);
    }).join('\\n');
  }

  document.querySelectorAll('[data-demo]').forEach(function(b){
    b.addEventListener('click', function(){
      document.querySelectorAll('[data-demo]').forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      var out = document.getElementById('out');
      out.textContent = 'running…';
      post({kind: b.getAttribute('data-demo')}).then(function(r){ paint(out, r.text); });
    });
  });

  document.querySelectorAll('[data-mod]').forEach(function(b){
    b.addEventListener('click', function(){
      var id = b.getAttribute('data-mod');
      var out = document.getElementById('audit');
      out.textContent = 'auditing…';
      post({kind:'inventory', module: id === 'all' ? '' : id}).then(function(r){
        paint(out, r.text);
      });
    });
  });

  // First paint, so the page is never empty.
  post({kind:'claim'}).then(function(r){ paint(document.getElementById('out'), r.text); });
  post({kind:'stdlib'}).then(function(r){ paint(document.getElementById('stdlib'), r.text); });
})();
`;

function page() {
  return indexPage().replace('/*__SCRIPT__*/', SCRIPT);
}

module.exports = { indexPage, page, layout, SCRIPT };
