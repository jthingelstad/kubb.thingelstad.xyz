// What an error report (backend/api/API.md "An error report", version 2) carries beyond
// the error itself, so that a stored report alone lets someone find the cause and replay
// the game to the moment it failed (Jamie, 2026-12-18: "make sure the error reports have
// enough information for Claude to be able to investigate and work on it"):
//
//   context  the moment: time since start, in the background or not, online, the pitch
//            connection, the screen, the bot's level, the scene, the phase, the turn,
//            settings that change play, the device's class, its memory, the OS version
//   crumbs   the last CRUMBS things that happened, oldest first: screens, button ids,
//            the game's own actions, the connection, the page going to the background;
//            each a kind and a name from code, never anything typed
//   game     the match or practice it happened in, with every name, player id and
//            member id replaced by a placeholder (placeholderGame), on its engine: the
//            snapshot now, and the start with the actions since, which replay it
//
// The privacy rule is the error report's: never a name (generated or typed), member id,
// account id, address, pitch code or user agent, nothing linked to an account. A
// context or crumb field is a number, a boolean or a short token from code
// (TOKEN: no spaces, so no typed sentence or name fits); the server refuses any other
// field. A game whose names are not all placeholders (gameProblem) is dropped by the
// server, never kept, and the rest of the report is kept.
//
// Pure: the web's reporter (src/net/errors.js), the api's checks (backend/api/checks.mjs)
// and the apps' tests share it. The apps build the same shape (API.md).

export const DETAIL_VERSION = 2;
export const DETAIL_LIMITS = Object.freeze({
  crumbs: 30, // at most this many, the newest
  crumbAgeMs: 24 * 3600 * 1000, // a crumb's `t` is 0 to this many ms before the error
  gameBytes: 180 * 1024, // the game, as JSON (a match's 300 or so actions and two snapshots)
  actions: 4000,
  ops: 2000,
  settings: 16,
});

// A short token from code: a screen's name, a button's id, an action's type, a scene.
export const TOKEN = /^[A-Za-z0-9_./:#+-]{1,48}$/;
const LOWER = /^[a-z0-9_.-]{1,24}$/;

export const CRUMB_KINDS = Object.freeze([
  "screen", // a screen opened (the counts' names: /home, /solo, ...)
  "tap", // a button pressed: its id in code (the web's data-test), never its words
  "play", // an action the game applied: its type (throw, raise, thrower, ...)
  "count", // a counted action (match_started_solo, ...)
  "net", // the pitch connection: connecting, open, reconnecting, closed, replaced
  "page", // the page or app: hidden, visible, offline, online, memory
  "error", // an error before this one: its source
]);

export const CONN_STATES = Object.freeze([
  "none",
  "connecting",
  "open",
  "reconnecting",
  "closed",
  "replaced",
  "lobby",
  "match",
  "unreachable",
]);
export const DEVICE_CLASSES = Object.freeze([
  "phone",
  "tablet",
  "desktop",
  "tv",
  "vision",
  "other",
]);
export const LEVELS = Object.freeze(["kid", "beginner", "club", "pro"]);
export const PRESSURES = Object.freeze(["normal", "warning", "critical"]);

const int = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (lo, hi) => (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const bool = (v) => typeof v === "boolean";
const oneOf = (list) => (v) => list.includes(v);
const token = (re) => (v) => typeof v === "string" && re.test(v);

// Every field `context` may carry, and what it may hold.
// A tag in its one form (src/net/tags.js TAG_RULES): "#" and 8 of its alphabet.
const MATCH_TAG = /^#[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/;

export const CONTEXT_FIELDS = Object.freeze({
  since: int(0, 1e11), // ms since the page loaded or the app launched
  hidden: bool, // the page or app was in the background
  online: bool, // the device said it was online
  conn: oneOf(CONN_STATES), // the pitch connection, "none" off a pitch
  screen: token(TOKEN), // the screen it happened on (the counts' name)
  level: oneOf(LEVELS), // the computer's level in the match or practice
  scene: token(LOWER),
  phase: token(LOWER), // the game's phase
  need: token(LOWER), // what the game waited for (throw, raise, over, ...)
  turn: int(0, 9999),
  side: oneOf(["A", "B"]), // whose turn
  actions: int(0, 100000), // actions in the match so far
  settings: (v) => settingsProblem(v) === null, // settings that change play
  osVersion: token(/^\d{1,3}(\.\d{1,3}){0,2}$/), // the apps' OS version
  device: oneOf(DEVICE_CLASSES), // the device's class, never its model
  viewport: (v) =>
    v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).every((k) => k === "w" || k === "h") &&
    int(0, 20000)(v.w) &&
    int(0, 20000)(v.h),
  dpr: num(0, 10),
  memory: num(0, 4096), // the device's memory, GB, where it says
  heap: int(0, 1e6), // the page's or app's memory in use, MB, where known
  pressure: oneOf(PRESSURES), // the OS's memory warning, where known
  // The match's tags (API.md "Tags"), never a player's: the pitch's, on any pitch; the
  // game's once the api keeps it (a pitch's game, or a signed-in match after `game`
  // answered { ok, tag }). errors:show looks the game's up for its replay.
  pitchTag: token(MATCH_TAG),
  gameTag: token(MATCH_TAG),
});

function settingsProblem(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v))
    return "`settings` must be an object";
  const keys = Object.keys(v);
  if (keys.length > DETAIL_LIMITS.settings)
    return `\`settings\` holds at most ${DETAIL_LIMITS.settings}`;
  for (const k of keys) {
    if (!/^[A-Za-z_]{1,24}$/.test(k)) return "a setting's name is not one";
    const x = v[k];
    if (!(bool(x) || num(-1e6, 1e6)(x) || token(LOWER)(x)))
      return `the setting \`${k}\` is not a number, a boolean or a short token`;
  }
  return null;
}

// Why a `context` is refused, or null.
export function contextProblem(c) {
  if (c === null || typeof c !== "object" || Array.isArray(c))
    return "`context` must be an object";
  for (const [k, v] of Object.entries(c)) {
    const ok = CONTEXT_FIELDS[k];
    if (!ok) return `\`context\` carries no \`${k}\``;
    if (!ok(v)) return `\`context.${k}\` is not one the game has`;
  }
  return null;
}

// Why `crumbs` are refused, or null.
export function crumbsProblem(list) {
  if (!Array.isArray(list)) return "`crumbs` must be a list";
  if (list.length > DETAIL_LIMITS.crumbs)
    return `\`crumbs\` holds at most ${DETAIL_LIMITS.crumbs}`;
  for (const c of list) {
    if (c === null || typeof c !== "object" || Array.isArray(c))
      return "a crumb must be { t, k, n }";
    for (const k of Object.keys(c))
      if (!["t", "k", "n"].includes(k)) return `a crumb carries no \`${k}\``;
    if (!int(-DETAIL_LIMITS.crumbAgeMs, 0)(c.t))
      return "a crumb's `t` is ms before the error (0 or less)";
    if (!CRUMB_KINDS.includes(c.k))
      return "a crumb's `k` is not one the game has";
    if (!token(TOKEN)(c.n)) return "a crumb's `n` must be a short token";
  }
  return null;
}

// ---------- the game, with placeholders for every name ----------

// The placeholders (API.md "An error report", "The game"): a side's team "Team A" or
// "Team B"; its players "Player A1", "Player A2", ... (a side of one player whose name
// is the team's is "Team A" in both places); each player's id "paa", "pab", ... (the
// side, then a letter by place: ids are letters only); each member id "member1", ...
export const PLACEHOLDER_NAME = /^(Team [AB]|Player [AB]\d{1,2})$/;
export const PLACEHOLDER_ID = /^p[ab][a-z]{1,2}$/;
export const PLACEHOLDER_KEY = /^member\d{1,3}$/;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const placeId = (side, i) =>
  `p${side.toLowerCase()}${i < 26 ? LETTERS[i] : LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26]}`;

const parse = (text) => {
  try {
    return typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

// The team lists a snapshot names: its options' and its game's.
function teamsOf(snap) {
  const out = [];
  if (snap?.opts?.teams) out.push(snap.opts.teams);
  if (snap?.save?.game?.teams) out.push(snap.save.game.teams);
  return out;
}

// The swaps for the names, ids and member ids in these snapshots: [original, placeholder].
export function placeholderSwaps(snapshots) {
  const names = new Map();
  const ids = new Map();
  const keys = new Map();
  for (const snap of snapshots)
    for (const teams of teamsOf(snap))
      for (const side of ["A", "B"]) {
        const t = teams?.[side];
        if (!t) continue;
        const players = Array.isArray(t.players) ? t.players : [];
        if (typeof t.name === "string" && !names.has(t.name))
          names.set(t.name, `Team ${side}`);
        players.forEach((p, i) => {
          if (typeof p?.name === "string" && !names.has(p.name))
            names.set(p.name, `Player ${side}${i + 1}`);
          if (typeof p?.id === "string" && !ids.has(p.id))
            ids.set(p.id, placeId(side, i));
          if (typeof p?.key === "string" && !keys.has(p.key))
            keys.set(p.key, `member${keys.size + 1}`);
        });
      }
  // a placeholder is never itself swapped
  const swaps = [];
  for (const map of [names, ids, keys])
    for (const [from, to] of map) if (from !== to) swaps.push([from, to]);
  return swaps;
}

const WORD = "[\\p{L}\\p{N}_]";
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const longestFirst = (swaps) =>
  [...swaps].sort((a, b) => b[0].length - a[0].length);

// Where the engine's JSON holds a player's name or id (its snapshot, and session/namecheck.lua
// for the log): a whole string under one of these keys, or in a list under one; and the
// keys of these objects, which are player ids. Anywhere else a string that equals an id is
// the engine's own word (a player typed "Turn" has the id `turn`, and the snapshot a `turn`
// of its own: Codex on throwingwood-apple#339), so it is never swapped there; the leak check
// then cuts that part rather than send one that no longer restores.
const IDENTITY_VALUES = new Set([
  "id",
  "key",
  "name",
  "player",
  "inkaster",
  "lastThrower",
  "lastTosser",
  "inkBy",
  "ids",
  "deal",
  "inkastOrder",
]);
const IDENTITY_OBJECTS = new Set(["inkast", "inkastAt"]);

// JSON text with every name, player id and member id swapped for its placeholder where the
// engine keeps one (IDENTITY_VALUES, IDENTITY_OBJECTS), and each name standing as a whole
// word inside any other string (a line of the score sheet: "Oak Owls resigned: Mighty
// Moose wins"). Nothing else is touched: numbers keep their text, so the hash holds.
export function swapTokens(text, swaps) {
  const src = String(text);
  const ordered = longestFirst(swaps);
  const exact = new Map(
    ordered.map(([from, to]) => [JSON.stringify(from), JSON.stringify(to)]),
  );
  const inner = ordered
    .filter(([from, to]) => from.length >= 2 && PLACEHOLDER_NAME.test(to))
    .map(([from, to]) => [
      new RegExp(
        `(?<!${WORD})${escapeRe(JSON.stringify(from).slice(1, -1))}(?!${WORD})`,
        "gu",
      ),
      JSON.stringify(to).slice(1, -1),
    ]);
  const words = (lit) => inner.reduce((t, [re, to]) => t.replace(re, to), lit);
  const stack = []; // { obj, at: the key it stands under, key: the last key read, wantKey }
  const under = (top) => (top ? (top.obj ? top.key : top.at) : null);
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      const raw = src.slice(i, j + 1);
      const top = stack[stack.length - 1];
      if (top?.obj && top.wantKey) {
        out +=
          IDENTITY_OBJECTS.has(top.at) && exact.has(raw) ? exact.get(raw) : raw;
        try {
          top.key = JSON.parse(raw);
        } catch {
          top.key = null;
        }
        top.wantKey = false;
      } else if (IDENTITY_VALUES.has(under(top)) && exact.has(raw)) {
        out += exact.get(raw);
      } else {
        out += words(raw);
      }
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "[")
      stack.push({
        obj: c === "{",
        at: under(stack[stack.length - 1]),
        key: null,
        wantKey: c === "{",
      });
    else if (c === "}" || c === "]") stack.pop();
    else if (c === ",") {
      const top = stack[stack.length - 1];
      if (top?.obj) top.wantKey = true;
    }
    out += c;
    i++;
  }
  return out;
}

// Every string in JSON text, keys too, as parsed (escapes read).
function stringsOf(text) {
  const out = [];
  const walk = (x) => {
    if (typeof x === "string") out.push(x);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object")
      for (const [k, v] of Object.entries(x)) {
        out.push(k);
        walk(v);
      }
  };
  try {
    walk(JSON.parse(text));
  } catch {
    out.push(String(text));
  }
  return out;
}

// Whether an original name or id is still anywhere in the text as a word, in any case:
// then that part is not sent.
export function leaks(text, swaps) {
  const res = swaps
    .filter(([from]) => from.length >= 2)
    .map(
      ([from]) => new RegExp(`(?<!${WORD})${escapeRe(from)}(?!${WORD})`, "iu"),
    );
  if (!res.length) return false;
  return stringsOf(text).some((s) => res.some((re) => re.test(s)));
}

// The game as an error report carries it, every name replaced (null when there is none
// to send). `trail` is the client's: a match's { kind: "match", start, actions, now } or
// practice's { kind: "practice", opts, ops }; `now` the snapshot at the error. Whatever
// part would still hold a name is left out and listed in `cut`; when the whole is over
// DETAIL_LIMITS.gameBytes, start and actions go first, then now.
export function placeholderGame({ trail, now = null, engine = null }) {
  if (!trail || typeof trail !== "object") return null;
  const game = { kind: trail.kind === "practice" ? "practice" : "match" };
  if (typeof engine === "string" && /^[a-z0-9.+-]{1,64}$/.test(engine))
    game.engine = engine;
  const cut = [];
  if (game.kind === "practice") {
    const opts = trail.opts ?? null;
    const ops = Array.isArray(trail.ops)
      ? trail.ops.slice(-DETAIL_LIMITS.ops)
      : [];
    if (opts && typeof opts === "object") game.opts = opts;
    game.ops = ops;
    if (ops.length < (trail.ops?.length ?? 0)) cut.push("ops-before");
  } else {
    const nowText = typeof now === "string" ? now : (trail.now ?? null);
    const start = typeof trail.start === "string" ? trail.start : null;
    const swaps = placeholderSwaps([parse(start), parse(nowText)]);
    const put = (key, text) => {
      if (typeof text !== "string") return;
      const out = swapTokens(text, swaps);
      if (leaks(out, swaps)) cut.push(`${key}-names`);
      else game[key] = out;
    };
    put("now", nowText);
    put("start", start);
    if (game.start !== undefined && Array.isArray(trail.actions)) {
      const out = swapTokens(JSON.stringify(trail.actions), swaps);
      if (leaks(out, swaps) || trail.actions.length > DETAIL_LIMITS.actions) {
        delete game.start;
        cut.push("actions");
      } else game.actions = JSON.parse(out);
    } else if (game.start !== undefined) {
      delete game.start;
    }
  }
  if (cut.length) game.cut = cut;
  return fitGame(game);
}

const size = (x) => JSON.stringify(x).length;

// The game cut to DETAIL_LIMITS.gameBytes: start and actions first (the snapshot now
// still shows the moment), then the snapshot now; practice drops its oldest steps.
export function fitGame(game, max = DETAIL_LIMITS.gameBytes) {
  if (!game) return null;
  const g = { ...game, cut: [...(game.cut ?? [])] };
  if (size(g) > max && g.start !== undefined) {
    delete g.start;
    delete g.actions;
    g.cut.push("start-size");
  }
  if (size(g) > max && g.now !== undefined) {
    delete g.now;
    g.cut.push("now-size");
  }
  while (size(g) > max && Array.isArray(g.ops) && g.ops.length) {
    g.ops = g.ops.slice(Math.ceil(g.ops.length / 2));
    if (!g.cut.includes("ops-size")) g.cut.push("ops-size");
  }
  if (!g.cut.length) delete g.cut;
  return size(g) > max ? null : g;
}

const GAME_FIELDS = [
  "kind",
  "engine",
  "now",
  "start",
  "actions",
  "opts",
  "ops",
  "cut",
];

// Why a game is not kept (the server's check), or null. Every team and player name in a
// snapshot must be a placeholder, every player id and member id too, and a thrower
// action names a placeholder id; practice's options and steps hold only numbers,
// booleans and short lower-case tokens.
export function gameProblem(g, max = DETAIL_LIMITS.gameBytes) {
  if (g === null || typeof g !== "object" || Array.isArray(g))
    return "`game` must be an object";
  for (const k of Object.keys(g))
    if (!GAME_FIELDS.includes(k)) return `\`game\` carries no \`${k}\``;
  if (!["match", "practice"].includes(g.kind))
    return "`game.kind` is match or practice";
  if (g.engine !== undefined && !token(/^[a-z0-9.+-]{1,64}$/)(g.engine))
    return "`game.engine` is not an engine";
  if (size(g) > max) return `\`game\` is limited to ${max} bytes`;
  if (
    g.cut !== undefined &&
    !(Array.isArray(g.cut) && g.cut.every(token(LOWER)))
  )
    return "`game.cut` is a list of tokens";
  if (g.kind === "practice") {
    if (g.now !== undefined || g.start !== undefined || g.actions !== undefined)
      return "practice carries `opts` and `ops`";
    if (g.opts !== undefined && plainProblem(g.opts))
      return "practice's `opts`: " + plainProblem(g.opts);
    if (g.ops !== undefined) {
      if (!Array.isArray(g.ops) || g.ops.length > DETAIL_LIMITS.ops)
        return "`game.ops` is a list";
      for (const op of g.ops)
        if (plainProblem(op)) return "a step: " + plainProblem(op);
    }
    return null;
  }
  if (g.opts !== undefined || g.ops !== undefined)
    return "a match carries no `opts` or `ops`";
  for (const key of ["now", "start"]) {
    if (g[key] === undefined) continue;
    if (typeof g[key] !== "string")
      return `\`game.${key}\` is a snapshot's text`;
    const snap = parse(g[key]);
    if (!snap || typeof snap !== "object")
      return `\`game.${key}\` is not a snapshot`;
    const why = snapshotNamesProblem(snap);
    if (why) return `\`game.${key}\`: ${why}`;
  }
  if (g.actions !== undefined) {
    if (g.start === undefined) return "`game.actions` go with `game.start`";
    if (!Array.isArray(g.actions) || g.actions.length > DETAIL_LIMITS.actions)
      return "`game.actions` is a list";
    for (const a of g.actions) {
      if (a === null || typeof a !== "object" || Array.isArray(a))
        return "an action is an object";
      if (a.type === "thrower" && !PLACEHOLDER_ID.test(String(a.id)))
        return "a thrower action names a player's id";
    }
  } else if (g.start !== undefined)
    return "`game.start` goes with its `actions`";
  return null;
}

function snapshotNamesProblem(snap) {
  for (const teams of teamsOf(snap))
    for (const side of ["A", "B"]) {
      const t = teams?.[side];
      if (!t) continue;
      if (t.name !== undefined && !PLACEHOLDER_NAME.test(String(t.name)))
        return "a team's name is not a placeholder";
      for (const p of Array.isArray(t.players) ? t.players : []) {
        if (p?.name !== undefined && !PLACEHOLDER_NAME.test(String(p.name)))
          return "a player's name is not a placeholder";
        if (p?.id !== undefined && !PLACEHOLDER_ID.test(String(p.id)))
          return "a player's id is not a placeholder";
        if (p?.key !== undefined && !PLACEHOLDER_KEY.test(String(p.key)))
          return "a member id is not a placeholder";
      }
    }
  return null;
}

// Options or a step of practice: an object of numbers, booleans, short tokens and such
// objects or lists, never free text.
function plainProblem(x, depth = 0) {
  if (depth > 4) return "too deep";
  if (x === null || typeof x === "boolean" || num(-1e9, 1e9)(x)) return null;
  if (typeof x === "string")
    return LOWER.test(x) || x === "" ? null : "a text that is not a token";
  if (Array.isArray(x)) {
    if (x.length > 64) return "a list too long";
    for (const y of x)
      if (plainProblem(y, depth + 1)) return plainProblem(y, depth + 1);
    return null;
  }
  if (typeof x === "object") {
    for (const [k, v] of Object.entries(x)) {
      if (!/^[A-Za-z_]{1,24}$/.test(k)) return "a field's name is not one";
      const why = plainProblem(v, depth + 1);
      if (why) return why;
    }
    return null;
  }
  return "not a plain value";
}
