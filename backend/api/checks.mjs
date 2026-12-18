// What the api function accepts from players: the shapes and limits of a report, a
// recorded one-device match and a share, as the old rooms function held them (its
// rules, moved here unchanged when it was retired on 2026-11-21). Pure: no AWS. The contract is backend/api/API.md.

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { PAINT_LIMITS, paintProblem } from "../../src/net/paint.js";
import {
  APP_CLIENTS,
  BUILD_TAG,
  COMMIT_TAG,
  ERROR_BROWSERS,
  ERROR_CLIENTS,
  ERROR_FIELDS,
  ERROR_LIMITS,
  ERROR_MODES,
  ERROR_OSES,
  ERROR_SOURCES,
  VERSION_TAG,
  WEB_ONLY_FIELDS,
  firstFrame,
  scrubMessage,
} from "../../src/net/errors.js";
import {
  DETAIL_VERSION,
  contextProblem,
  crumbsProblem,
  gameProblem,
} from "../../src/net/error-detail.js";

export const LIMITS = Object.freeze({
  bodyBytes: 300 * 1024, // a whole request body from a player (not a push)
  reportBytes: 64 * 1024, // a whole report, as ASCII JSON
  reportChars: 1000, // each of a throw report's two typed answers, in characters
  feedbackChars: 2000, // a feedback report's one text, in characters after trimming
  gameBytes: 256 * 1024, // a whole recorded match (a match played on one device)
  gameActions: 4000, // the actions one such match may carry
  replayBytes: 256 * 1024, // a kept replay, as ASCII JSON (without its final snapshot)
  snapBytes: 64 * 1024, // one snapshot pushed by a pitch (the pitch server's own limit)
  metaBytes: 16 * 1024, // a match's start info pushed by a pitch (the same)
  logMax: 10_000, // actions a kept replay may carry (the pitch server's own limit)
  pushBytes: 6 * 1024 * 1024, // a whole push (a Lambda function URL takes 6 MB)
  keepTtl: 365 * 24 * 3600, // seconds a finished pitch (its state and replay) lives on
  pitchTtl: 48 * 3600, // seconds a pitch in play outlives its last push
  // seconds a pitch's `open` record (its link's preview before any match) lives: as long
  // as the pitch server keeps a pitch nobody is on (its idleMs, a pitch that lasts)
  openTtl: 30 * 24 * 3600,
  countTtl: 3 * 24 * 3600, // seconds a day's counter (shares, records, errors) is kept
  shareBytes: 256 * 1024, // a whole share, as ASCII JSON (over it: too-long)
  shareActions: 1000, // the actions a share may carry (over it: too-long)
  shareStartBytes: 16 * 1024, // a share's first snapshot
  sharesPerDay: 200, // shares checked a day, all devices together (UTC days)
  // Recorded one-device matches and reports a UTC day, all devices together, and the
  // bytes they may add to the games bucket that day (as stored, before gzip). Null: no
  // cap. The live numbers are the pitches stack's parameters (infra/pitches.json
  // GamesPerDay and the rest), handed to the function as environment (capsFromEnv);
  // a function without them caps nothing, as before.
  gamesPerDay: null,
  gameBytesPerDay: null,
  reportsPerDay: null,
  reportBytesPerDay: null,
  // The pitch server's pushes a UTC day, every pitch together, and their bytes as
  // signed (API.md "The day's caps"). Past them a push is taken and not kept
  // (`kept: false, why: "cap"`, so the pitch stops sending it), except a match's end
  // (`keep`, and the `act` with `over`), which has `pushFinalReserve` more room and past
  // that is answered 429, so the pitch tries it again later (for about 2 h 45 m, into the
  // next day). Each pitch has its own day of pushes too (the pitch server's
  // pushesPerDay and pushBytesPerDay: 10 000 and 256 MiB).
  pushesPerDay: 100_000,
  pushBytesPerDay: 2 * 1024 * 1024 * 1024,
  pushFinalReserve: 0.25,
  shareWaitMs: 20_000, // how long the function waits for the reel function's check
  // how long the push function waits for the reel function's check of a finished match's
  // result (API.md "Verified results"); the function runs 60 s at most
  verifyWaitMs: 50_000,
  paint: PAINT_LIMITS, // a report's optional `paint` (src/net/paint.js, the one source)
  // The web game's error reports (kind "error"; src/net/errors.js, the one source of
  // their shape): a whole one, its message and its stack. Logged, and kept for good
  // under errors/ in the games bucket (records.mjs). The
  // day's caps are here, not the stack's parameters, so they hold from the code's deploy,
  // counted on reports#<day> | errors (a key the role's grant already covers).
  errorBytes: ERROR_LIMITS.bytes,
  errorMessageChars: ERROR_LIMITS.messageChars,
  errorStackChars: ERROR_LIMITS.stackChars,
  errorsPerDay: 2000,
  errorBytesPerDay: 256 * 1024 * 1024,
});

// The header CloudFront adds to every request it forwards to the api origin, carrying
// the origin key (infra/site.json OriginCustomHeaders, API.md "The origin gate").
export const ORIGIN_HEADER = "x-throwing-wood-edge";

// Pitch codes are made by the client: 8 to 24 characters with no 0, 1, i, l or o.
export const PITCH_CODE = /^[2-9a-hjkmnp-z]{8,24}$/;

// What made a one-device match or a report, both optional: `client` the program
// ("web", "ios"), `engine` the game engine's version.
export const CLIENT_TAG = /^[a-z0-9.-]{1,32}$/;
export const ENGINE_TAG = /^[a-z0-9.+-]{1,64}$/;

export const GAME_MODES = Object.freeze(["solo", "watch"]);
export const REPORT_MODES = Object.freeze([
  "practice",
  "solo",
  "watch",
  "pitch",
]);
// A report with no `kind` is a throw report: clients built before feedback send none.
// An error report (`kind: "error"`) is checked on its own (checkErrorReport).
export const REPORT_KINDS = Object.freeze(["throw", "feedback"]);
export const ERROR_KIND = "error";

// A refusal: `code` names it on the wire, `status` is its HTTP status.
export class ApiError extends Error {
  constructor(code, message, status = statusOf(code), headers = {}, body = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.headers = headers; // sent with the refusal (a push's `retry-after`)
    this.body = body; // more fields of the refusal (a refused typed name's suggestions)
  }
}

const STATUS = {
  "bad-message": 400,
  "bad-pitch": 400,
  "bad-signature": 401,
  forbidden: 403,
  "too-many": 429,
  "not-found": 404,
  method: 405,
  "too-big": 413,
  unavailable: 503,
  failed: 500,
  // accounts (accounts.mjs, API.md "Accounts")
  "bad-email": 400,
  turnstile: 400,
  "bad-code": 400,
  "bad-name": 400,
  "bad-king": 400,
  "bad-city": 400,
  "no-card": 409,
  "account-changed": 409,
  "signed-out": 401,
  expired: 404,
  "slow-down": 429,
  "accounts-off": 503,
  // badges (badges.mjs, API.md "Badges")
  "bad-proof": 400,
  "not-yours": 403,
  claimed: 409,
  "not-yet": 409,
  "badges-off": 503,
  // emotes (emotes.mjs, API.md "Emotes")
  "bad-emote": 400,
  "bad-fav": 400,
  "chips-off": 403,
  chips: 409,
};
function statusOf(code) {
  return STATUS[code] ?? 400;
}

export const isObject = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);

const BACKSLASH = String.fromCharCode(92);

// JSON with every character above "~" written as a backslash-u escape: the text is pure
// ASCII, so its length is its size in bytes.
export function asciiJson(value) {
  return JSON.stringify(value).replace(
    /[^\x00-\x7e]/g,
    (c) => BACKSLASH + "u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

const fail = (code, message) => {
  throw new ApiError(code, message);
};

function checkTags(x) {
  if (x.client !== undefined && x.client !== null)
    if (typeof x.client !== "string" || !CLIENT_TAG.test(x.client))
      fail(
        "bad-message",
        "`client` must be 1 to 32 of a-z, 0-9, dot and dash.",
      );
  if (x.engine !== undefined && x.engine !== null)
    if (typeof x.engine !== "string" || !ENGINE_TAG.test(x.engine))
      fail(
        "bad-message",
        "`engine` must be 1 to 64 of a-z, 0-9, dot, dash and plus.",
      );
}

// A report: { r: { kind?, mode, happened?, should?, text?, paint?, pitch?, client?, engine?, ... } }.
// `paint`, where the player painted on the picture of the pitch, is held to its shape
// and limits (src/net/paint.js); `selectedPieces` from older clients passes as it is.
// `bytes` is the request body's size. Returns the report to keep, with its `kind` set.
export function checkReport(msg, bytes, limits = LIMITS) {
  if (bytes > limits.reportBytes)
    fail("too-big", `A report is limited to ${limits.reportBytes} bytes.`);
  const r = msg?.r;
  if (!isObject(r)) fail("bad-message", "`r` must be the report.");
  const kind = r.kind ?? "throw";
  if (!REPORT_KINDS.includes(kind))
    fail("bad-message", "The report's `kind` is not one the game has.");
  if (!REPORT_MODES.includes(r.mode))
    fail("bad-message", "The report's `mode` is not one the game has.");
  if (kind === "throw") {
    for (const k of ["happened", "should"]) {
      if (typeof r[k] !== "string")
        fail("bad-message", `\`${k}\` must be text.`);
      if ([...r[k]].length > limits.reportChars)
        fail(
          "too-big",
          `Each answer is limited to ${limits.reportChars} characters.`,
        );
    }
    if (!r.happened.trim() && !r.should.trim())
      fail("bad-message", "Say what happened, or what should have happened.");
  } else {
    if (typeof r.text !== "string") fail("bad-message", "`text` must be text.");
    const text = r.text.trim();
    if (!text) fail("bad-message", "Say what you would like to tell us.");
    if ([...text].length > limits.feedbackChars)
      fail(
        "too-big",
        `Feedback is limited to ${limits.feedbackChars} characters.`,
      );
    if (r.happened !== undefined || r.should !== undefined)
      fail("bad-message", "Feedback carries `text`, not a throw's answers.");
  }
  for (const k of ["pitch", "room"])
    if (r[k] !== undefined && r[k] !== null)
      if (typeof r[k] !== "string" || !PITCH_CODE.test(r[k]))
        fail("bad-pitch", "That is not a pitch code.");
  if (r.paint !== undefined && r.paint !== null) {
    const why = paintProblem(r.paint, limits.paint ?? PAINT_LIMITS);
    if (why) fail("bad-message", why);
  }
  checkTags(r);
  return { ...r, kind };
}

// An error report from the web game or an app: { r: { kind: "error", source,
// message, stack?, version?, commit?, build?, engine?, client?, mode?, os?, browser?,
// installed?, v?, context?, crumbs?, game? } } and no other field (src/net/errors.js
// says what each is; the last four, version 2, src/net/error-detail.js). A `context`,
// `crumbs` or `game` that is not as the game makes it (a name that is no placeholder,
// a field the game has not) is left out and named in `dropped`. `client`,
// when sent, is one of ERROR_CLIENTS; an app's (ios, tvos, visionos) carries no
// `browser`, `installed` or `commit`. Returns what is logged and kept: the same fields,
// the message and stack scrubbed again (no query, fragment or pitch code), `sig`, a
// short hash of the source, the message and the stack's first frame, and `fp`, the
// fingerprint that groups one fault's reports across builds (errorFingerprint).
export function checkErrorReport(msg, bytes, limits = LIMITS) {
  if (bytes > limits.errorBytes)
    fail(
      "too-big",
      `An error report is limited to ${limits.errorBytes} bytes.`,
    );
  const r = msg?.r;
  if (!isObject(r) || r.kind !== ERROR_KIND)
    fail("bad-message", "`r` must be an error report.");
  for (const k of Object.keys(r))
    if (!ERROR_FIELDS.includes(k))
      fail("bad-message", `An error report carries no \`${k}\`.`);
  if (!ERROR_SOURCES.includes(r.source))
    fail("bad-message", "The error's `source` is not one the game has.");
  if (typeof r.message !== "string" || !r.message.trim())
    fail("bad-message", "`message` must be text.");
  if ([...r.message].length > limits.errorMessageChars)
    fail(
      "too-big",
      `\`message\` is limited to ${limits.errorMessageChars} characters.`,
    );
  if (r.stack !== undefined) {
    if (typeof r.stack !== "string")
      fail("bad-message", "`stack` must be text.");
    if ([...r.stack].length > limits.errorStackChars)
      fail(
        "too-big",
        `\`stack\` is limited to ${limits.errorStackChars} characters.`,
      );
  }
  const tag = (k, ok) => {
    if (r[k] !== undefined && !ok(r[k]))
      fail("bad-message", `The error's \`${k}\` is not one the game has.`);
  };
  tag("version", (v) => typeof v === "string" && VERSION_TAG.test(v));
  tag("commit", (v) => typeof v === "string" && COMMIT_TAG.test(v));
  tag("mode", (v) => ERROR_MODES.includes(v));
  tag("os", (v) => ERROR_OSES.includes(v));
  tag("browser", (v) => ERROR_BROWSERS.includes(v));
  tag("installed", (v) => typeof v === "boolean");
  tag("build", (v) => typeof v === "string" && BUILD_TAG.test(v));
  tag("client", (v) => v === null || ERROR_CLIENTS.includes(v));
  if (APP_CLIENTS.includes(r.client))
    for (const k of WEB_ONLY_FIELDS)
      if (r[k] !== undefined)
        fail("bad-message", `An app's error report carries no \`${k}\`.`);
  checkTags(r);
  const out = { ...r, message: scrubMessage(r.message) };
  if (r.stack !== undefined) out.stack = scrubMessage(r.stack);
  // version 2's detail (src/net/error-detail.js): a part that is not as the game makes
  // it is left out, never kept, and the error is kept without it
  if (r.v !== undefined && r.v !== DETAIL_VERSION)
    fail("bad-message", `The error report's \`v\` is ${DETAIL_VERSION}.`);
  const dropped = [];
  const part = (k, problem) => {
    if (r[k] === undefined) return;
    if (problem(r[k])) {
      delete out[k];
      dropped.push(k);
    }
  };
  part("context", contextProblem);
  part("crumbs", crumbsProblem);
  part("game", gameProblem);
  if (dropped.length) out.dropped = dropped;
  out.sig = createHash("sha256")
    .update(`${out.source}|${out.message}|${firstFrame(out.stack)}`)
    .digest("hex")
    .slice(0, 12);
  out.fp = errorFingerprint(out);
  return out;
}

// An error's text with what changes from one report of it to the next taken out:
// numbers (and 0x runs) become "#", so "index 12 out of range" and "index 40 out of
// range" are one error.
export const errorShape = (text) =>
  String(text ?? "")
    .replace(/0x[0-9a-f]+/gi, "#")
    .replace(/\d+/g, "#");

// A frame of a stack with what changes from build to build taken out: the address's
// origin (play. or the website), the bundle's content hash (esbuild's `[name]-[hash]`)
// and every number (line and column), so one error keeps its fingerprint across
// releases and hosts.
export const frameShape = (frame) =>
  errorShape(
    String(frame ?? "")
      .trim()
      .replace(/\b(?:https?|blob|wss?):\/\/[^/\s'"()<>]+/gi, "")
      .replace(/-[A-Z0-9]{8}\.(js|mjs|wasm)\b/g, ".$1"),
  );

// The first `n` lines of a stack that name a place (file:line:col), as firstFrame
// finds the first.
export function topFrames(stack, n = 3) {
  const out = [];
  for (const line of String(stack ?? "").split("\n")) {
    if (out.length >= n) break;
    if (/:\d+(:\d+)?\)?\s*$/.test(line)) out.push(line.trim());
  }
  return out;
}

// A stored error's fingerprint (API.md "An error report"): the client that sent it, its
// message with the numbers taken out and its top three frames, shaped as above, hashed
// to 16 hex characters. The same fault from any build, host or device of one client
// shares it; `sig` (source, message, first frame as sent) stays as it was for the log.
export function errorFingerprint(e) {
  const frames = topFrames(e?.stack).map(frameShape).join("\n");
  return createHash("sha256")
    .update(`${e?.client ?? "unknown"}|${errorShape(e?.message)}|${frames}`)
    .digest("hex")
    .slice(0, 16);
}

// A recorded one-device match: { g: { mode, start, actions, hashes?, file?, final?, client?, engine?, ... } }.
export function checkGame(msg, bytes, limits = LIMITS) {
  if (bytes > limits.gameBytes)
    fail(
      "too-big",
      `A recorded match is limited to ${limits.gameBytes} bytes.`,
    );
  const g = msg?.g;
  if (!isObject(g)) fail("bad-message", "`g` must be the match.");
  if (!GAME_MODES.includes(g.mode))
    fail(
      "bad-message",
      "The match's `mode` is not one that is recorded this way.",
    );
  if (typeof g.start !== "string" || !g.start)
    fail("bad-message", "`start` must be the match's first snapshot.");
  if (!Array.isArray(g.actions) || !g.actions.every(isObject))
    fail("bad-message", "`actions` must be a list of actions.");
  if (g.actions.length > limits.gameActions)
    fail(
      "too-big",
      `A recorded match is limited to ${limits.gameActions} actions.`,
    );
  if (g.hashes !== undefined && g.hashes !== null) {
    if (
      !Array.isArray(g.hashes) ||
      g.hashes.length !== g.actions.length ||
      !g.hashes.every((x) => typeof x === "number" || typeof x === "string")
    )
      fail("bad-message", "`hashes` must be one hash an action.");
  }
  if (g.file !== undefined && g.file !== null && typeof g.file !== "string")
    fail("bad-message", "`file` must be text.");
  // the match's last snapshot, sent by a client that pays its badges at once (API.md
  // "Badges"); the whole message is held to gameBytes above
  if (g.final !== undefined && g.final !== null && typeof g.final !== "string")
    fail("bad-message", "`final` must be the match's last snapshot.");
  checkTags(g);
  return g;
}

// A share: { g: { client?, engine, start, log, end } }. Returns { g } to check (`client`
// checked and dropped), or { why: "too-long" }. The function knows no Kubb: what the
// match is, the reel function checks.
export function checkShare(msg, bytes, limits = LIMITS) {
  const g = msg?.g;
  if (!isObject(g)) fail("bad-message", "`g` must be the match.");
  checkTags(g);
  if (typeof g.engine !== "string")
    fail("bad-message", "`engine` must name the engine that played it.");
  if (typeof g.start !== "string" || !g.start)
    fail("bad-message", "`start` must be the match's first snapshot.");
  if (
    !Array.isArray(g.log) ||
    !g.log.every((e) => isObject(e) && isObject(e.a))
  )
    fail("bad-message", "`log` must be a list of { a: <action> }.");
  const end = g.end;
  if (
    !isObject(end) ||
    (end.winner !== "A" && end.winner !== "B") ||
    !Number.isSafeInteger(end.throws) ||
    end.throws < 0
  )
    fail("bad-message", "`end` must be { winner, throws }.");
  if (
    bytes > limits.shareBytes ||
    g.log.length > limits.shareActions ||
    g.start.length > limits.shareStartBytes
  )
    return { why: "too-long" };
  return {
    g: {
      engine: g.engine,
      start: g.start,
      log: g.log,
      end: { winner: end.winner, throws: end.throws },
    },
  };
}

// What a share is known by, so the same match shared again gets the same link: the
// SHA-256 of its first snapshot and its log, as sent.
export const shareHash = (g) =>
  createHash("sha256")
    .update(asciiJson([g.start, g.log]))
    .digest("hex");

// A fresh pitch code: 10 of the code alphabet for a shared match, 12 (as the clients
// make one) for a pitch the api makes (social.mjs). `pick(n)` is a whole number from 0
// to n - 1: crypto.randomInt unless a test gives one.
const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export function newPitchCode(pick = randomInt, length = 10) {
  let code = "";
  for (let i = 0; i < length; i++)
    code += CODE_ALPHABET[pick(CODE_ALPHABET.length)];
  return code;
}

// What a share is refused for before anything is spent on it (the day's counter, the
// reel function), on signals it would refuse anyway, so an honest share is answered
// exactly as before (backend/reels/check.mjs): a log with no action (never a finished
// match), an action with no `type`, a claimed throw count that is not the log's own
// count of throws (the reel function's replay counts the same and refuses a match whose
// count differs), and a start that is not a snapshot (JSON with its `opts`). Null when
// it may go on. A match with no throw at all (a resignation) is not refused here: the
// reel function takes one.
export function shareProblem(g) {
  if (!g.log.length) return "does-not-replay";
  let throws = 0;
  for (const e of g.log) {
    if (typeof e.a.type !== "string") return "does-not-replay";
    if (e.a.type === "throw") throws++;
  }
  if (throws !== g.end.throws) return "does-not-replay";
  let start = null;
  try {
    start = JSON.parse(g.start);
  } catch {
    start = null;
  }
  if (!isObject(start) || !isObject(start.opts)) return "does-not-replay";
  return null;
}

// The origin gate's key against what a request carried, in constant time: both are
// hashed first, so neither their lengths nor their bytes show in the time it takes.
export function originKeyMatches(given, key) {
  if (typeof given !== "string" || typeof key !== "string" || !key)
    return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(key).digest();
  return timingSafeEqual(a, b);
}

// The day's caps on stored matches and reports from the function's environment
// (infra/pitches.json): a whole number above 0 is a cap; absent, empty or 0 is none.
export function capsFromEnv(env = {}) {
  const n = (name) => {
    const v = Number(env[name]);
    return Number.isSafeInteger(v) && v > 0 ? v : null;
  };
  return {
    gamesPerDay: n("GAMES_PER_DAY"),
    gameBytesPerDay: n("GAME_BYTES_PER_DAY"),
    reportsPerDay: n("REPORTS_PER_DAY"),
    reportBytesPerDay: n("REPORT_BYTES_PER_DAY"),
  };
}

// The CORS filter. `allowed` is a list of origins; an entry without a port matches any
// port ("http://localhost" allows http://localhost:5173).
export function originAllowed(origin, allowed) {
  let o;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  return allowed.some((entry) => {
    let a;
    try {
      a = new URL(entry);
    } catch {
      return false;
    }
    return (
      a.protocol === o.protocol &&
      a.hostname === o.hostname &&
      (a.port === "" || a.port === o.port)
    );
  });
}

export function parseOrigins(text) {
  return String(text ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
