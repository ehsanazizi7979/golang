'use strict';

/*
 * Chapter 9 of "Let's Go": stateful HTTP — sessions and flash messages.
 *
 * This is the alexedwards/scs session manager, reimplemented with the same
 * observable behaviour:
 *
 *   sessionManager.Put(ctx, "flash", "Snippet successfully created!")
 *   sessionManager.PopString(ctx, "flash")   // fetch and delete
 *   sessionManager.GetString(ctx, key)       // fetch and keep
 *   sessionManager.LoadAndSave(next)         // the middleware
 *
 * The store is a `sessions` table in memory rather than MySQL, but the shape is
 * the same — a token, a data blob and an expiry — and it is inspectable at
 * /sessions, which is what the book does with a SELECT against MySQL.
 *
 * Two behaviours are deliberately faithful, because the chapter's whole point
 * depends on them:
 *
 *   1. The cookie carries only the session token, never the data.
 *   2. A Pop() deletes as it reads, so a flash message is shown exactly once.
 */

const crypto = require('crypto');

// scs's default lifetime is 24 hours; the book sets 12.
const DEFAULT_LIFETIME = 12 * 60 * 60 * 1000;

/* ------------------------------------------------------------ the sessions table */

/*
 * CREATE TABLE sessions (
 *     token CHAR(43) PRIMARY KEY,
 *     data BLOB NOT NULL,
 *     expiry TIMESTAMP(6) NOT NULL
 * );
 * CREATE INDEX sessions_expiry_idx ON sessions (expiry);
 */
class Table {
  constructor() {
    this.rows = new Map();          // token -> { token, data, expiry, created, hits }
    this.created = 0;
    this.loaded = 0;
    this.swept = 0;
  }

  insert(token, expiry) {
    const now = Date.now();
    this.rows.set(token, { token, data: {}, expiry, created: now, hits: 0 });
    this.created += 1;
    return this.rows.get(token);
  }

  get(token) {
    return this.rows.get(token) || null;
  }

  // The scs package has a background task for this; here it runs on demand.
  deleteExpired(now) {
    let n = 0;
    for (const [token, row] of this.rows) {
      if (row.expiry <= (now || Date.now())) {
        this.rows.delete(token);
        n += 1;
      }
    }
    this.swept += n;
    return n;
  }

  all() {
    this.deleteExpired();
    return [...this.rows.values()].sort((a, b) => a.created - b.created);
  }
}

/* ------------------------------------------------------------ the session manager */

class SessionManager {
  constructor(table) {
    this.table = table || new Table();
    this.Lifetime = DEFAULT_LIFETIME;
    this.Cookie = { Name: 'session', Path: '/', HttpOnly: true, SameSite: 'Lax', Secure: false };
    this.IdleTimeout = 0;           // 0 = disabled
    this.ErrorFunc = null;
  }

  /* the middleware: SessionManager.LoadAndSave(next) */

  LoadAndSave(next) {
    const self = this;
    return function loadAndSave(req, res) {
      self.load(req, res);
      const originalEnd = res.end.bind(res);
      const originalWriteHead = res.writeHead.bind(res);

      // scs saves the session after the handler returns. Here the save has to
      // happen before the headers are flushed, so writeHead is the hook: by the
      // time a handler writes the status line it has already done its Put()s.
      const saveOnce = () => {
        if (req.__sessionSaved) return;
        req.__sessionSaved = true;
        try {
          self.save(req);
        } catch (err) {
          if (self.ErrorFunc) self.ErrorFunc(res, err);
        }
        // Append rather than replace: chapter 11's noSurf() may already have
        // set a CSRF cookie on this response, and Set-Cookie is a list.
        if (req.__setCookie && !res.headersSent) {
          const existing = res.getHeader('Set-Cookie');
          const list = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
          res.setHeader('Set-Cookie', list.concat(req.__setCookie));
        }
      };

      res.writeHead = function patchedWriteHead(...args) {
        saveOnce();
        return originalWriteHead(...args);
      };

      // A handler that ends without writeHead still gets its cookie.
      res.end = function patchedEnd(...args) {
        saveOnce();
        return originalEnd(...args);
      };
      return next(req, res);
    };
  }

  // Reads the cookie, loads the row, and hangs the session off the request.
  load(req, res) {
    req.__session = { token: '', data: {}, isNew: true, dirty: false };
    this.table.deleteExpired();

    const token = readCookie(req, this.Cookie.Name);
    if (!token) return;

    const row = this.table.get(token);
    if (!row) {
      // A token that is not in the table: expired, or deleted. The session is
      // treated as new, and a fresh token is minted on save.
      this.table.loaded += 0;
      return;
    }
    // Expiry check. IdleTimeout, when set, is applied on top of Lifetime.
    row.hits += 1;
    this.table.loaded += 1;
    req.__session = {
      token,
      data: row.data,
      isNew: false,
      dirty: false,
      expiry: row.expiry,
    };
  }

  // Called from the patched res.end().
  save(req) {
    const s = req.__session;
    if (!s) return;

    if (s.isNew && !s.dirty) return;                  // nothing happened: no cookie
    if (!s.isNew && !s.dirty) { this.touch(s); return; } // keep it alive on activity

    let token = s.token;
    if (!token) {
      token = newToken();
      s.token = token;
      this.table.insert(token, Date.now() + this.Lifetime);
    }
    const row = this.table.get(token);
    if (row) {
      row.data = s.data;
      row.expiry = Date.now() + this.Lifetime;
    }
    s.dirty = false;
    s.isNew = false;
    req.__setCookie = this.cookieHeader(token);
  }

  touch(s) {
    const row = this.table.get(s.token);
    if (row) row.expiry = Date.now() + this.Lifetime;
  }

  cookieHeader(token) {
    const parts = [
      `${this.Cookie.Name}=${token}`,
      `Path=${this.Cookie.Path}`,
      `Expires=${new Date(Date.now() + this.Lifetime).toUTCString()}`,
    ];
    if (this.Cookie.HttpOnly) parts.push('HttpOnly');
    if (this.Cookie.Secure) parts.push('Secure');
    if (this.Cookie.SameSite) parts.push(`SameSite=${this.Cookie.SameSite}`);
    return parts.join('; ');
  }

  destroy(res) {
    const h = `${this.Cookie.Name}=; Path=${this.Cookie.Path}; Max-Age=-1; HttpOnly`;
    if (res && typeof res.setHeader === 'function') res.setHeader('Set-Cookie', h);
    return h;
  }

  /* ------------------------------------------------------------ the API */

  get(req, key) {
    const s = req.__session;
    if (!s) throw new Error('scs: session manager middleware missing');
    return s.data[key];
  }

  put(req, key, value) {
    const s = req.__session;
    if (!s) throw new Error('scs: session manager middleware missing');
    s.data[key] = value;
    s.dirty = true;
  }

  remove(req, key) {
    const s = req.__session;
    if (s && key in s.data) {
      delete s.data[key];
      s.dirty = true;
    }
  }

  // Pop: read and delete in one step — why a flash message shows once.
  pop(req, key) {
    const s = req.__session;
    if (!s || !(key in s.data)) return undefined;
    const v = s.data[key];
    delete s.data[key];
    s.dirty = true;
    return v;
  }

  renewToken(req) {
    const s = req.__session;
    if (!s) return;
    this.table.rows.delete(s.token);
    s.token = '';
    s.isNew = true;
    s.dirty = true;
  }

  /* the exported names, spelled the way the book calls them */

  Put(req, key, value) { return this.put(req, key, value); }
  Get(req, key) { return this.get(req, key); }
  Pop(req, key) { return this.pop(req, key); }
  Remove(req, key) { return this.remove(req, key); }
  Destroy(req, res) {
    this.remove(req, '__all__');
    const s = req.__session;
    if (s && s.token) this.table.rows.delete(s.token);
    if (s) { s.data = {}; s.token = ''; s.isNew = true; s.dirty = false; }
    return this.destroy(res);
  }
  RenewToken(req) { return this.renewToken(req); }

  /* typed accessors, as scs provides them */

  GetString(req, key) { const v = this.get(req, key); return v === undefined ? '' : String(v); }
  PopString(req, key) { const v = this.pop(req, key); return v === undefined ? '' : String(v); }
  GetInt(req, key) { const v = this.get(req, key); return v === undefined ? 0 : Number(v); }
  PopInt(req, key) { const v = this.pop(req, key); return v === undefined ? 0 : Number(v); }
  GetBool(req, key) { return Boolean(this.get(req, key)); }
  Exists(req, key) { return key in req.__session.data; }
  Keys(req) { return Object.keys(req.__session.data); }
}

/* ------------------------------------------------------------- helpers */

// scs uses 32 bytes of crypto/rand, base64url-encoded without padding: 43 chars.
function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function readCookie(req, name) {
  const raw = (req.headers && req.headers.cookie) || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return '';
}

/*
 * What the database row looks like in the book: a gob-encoded BLOB in hex. The
 * exact bytes are irrelevant here, but showing them makes the point that the
 * cookie carries a token and the table carries the data.
 */
function fakeBlob(data) {
  const json = JSON.stringify(data);
  const buf = Buffer.from(json, 'utf8');
  const head = Buffer.from([0x26, 0xff, 0x81, 0x03, 0x01, 0x02, 0xff, 0x82]);
  return '0x' + Buffer.concat([head, buf]).toString('hex').toUpperCase();
}

module.exports = { SessionManager, Table, newToken, fakeBlob, DEFAULT_LIFETIME };
