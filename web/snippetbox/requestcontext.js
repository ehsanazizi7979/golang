'use strict';

/*
 * Chapter 12 of "Let's Go": using request context.
 *
 * This is a real, if small, implementation of Go's context package — the same
 * shape as the standard library's, which is what makes the chapter's syntax
 * readable rather than magical:
 *
 *   ctx := r.Context()                       // the context already on the request
 *   ctx = context.WithValue(ctx, key, true)  // a NEW context, wrapping the old one
 *   r = r.WithContext(ctx)                   // a NEW request, carrying the new context
 *
 *   v, ok := r.Context().Value(key).(bool)   // a type assertion, because values
 *                                            // are stored as `any`
 *
 * Three things here are faithful, and each one is the point of a paragraph in
 * the book:
 *
 *   1. WithValue() returns a *copy*. The parent context is untouched, so a
 *      request that does not set a value sees exactly what it saw before.
 *   2. Values are stored in a chain: a child context asks itself first, then
 *      its parent. Retrieval walks outwards.
 *   3. Lookups are boxed: `Value()` returns anything, so the caller must assert
 *      the type, and must handle the assertion failing.
 */

/* ------------------------------------------------------------- the context */

class Context {
  constructor(parent) {
    this.parent = parent || null;
    this.key = undefined;
    this.value = undefined;
    this.hasValue = false;
  }

  /** The context every other context ultimately comes from. */
  static background() {
    return new Context(null);
  }

  Deadline() { return [new Date(0), false]; }
  Done() { return null; }
  Err() { return null; }

  /**
   * Value returns the value for the key, walking outwards through parents.
   * Returns undefined when nothing matches — Go's nil interface.
   */
  Value(key) {
    for (let c = this; c; c = c.parent) {
      // Keys must be comparable and of the same type. A custom contextKey type
      // compares equal to a contextKey with the same underlying string, and not
      // equal to a plain string with that text — which is the entire reason the
      // chapter defines the type.
      if (c.hasValue && sameKey(c.key, key)) return c.value;
    }
    return undefined;
  }

  /** String() renders the chain, so the demo can show what a request carries. */
  chain() {
    const out = [];
    for (let c = this; c; c = c.parent) {
      if (c.hasValue) out.push({ key: String(c.key), value: c.value, type: typeof c.value });
    }
    return out.reverse();
  }
}

/*
 * contextKey: a custom type for the keys, so a third-party package cannot
 * collide with ours by also using the string "isAuthenticated". Go gives the
 * type identity; here the label does the same job.
 */
function contextKey(name) {
  const key = { __contextKey: true, name: String(name) };
  Object.defineProperty(key, 'toString', { value: () => String(name) });
  Object.defineProperty(key, 'valueOf', { value: () => `contextKey(${name})` });
  return key;
}

// Two keys are equal only if both are contextKey values with the same name. A
// plain string 'isAuthenticated' does NOT match contextKey('isAuthenticated').
function sameKey(a, b) {
  if (a && a.__contextKey) return Boolean(b && b.__contextKey && b.name === a.name);
  return a === b;
}

/** context.WithValue(parent, key, val) — a new context wrapping the parent. */
function WithValue(parent, key, value) {
  if (!parent) throw new Error('context: nil parent');
  if (key === null || key === undefined) throw new Error('context: nil key');
  const c = new Context(parent);
  c.key = key;
  c.value = value;
  c.hasValue = true;
  return c;
}

/** A context carrying the request's own metadata, for display. */
function withRequestInfo(parent, info) {
  const c = new Context(parent);
  c.key = '__request';
  c.value = info;
  c.hasValue = true;
  c.requestInfo = info;
  return c;
}

/* ------------------------------------------------------------- the request */

/*
 * http.Request, as far as this chapter is concerned: a pointer to a context,
 * and a WithContext() that returns a *copy* of the request with a different
 * one. Nothing else about the request changes, and nothing about the original
 * changes either.
 */
class Request {
  constructor(fields) {
    Object.assign(this, fields || {});
    this.__ctx = (fields && fields.__ctx) || Context.background();
  }

  Context() { return this.__ctx; }

  WithContext(ctx) {
    const copy = Object.create(Object.getPrototypeOf(this));
    Object.assign(copy, this);
    copy.__ctx = ctx;
    copy.__copied = true;
    return copy;
  }
}

/* ------------------------------------------------------------------ routes */

/*
 * A minimal chain runner, standing in for alice + httprouter. Every middleware
 * is a function of (request, next) whose next(request) continues the chain —
 * which is exactly `next.ServeHTTP(w, r)` with the request passed explicitly.
 *
 * The trace records, at each hop, whether the handler saw the ORIGINAL request
 * object or a copy, and what its context held at that moment. That is the
 * chapter's whole story, made visible.
 */
function runChain(middlewares, endpointName, req) {
  const trace = [];

  const dispatch = (i, r) => {
    const label = i === middlewares.length ? endpointName + ' (handler)' : middlewares[i].name;
    trace.push({
      handler: label,
      requestSame: r === req,
      context: r.Context().chain(),
    });
    if (i === middlewares.length) return r;

    let result = r;
    middlewares[i].fn(r, (next) => { result = dispatch(i + 1, next); });
    return result;
  };

  const final = dispatch(0, req);
  return { trace, final };
}

/* Where a middleware gets a name without the code having to decorate it. */
function middleware(name, fn) {
  return { name, fn };
}

module.exports = {
  Context,
  Request,
  WithValue,
  contextKey,
  sameKey,
  withRequestInfo,
  runChain,
  middleware,
};
