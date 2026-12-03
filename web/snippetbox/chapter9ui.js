'use strict';

/*
 * Chapter 9 pages: the sessions table (/sessions) and the demo API the summary
 * page's buttons call.
 */

const session = require('./session');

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
font-size:12.5px;line-height:1.6;overflow:auto;max-height:420px;margin:0;white-space:pre-wrap;word-break:break-word}
pre.light{background:#fbfcfd;color:var(--ink);border:1px solid #e4e9ed}
code{font-family:var(--mono);font-size:13px;background:#eef2f4;padding:1px 5px;border-radius:3px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f4;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#7b8b93}
td.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.muted{color:#7b8b93;font-size:13px}
.flash{background:#283c46;color:#fff;font-weight:700;text-align:center;padding:12px 20px;border-radius:4px;margin-bottom:20px}
`;

function layout(active, title, body) {
  const link = (href, label) => `<a href="${href}"${active === href ? ' class="on"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Snippetbox</title><style>${CSS}</style></head><body>
<header><div class="wrap">
  <h1>Stateful HTTP <small>Let's Go, chapter 9 — sessions, flash messages, one-time data</small></h1>
  <nav>
    ${link('/sessions', 'Sessions table')}
    ${link('/newsnippet/create', 'Create a snippet')}
    ${link('/newsnippet', 'Snippets')}
    ${link('/forms', 'Forms')}
    ${link('/summary', 'Summary')}
  </nav>
</div></header>
<main><div class="wrap">${body}</div></main>
</body></html>`;
}

/* ------------------------------------------------------------ sessions table */

function sessionsPage(app, req) {
  const table = app.sessionManager.table;
  const rows = table.all();
  const now = Date.now();

  const body = `
<h2>The <code>sessions</code> table <span class="muted">— session 9.2</span></h2>
<div class="card">
  <p>This is what <code>SELECT * FROM sessions</code> would return. The cookie in your browser holds one of the
     <code>token</code> values below; the <code>data</code> column holds the session data itself, as the gob-encoded
     blob the book shows in section 9.3.</p>
  <table>
    <thead><tr><th>token</th><th>data</th><th>expires in</th></tr></thead>
    <tbody>
      ${rows.length ? rows.map((r) => `<tr>
        <td class="mono">${r.token}</td>
        <td class="mono">${session.fakeBlob(r.data).slice(0, 120)}${session.fakeBlob(r.data).length > 120 ? '…' : ''}
          <div class="muted">${JSON.stringify(r.data)}</div></td>
        <td class="mono">${Math.max(0, Math.round((r.expiry - now) / 60000))} min</td>
      </tr>`).join('') : '<tr><td colspan="3" class="muted">no sessions yet — create a snippet, or press a demo button</td></tr>'}
    </tbody>
  </table>
</div>

<div class="card">
  <p><b>Expiry.</b> scs deletes expired rows so the table cannot grow without bound. Lifetime is set to 12 hours
     here (<code>sessionManager.Lifetime = 12 * time.Hour</code>), and every request that touches the session pushes
     the expiry out again.</p>
  <p><b>Counters.</b> rows created: ${table.created} · loads by a valid cookie: ${table.loaded} · expired rows
     swept: ${table.swept}</p>
</div>

<div class="card">
  <p><b>The cookie.</b> Your request carried:
     <code>session=${(currentToken(req) || '(no cookie yet — one is minted when your session first saves)')}</code>.
     It is a 43-character base64url string
     from <code>crypto/rand</code> — high entropy, and carrying no data of its own.</p>
</div>`;

  return layout('/sessions', 'Sessions', body);
}

function currentToken(req) {
  return (req && req.__session && req.__session.token) || '';
}

/* --------------------------------------------------------------- state API */

/*
 * Reads the caller's own session, using the same Pop-free accessors a handler
 * would use, so the summary page can show what is actually in the session that
 * the browser's cookie points at.
 */
function state(app, req, db) {
  const sm = app.sessionManager;
  const s = req.__session || { token: '', data: {}, isNew: true };
  const [rows] = db.model.Latest();
  return {
    cookiePresent: Boolean(s.token),
    token: s.token || '',
    tokenLength: (s.token || '').length,
    isNew: Boolean(s.isNew),
    data: s.data,
    keys: Object.keys(s.data),
    flash: sm.GetString(req, 'flash'),
    rows: sm.table.all().length,
    snippets: (rows || []).length,
  };
}

/* ------------------------------------------------------------- the demo API */

function demo(app, req, res, db, kind, payload) {
  const sm = app.sessionManager;

  if (kind === 'put') {
    const value = String(payload.value || 'Snippet successfully created!');
    sm.Put(req, 'flash', value);
    return {
      status: 200,
      label: 'flash written to the session',
      text: [
        'app.sessionManager.Put(r.Context(), "flash", ' + JSON.stringify(value) + ')',
        '',
        'Nothing has been sent to the browser yet — the session data lives in',
        'the request context until LoadAndSave() saves it on the way out.',
        '',
        'session is ' + (req.__session.token ? 'existing' : 'new') + ', token ' +
          (req.__session.token ? req.__session.token : '(minted on save)'),
        'session data now: ' + JSON.stringify(req.__session.data),
        '',
        'Next: visiting any page with this cookie will render the flash',
        'message once, then remove it. Press "Pop it" to see that.',
      ].join('\n'),
    };
  }

  if (kind === 'pop') {
    const before = JSON.stringify(req.__session.data);
    const flash = sm.PopString(req, 'flash');
    return {
      status: 200,
      label: flash ? 'flash popped' : 'no flash to pop',
      text: [
        'app.sessionManager.PopString(r.Context(), "flash")',
        '',
        'before: ' + before,
        'returned: ' + JSON.stringify(flash),
        'after:  ' + JSON.stringify(req.__session.data),
        '',
        flash
          ? 'PopString() returns the value AND deletes the key, so the second\n' +
            'request — a refresh — finds nothing. That is the whole trick.'
          : 'The key is not in the session any more. A PopString() on a missing\n' +
            'key returns the empty string, and the {{with .Flash}} block in\n' +
            'base.tmpl renders nothing at all.',
      ].join('\n'),
    };
  }

  if (kind === 'get') {
    const kept = sm.GetString(req, 'flash');
    return {
      status: 200,
      label: 'flash read, not removed',
      text: [
        'app.sessionManager.GetString(r.Context(), "flash")   // no Pop',
        '',
        'returned: ' + JSON.stringify(kept),
        'still in the session: ' + JSON.stringify(req.__session.data),
        '',
        'GetString() leaves the value where it is, so the message would be',
        'shown again on the next page. Fine for a username, wrong for a',
        'flash message.',
      ].join('\n'),
    };
  }

  if (kind === 'new') {
    sm.renewToken(req);
    return {
      status: 200,
      label: 'token renewed',
      text: [
        'app.sessionManager.RenewToken(r.Context())',
        '',
        'The old row is deleted and the next save mints a new token. The',
        'session data is kept. This is what you call after a login so that a',
        'session token known before login cannot be reused after it',
        '(session fixation).',
        '',
        'token now: (will be minted on save)',
      ].join('\n'),
    };
  }

  if (kind === 'destroy') {
    const destroyed = sm.destroy(res);
    req.__session.data = {};
    req.__session.token = '';
    req.__session.isNew = true;
    req.__session.dirty = false;
    return {
      status: 200,
      label: 'session destroyed',
      text: [
        'err := app.sessionManager.Destroy(r.Context())',
        '',
        'Set-Cookie: ' + destroyed,
        '',
        'The row is deleted from the sessions table and the cookie is expired.',
        'That is logout: the token stops working, so the data behind it is',
        'unreachable even if someone kept a copy.',
      ].join('\n'),
    };
  }

  if (kind === 'rows') {
    const rows = sm.table.all();
    const now = Date.now();
    const lines = ['SELECT token, data, expiry FROM sessions;', ''];
    if (!rows.length) lines.push('Empty set (0.00 sec)');
    rows.forEach((r, i) => {
      lines.push(`${i + 1}. token  ${r.token}`);
      lines.push(`   data   ${JSON.stringify(r.data)}`);
      lines.push(`   expiry in ${Math.max(0, Math.round((r.expiry - now) / 60000))} min`);
      lines.push('');
    });
    lines.push('Lifetime: ' + sm.Lifetime / 1000 + 's   Cookie: ' + JSON.stringify(sm.Cookie));
    return { status: 200, label: rows.length + ' row(s)', text: lines.join('\n') };
  }

  if (kind === 'expire') {
    // Force the current session's row to be already expired, then let the
    // sweep do its work — the equivalent of waiting out the Lifetime.
    const token = req.__session.token;
    const row = token ? sm.table.get(token) : null;
    if (row) row.expiry = Date.now() - 1000;
    const swept = sm.table.deleteExpired();
    req.__session.data = {};
    req.__session.token = '';
    req.__session.isNew = true;
    return {
      status: 200,
      label: 'session expired',
      text: [
        'UPDATE sessions SET expiry = NOW() - 1 SECOND WHERE token = ?',
        'DELETE FROM sessions WHERE expiry < NOW()',
        '',
        'swept ' + swept + ' row(s); ' + sm.table.all().length + ' remain.',
        '',
        'The cookie is still in the browser, but the token no longer matches a',
        'row, so the next request loads an empty session and mints a new one.',
        'Nothing errors — the user simply is not logged in any more.',
      ].join('\n'),
    };
  }

  if (kind === 'isolated') {
    // Two tokens, two rows: prove that data written against one cookie is
    // invisible to another. Simulated, because the demo has one browser.
    const a = new session.Table();
    const b = new session.Table();
    const t1 = session.newToken();
    const t2 = session.newToken();
    a.insert(t1, Date.now() + 3600000);
    b.insert(t2, Date.now() + 3600000);
    a.get(t1).data = { flash: 'Snippet successfully created!' };
    b.get(t2).data = {};
    return {
      status: 200,
      label: 'two sessions, isolated',
      text: [
        'Two browsers, two cookies, two rows.',
        '',
        'browser A  token ' + t1.slice(0, 12) + '…   data ' + JSON.stringify(a.get(t1).data),
        'browser B  token ' + t2.slice(0, 12) + '…   data ' + JSON.stringify(b.get(t2).data),
        '',
        'A looks up its token and finds the flash message. B looks up a',
        'different token and finds nothing. The isolation is not a rule the',
        'application enforces — it falls out of the token being long and',
        'random. Guessing another user\'s token is a 2^256 search.',
        '',
        'This is also why the data lives in the table and not in the cookie:',
        'a cookie is a value the client can edit. A token is a claim the',
        'client can only present.',
      ].join('\n'),
    };
  }

  if (kind === 'create-flash') {
    // The real handler path, but without needing a POSTed form: insert and set.
    const [id, err] = db.model.Insert(
      String(payload.title || 'The wren'),
      String(payload.content || 'The wren\nEarns his living\nNoiselessly.\n\n- Kobayashi Issa'),
      Number(payload.expires || 365));
    if (err) return { status: 500, label: 'insert failed', text: String(err) };
    sm.Put(req, 'flash', 'Snippet successfully created!');
    return {
      status: 303,
      label: '303 See Other → /newsnippet/view/' + id,
      text: [
        'POST /newsnippet/create',
        '',
        'app.snippets.Insert(...)              -> id ' + id,
        'app.sessionManager.Put(r.Context(), "flash", "Snippet successfully created!")',
        'http.Redirect(w, r, "/newsnippet/view/' + id + '", http.StatusSeeOther)',
        '',
        'Now load /newsnippet/view/' + id + ' with the same cookie: the message',
        'is popped from the session and rendered inside the dark bar above the',
        'snippet. Load it again and the bar is gone.',
        '',
        'There is a working form at /newsnippet/create if you want to do this',
        'by hand — it is the same handler.',
      ].join('\n'),
    };
  }

  return { status: 400, label: 'unknown demo', text: 'unknown demo kind: ' + kind };
}

module.exports = { sessionsPage, state, demo };
