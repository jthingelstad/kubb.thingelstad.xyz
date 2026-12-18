// What the api function writes to its log about how the game is used: one `product`
// line for each thing a player did that the dashboards count (a pitch made, a match
// started or ended, a match against the computer kept, a report, a share, a reel
// asked for (answered unavailable since web 3.0.24), a replay opened). Pure: no AWS. The contract is backend/api/API.md "Logs".
//
// A product line never says who. It carries no pitch code, no name, no member id, no
// typed text and no address: only the kind of thing that happened and a few small facts
// about it (which engine, which scene, how many people). PRODUCT_FIELDS is the whole
// list, and productLine drops anything that is not on it or is not the plain value its
// field takes, so a new field is a decision made here and held by a test
// (tests/api/product.test.mjs), never something that rides in with a request.

import { GAME_MODES, REPORT_KINDS, REPORT_MODES, isObject } from "./checks.mjs";

// A short lower case word, as the engine spells its own ids ("night", "pro", "2-4-6").
// A generated name has a capital and a space, so it is never one.
const WORD = /^[a-z0-9][a-z0-9-]{0,23}$/;
const word = (x) => (typeof x === "string" && WORD.test(x) ? x : null);
const oneOf = (list) => (x) => (list.includes(x) ? x : null);
const count = (max) => (x) =>
  Number.isSafeInteger(x) && x >= 0 && x <= max ? x : null;
const flag = (x) => (typeof x === "boolean" ? x : null);
const MINOR = /^\d{1,3}\.\d{1,3}$/;
const engine = (x) => (typeof x === "string" && MINOR.test(x) ? x : null);
const SIDES = /^[0-6]v[0-6]$/;
const sides = (x) => (typeof x === "string" && SIDES.test(x) ? x : null);

// the list of pitches' filters (pitch-list.mjs FILTERS; kept here so this file stays pure)
const FILTER_NAMES = [
  "all",
  "playing",
  "need",
  "yours",
  "following",
  "played",
  "house",
  "near",
  "new",
];

// The program that sent a request or played a seat: the web, the iPhone and iPad app,
// the Android app, the Apple TV and the Vision Pro apps, another tag, or none said.
const FRONTS = [
  "web",
  "ios",
  "android",
  "tvos",
  "visionos",
  "other",
  "unknown",
];
const front = oneOf(FRONTS);
// How many of a match's seats, or of its watchers, were on each front: { web: 2,
// ios: 1 }, only fronts with one or more. Counts, never who.
const fronts = (max) => (x) => {
  if (!isObject(x)) return null;
  const out = {};
  for (const f of FRONTS) {
    const n = x[f];
    if (n === undefined) continue;
    if (!Number.isSafeInteger(n) || n < 1 || n > max) return null;
    out[f] = n;
  }
  return Object.keys(out).length &&
    Object.keys(x).length === Object.keys(out).length
    ? out
    : null;
};

// action -> { field: its check }. A check returns the value to log, or null to drop it.
export const PRODUCT_FIELDS = Object.freeze({
  // a pitch was made (its `open` push, the first time)
  "pitch-open": {},
  // a match started on a pitch (its `start` push, the first time)
  "match-start": {
    engine,
    scene: word,
    opening: word,
    raising: word,
    sides, // seats a side, people and computers together: "2v2"
    people: count(12),
    computers: count(12),
    level: word, // the computers' level; "mixed" when they play at several
    rematch: flag,
    apps: fronts(12), // the people's seats by front: { web: 1, ios: 1 }
    watching: fronts(100), // the watchers connected as it started, by front
  },
  // a match on a pitch ended and its replay was kept (its `keep` push, the first time)
  "match-over": {
    engine,
    actions: count(100_000),
    minutes: count(100_000),
    apps: fronts(12), // the people's seats by front, as it ended
    watching: fronts(100), // the watchers connected as it ended, by front
  },
  // a match on one device, against or between computers, was kept (`game`)
  game: {
    mode: oneOf(GAME_MODES),
    front,
    engine,
    scene: word,
    level: word,
    outcome: oneOf(["finished", "left"]),
    how: word,
    winner: oneOf(["player", "computer"]),
    actions: count(100_000),
  },
  // a report was kept (`report`)
  report: {
    kind: oneOf(REPORT_KINDS),
    mode: oneOf(REPORT_MODES),
    front,
    engine,
  },
  // a match against the computer was shared, or was not (`share`)
  share: {
    front,
    engine,
    outcome: oneOf(["shared", "again", "refused"]),
    why: word,
  },
  // a highlight reel was asked for (`reel`): since web 3.0.24 always "none",
  // "unavailable" (the reels are gone, docs/CHECKS.md)
  reel: {
    outcome: oneOf(["none"]),
    why: word,
  },
  // a kept replay was asked for (`replay`)
  replay: {
    outcome: oneOf(["found", "expired", "none"]),
  },
  // a sign-in mail was asked for (`account/start`): what Turnstile said, and whether
  // the mail went (never the address)
  "account-start": {
    turnstile: oneOf(["pass", "fail", "missing", "error", "app"]),
    outcome: oneOf(["sent", "turnstile", "slow-down", "failed"]),
  },
  // a sign-in link or code was used (`account/verify`), and whether it made an account
  "account-verify": {
    via: oneOf(["link", "code"]),
    outcome: oneOf(["ok", "bad-code", "killed", "expired"]),
    created: flag,
  },
  // an account was deleted (`DELETE account`)
  "account-delete": {},
  // a TV was signed in by a code a phone confirmed (API.md "Signing in a TV")
  "account-device": {
    step: oneOf(["start", "confirm", "signed-in"]),
    outcome: oneOf(["ok", "expired"]),
  },
  // a pitch's place was set by its maker (`PUT pitch/<code>/place`): listed or not, and
  // whether this was the first time
  "pitch-place": { listed: flag, first: flag },
  // a pitch was made (`POST pitches`, Throwing Wood 3.0): a Quick Pitch, or a lasting
  // one's mode, and whether it has a PIN
  "pitch-make": {
    kind: oneOf(["quick", "invite", "open", "nearby"]),
    pin: flag,
  },
  // a pitch's owner pulled up stakes (`DELETE pitch/<code>`)
  "pitch-stakes": {},
  // an owner opened a faded pitch again (`POST pitch/<code>/open-again`)
  "pitch-reopen": {},
  // the list of pitches was read (`GET pitches/list`): the filter and the rows on the page
  "pitches-list": { filter: oneOf(FILTER_NAMES), n: count(20) },
  // a tag was looked up (`GET tag/<TAG>`, Throwing Wood 3.0): what it named, or none
  "tag-lookup": { kind: oneOf(["player", "pitch", "game", "none"]) },
  // a pitch was watched, or no longer (`PUT` or `DELETE account/watch/<code>`)
  watch: { on: flag },
  // people came to a watched pitch's lobby (a `lobby` push): its watchers, how many were
  // pushed, the devices Apple took and the tokens it said are gone
  "watch-push": {
    watchers: count(1000),
    pushed: count(1000),
    devices: count(10_000),
    gone: count(10_000),
  },
  // an emote was bought, or asked for (`POST account/emotes/buy`, Throwing Wood 3.0): its
  // tier (`flags` for a flag), which emote (a catalog id, never who) and what came of it
  "emote-buy": {
    tier: oneOf(["beginner", "club", "pro", "flags"]),
    emote: word,
    outcome: oneOf(["bought", "owned", "chips", "off"]),
  },
  // a gift of chips (and an emote) was settled for an account (gifts.mjs, API.md
  // "Gifts"): the gift's id (a slug of ours, never who), what came of it and its chips
  "chips-gift": {
    gift: word,
    outcome: oneOf(["paid", "already", "ineligible", "failed"]),
    chips: count(100_000),
  },
});

// The line for `action`: { event: "product", action, ...the fields that pass }. An
// action that is not on the list is no line at all (null).
export function productLine(action, fields = {}) {
  const allowed = PRODUCT_FIELDS[action];
  if (!allowed) return null;
  const line = { event: "product", action };
  for (const [name, check] of Object.entries(allowed)) {
    const value = fields?.[name];
    if (value === undefined || value === null) continue;
    const checked = check(value);
    if (checked !== null) line[name] = checked;
  }
  return line;
}

// ---------- reading the small facts out of what was sent ----------

// The program that sent a request: "web", "ios", "android", "tvos", "visionos", another
// tag ("other") or none ("unknown").
const NAMED = ["web", "ios", "android", "tvos", "visionos"];
export function frontOf(client) {
  if (client === undefined || client === null || client === "unknown")
    return "unknown";
  return NAMED.includes(client) ? client : "other";
}

// A pitch push's counts by client tag ({ web: 2, "some-tag": 1, unknown: 1 }, server 39)
// as counts by front: every tag through frontOf, at most `max` in all. Null for anything
// that is not such counts, so the field is left out.
export function frontsOf(counts, max = 100) {
  if (!isObject(counts)) return null;
  const out = {};
  let total = 0;
  for (const [tag, n] of Object.entries(counts)) {
    if (!Number.isSafeInteger(n) || n < 1) return null;
    total += n;
    const f = frontOf(tag);
    out[f] = (out[f] ?? 0) + n;
  }
  return total > 0 && total <= max ? out : null;
}

// An engine version as its major.minor ("1.0.0" and "1.0" are both "1.0"), or null.
export function engineOf(version) {
  if (typeof version !== "string") return null;
  const m = /^(\d{1,3})\.(\d{1,3})(?:[.+-]|$)/.exec(version);
  return m ? `${m[1]}.${m[2]}` : null;
}

const seats = (team) =>
  Array.isArray(team?.players) ? Math.min(team.players.length, 6) : 0;
const listed = (list) => (Array.isArray(list) ? list.slice(0, 6) : []);
const isCpu = (p) => p?.cpu === true;

// The level a match's computer plays at when the match names none (the engine's own
// default, autothrow.tune.level: a start that says nothing means Club).
const DEFAULT_LEVEL = "club";

// The level the computers of a match play at: the one they share, "mixed" when they
// differ, null when no computer plays. `match` is the match's own computer level
// (`computer` in its options), `seatLevels` one entry for each computer player in a
// team (its own level, or nothing for the match's), `side` whether a whole side is
// the computer's. The Kid computer is the match's: with it every computer is Kid.
function levelOf(match, seatLevels, side) {
  const base = typeof match === "string" ? match : DEFAULT_LEVEL;
  const levels = new Set(
    seatLevels.map((l) =>
      base === "kid" ? "kid" : typeof l === "string" ? l : base,
    ),
  );
  if (side) levels.add(base);
  if (levels.size === 0) return null;
  return levels.size === 1 ? [...levels][0] : "mixed";
}

// From a pitch's start: the match's `meta` as the host sent it and its number.
// `meta.players` lists each side as it is seated, people and computer players
// together in any order, a computer player marked `cpu: true` with its level;
// `meta.cpu` names a side nobody is on, which the match's computer plays. The
// match's own `computer` level is in the setup either way, so it is read only for
// the computers that take it.
export function startFacts(meta, n, body = {}) {
  const setup = isObject(meta?.setup) ? meta.setup : {};
  const a = seats(setup.teams?.A);
  const b = seats(setup.teams?.B);
  const seated = [...listed(meta?.players?.A), ...listed(meta?.players?.B)];
  const cpuSeats = seated.filter(isCpu);
  const side = meta?.cpu === "A" || meta?.cpu === "B" ? meta.cpu : null;
  return {
    engine: engineOf(meta?.engine),
    scene: setup.scene,
    opening: setup.opening,
    raising: setup.raising,
    sides: `${a}v${b}`,
    people: seated.length - cpuSeats.length,
    // a side that is the computer's is one computer, whatever its setup lists
    computers: cpuSeats.length + (side ? 1 : 0),
    level: levelOf(
      setup.computer,
      cpuSeats.map((p) => p.level),
      side !== null,
    ),
    rematch: Number.isSafeInteger(n) ? n > 1 : null,
    // which apps (server 39): absent from an older pitch server, so no field
    apps: frontsOf(body?.apps, 12),
    watching: frontsOf(body?.watching, 100),
  };
}

// From a pitch's kept replay: how long the match was.
export function overFacts(body) {
  const ms = body?.at - body?.started;
  return {
    engine: engineOf(body?.meta?.engine),
    actions: Array.isArray(body?.log) ? body.log.length : null,
    minutes: Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60_000) : null,
    apps: frontsOf(body?.apps, 12),
    watching: frontsOf(body?.watching, 100),
  };
}

// From a match played on one device (`game`).
export function gameFacts(g) {
  const options = isObject(g?.options) ? g.options : {};
  const over = g?.end?.over === true;
  const winner = g?.end?.winner;
  return {
    mode: g?.mode,
    front: frontOf(g?.client),
    engine: engineOf(g?.engine),
    scene: options.scene,
    // a match on one device always has a side that is the computer's
    level: levelOf(
      options.computer,
      ["A", "B"]
        .flatMap((s) => listed(options.teams?.[s]?.players))
        .filter(isCpu)
        .map((p) => p.level),
      true,
    ),
    outcome: over ? "finished" : "left",
    how: over ? g.end.how : null,
    // a solo match's person is side A
    winner:
      over && g?.mode === "solo" && (winner === "A" || winner === "B")
        ? winner === "A"
          ? "player"
          : "computer"
        : null,
    actions: Array.isArray(g?.actions) ? g.actions.length : null,
  };
}
