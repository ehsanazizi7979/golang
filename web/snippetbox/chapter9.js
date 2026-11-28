'use strict';

/*
 * Chapter 9 of "Let's Go": stateful HTTP.
 *
 *   GET  /newsnippets            home, behind the session middleware
 *   GET  /newsnippet/view/:id    the view page — where the flash message appears
 *   GET  /newsnippet/create      the form
 *   POST /newsnippet/create      insert, Put() a flash message, 303
 *   GET  /sessions               the sessions table, as MySQL would show it
 *   GET  /api/session/state      what the current cookie's session holds
 *   POST /api/session/*          the demo API for the summary page
 *
 * The routes are wrapped in the `dynamic` chain — sessionManager.LoadAndSave
 * only — while /static keeps just the standard chain, exactly as in the book:
 *
 *   dynamic  := alice.New(app.sessionManager.LoadAndSave)
 *   standard := alice.New(app.recoverPanic, app.logRequest, secureHeaders)
 *   return standard.Then(router)
 */

const chapter5 = require('./chapter5');
const forms = require('./forms');
const session = require('./session');
const chapter9ui = require('./chapter9ui');

const UI_ROOT = chapter5.UI_ROOT;
const CACHE = () => chapter5.newTemplateCache(UI_ROOT);

/* ------------------------------------------------------------ templateData */

/*
 * 9.3: newTemplateData() pops the flash message for every page. Handlers stop
 * passing it around, and the message survives exactly one render.
 */
function templateData(app, req, extra) {
  return chapter5.templateData(Object.assign({
    Flash: app.sessionManager.PopString(req, 'flash'),
  }, extra || {}));
}

/* ---------------------------------------------------------------- handlers */

function home(app, db, req, res) {
  const [rows, err] = db.model.Latest();
  if (err) { app.serverError(res, err); return true; }
  const data = templateData(app, req, { Snippets: rows.map(chapter5.decorate) });
  chapter5.render(app, res, 200, 'home.tmpl', data, CACHE());
  return true;
}

function snippetView(app, db, req, res, id) {
  const [row, err] = db.model.Get(id);
  if (err) { app.notFound(res); return true; }
  const data = templateData(app, req, { Snippet: chapter5.decorate(row) });
  chapter5.render(app, res, 200, 'view.tmpl', data, CACHE());
  return true;
}

function snippetCreate(app, req, res) {
  const form = forms.newSnippetCreateForm();
  form.Expires = 365;
  const data = templateData(app, req, { Form: form });
  chapter5.render(app, res, 200, 'create.tmpl', data, CACHE());
  return true;
}

function snippetCreatePost(app, db, req, res, body, contentType) {
  let values;
  try {
    values = forms.parseForm(body, contentType, forms.DEFAULT_MAX_MEMORY);
  } catch (err) {
    app.clientError(res, 400);
    return true;
  }

  const form = forms.newSnippetCreateForm();
  try {
    app.formDecoder.Decode(form, values);
  } catch (err) {
    app.clientError(res, 400);
    return true;
  }

  forms.validate(form);
  if (!form.Valid()) {
    const data = templateData(app, req, { Form: form });
    chapter5.render(app, res, 422, 'create.tmpl', data, CACHE());
    return true;
  }

  const [id, err] = db.model.Insert(form.Title, form.Content, form.Expires);
  if (err) { app.serverError(res, err); return true; }

  // 9.3: the one new line. Put() a string under the key "flash".
  app.sessionManager.Put(req, 'flash', 'Snippet successfully created!');
  app.infoLog.Printf('flash queued for the next request (session %s)',
    req.__session && req.__session.token ? req.__session.token.slice(0, 8) + '…' : '(new)');

  res.writeHead(303, { Location: `/newsnippet/view/${id}`, 'Content-Length': 0 });
  res.end();
  return true;
}

/* ---------------------------------------------------------------- dispatcher */

function handle(req, res, url, app, db) {
  const p = url.pathname;

  // Static files are NOT session-wrapped in the book, and are not here either.
  if (p === '/sessions') {
    // Reading the table needs no session of its own, but showing which row is
    // yours does — so it goes through the middleware too.
    const chain = app.sessionManager.LoadAndSave((rq, rs) => {
      send(rs, 200, chapter9ui.sessionsPage(app, rq));
    });
    chain(req, res);
    return true;
  }

  // The demo API needs a session too, so it goes behind the same middleware.
  const isApi = p === '/api/session/state' || p.startsWith('/api/session/');
  const isDynamic = isApi
    || p === '/newsnippets' || p === '/newsnippet' || p === '/newsnippet/'
    || p === '/newsnippet/create'
    || /^\/newsnippet\/view\/\d+$/.test(p);

  if (!isDynamic) return false;

  // The dynamic chain: sessionManager.LoadAndSave only.
  const inner = (rq, rs) => {
    if (isApi) {
      if (p === '/api/session/state') {
        jsonSend(rs, chapter9ui.state(app, rq, db));
        return true;
      }
      let body = '';
      rq.on('data', (c) => { body += c; });
      rq.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
        // /api/session/demo/:kind — the kind is the last path segment.
        const kind = p.slice('/api/session/'.length).replace(/^demo\//, '');
        try {
          jsonSend(rs, chapter9ui.demo(app, rq, rs, db, kind, payload));
        } catch (err) {
          jsonSend(rs, { status: 500, label: 'error', text: String(err.message) });
        }
      });
      return true;
    }
    if (p === '/newsnippet/create' && rq.method === 'GET') return snippetCreate(app, rq, rs);
    if (p === '/newsnippet/create' && rq.method === 'POST') {
      let body = '';
      rq.on('data', (c) => { body += c; if (body.length > 12e6) rq.destroy(); });
      rq.on('end', () => {
        try {
          snippetCreatePost(app, db, rq, rs, body, rq.headers['content-type']);
        } catch (err) {
          app.serverError(rs, err);
        }
      });
      return true;
    }
    if (p === '/newsnippet' || p === '/newsnippet/' || p === '/newsnippets') return home(app, db, rq, rs);
    const m = /^\/newsnippet\/view\/(\d+)$/.exec(p);
    if (m) return snippetView(app, db, rq, rs, Number(m[1]));
    return false;
  };

  const chain = app.sessionManager.LoadAndSave((rq, rs) => {
    const handled = inner(rq, rs);
    if (!handled) app.notFound(rs);
  });
  chain(req, res);
  return true;
}

/* ------------------------------------------------------------------ helpers */

function send(res, status, body) {
  const buf = Buffer.from(body, 'utf8');
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
  res.end(buf);
  return true;
}

function jsonSend(res, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
  res.end(buf);
  return true;
}

module.exports = { handle, templateData, session };
