// The page's breadcrumbs and the moment an error happens in, for its error report
// (src/net/error-detail.js says what each is and why; backend/api/API.md "An error
// report", version 2). Pure apart from `pageContext`, which reads the browser.
//
//   crumb("tap", "solo-start")          one thing that happened, by a name from code
//   setDetail(() => ({ context, game })) the page's game, set by main.js
//   detail()                            { context, crumbs, game } for a report now
//
// Never a name, a pitch code, an address or anything typed: a crumb's name must be a
// short token (TOKEN) and is dropped otherwise; a word shaped like a pitch code (letters
// and digits mixed, 8 or more) is dropped too.

import {
  CRUMB_KINDS,
  CONN_STATES,
  DETAIL_LIMITS,
  TOKEN,
  contextProblem,
  crumbsProblem,
  gameProblem,
} from "./error-detail.js";

const CODE_SHAPED =
  /(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{8,}/;

export class Crumbs {
  constructor({ now = () => Date.now(), max = DETAIL_LIMITS.crumbs } = {}) {
    this.now = now;
    this.max = max;
    this.list = [];
    this.conn = "none";
    this.screen = null;
  }

  // One more crumb; a name that is not a token from code is dropped.
  add(k, n) {
    if (!CRUMB_KINDS.includes(k)) return;
    const name = String(n ?? "");
    if (!TOKEN.test(name) || CODE_SHAPED.test(name)) return;
    if (k === "net" && CONN_STATES.includes(name)) this.conn = name;
    if (k === "screen") this.screen = name;
    this.list.push({ at: this.now(), k, n: name });
    if (this.list.length > this.max) this.list.shift();
  }

  // The crumbs as a report carries them: oldest first, `t` the ms before `at` (0 or
  // less), and none older than DETAIL_LIMITS.crumbAgeMs.
  read(at = this.now()) {
    return this.list
      .map(({ at: when, k, n }) => ({ t: Math.min(0, when - at), k, n }))
      .filter((c) => c.t >= -DETAIL_LIMITS.crumbAgeMs);
  }
}

// The page's one trail of crumbs.
let shared = new Crumbs();
export const crumbs = () => shared;
export const crumb = (k, n) => shared.add(k, n);
export function resetCrumbs(options) {
  shared = new Crumbs(options);
  return shared;
}

// What the page's game adds to a report: () => ({ context?, game? }), set by main.js.
let provider = null;
export function setDetail(fn) {
  provider = typeof fn === "function" ? fn : null;
}

const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

// What the browser says of the moment (src/net/error-detail.js CONTEXT_FIELDS), never
// the user agent: whether the page is in the background, online, its size, the
// device's class from its screen and touch, its memory where the browser says.
export function pageContext(win = globalThis, start = 0) {
  const c = {};
  try {
    const nowMs = win.performance?.now?.();
    if (Number.isFinite(nowMs))
      c.since = Math.max(0, Math.round(nowMs - start));
    if (win.document) c.hidden = win.document.visibilityState === "hidden";
    if (typeof win.navigator?.onLine === "boolean")
      c.online = win.navigator.onLine;
    const w = win.innerWidth;
    const h = win.innerHeight;
    if (Number.isInteger(w) && Number.isInteger(h))
      c.viewport = { w: Math.min(w, 20000), h: Math.min(h, 20000) };
    if (Number.isFinite(win.devicePixelRatio))
      c.dpr = round(Math.min(win.devicePixelRatio, 10), 2);
    const touch = (win.navigator?.maxTouchPoints ?? 0) > 1;
    const short = Math.min(win.screen?.width ?? 0, win.screen?.height ?? 0);
    c.device = !touch ? "desktop" : short && short < 600 ? "phone" : "tablet";
    const mem = win.navigator?.deviceMemory;
    if (Number.isFinite(mem)) c.memory = Math.min(mem, 4096);
    const heap = win.performance?.memory?.usedJSHeapSize;
    if (Number.isFinite(heap))
      c.heap = Math.min(Math.round(heap / 1048576), 1e6);
  } catch {
    // a browser that will not say is a smaller context
  }
  return c;
}

// The detail for a report made now: { context, crumbs, game }, each part only when it
// is as the server takes it (error-detail.js), so nothing is sent that it would drop.
export function detail({ base = {} } = {}) {
  const out = {};
  let extra = {};
  try {
    extra = provider?.() ?? {};
  } catch {
    extra = {};
  }
  const context = {
    ...base,
    conn: shared.conn,
    screen: shared.screen,
    ...(extra.context ?? {}),
  };
  for (const [k, v] of Object.entries(context))
    if (v === undefined || v === null) delete context[k];
  if (!contextProblem(context)) out.context = context;
  else {
    // keep each field the server would take
    const kept = {};
    for (const [k, v] of Object.entries(context))
      if (!contextProblem({ [k]: v })) kept[k] = v;
    if (Object.keys(kept).length) out.context = kept;
  }
  const list = shared.read();
  if (list.length && !crumbsProblem(list)) out.crumbs = list;
  if (extra.game && !gameProblem(extra.game)) out.game = extra.game;
  return out;
}
