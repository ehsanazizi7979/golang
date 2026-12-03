'use strict';

/*
 * internal/validator — chapter 8.5.
 *
 * Go's version is a struct wrapping map[string]string with small helper
 * functions. The behaviour that matters, and that the demo exercises:
 *
 *   CheckField(ok, key, message)  adds an error only if the check failed
 *   AddFieldError(key, msg)       never overwrites an existing message
 *   Valid()                       true when there are no errors at all
 *
 * The helper predicates are the same three the book writes: NotBlank() (after
 * strings.TrimSpace), MaxChars() (counting *characters*, not bytes — "Zoë" is 3
 * characters and 4 bytes), PermittedInt(), and — from 13.2 — the generic
 * PermittedValue().
 */

class Validator {
  constructor() {
    // 11.4: a slice for the errors that do not belong to a field. A login
    // failure is deliberately one of those — see AddNonFieldError().
    this.NonFieldErrors = [];
    // A nil map in Go still answers lookups with the zero value, so
    // {{with .Form.FieldErrors.title}} renders nothing rather than failing.
    // An empty object reproduces that exactly.
    this.FieldErrors = {};
  }

  /**
   * Valid reports whether there are no field errors *and* no non-field errors.
   * A form with only a NonFieldErrors entry is invalid, which is exactly how
   * the login page re-displays itself with the generic message.
   */
  Valid() {
    return Object.keys(this.FieldErrors).length === 0 && this.NonFieldErrors.length === 0;
  }

  /** AddNonFieldError adds a message that is not attached to one field. */
  AddNonFieldError(message) {
    this.NonFieldErrors.push(message);
  }

  /** AddFieldError adds a message, but never replaces an existing one. */
  AddFieldError(key, message) {
    if (!(key in this.FieldErrors)) this.FieldErrors[key] = message;
  }

  /** CheckField adds an error only when the check does not pass. */
  CheckField(ok, key, message) {
    if (!ok) this.AddFieldError(key, message);
  }

  /** The errors, always as an object — convenient for templates. */
  errors() {
    return this.FieldErrors;
  }
}

/* --------------------------------------------------------- the check helpers */

// NotBlank: strings.TrimSpace(value) != "" (space, tab, newline, CR, vertical
// tab and form feed are trimmed, matching Go's unicode.IsSpace for ASCII).
function TrimSpace(value) {
  return String(value).replace(/^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g, '');
}

function NotBlank(value) {
  return TrimSpace(value) !== '';
}

// MaxChars counts runes, not bytes: [...value] iterates code points.
function MaxChars(value, n) {
  return [...String(value)].length <= n;
}

function PermittedInt(value, ...permitted) {
  return permitted.includes(Number(value));
}

/*
 * 13.2: PermittedInt() becomes generic.
 *
 *     func PermittedValue[T comparable](value T, permittedValues ...T) bool {
 *         for i := range permittedValues {
 *             if value == permittedValues[i] { return true }
 *         }
 *         return false
 *     }
 *
 * The type parameter T, constrained to `comparable`, is what lets one function
 * serve int, string, float64 and every other type that supports ==. In Go the
 * constraint is what makes the == legal, and the compiler checks it: calling
 * PermittedValue with a slice (not comparable) is a compile error, not a
 * runtime surprise. JavaScript has no such check, so this version documents the
 * constraint and enforces the one case the demo can hit — passing a non-
 * comparable value — with a clear error rather than a silent `false`.
 *
 * The int version is kept as a thin wrapper so chapter 8's call site and its
 * prose still read correctly; this is exactly the "default to simple, switch
 * later" advice the chapter gives.
 */
function PermittedValue(value, ...permittedValues) {
  for (const candidate of permittedValues) {
    // Go's == on comparable types. Objects/arrays/functions are not comparable
    // in Go, so they cannot be type arguments for T comparable.
    if (isComparable(value) === false) {
      throw new TypeError(
        'validator: PermittedValue: type is not comparable (T is constrained to comparable)');
    }
    if (value === candidate) return true;
  }
  return false;
}

function isComparable(v) {
  return v === null || (typeof v !== 'object' && typeof v !== 'function' && typeof v !== 'symbol');
}

/* ------------------------------------------------- 11.3 two new helpers */

/*
 * MinChars: at least n *characters*. utf8.RuneCountInString, not len() — "ë" is
 * one character and two bytes, and a password policy that counts bytes lets a
 * shorter-than-advertised password through.
 */
function MinChars(value, n) {
  return [...String(value)].length >= n;
}

/*
 * Matches: value matches the regular expression.
 *
 * The book's EmailRX is the W3C/WHATWG email pattern. It is written there as an
 * interpreted string literal ("...") with every backslash doubled, because the
 * pattern contains a backquote and so cannot be a raw string in Go. In
 * JavaScript it can be a plain literal, which is this.
 */
const EmailRX = /^[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

function Matches(value, rx) {
  return rx.test(String(value));
}

module.exports = {
  Validator, NotBlank, MaxChars, PermittedInt, PermittedValue, isComparable, TrimSpace,
  MinChars, Matches, EmailRX,
};
