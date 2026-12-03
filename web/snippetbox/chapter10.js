'use strict';

/*
 * Chapter 10 of "Let's Go": security improvements.
 *
 *   /security                      the chapter's playground page
 *   /api/security/cert             generate_cert.go, in two stages
 *   /api/security/tlsconfig        tls.Config — curves, versions, cipher suites
 *   /api/security/timeout          a real slow client against a real listener
 *   /api/security/plainhttp        a real HTTP request to a real TLS listener
 *
 * The two probes open sockets, because the chapter's claims about them are
 * claims about what happens on the wire, not about what a function returns.
 */

const chapter10ui = require('./chapter10ui');
const tlsinfo = require('./tlsinfo');

function jsonSend(res, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length });
  res.end(buf);
  return true;
}

function handle(req, res, url, app, db) {
  const p = url.pathname;

  if (p === '/security' || p === '/security/') {
    const buf = Buffer.from(chapter10ui.indexPage(), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  if (p === '/api/security/cert') {
    return jsonSend(res, tlsinfo.certReport());
  }

  if (p === '/api/security/plainhttp') {
    tlsinfo.plainHttpToHttps().then((r) => jsonSend(res, r));
    return true;
  }

  if (p.startsWith('/api/security/') && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { payload = {}; }
      try {
        if (p === '/api/security/tlsconfig') {
          return jsonSend(res, tlsinfo.tlsConfigReport(payload));
        }
        if (p === '/api/security/timeout') {
          tlsinfo.timeoutProbe({
            readTimeoutMs: Number(payload.readTimeoutMs || 0),
            idleTimeoutMs: Number(payload.idleTimeoutMs || 0),
          }).then((r) => jsonSend(res, r));
          return true;
        }
      } catch (err) {
        return jsonSend(res, { ok: false, text: String(err.message) });
      }
      return jsonSend(res, { ok: false, text: 'unknown endpoint' });
    });
    return true;
  }

  return false;
}

module.exports = { handle, tlsinfo };
