'use strict';

/*
 * The chapter-13 landing page: /embed.
 *
 * A small page that states what is embedded and lets you fetch the embedded
 * CSS through the real file server, so the header proves where the bytes came
 * from.
 */

const chapter13 = require('./chapter13');

const CSS = `
:root{--ink:#283c46;--soft:#54636c;--faint:#7b8b93;--page:#f1f3f6;--green:#64c52f;
--mono:"Ubuntu Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
--sans:"Source Sans Pro","Source Sans 3",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.6}
header{background:#fff;border-bottom:1px solid #e4e9ed;padding:18px 0}
.wrap{max-width:1000px;margin:0 auto;padding:0 22px}
h1{font-size:22px;margin:0}
h1 small{font-weight:400;color:var(--faint);font-size:14px;display:block;margin-top:2px}
nav{display:flex;gap:16px;margin-top:12px;font-size:14px;flex-wrap:wrap}
nav a{color:#6a7c85;text-decoration:none;border-bottom:1px solid transparent}
nav a:hover,nav a.on{color:#4ea61f;border-bottom-color:#4ea61f}
main{padding:26px 0 70px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:#7b8b93;margin:28px 0 10px;font-weight:700}
h2:first-child{margin-top:0}
.card{background:#fff;border:1px solid #e4e9ed;border-radius:10px;padding:18px 20px;margin-bottom:16px}
.card p{margin:0 0 10px;color:var(--soft);font-size:14px}
pre{background:#283c46;color:#e8edf0;border-radius:8px;padding:14px 16px;font-family:var(--mono);
font-size:12.5px;line-height:1.6;overflow:auto;max-height:440px;margin:0;white-space:pre-wrap;word-break:break-word}
code{font-family:var(--mono);font-size:13px;background:#eef2f4;padding:1px 5px;border-radius:3px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.muted{color:#7b8b93;font-size:13px}
.pill{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:#eaf6e2;color:#4ea61f;font-weight:700}
`;

function layout(title, body, active) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>Optional Go features <small>Let's Go, chapter 13 — go:embed and generics</small></h1>
  <nav>
    ${link('/embed', 'Embedded files')}
    ${link('/auth/', 'The app')}
    ${link('/auth/users', 'Users')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
</body></html>`;
}

function indexPage() {
  const efs = chapter13.embedded();
  const files = efs.list();
  const total = files.reduce((n, f) => n + f.size, 0);

  const rows = files.map((f) => `<tr>
      <td class="mono">${f.name}</td>
      <td class="mono">${f.size.toLocaleString('en-US')}</td>
      <td><a href="/embedded/${f.name}">fetch it</a></td>
    </tr>`).join('');

  const body = `
<h2>ui.Files <span class="pill">in memory</span></h2>
<div class="card">
  <p><code>//go:embed "html" "static"</code> in <code>ui/efs.go</code> produces a filesystem
     rooted at <code>ui/</code>. This demo builds the same thing at start-up and holds
     <b>${files.length} files</b> — <b>${total.toLocaleString('en-US')} bytes</b> — in memory.</p>
  <table>
    <thead><tr><th>path in ui.Files</th><th>bytes</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>

<div class="card">
  <p><b>Every link above is served from memory.</b> Each response carries the header
     <code>X-Served-From: embed.FS (in memory)</code>, and nothing under
     <code>ui/static/</code> or <code>ui/html/</code> is opened to produce it.</p>
  <pre>$ curl -i http://localhost:3000/embedded/static/css/main.css

HTTP/1.1 200 OK
Content-Type: text/css; charset=utf-8
X-Served-From: embed.FS (in memory)

* {
    box-sizing: border-box;
    ...</pre>
</div>

<div class="card">
  <p><b>Compare.</b> <a href="/static/css/main.css">/static/css/main.css</a> is the same
     bytes read from disk by the ordinary file server. Same CSS, two sources — which is
     the whole of section 13.1 in one pair of URLs.</p>
</div>`;

  return layout('Embedded files', body, '/embed');
}

module.exports = { indexPage, layout };
