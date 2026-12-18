// The web game's own error reports (backend/api/API.md "report", kind "error"; the
// owner, 2026-12-04: "our own small system, no vendor", through the feedback api): an
// uncaught error or an unhandled rejection in the game is sent once to the api's
// `report` call, which writes it to the api's log as a `client-error` line (30 days)
// for the owner's Grafana and keeps it privately for good under errors/.
//
//   const reporter = new ErrorReporter({ on, base: config.apiUrl, context });
//   reporter.listen(window);
//
// The page's own pitch code is taken out of the message and stack exactly (any code);
// other code-shaped words of mixed letters and digits by their shape.
//
// What goes (`r` in the message, and nothing else; the server refuses any other field):
// `kind: "error"`, `source` ("error" or "rejection"), `message` (the error's name and
// message) and `stack` (its first STACK_LINES lines), both with every address cut to
// its path (no query, no fragment) and a pitch's code taken out of /p/ and /e/ paths;
// the web's `version` and `commit`, `engine`, `client: "web"`, the `mode` (home,
// practice, solo, ...), and the kind of device: `os` and `browser` from short fixed
// lists and `installed` (the installed game). Version 2 (`v: 2`) adds what lets the
// report alone lead to the cause (src/net/error-detail.js, src/net/crumbs.js): the
// moment's `context`, the last `crumbs` and the `game` with every name a placeholder;
// over ERROR_LIMITS.bytes the game goes first, then the crumbs, then the stack. Never a
// name, a member id, a pitch's code, the page's address, the user agent or anything
// typed. The fetch sends no referrer and no credentials.
//
// How much: each distinct error (its source, message and first frame) once a page;
// at most PER_PAGE a page and PER_DAY a day on this device (counted in localStorage,
// `kubb.errors`); never retried. Errors from other origins (browser extensions,
// injected scripts), the cross-origin "Script error." and the browser's own
// ResizeObserver notice are not ours and are not sent.
//
// Only the deploy build on the game's own host sends (config.errors, set by
// tools/build.mjs); on 127.0.0.1 and localhost a test reads what would have gone in
// `onReport`. The pure parts (the limits, the lists, the scrubbing) are the server's too.

export const ERROR_LIMITS = Object.freeze({
  // a whole error report, as UTF-8 JSON; one up to KEEPALIVE_BYTES goes with keepalive
  // (a fetch's 64 KiB limit), so it is sent even as the page closes
  bytes: 200 * 1024,
  messageChars: 300,
  stackChars: 8000,
});
export const STACK_LINES = 60;
export const KEEPALIVE_BYTES = 60 * 1024;
export const PER_PAGE = 5;
export const PER_DAY = 20;
export const STORE_KEY = "kubb.errors";

export const ERROR_SOURCES = Object.freeze(["error", "rejection"]);
export const ERROR_MODES = Object.freeze([
  "home",
  "practice",
  "solo",
  "watch",
  "pitch",
  "observe",
  "settings",
  "embed",
  "other",
]);
// "tvos" and "visionos" only ever come from the Apple apps (platformOf never says them)
export const ERROR_OSES = Object.freeze([
  "ios",
  "android",
  "mac",
  "windows",
  "chromeos",
  "linux",
  "tvos",
  "visionos",
  "other",
]);
export const ERROR_BROWSERS = Object.freeze([
  "safari",
  "chrome",
  "firefox",
  "edge",
  "samsung",
  "other",
]);
// The programs that send error reports (the owner, 2026-12-08: the apps' errors go
// "through the existing feedback mechanism so it is one channel"): the web, and the
// Apple apps on iPhone and iPad, Apple TV and Vision Pro (backend/api/API.md "An error
// report from an app"). An app sends no `browser`, `installed` or `commit`; it may send
// its `build`, the CFBundleVersion number.
export const ERROR_CLIENTS = Object.freeze([
  "web",
  "ios",
  "tvos",
  "visionos",
  "android",
]);
export const APP_CLIENTS = Object.freeze([
  "ios",
  "tvos",
  "visionos",
  "android",
]);
export const WEB_ONLY_FIELDS = Object.freeze([
  "browser",
  "installed",
  "commit",
]);
// every field an error report may carry
export const ERROR_FIELDS = Object.freeze([
  "kind",
  "source",
  "message",
  "stack",
  "version",
  "commit",
  "engine",
  "client",
  "mode",
  "os",
  "browser",
  "installed",
  "build",
  // version 2 (src/net/error-detail.js)
  "v",
  "context",
  "crumbs",
  "game",
]);
export const VERSION_TAG = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const COMMIT_TAG = /^[0-9a-f]{7,40}$/;
export const BUILD_TAG = /^[0-9]{1,6}$/;

// Text cut to `max` characters (code points).
export function clip(text, max) {
  const chars = [...String(text ?? "")];
  return chars.length > max ? chars.slice(0, max).join("") : chars.join("");
}

// Every address cut to its origin and path: the query and fragment go, and so does a
// pitch's code in a /p/ or /e/ path. Control characters become spaces. Idempotent: the
// server applies it again to what it is sent.
export function scrubText(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/\b(https?|blob|wss?):\/\/[^\s'"()<>]+/gi, (url) =>
      url.replace(/^([^?#]*)[?#].*?((?::\d+){1,2})?$/, "$1$2"),
    )
    .replace(/\/(t|api\/tag)\/[a-z0-9]{8}\b/gi, "/$1/-")
    .replace(/#[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}\b/gi, "#-")
    .replace(/\/(p|e)\/[A-Za-z0-9]{4,40}/g, "/$1/-");
}

// The message and the stack (whose first line repeats the message) also lose anything
// shaped like a pitch's code (8 to 24 of the code's letters and digits, with at least
// one of each) outside an address; an address keeps its path (the game's script names,
// already without a code). Anywhere, a UUID (an app's container or a device's
// identifier in a file path, a blob's name) becomes "-", and a home directory's name
// in /Users/<name>/ or /home/<name>/ does too.
export function scrubMessage(text) {
  return scrubText(text)
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "-",
    )
    .replace(/\/(Users|home)\/[^/\s'"()<>:]+/g, "/$1/-")
    .split(/(\b(?:https?|blob|wss?):\/\/[^\s'"()<>]+)/i)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(
            /\b(?=[2-9a-hjkmnp-z]*[2-9])(?=[2-9a-hjkmnp-z]*[a-hjkmnp-z])[2-9a-hjkmnp-z]{8,24}\b/g,
            "-",
          ),
    )
    .join("");
}

// The first line of a stack that names a place (file:line:col), or "".
export function firstFrame(stack) {
  for (const line of String(stack ?? "").split("\n"))
    if (/:\d+(:\d+)?\)?\s*$/.test(line)) return line.trim();
  return "";
}

// The kind of device from a user agent, in the short fixed lists above. Coarse on
// purpose: never the agent itself, a version or a model.
export function platformOf(ua = "", touchPoints = 0) {
  const s = String(ua);
  let os = "other";
  if (/iPhone|iPad|iPod/.test(s)) os = "ios";
  else if (/Macintosh/.test(s)) os = touchPoints > 1 ? "ios" : "mac";
  else if (/Android/.test(s)) os = "android";
  else if (/Windows/.test(s)) os = "windows";
  else if (/CrOS/.test(s)) os = "chromeos";
  else if (/Linux/.test(s)) os = "linux";
  let browser = "other";
  if (/Edg(e|A|iOS)?\//.test(s)) browser = "edge";
  else if (/SamsungBrowser\//.test(s)) browser = "samsung";
  else if (/Firefox\/|FxiOS\//.test(s)) browser = "firefox";
  else if (/Chrome\/|CriOS\/|Chromium\//.test(s)) browser = "chrome";
  else if (/Safari\//.test(s)) browser = "safari";
  return { os, browser };
}

// The mode an error is told by: the page's config.mode and its query.
export function modeOf(configMode, search = "") {
  const q = new URLSearchParams(search);
  if (configMode === "pitch") {
    if (q.get("solo") === "1") return "solo";
    if (q.get("watch") === "1") return "watch";
    if (q.get("observe") === "1") return "observe";
    return "pitch";
  }
  return ERROR_MODES.includes(configMode) ? configMode : "other";
}

const describe = (x) => {
  if (x instanceof Error || (x && typeof x === "object" && "message" in x)) {
    const name = typeof x.name === "string" && x.name ? x.name : "Error";
    const code = typeof x.code === "string" && x.code ? ` (${x.code})` : "";
    return `${name}${code}: ${String(x.message ?? "")}`;
  }
  if (typeof x === "string") return x;
  try {
    return JSON.stringify(x) ?? String(x);
  } catch {
    return String(x);
  }
};

// What a browser event says, as { source, message, stack, file }: `file` is the script
// it names (for the origin check), "" when none. Null for an event that is no error.
export function readEvent(event) {
  if (!event) return null;
  if (event.type === "unhandledrejection") {
    const reason = event.reason;
    return {
      source: "rejection",
      message: describe(reason),
      stack: typeof reason?.stack === "string" ? reason.stack : "",
      file: "",
    };
  }
  if (event.type === "error") {
    // a resource that failed to load (an image, a script tag) is not a script error
    if (!event.message && !event.error) return null;
    const err = event.error;
    const file = typeof event.filename === "string" ? event.filename : "";
    const at = file ? `${file}:${event.lineno ?? 0}:${event.colno ?? 0}` : "";
    const stack = typeof err?.stack === "string" && err.stack ? err.stack : at;
    return {
      source: "error",
      message: err ? describe(err) : String(event.message ?? ""),
      stack,
      file,
    };
  }
  return null;
}

// Whether an error is the game's own: not from another origin (an extension, an
// injected script), not the cross-origin "Script error.", not ResizeObserver's notice,
// and not from a script written into the page itself. The game's code is only ever in
// its own script files (the CSP allows no inline script), so an error whose file is a
// page of ours, not a script, is a script someone else put there: a wallet extension's
// `window.ethereum` (two reports from iOS Safari, 2026-12-06).
export function ours({ message, stack, file }, origin) {
  if (/^Script error\.?$/i.test(message.trim()) && !stack) return false;
  if (/ResizeObserver loop/.test(message)) return false;
  if (/(^|[\s(@])[a-z-]*extension:\/\//i.test(stack)) return false;
  if (/[a-z-]*extension:\/\//i.test(file)) return false;
  if (file && origin && !file.startsWith(origin)) return false;
  if (file && !scriptFile(file)) return false;
  return true;
}

// Whether an address is a script file (its path, without query or fragment, ends in
// .js or .mjs), not a page.
const scriptFile = (url) => /\.m?js$/i.test(String(url).split(/[?#]/)[0]);

// The report's `r` for a read event and the page's context.
// `context.codes` are this page's own pitch codes (its /p/<code>), taken out wherever
// they stand, whatever letters or digits they are made of: the shape-based scrub
// cannot know a code of letters alone or digits alone from a word or a number.
export function errorReport(read, context = {}) {
  const codes = (Array.isArray(context.codes) ? context.codes : []).filter(
    (c) => typeof c === "string" && /^[2-9a-hjkmnp-z]{8,24}$/.test(c),
  );
  const own = (text) =>
    codes.reduce((t, c) => t.split(c).join("-"), String(text ?? ""));
  const lines = scrubMessage(own(read.stack)).split("\n").slice(0, STACK_LINES);
  const r = {
    kind: "error",
    source: read.source,
    message:
      clip(scrubMessage(own(read.message)).trim(), ERROR_LIMITS.messageChars) ||
      "(no message)",
    client: "web",
  };
  const stack = clip(lines.join("\n").trim(), ERROR_LIMITS.stackChars);
  if (stack) r.stack = stack;
  if (VERSION_TAG.test(context.version ?? "")) r.version = context.version;
  if (COMMIT_TAG.test(context.commit ?? "")) r.commit = context.commit;
  if (
    typeof context.engine === "string" &&
    /^[a-z0-9.+-]{1,64}$/.test(context.engine)
  )
    r.engine = context.engine;
  if (ERROR_MODES.includes(context.mode)) r.mode = context.mode;
  if (ERROR_OSES.includes(context.os)) r.os = context.os;
  if (ERROR_BROWSERS.includes(context.browser)) r.browser = context.browser;
  if (typeof context.installed === "boolean") r.installed = context.installed;
  return r;
}

// A body's size in bytes as it goes (UTF-8), which the server measures.
const byteSize = (text) =>
  globalThis.TextEncoder
    ? new TextEncoder().encode(text).length
    : text.length * 3;

const today = (ms) => new Date(ms).toISOString().slice(0, 10);

function post(url, body) {
  return globalThis.fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    credentials: "omit",
    cache: "no-store",
    keepalive: byteSize(body) <= KEEPALIVE_BYTES,
    referrerPolicy: "no-referrer",
  });
}

export class ErrorReporter {
  // { on, base: "/api", context: { version, commit, engine, mode, os, browser,
  //   installed }, origin, storage, now, send(url, body), onReport(r), detail() }
  constructor({
    on = false,
    base = "/api",
    context = {},
    origin = globalThis.location?.origin ?? "",
    storage = safeStorage(),
    now = Date.now,
    send = post,
    onReport = null,
    detail = null,
  } = {}) {
    this.on = on;
    this.url = `${String(base).replace(/\/+$/, "")}/report`;
    this.context = context;
    this.origin = origin;
    this.storage = storage;
    this.now = now;
    this.sendFn = send;
    this.onReport = onReport;
    // () => { context?, crumbs?, game? }: version 2's detail (src/net/crumbs.js detail)
    this.detail = detail;
    this.seen = new Set();
    this.sent = 0;
  }

  // The day's count on this device: { d, n }.
  day() {
    const d = today(this.now());
    try {
      const had = JSON.parse(this.storage?.getItem(STORE_KEY) ?? "null");
      if (had && had.d === d && Number.isInteger(had.n)) return { d, n: had.n };
    } catch {
      // a broken or missing entry is a new day
    }
    return { d, n: 0 };
  }

  // Handles one browser event; returns the report it sent (or would have), or null.
  capture(event) {
    try {
      if (!this.on && !this.onReport) return null;
      const read = readEvent(event);
      if (!read || !ours(read, this.origin)) return null;
      const sig = `${read.source}|${read.message}|${firstFrame(read.stack)}`;
      if (this.seen.has(sig)) return null;
      this.seen.add(sig);
      if (this.sent >= PER_PAGE) return null;
      const day = this.day();
      if (day.n >= PER_DAY) return null;
      const r = errorReport(read, this.context);
      if (this.detail) {
        let more = {};
        try {
          more = this.detail() ?? {};
        } catch {
          more = {};
        }
        r.v = 2;
        for (const k of ["context", "crumbs", "game"])
          if (more[k] !== undefined) r[k] = more[k];
      }
      let body = JSON.stringify({ r });
      for (const k of ["game", "crumbs", "stack"]) {
        if (byteSize(body) <= ERROR_LIMITS.bytes) break;
        delete r[k];
        body = JSON.stringify({ r });
      }
      this.sent += 1;
      try {
        this.storage?.setItem(
          STORE_KEY,
          JSON.stringify({ d: day.d, n: day.n + 1 }),
        );
      } catch {
        // storage full or refused: the page's own limit still holds
      }
      this.onReport?.(r);
      if (this.on)
        Promise.resolve()
          .then(() => this.sendFn(this.url, body))
          .catch(() => {});
      return r;
    } catch {
      return null;
    }
  }

  listen(win = globalThis) {
    const take = (event) => this.capture(event);
    win.addEventListener?.("error", take);
    win.addEventListener?.("unhandledrejection", take);
    return this;
  }
}

function safeStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// Whether this page sends: the deploy build's errors config, on the host it names.
export function errorsEnabled(errors, hostname) {
  return !!errors?.host && hostname === errors.host;
}
