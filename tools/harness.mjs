// Shared smoke-test harness.
//
// app.js is a plain end-of-body <script> with no exports (a load-bearing
// contract of the app), so the only way to test it is to run the real file and
// then reach into its lexical scope. `loadApp` evaluates the whole source under
// a stubbed DOM and returns a `__T` object built from getters appended in that
// same lexical scope.
//
// Running the file is itself half the test: it proves app.js still evaluates top
// to bottom, so every parse-time getElementById and every module-level statement
// executes for real here rather than being assumed to work.

import fs from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const APP_JS = new URL('../app.js', import.meta.url);

// Minimal DOM: enough for module-level statements and the render paths to run,
// with nothing that could pass a test the browser would fail.
//
// `classList` and the attribute pair are the exceptions to "minimal": they are
// REAL, backed by a Set and a map. A stub that swallows `toggle()` would make
// every collapse/expand assertion vacuous — the test could not fail, which is
// worse than no test. `toggle(name, force)` follows the DOM signature exactly,
// including the two-argument `force` form the app leans on.
function el() {
  const classes = new Set();
  const attrs = new Map();
  // `style` is real for the same reason classList is, plus one of its own: the
  // app writes custom properties onto <html> (`--list-w`, `--sidebar-w`) and, as
  // an inline declaration, that is the ONE thing that outranks the stylesheet's
  // own value — so a stub that only held plain properties could not tell a
  // working drag from a broken one. These are the three members the real
  // CSSStyleDeclaration is used for here, and only those.
  const listeners = new Map();
  const props = new Map();
  const style = {
    setProperty(name, value) { props.set(String(name), String(value)); },
    getPropertyValue(name) { return props.has(String(name)) ? props.get(String(name)) : ''; },
    removeProperty(name) { const had = props.has(String(name)); props.delete(String(name)); return had ? '' : ''; },
    get _props() { return props; },
  };
  return {
    style, dataset: {}, value: '', textContent: '', innerHTML: '',
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains: n => classes.has(n),
      toggle(n, force) {
        const on = force === undefined ? !classes.has(n) : !!force;
        on ? classes.add(n) : classes.delete(n);
        return on;
      },
      get length() { return classes.size; },
    },
    _classes: classes,
    // Listeners are RECORDED, not swallowed, and `dispatch` fires them. Swallowing
    // them would make every "this control does X" assertion vacuous: the handler
    // could be missing entirely and the test would still pass. `dispatch(type, ev)`
    // is the harness's own driver (the DOM has `dispatchEvent`, which needs a real
    // Event object); the shape it passes is what a handler actually reads.
    addEventListener(type, fn) {
      if (typeof fn !== 'function') return;
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const a = listeners.get(type);
      if (a) listeners.set(type, a.filter(f => f !== fn));
    },
    dispatch(type, ev) {
      const base = { type, preventDefault() {}, stopPropagation() {}, button: 0, pointerId: 1, clientX: 0, clientY: 0 };
      (listeners.get(type) || []).slice().forEach(f => f(Object.assign({}, base, ev)));
      return (listeners.get(type) || []).length;
    },
    _listeners: listeners,
    // `children`/`firstElementChild`/`appendChild` are REAL, like classList and style
    // above, and for the same reason: a swallowed appendChild makes every "this
    // render built that child" assertion vacuous. Nothing read `children` when this
    // was a no-op, so making it work cannot have changed an existing suite's meaning —
    // it only lets a suite seed, or read back, what a builder actually appended.
    children: [],
    get firstElementChild() { return this.children[0] || null; },
    appendChild(node) { this.children.push(node); return node; },
    insertBefore(node, ref) {
      const i = ref ? this.children.indexOf(ref) : -1;
      i < 0 ? this.children.push(node) : this.children.splice(i, 0, node);
      return node;
    },
    remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    focus() {}, blur() {},
    setAttribute(n, v) { attrs.set(n, String(v)); },
    getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    removeAttribute(n) { attrs.delete(n); },
    scrollIntoView() {}, closest() { return null; },
  };
}

/**
 * Evaluate app.js under a stubbed DOM.
 *
 * @param {string} bindings Extra property definitions for the `__T` object, e.g.
 *   `'mapSheetRows, INTAKE_FIELDS, get lastSheetAudit() { return lastSheetAudit; }'`.
 *   `let`/`const` at a script's top level are not properties of the global
 *   object, so they can only be reached from inside this lexical scope.
 * @param {{capture?: boolean, splitStorage?: boolean, globals?: object, preload?: string}} [opts]
 *   `capture: true` memoizes elements by id so a test can read back what a render
 *   wrote, and returns `{ T, byId }` instead of just `T`. `splitStorage: true` gives
 *   localStorage and sessionStorage SEPARATE stores (see below). `globals` are
 *   assigned onto the sandbox before app.js runs, for a suite that needs the app to
 *   see something the stub DOM does not provide. `preload` is source evaluated inside
 *   the sandbox for the same reason but in the sandbox's own realm — see the note in
 *   the body.
 * @returns the populated `__T` object, or `{ T, byId }` when capturing.
 */
export function loadApp(bindings = '', opts = {}) {
  const makeStorage = () => {
    const store = {};
    return {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i] ?? null,
    };
  };
  // Default: ONE shared store behind both names.
  //
  // That is wrong in general — in a browser they are different stores, and the
  // session model is precisely the thing that moved from one to the other. It is
  // kept as the default because the older suites were written against it and
  // would otherwise see their fixture state vanish. `splitStorage: true` opts into
  // the browser-faithful behaviour, which is what lets smoke-session.mjs prove
  // that a session survives a sessionStorage wipe.
  const shared = makeStorage();
  const storage = shared;
  const storage2 = opts.splitStorage ? makeStorage() : shared;

  const byId = new Map();
  // `absentIds` — ids that must answer null, as they do in a browser before the
  // element exists. The stub answers EVERY id with an element, which is the right
  // default (it lets a suite assert on what a render wrote without seeding the whole
  // shell) but it makes one class of code untestable: anything guarded by
  // `if (document.getElementById(x)) return;` sees the guard as already taken, so the
  // build below it never runs and no suite can reach it. The pattern-setup overlay is
  // exactly that, and that is how an empty `catch (e) { }` lived in it unnoticed.
  const absent = new Set(opts.absentIds || []);
  const getElementById = opts.capture
    // Persistent, so innerHTML written by a render survives to be asserted on.
    ? id => { if (absent.has(id)) return null; if (!byId.has(id)) byId.set(id, el()); return byId.get(id); }
    : id => (absent.has(id) ? null : el());

  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    // A browser global Node does not have. app.js uses it for "after the next layout
    // pass, once" — the only way to measure something the current style change has not
    // been applied to yet — so a suite driving one of those paths needs it to exist.
    // The shim is a macrotask, not a frame: it says nothing about paint timing, and any
    // assertion that depends on rAF running BETWEEN two renders is not one to write.
    requestAnimationFrame: cb => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: id => clearTimeout(id),
    URLSearchParams, AbortController,
    // NOTE the absence of Array / Object / String / Number / Date / Math / JSON /
    // Promise / Set / Map / RegExp / Error / Intl.
    //
    // A context has its own intrinsics, and handing it the host's would shadow them:
    // every `[a, b]` literal in app.js is then an array of the SANDBOX's realm while
    // the name `Array` resolves to the HOST's, so `x instanceof Array` — which the
    // vendored pdf-lib uses to recognise a page size — is false for the app's own
    // array. smoke-store.mjs already loads backend.gs this way and for this reason.
    // Only genuinely non-V8 globals (the ones a bare context lacks) are supplied.
    alert() {},
    // The app's destructive and navigating prompts. A bare context has neither, so
    // reaching one used to throw a ReferenceError — which a suite could mistake for
    // the app refusing. `true` is the user clicking OK, the faithful default.
    confirm: () => true,
    // No network: every loader takes its failure branch, which is also the branch
    // the "backend unreachable" behaviour depends on.
    fetch: opts.fetch || (() => Promise.reject(new Error('no network in test'))),
    localStorage: storage,
    sessionStorage: storage2,
    navigator: { userAgent: 'node', onLine: true },
    // Real browser globals a bare V8 context does not have, so they belong in this
    // list rather than in one suite's `globals`. Their absence was not harmless: the
    // app encodes a WebAuthn credential id through btoa/atob, so the ReferenceError it
    // threw was caught by the same broad `catch` that reported every fingerprint
    // failure as "cancelled" — a suite driving that path would have been told a story
    // about the app's error handling rather than about the missing global.
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    // A browser always has these; a bare V8 context has neither. Both are no-ops
    // that change nothing observable, so they cannot make an assertion pass that a
    // browser would fail — they only let a suite drive a post-auth path (showApp
    // writes the route into the hash) at all.
    history: { replaceState() {}, pushState() {}, back() {}, forward() {} },
    location: { hash: '', search: '', hostname: '127.0.0.1', protocol: 'http:', href: 'http://127.0.0.1:3000/' },
    document: {
      getElementById,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => el(),
      body: el(),
      documentElement: el(),
      addEventListener() {},
      readyState: 'complete',
    },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  // Extra globals a suite needs the app to see.
  if (opts.globals) Object.assign(ctx, opts.globals);
  // A suite that needs `createElement` to yield something richer than the bare stub —
  // because the code under test builds an element and then queries its own children
  // back — supplies a factory. Additive: every existing suite leaves it out and gets
  // exactly what it got before.
  if (opts.createElement) ctx.document.createElement = opts.createElement;
  // Only when a suite supplies its own transport. app.js posts with FormData, so
  // a suite that drives the real login path needs the constructor to exist; it is
  // left undefined otherwise so no existing suite changes behaviour.
  //
  // `entries()` is a METHOD, as it is in the real API — not an array parked under
  // that name. app.js WRAPS window.fetch and rebuilds the body with
  // `for (const [k, v] of origBody.entries())`, so an array here threw a TypeError
  // inside that wrapper on every single save. The throw was caught by the caller's
  // own error branch, which made it look like "the backend is unreachable": no
  // suite could drive a real POST, and none of them said so. A double that is
  // wrong about the shape of an API is worse than no double, because the tests
  // that lean on it pass for a reason that has nothing to do with the app.
  if (opts.fetch) {
    ctx.FormData = class {
      constructor() { this._pairs = []; }
      append(k, v) { this._pairs.push([String(k), String(v)]); }
      set(k, v) {
        const i = this._pairs.findIndex(p => p[0] === String(k));
        if (i < 0) this.append(k, v); else this._pairs[i] = [String(k), String(v)];
      }
      get(k) { const p = this._pairs.find(p => p[0] === String(k)); return p ? p[1] : null; }
      has(k) { return this._pairs.some(p => p[0] === String(k)); }
      delete(k) { this._pairs = this._pairs.filter(p => p[0] !== String(k)); }
      entries() { return this._pairs.slice(); }
      keys() { return this._pairs.map(p => p[0]); }
      values() { return this._pairs.map(p => p[1]); }
      forEach(fn) { this._pairs.forEach(([k, v]) => fn(v, k, this)); }
      get size() { return this._pairs.length; }
    };
  }
  // `desktop: true` reports a ≥1024px viewport, which is the ONLY way to exercise
  // the desktop half of renderLayout — the two halves put the list and the detail
  // pane on one screen or on two, so a suite that only ever sees the default would
  // silently test the phone layout and call it the layout.
  ctx.matchMedia = q => ({
    matches: !!opts.desktop && /min-width/.test(String(q)),
    addEventListener() {}, addListener() {}, removeEventListener() {},
  });
  ctx.window.matchMedia = ctx.matchMedia;
  ctx.window.addEventListener = () => {};
  ctx.window.location = ctx.location;

  const src = fs.readFileSync(APP_JS, 'utf8') + `\n;globalThis.__T = {\n${bindings}\n};`;
  createContext(ctx);
  // Source evaluated INSIDE the sandbox, before app.js.
  //
  // This is not the same thing as `globals`. A library handed in through `globals`
  // was built in this file's realm, and pdf-lib in particular rejects the app's own
  // array literals — its page-size check is realm-sensitive, so `doc.addPage([w, h])`
  // from inside the sandbox throws "must be of type ... or Array". Evaluating the
  // library here gives the app one built from the sandbox's own intrinsics, which is
  // what a browser has. Used by smoke-export.mjs for the vendored pdf-lib.
  if (opts.preload) runInContext(opts.preload, ctx, { filename: 'preload.js' });
  // The language layer, evaluated in the same order index.html loads it: BEFORE
  // app.js, which reads window.t as it evaluates its own top-level constants —
  // BOARD_COLUMNS' headings among them. Without this, every suite that renders
  // would assert against raw keys like 'board.notStarted', which is a test of the
  // harness rather than of the app. Evaluated rather than handed in through
  // `globals` for the same realm reason as `preload` above.
  runInContext(fs.readFileSync(new URL('../i18n.js', import.meta.url), 'utf8'), ctx, { filename: 'i18n.js' });
  runInContext(src, ctx, { filename: 'app.js' });
  return opts.capture ? { T: ctx.__T, byId } : ctx.__T;
}

/** Tiny assertion helpers, so every smoke test reports the same way. */
export function makeReporter() {
  let fails = 0;
  return {
    ok(name, cond, extra) {
      console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (cond ? '' : '   → ' + JSON.stringify(extra)));
      if (!cond) fails++;
    },
    head: t => console.log('\n— ' + t + ' —'),
    finish() {
      console.log(fails === 0 ? '\nALL PASS\n' : `\n${fails} FAILURE(S)\n`);
      process.exit(fails ? 1 : 0);
    },
    get fails() { return fails; },
  };
}
