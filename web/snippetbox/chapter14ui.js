'use strict';

/*
 * The chapter-14 landing page: /testing.
 *
 * A test runner in the browser. Every panel posts to /api/ch14 and renders
 * whatever came back: the failing run on p. 338, the 404 from the missing
 * route, the coverage report with its real line colouring. Nothing on this
 * page is a screenshot of output — the buttons run the suite.
 */

const chapter14 = require('./chapter14');

const CSS = `
:root{--ink:#283c46;--soft:#54636c;--faint:#7b8b93;--page:#f1f3f6;--green:#64c52f;
--red:#c0392b;--amber:#c98a00;--mono:"Ubuntu Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
--sans:"Source Sans Pro","Source Sans 3",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.6}
header{background:#fff;border-bottom:1px solid #e4e9ed;padding:18px 0}
.wrap{max-width:1060px;margin:0 auto;padding:0 22px}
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
pre .pass{color:#8fe06a}
pre .fail{color:#ff8a7a}
pre .skip{color:#f2c14e}
pre .dim{color:#93a3ad}
code{font-family:var(--mono);font-size:13px;background:#eef2f4;padding:1px 5px;border-radius:3px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.muted{color:#7b8b93;font-size:13px}
.pill{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:#eaf6e2;color:#4ea61f;font-weight:700}
.pill.bad{background:#fdeceb;color:var(--red)}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
button{font:inherit;font-size:13px;padding:6px 13px;border-radius:7px;border:1px solid #cfd8de;background:#fff;
color:var(--ink);cursor:pointer}
button:hover{border-color:#9fb3bd}
button.on{background:#283c46;border-color:#283c46;color:#fff}
input[type=text]{font:inherit;font-family:var(--mono);font-size:13px;padding:6px 10px;border:1px solid #cfd8de;border-radius:7px;width:130px}
label.ck{font-size:13px;color:var(--soft);display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.src{border:1px solid #e4e9ed;border-radius:8px;overflow:auto;max-height:460px;font-family:var(--mono);font-size:12px;line-height:1.55}
.src .ln{display:flex;white-space:pre}
.src .no{flex:0 0 46px;text-align:right;padding-right:10px;color:#9fb0b9;user-select:none;background:#f7f9fa}
.src .tx{padding-right:12px;flex:1;white-space:pre-wrap;word-break:break-word}
.src .covered .tx{background:#dff3d2}
.src .uncovered .tx{background:#fadaD5}
.src .none .tx{background:#fff}
.srchead{display:flex;justify-content:space-between;font-size:12px;color:#7b8b93;margin-bottom:6px}
`;

function layout(title, body, active) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>Testing <small>Let's Go, chapter 14 — unit tests, end-to-end tests and coverage</small></h1>
  <nav>
    ${link('/testing', 'Test runner')}
    ${link('/testing#coverage', 'Coverage')}
    ${link('/auth/', 'The app')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
<script>/*__SCRIPT__*/</script>
</body></html>`;
}

function indexPage() {
  const listing = chapter14.demo(null, null, null, 'suite', {});

  const testRows = [
    ['TestHumanDate', '14.1', 'templates_test.go', 'table-driven, three cases'],
    ['TestPing', '14.2–14.3', 'handlers_test.go', 'ResponseRecorder, then end-to-end'],
    ['TestSecureHeaders', '14.2', 'middleware_test.go', 'mock next handler, five headers'],
    ['TestSnippetView', '14.5', 'handlers_test.go', 'mock model, six rows'],
    ['TestUserSignup', '14.6', 'handlers_test.go', 'CSRF round-trip, eight rows'],
    ['TestUserModelExists', '14.7', 'users_test.go', 'integration, skipped by -short'],
  ].map((r) => `<tr>
      <td class="mono">${r[0]}</td><td class="mono">${r[1]}</td>
      <td class="mono">${r[2]}</td><td>${r[3]}</td>
    </tr>`).join('');

  const body = `
<h2>The suite <span class="pill">${listing.count} functions</span></h2>
<div class="card">
  <p>These are real tests running against a real implementation. The runner below is a
     <code>go test</code> stand-in — there is no Go compiler here — but the test
     functions, the assertions, the table-driven loops and the failures they produce
     are all genuine.</p>
  <table>
    <thead><tr><th>function</th><th>section</th><th>file</th><th>what it covers</th></tr></thead>
    <tbody>${testRows}</tbody>
  </table>
</div>

<h2>Run them</h2>
<div class="card">
  <div class="btns">
    <button data-run="verbose" class="on">go test -v ./...</button>
    <button data-run="plain">go test ./...</button>
    <button data-run="buggy">Before the fix (p. 338)</button>
  </div>
  <p class="muted" id="runnote">The whole suite, verbosely. Every sub-test gets its own
     line, and the parent's verdict comes after them — which is the shape that makes
     the p. 338 output look backwards.</p>
  <pre id="out">running…</pre>
</div>

<h2>Fail first, then fix</h2>
<div class="card">
  <p>Section 14.1 is the story of a test that is written before the code is correct.
     Run it against the pre-test <code>humanDate()</code>:</p>
  <div class="btns">
    <button data-run="buggy">$ go test -v ./cmd/web</button>
    <button data-run="verbose">After adding IsZero() and .UTC()</button>
  </div>
  <pre id="out2">click a button</pre>
</div>

<h2>Flags</h2>
<div class="card">
  <p>Every button runs the suite for real with that flag. <code>-run</code>'s two-level
     form, <code>-skip</code>, <code>-failfast</code>, and the <code>(cached)</code>
     line are all produced by the run, not written in advance.</p>
  <div class="btns">
    <button data-flag="run">-run="^TestPing$"</button>
    <button data-flag="sub">-run="^TestHumanDate$/^UTC$"</button>
    <button data-flag="skip">-skip="UserSignup"</button>
    <button data-flag="failfast">-failfast</button>
    <button data-flag="cached">(cached)</button>
    <button data-flag="count">-count=1</button>
  </div>
  <pre id="out3">click a button</pre>
</div>

<h2>The test server</h2>
<div class="card">
  <p>Section 14.3's end-to-end test asks for <code>GET /ping</code> through the router.
     On the first run it gets a 404, because the route has not been registered yet.</p>
  <div class="btns">
    <label class="ck"><input type="checkbox" id="route"> add the GET /ping route</label>
    <button data-server>run the test</button>
  </div>
  <pre id="out4">click a button</pre>
</div>

<h2 id="coverage">Coverage</h2>
<div class="card">
  <p>Measured with V8's coverage profiler while the suite runs, then attributed line by
     line. Green lines were executed, red ones were not. The percentages come from the
     counts, so adding a test moves them.</p>
  <div class="btns">
    <button data-cov="count" class="on">go test -cover</button>
    <button data-cov="saturate">-covermode=count</button>
  </div>
  <div class="srchead"><span id="covlabel">running…</span><span id="covtot"></span></div>
  <pre id="out5" style="margin-bottom:12px">running…</pre>
  <div class="src" id="src"></div>
</div>

<h2>Mocks, CSRF, integration</h2>
<div class="card">
  <p>14.5 replaces the model with a mock; 14.6 extracts a CSRF token from a real form
     body and posts it back; 14.7 runs against a database that is set up and torn down
     around each sub-test.</p>
  <div class="btns">
    <button data-demo="mock">mock model</button>
    <button data-demo="csrf">CSRF round-trip</button>
    <button data-demo="integration">integration test</button>
    <label class="ck"><input type="checkbox" id="short"> -short</label>
  </div>
  <pre id="out6">click a button</pre>
</div>`;

  return layout('Test runner', body, '/testing');
}

/*
 * The page script. Kept as a string because it has to be inlined — and note the
 * split tags: a literal </script> inside a JS string would end the block early.
 */
const SCRIPT = `
(function(){
  function post(payload){
    return fetch('/api/ch14', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)}).then(function(r){ return r.json(); });
  }
  // Colour --- PASS / --- FAIL / FAIL lines, the way a terminal would.
  function html(s){
    return s.split('\\n').map(function(line){
      var cls = '';
      if (/^\\s*--- FAIL|^FAIL/.test(line)) cls = 'fail';
      else if (/^\\s*--- PASS|^ok\\s|^ok  \\t/.test(line)) cls = 'pass';
      else if (/^\\s*--- SKIP/.test(line)) cls = 'skip';
      else if (/^\\$|^=== RUN/.test(line)) cls = 'dim';
      return cls ? '<span class="'+cls+'">'+esc(line)+'</span>' : esc(line);
    }).join('\\n');
  }
  function esc(s){
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  var runNote = document.getElementById('runnote');
  var notes = {
    verbose: 'The whole suite, verbosely. Every sub-test gets its own line, and the parent\\'s verdict comes after them — which is the shape that makes the p. 338 output look backwards.',
    plain: 'No -v, so passing tests print nothing at all. Only a failure would appear. This is the default, and it is why go test output is usually two lines.',
    buggy: 'The same suite against the pre-test humanDate(): no IsZero() check, no .UTC(). Two of the three cases fail.'
  };
  function setRun(name){
    document.querySelectorAll('[data-run]').forEach(function(b){
      b.classList.toggle('on', b.getAttribute('data-run') === name);
    });
    if (notes[name]) runNote.textContent = notes[name];
  }
  document.querySelectorAll('[data-run]').forEach(function(b){
    b.addEventListener('click', function(){
      var name = b.getAttribute('data-run');
      setRun(name);
      var out = document.getElementById('out');
      out.textContent = 'running…';
      post({kind:'tests', verbose: name !== 'plain', buggy: name === 'buggy'}).then(function(r){
        out.innerHTML = html(r.text);
      });
    });
  });

  document.querySelectorAll('[data-flag]').forEach(function(b){
    b.addEventListener('click', function(){
      var out = document.getElementById('out3');
      out.textContent = 'running…';
      post({kind:'flags', flag: b.getAttribute('data-flag')}).then(function(r){
        out.innerHTML = html(r.text);
      });
    });
  });

  document.querySelector('[data-server]').addEventListener('click', function(){
    var out = document.getElementById('out4');
    out.textContent = 'running…';
    post({kind:'server', route: document.getElementById('route').checked}).then(function(r){
      out.innerHTML = html(r.text);
    });
  });

  document.querySelectorAll('[data-demo]').forEach(function(b){
    b.addEventListener('click', function(){
      var out = document.getElementById('out6');
      out.textContent = 'running…';
      post({kind: b.getAttribute('data-demo'), short: document.getElementById('short').checked})
        .then(function(r){ out.innerHTML = html(r.text); });
    });
  });

  function renderCoverage(r){
    document.getElementById('out5').innerHTML = html(r.text);
    document.getElementById('covlabel').textContent = r.fileName + '  —  ' + r.label;
    document.getElementById('covtot').textContent =
      r.total ? (r.total.covered + ' of ' + r.total.statements + ' statements') : '';
    var src = document.getElementById('src');
    src.innerHTML = r.source.map(function(l){
      return '<div class="ln '+l.status+'"><span class="no">'+l.no+'</span>'+
             '<span class="tx">'+esc(l.text || ' ')+'</span></div>';
    }).join('');
  }
  document.querySelectorAll('[data-cov]').forEach(function(b){
    b.addEventListener('click', function(){
      document.querySelectorAll('[data-cov]').forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      document.getElementById('out5').textContent = 'measuring…';
      post({kind:'coverage', mode: b.getAttribute('data-cov')}).then(renderCoverage);
    });
  });

  // First paint: the suite, verbosely.
  post({kind:'tests', verbose:true}).then(function(r){
    document.getElementById('out').innerHTML = html(r.text);
  });
  post({kind:'tests', verbose:true, buggy:true}).then(function(r){
    document.getElementById('out2').innerHTML = html(r.text);
  });
  post({kind:'coverage', mode:'count'}).then(renderCoverage);
})();
`;

function page() {
  return indexPage().replace('/*__SCRIPT__*/', SCRIPT);
}

module.exports = { indexPage, page, layout, SCRIPT };
