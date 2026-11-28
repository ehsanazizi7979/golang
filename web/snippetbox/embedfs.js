'use strict';

/*
 * Chapter 13 of "Let's Go": optional Go features.
 *
 * 13.1 is file embedding, and the honest way to demonstrate it is not to
 * describe embed.FS but to build one — an in-memory filesystem populated at
 * startup from the ui/ directory, with the same rules the Go compiler applies
 * to //go:embed directives. Then the demo can answer "what would this binary
 * actually contain?" by listing it.
 *
 * What is faithful, and why each one matters in the book:
 *
 *   - The filesystem is a snapshot. Files are read once, at "compile time",
 *     into buffers. Deleting the originals from disk does not affect the
 *     embedded copy, which is the entire selling point.
 *   - Directories are embedded recursively, but files whose names begin with
 *     '.' or '_' are skipped unless the directive uses the all: prefix.
 *   - Paths may not contain . or .., and may not begin or end with /.
 *   - The filesystem is rooted at the directory containing the directive, so
 *     ui/efs.go with //go:embed "html" "static" produces a filesystem whose
 *     root holds html/ and static/.
 *   - The path separator is always a forward slash, even on Windows.
 *   - fs.Glob() matches against paths inside that rooted filesystem.
 */

const fs = require('fs');
const path = require('path');

/* --------------------------------------------------------- path validation */

/*
 * The compiler's rules for a //go:embed pattern, as errors you could actually
 * see. The book states four of them; this checks all four.
 */
function validatePattern(pattern) {
  const p = String(pattern);
  const problems = [];

  if (p === '') problems.push('pattern cannot be empty');
  if (p.startsWith('/')) problems.push('pattern must not begin with /');
  if (p.endsWith('/')) problems.push('pattern must not end with /');
  if (/(^|\/)\.\.(\/|$)/.test(p)) problems.push('pattern must not contain .. elements');
  if (/(^|\/)\.(\/|$)/.test(p)) problems.push('pattern must not contain . elements');
  if (p.includes('\\')) problems.push('pattern must use forward slashes, not backslashes');
  if (/^[a-zA-Z]:/.test(p)) problems.push('pattern must be relative, not absolute');

  return problems;
}

/* ---------------------------------------------------------------- embed.FS */

/*
 * An embed.FS: a read-only tree of files, held in memory. Not a view onto the
 * disk — a copy of it, taken once.
 */
class EmbedFS {
  constructor() {
    this.files = new Map();   // 'html/pages/home.tmpl' -> Buffer
    this.dirs = new Set();    // every directory, including the root ''
    this.dirs.add('');
    this.patterns = [];       // the patterns this FS was built from
    this.builtAt = new Date();
    this.bytes = 0;
    this.skipped = [];        // names beginning with . or _ that were left out
  }

  /* ---- the //go:embed directive ---- */

  /*
   * build(root, patterns) — what the compiler does for
   *
   *     //go:embed "html" "static"
   *     var Files embed.FS
   *
   * `root` is the directory containing the source file with the directive.
   */
  static build(root, patterns) {
    const efs = new EmbedFS();
    efs.patterns = patterns.slice();

    for (const raw of patterns) {
      const problems = validatePattern(raw);
      if (problems.length) {
        const err = new Error(`go:embed ${raw}: ${problems.join('; ')}`);
        err.isDirectiveError = true;
        throw err;
      }

      const allPrefix = raw.startsWith('all:');
      const cleaned = allPrefix ? raw.slice(4) : raw;
      const target = path.join(root, cleaned);

      if (!fs.existsSync(target)) {
        const err = new Error(`go:embed ${raw}: no matching files found`);
        err.isDirectiveError = true;
        throw err;
      }

      const stat = fs.statSync(target);
      if (stat.isDirectory()) {
        efs.addDirDeep(target, cleaned.replace(/\/+$/, ''), allPrefix);
      } else {
        efs.addFile(target, cleaned);
      }
    }
    return efs;
  }

  addFile(abs, rel) {
    const name = path.basename(rel);
    // Hidden and underscore-prefixed files are excluded unless all: is used.
    if (!this.__allPrefix && (name.startsWith('.') || name.startsWith('_'))) {
      this.skipped.push(rel);
      return;
    }
    const buf = fs.readFileSync(abs);
    this.files.set(rel, buf);
    this.bytes += buf.length;
    // Register every parent directory.
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      this.dirs.add(parts.slice(0, i).join('/'));
    }
  }

  addDirDeep(abs, rel, allPrefix) {
    const previous = this.__allPrefix;
    this.__allPrefix = allPrefix || previous;
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch (err) {
      this.__allPrefix = previous;
      return;
    }
    for (const entry of entries) {
      const childAbs = path.join(abs, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        this.addDirDeep(childAbs, childRel, allPrefix);
      } else if (entry.isFile()) {
        this.addFile(childAbs, childRel);
      }
    }
    this.__allPrefix = previous;
  }

  /* ---- fs.FS ---- */

  // fs.ValidPath: no leading slash, no . or .. elements, no empty elements.
  static validPath(name) {
    if (typeof name !== 'string' || name === '') return false;
    if (name === '.') return true;
    if (name.startsWith('/') || name.endsWith('/')) return false;
    return name.split('/').every((el) => el !== '' && el !== '.' && el !== '..');
  }

  /** Open returns a file, or throws the not-exist error fs.FS uses. */
  Open(name) {
    if (!EmbedFS.validPath(name)) {
      throw new Error(`open ${name}: invalid argument`);
    }
    if (name === '.') return { name, isDir: true, entries: () => this.ReadDir('.') };
    if (this.files.has(name)) {
      const buf = this.files.get(name);
      return {
        name,
        isDir: false,
        data: buf,
        bytes: () => buf,
        stat: () => ({ name: path.basename(name), size: buf.length, isDir: false }),
      };
    }
    if (this.dirs.has(name)) {
      return { name, isDir: true, entries: () => this.ReadDir(name) };
    }
    throw new Error(`open ${name}: file does not exist`);
  }

  /** ReadFile, as fs.ReadFile(ui.Files, name) would. */
  ReadFile(name) {
    const f = this.Open(name);
    if (f.isDir) throw new Error(`read ${name}: is a directory`);
    return f.data;
  }

  /** ReadDir lists one directory, sorted by name like fs.ReadDir. */
  ReadDir(dir) {
    const prefix = dir === '.' ? '' : dir;
    const out = [];
    const seen = new Set();
    for (const name of this.files.keys()) {
      if (!name.startsWith(prefix ? prefix + '/' : '')) continue;
      const rest = name.slice(prefix ? prefix.length + 1 : 0);
      const head = rest.split('/')[0];
      if (seen.has(head)) continue;
      seen.add(head);
      out.push({ name: head, isDir: rest.includes('/'), size: rest.includes('/') ? 0 : this.files.get(name).length });
    }
    for (const d of this.dirs) {
      if (!d || d === prefix) continue;
      if (!d.startsWith(prefix ? prefix + '/' : '')) continue;
      const rest = d.slice(prefix ? prefix.length + 1 : 0);
      if (rest.includes('/')) continue;
      if (seen.has(rest)) continue;
      seen.add(rest);
      out.push({ name: rest, isDir: true, size: 0 });
    }
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** fs.Glob, with Go's single-'*'-per-element semantics. */
  Glob(pattern) {
    const re = globToRegex(pattern);
    return [...this.files.keys()].filter((n) => re.test(n)).sort();
  }

  /** Every path, for the "what's in the binary" listing. */
  list() {
    return [...this.files.entries()]
      .map(([name, buf]) => ({ name, size: buf.length }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
}

/*
 * path.Match, near enough: '*' does not cross '/' and '?' matches one
 * non-separator character. Go's glob is per path element, which is why a
 * pattern like "html/pages/*.tmpl" matches only the files directly inside
 * pages/.
 */
function globToRegex(pattern) {
  let re = '^';
  for (const ch of pattern) {
    if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(re + '$');
}

module.exports = { EmbedFS, validatePattern, globToRegex };
