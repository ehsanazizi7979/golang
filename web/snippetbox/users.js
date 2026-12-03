'use strict';

/*
 * Chapter 11 of "Let's Go": the users model, and bcrypt.
 *
 * The book's DDL, reproduced as an in-memory table:
 *
 *   CREATE TABLE users (
 *       id              INTEGER      NOT NULL PRIMARY KEY AUTO_INCREMENT,
 *       name            VARCHAR(255) NOT NULL,
 *       email           VARCHAR(255) NOT NULL,
 *       hashed_password CHAR(60)     NOT NULL,
 *       created         DATETIME     NOT NULL
 *   );
 *   ALTER TABLE users ADD CONSTRAINT users_uc_email UNIQUE (email);
 *
 * hashed_password is CHAR(60) because a bcrypt hash is *always* exactly 60
 * characters — never 59, never 61. That is why the column can be fixed-width.
 *
 * ---------------------------------------------------------------------------
 * On the hashing itself
 *
 * There is no golang.org/x/crypto/bcrypt here, so `GenerateFromPassword` below
 * is a stand-in that is faithful in every respect the chapter cares about:
 *
 *   - the output is a 60-character string in bcrypt's own format,
 *     $2a$<cost>$<22-char salt><31-char digest>, so it fits CHAR(60) exactly;
 *   - the cost parameter really does control the work: 2^cost iterations of
 *     PBKDF2-HMAC-SHA256 where bcrypt would run 2^cost EksBlowfish key setups;
 *   - verification is a constant-time comparison, and a wrong password returns
 *     the same ErrMismatchedHashAndPassword a real bcrypt would.
 *
 * It is NOT bcrypt, and a hash from here will not verify against real bcrypt.
 * The chapter's argument — never store the plain text, always compare hashes,
 * and make each hash expensive to compute — is what is being demonstrated.
 */

const crypto = require('crypto');

/* ------------------------------------------------------------- the errors */

/*
 * internal/models/errors.go
 *
 *   var (
 *       ErrNoRecord           = errors.New("models: no matching record found")
 *       ErrInvalidCredentials = errors.New("models: invalid credentials")
 *       ErrDuplicateEmail     = errors.New("models: duplicate email")
 *   )
 */
const ErrNoRecord = new Error('models: no matching record found');
ErrNoRecord.sentinel = 'ErrNoRecord';

const ErrInvalidCredentials = new Error('models: invalid credentials');
ErrInvalidCredentials.sentinel = 'ErrInvalidCredentials';

const ErrDuplicateEmail = new Error('models: duplicate email');
ErrDuplicateEmail.sentinel = 'ErrDuplicateEmail';

// errors.Is(), for the sentinels above.
function is(err, target) {
  return Boolean(err) && err === target;
}

/* ------------------------------------------------------- bcrypt, nearly */

// bcrypt's alphabet: ./A-Za-z0-9
const ALPHABET = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function bcryptB64(buf, chars) {
  const std = buf.toString('base64');                       // A-Za-z0-9+/
  let out = '';
  for (const ch of std) {
    if (ch === '=') break;
    out += ch === '+' ? '.' : ch === '/' ? '/' : ch;
    if (out.length === chars) break;
  }
  return out;
}

// The digest: 2^cost rounds, so the cost parameter really does cost. bcrypt at
// cost 12 does 4096 key setups; the multiplier here is chosen so the work lands
// in the same order of magnitude — roughly 150ms at cost 12, and negligible at
// cost 4 — which is what makes the trade-off visible rather than theoretical.
function derive(password, salt, cost) {
  const iterations = Math.pow(2, cost) * 256;
  return crypto.pbkdf2Sync(Buffer.from(String(password), 'utf8'), salt, iterations, 23, 'sha256');
}

/**
 * bcrypt.GenerateFromPassword([]byte(password), 12)
 *
 * Returns a 60-character hash: $2a$12$ + 22-char salt + 31-char digest.
 */
function GenerateFromPassword(password, cost) {
  const c = Math.min(31, Math.max(4, Number(cost) || 12));
  const salt = crypto.randomBytes(16);
  const saltStr = bcryptB64(salt, 22);
  const digest = derive(password, Buffer.from(saltStr, 'utf8'), c);
  const hash = `$2a$${String(c).padStart(2, '0')}$${saltStr}${bcryptB64(digest, 31)}`;
  // The invariant the CHAR(60) column depends on.
  if (hash.length !== 60) throw new Error(`bcrypt: hash is ${hash.length} chars, expected 60`);
  return hash;
}

const ErrMismatchedHashAndPassword = new Error('crypto/bcrypt: hashedPassword is not the hash of the given password');
ErrMismatchedHashAndPassword.sentinel = 'ErrMismatchedHashAndPassword';

/**
 * bcrypt.CompareHashAndPassword(hash, []byte(password))
 *
 * nil when the password matches, an error when it does not.
 */
function CompareHashAndPassword(hashedPassword, password) {
  const hash = Buffer.isBuffer(hashedPassword) ? hashedPassword.toString('utf8') : String(hashedPassword);
  const m = /^\$2[abxy]?\$(\d{2})\$(.{53})$/.exec(hash);
  if (!m) return new Error('crypto/bcrypt: hashedSecret too short to be a bcrypted password');
  const cost = Number(m[1]);
  const saltStr = m[2].slice(0, 22);
  const want = m[2].slice(22);
  const got = bcryptB64(derive(password, Buffer.from(saltStr, 'utf8'), cost), 31);
  const a = Buffer.from(want, 'utf8');
  const b = Buffer.from(got, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return ErrMismatchedHashAndPassword;
  }
  return null;
}

/* --------------------------------------------------------------- the table */

/*
 * The rows, with a UNIQUE constraint on email — which is what turns a second
 * signup with the same address into an error rather than a duplicate user.
 */
class Table {
  constructor(rows) {
    this.rows = rows || [];
    this.nextID = this.rows.reduce((n, r) => Math.max(n, r.id), 0) + 1;
    this.inserted = 0;
    this.rejected = 0;
    this.authAttempts = 0;
    this.authFailures = 0;
    // 12.2: every IsAuthenticated check is a round trip to the database in the
    // book, so the number of them is the number of queries the middleware saves
    // or costs. The demo shows this count.
    this.existsCalls = 0;
  }

  all() {
    return [...this.rows].sort((a, b) => a.id - b.id);
  }

  byEmail(email) {
    const needle = String(email || '').toLowerCase();
    return this.rows.find((r) => r.email.toLowerCase() === needle) || null;
  }

  byID(id) {
    return this.rows.find((r) => r.id === Number(id)) || null;
  }

  insert(name, email, password) {
    // UTC_TIMESTAMP(), as the book's INSERT uses.
    const created = new Date();
    created.setMilliseconds(0);
    const row = {
      id: this.nextID,
      name,
      email,
      hashed_password: GenerateFromPassword(password, 12),
      created,
    };
    this.nextID += 1;
    this.rows.push(row);
    this.inserted += 1;
    return row;
  }
}

/* ------------------------------------------------------------ the UserModel */

/*
 *   type UserModel struct { DB *sql.DB }
 *
 *   func (m *UserModel) Insert(name, email, password string) error
 *   func (m *UserModel) Authenticate(email, password string) (int, error)
 *   func (m *UserModel) Exists(id int) (bool, error)
 */
class UserModel {
  constructor(table) {
    this.table = table || new Table();
  }

  /**
   * Insert hashes the password, then inserts. A duplicate email is reported as
   * ErrDuplicateEmail, not as a raw driver error — that translation is the
   * whole reason this method is interesting.
   */
  Insert(name, email, password) {
    // The UNIQUE constraint on users.email. In MySQL this comes back as
    // ERROR 1062 (ER_DUP_ENTRY) naming users_uc_email; here it is caught at the
    // same point in the flow, before the INSERT.
    if (this.table.byEmail(email)) {
      this.table.rejected += 1;
      return [ErrDuplicateEmail, {
        number: 1062,
        message: `Error 1062: Duplicate entry '${email}' for key 'users.users_uc_email'`,
      }];
    }
    const row = this.table.insert(name, email, password);
    return [null, { id: row.id, row }];
  }

  /**
   * Authenticate does two things: fetch the hash for the email, then compare it
   * with the plain-text password. Both failures return the same error, so the
   * caller cannot tell "no such email" from "wrong password" — and neither can
   * an attacker enumerating addresses.
   */
  Authenticate(email, password) {
    this.table.authAttempts += 1;
    const row = this.table.byEmail(email);
    if (!row) {
      this.table.authFailures += 1;
      return [0, ErrInvalidCredentials, 'sql.ErrNoRows → ErrInvalidCredentials'];
    }
    if (CompareHashAndPassword(row.hashed_password, password)) {
      this.table.authFailures += 1;
      return [0, ErrInvalidCredentials, 'bcrypt.ErrMismatchedHashAndPassword → ErrInvalidCredentials'];
    }
    return [row.id, null, 'match'];
  }

  /*
   * 12.2 rewrites Exists() so it can answer the question the middleware needs:
   * does this id belong to a user who still exists? The book's SQL is
   *
   *   SELECT EXISTS(SELECT true FROM users WHERE id = ?)
   *
   * which returns one row containing true or false — never sql.ErrNoRows, so
   * there is no "not found" case to handle separately.
   */
  Exists(id) {
    this.table.existsCalls += 1;
    return [Boolean(this.table.byID(id)), null];
  }
}

/* --------------------------------------------------------------- the seed */

// The account the book creates by hand in section 11.3, so the login form has
// something to log in with. Password: pa$$word
function seed() {
  const t = new Table();
  const created = new Date();
  created.setMilliseconds(0);
  t.rows.push({
    id: 1,
    name: 'Bob Jones',
    email: 'bob@example.com',
    hashed_password: GenerateFromPassword('pa$$word', 12),
    created,
  });
  t.nextID = 2;
  return t;
}

module.exports = {
  Table,
  UserModel,
  seed,
  GenerateFromPassword,
  CompareHashAndPassword,
  ErrNoRecord,
  ErrInvalidCredentials,
  ErrDuplicateEmail,
  ErrMismatchedHashAndPassword,
  is,
};
