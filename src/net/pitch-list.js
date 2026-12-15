// Pick a pitch (Throwing Wood 3.0 polish; Jamie, 2026-12-11: "You just pick a pitch"):
// the pure half of the game's first screen. The list is the api's ranked one,
// GET /api/pitches/list (backend/api/API.md "The ranked list"); the screen is
// src/ui/pick-pitch.js. The server ranks; this never reorders a row. The Backyard, the
// device's own pitch, is the client's row, first under All only.
//
//   listQuery({ filter, q, scene, level, point, cursor })   the call's query
//   readList(answer)          { pitches, next, total, fallback }, rows checked
//   rowTitle(row, house)      { text, tag }: the name, else the house's name, else the tag
//   rowLine(row, opts)        the line under the name, as parts ({ pin } is the lock)
//   rowAction(row)            "join", "watch" or "open" (a chevron: the pitch's card)
//   fieldIntent(text)         what the one field was given: a #tag, a code or a name
//   emptyWords(filter, opts)  the one line (and the line under it) of a list with no rows
//   countWords(filter, n)     "3 pitches you follow." under a whole filtered list
//
// The words are PICK_WORDS, in one place: the iPhone and TV say the same
// (docs/MULTIPLAYER.md "What the iPhone app mirrors").
import { readTag } from "./tags.js";
import { PITCH_CODE } from "./pitch-client.js";

// A pitch's code in what was typed or pasted (src/ui/welcome.js readCode's rule, here so
// this module stays free of the page).
export function readCode(text) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const link = /\/p\/([^/?#\s]+)/i.exec(t);
  const raw = (link ? link[1] : t).replace(/[\s-]+/g, "").toLowerCase();
  return PITCH_CODE.test(raw) ? raw : null;
}

// The filters, in the board's order: the first FILTERS_SHOWN in the segmented bar, the
// rest in MORE's card (web 3.1.3). "scene" is the client's: By scene asks the list with
// filter=all and the scene picked.
export const FILTERS_SHOWN = 3;
export const FILTERS = Object.freeze([
  ["all", "All"],
  ["playing", "Playing"],
  ["yours", "Yours"],
  ["need", "Need players"],
  ["following", "Following"],
  ["played", "Played on"],
  ["house", "House"],
  ["near", "Near me"],
  ["new", "New"],
  ["scene", "By scene"],
]);
// Signed out these ask to sign in instead of asking the api (its 401 signed-out).
export const SIGNED_IN_FILTERS = Object.freeze([
  "yours",
  "following",
  "played",
]);
// The nine scenes in the By scene tiles' order (the Filters board).
export const SCENE_ORDER = Object.freeze([
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "neon",
  "mars",
  "bw",
]);
// A page of the list (the api sends 20; SHOW 20 MORE asks the next).
export const PAGE = 20;
// How often the first page is asked again while it is on screen and not paged.
export const LIST_EVERY_MS = 30000;
// A pitch you made shows "fades in N days" once it is this close to fading.
export const FADE_WARN_DAYS = 14;

const LEVEL = { beginner: "Beginner", club: "Club", pro: "Pro" };
const MODE = { open: "Open", nearby: "Nearby", invite: "Invite" };
const WHY = new Set([
  "friends",
  "yours",
  "following",
  "need",
  "house",
  "busy",
  "played",
  "new",
  "open",
]);

export const PICK_WORDS = Object.freeze({
  title: "Pitches",
  newPitch: "New pitch",
  signIn: "Sign in",
  field: "Name, code or #tag",
  backyard: "Backyard",
  play: "Play",
  join: "Join",
  watch: "Watch",
  more: "Show 20 more",
  yourGames: "Your games",
  pin: "PIN",
  house: "House",
  loading: "Finding pitches…",
  failed: "Can't reach the pitches right now.",
  failedMore: "Your Backyard still works.",
  offline: "No signal.",
  offlineMore: "The other pitches come back when you are online.",
  tryAgain: "Try again",
  aPitch: "A pitch",
  quick: "Quick Pitch",
  // the Backyard's line: "Beach · you vs Club Bot"
  youVs: (bot) => `you vs ${bot}`,
  // Team A (you counted) against Team B: "2 v 2 with bots", "2 v 1 with bots"
  sidesWithBots: (a, b = a) => `${a} v ${b} with bots`,
  playing: (names) => `${names} playing`,
  playingCount: (n) => `${n} playing`,
  needs: (n) => `needs ${n} more`,
  watching: (n) => `${n} watching`,
  playedHere: "you played here",
  lastGame: (when) => `last game ${when}`,
  noGames: "no games yet",
  games: (n) => (n === 1 ? "1 game" : `${n} games`),
  fadesIn: (n) => (n <= 1 ? "fades tomorrow" : `fades in ${n} days`),
  km: (n) => `${n} km`,
  noMatch: (q) => `No pitch called "${q}".`,
  noMatchMore: "A pitch with a PIN opens from its link or #tag. Ask its maker.",
  badTag: "That is not a tag. A tag is # and 8 letters and numbers.",
  nearAsk: "Share your location to see pitches near you.",
  nearAskMore:
    "Allow it for this site, or add a city to your profile, then try again.",
  pitchCount: (n) => (n === 1 ? "1 pitch." : `${n} pitches.`),
});

// ---------- the call ----------

// The query for GET pitches/list: only what is set. `point` is the device's, rounded
// to 0.01 (about a kilometre) before it leaves the page.
export function listQuery({
  filter = "all",
  q = "",
  scene = null,
  level = null,
  point = null,
  cursor = null,
} = {}) {
  const query = {};
  const f = filter === "scene" ? "all" : filter;
  if (f && f !== "all") query.filter = f;
  const text = String(q ?? "").trim();
  if (text) query.q = text.slice(0, 40);
  // the scene only under By scene: a tile picked there never narrows another filter
  if (filter === "scene" && scene && SCENE_ORDER.includes(scene))
    query.scene = scene;
  if (level && Object.hasOwn(LEVEL, level)) query.level = level;
  if (
    point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    f === "near"
  ) {
    query.lat = (Math.round(point.lat * 100) / 100).toFixed(2);
    query.lon = (Math.round(point.lon * 100) / 100).toFixed(2);
  }
  if (cursor) query.cursor = String(cursor);
  return query;
}

const str = (v) => (typeof v === "string" && v ? v : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// One row as the screen reads it, or null for a row it cannot use (no good code).
export function readRow(r) {
  if (!r || typeof r !== "object" || !PITCH_CODE.test(r.code ?? ""))
    return null;
  const friends = Array.isArray(r.friends)
    ? r.friends
        .filter((f) => f && typeof f.name === "string" && f.name)
        .slice(0, 3)
        .map((f) => ({ name: f.name, tag: str(f.tag) }))
    : [];
  return {
    code: r.code,
    tag: str(r.tag),
    name: str(r.name),
    scene: str(r.scene) ?? "day",
    mode: str(r.mode),
    // a house: the api says house true and its level (API.md "The list of pitches");
    // kept here as the house's level
    house:
      r.house === true
        ? Object.hasOwn(LEVEL, r.level)
          ? r.level
          : "club"
        : Object.hasOwn(LEVEL, r.house)
          ? r.house
          : null,
    level: str(r.level),
    pin: r.pin === true,
    quick: r.quick === true,
    players: num(r.players) ?? 0,
    watchers: num(r.watchers) ?? 0,
    seats: num(r.seats),
    free: num(r.free),
    state: str(r.state),
    score: r.score ?? null,
    friends,
    games: num(r.games) ?? 0,
    last: r.last ?? null,
    playedAt: num(r.playedAt),
    made: r.made ?? null,
    faded: r.faded === true,
    fadesAt: r.fadesAt ?? null,
    km: num(r.km),
    mine: r.mine === true,
    followed: r.followed === true,
    played: r.played === true,
    why: WHY.has(r.why) ? r.why : "open",
  };
}

// a list of rows, or one row (the api's `fallback` is the house at the level, or null)
const rows = (list) =>
  (Array.isArray(list) ? list : list ? [list] : [])
    .map(readRow)
    .filter(Boolean);

// The answer, checked: rows the screen cannot use are dropped, never the answer.
export function readList(answer) {
  const a = answer && typeof answer === "object" ? answer : {};
  return {
    pitches: rows(a.pitches),
    next: str(a.next),
    total: num(a.total),
    fallback: rows(a.fallback),
  };
}

// ---------- a row ----------

// What a row goes by (Jamie, 2026-12-10: a pitch is its name, else its tag; never a spun
// name): the typed name, a house pitch's name from the engine (pitch.houseNames), else
// the tag, shown as a tag chip. `tag` true says the text is the tag.
export function rowTitle(row, house = {}) {
  if (row?.quick) return { text: PICK_WORDS.quick, tag: false };
  if (row?.name) return { text: row.name, tag: false };
  if (row?.house && house[row.house])
    return { text: house[row.house], tag: false };
  if (row?.tag) return { text: row.tag, tag: true };
  return { text: PICK_WORDS.aPitch, tag: false };
}

const DAY = 86400000;
const dayStart = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysBefore = (at, now) => {
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return null;
  return Math.round((dayStart(now) - dayStart(t)) / DAY);
};

// When a pitch's last game was, as the board says it: "today", "yesterday", "Sunday"
// within the week, the month ("November") within the year, else the year.
export function whenWords(at, now = Date.now()) {
  const days = daysBefore(at, now);
  if (days == null) return null;
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  const d = new Date(at);
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "long" });
  if (days < 330) return d.toLocaleDateString("en-US", { month: "long" });
  return String(d.getFullYear());
}

// How long ago, for "you played here · 2 days ago".
export function agoWords(at, now = Date.now()) {
  const days = daysBefore(at, now);
  if (days == null) return null;
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return whenWords(at, now);
}

const fadeDays = (row, now) => {
  if (!row.mine || !row.fadesAt) return null;
  const t = new Date(row.fadesAt).getTime();
  if (Number.isNaN(t)) return null;
  const days = Math.ceil((t - now) / DAY);
  return days >= 0 && days <= FADE_WARN_DAYS ? Math.max(1, days) : null;
};

const friendNames = (row) => row.friends.map((f) => f.name).join(", ");

// The line under a row's name (the Pitches and Filters boards): the scene's name first,
// then a lock and PIN on a pitch with one, then House and its level on a house pitch,
// then why the row is here (the api's `why`), from what the row carries. Parts are
// strings, and { pin: true } where the lock and "PIN" go. `filter` near adds the
// distance. sceneName(id) names the scene.
export function rowLine(row, { sceneName, now = Date.now(), filter } = {}) {
  const parts = [sceneName?.(row.scene) ?? row.scene];
  if (row.pin) parts.push({ pin: true });
  if (row.house) parts.push(PICK_WORDS.house, LEVEL[row.house]);
  const W = PICK_WORDS;
  const playing = row.players > 0;
  const last = row.last ? whenWords(row.last, now) : null;
  const lived = () =>
    playing
      ? [W.playingCount(row.players)]
      : last
        ? [W.lastGame(last)]
        : [W.noGames];
  let why = [];
  switch (row.why) {
    case "friends":
      why = row.friends.length
        ? [W.playing(friendNames(row))]
        : playing
          ? [W.playingCount(row.players)]
          : [];
      break;
    case "need":
      why = [W.needs(Math.max(1, row.free ?? 1))];
      if (!row.house && MODE[row.mode]) why.push(MODE[row.mode]);
      break;
    case "busy":
      why = row.watchers
        ? [W.watching(row.watchers)]
        : playing
          ? [W.playingCount(row.players)]
          : [];
      break;
    case "played":
      why = [
        W.playedHere,
        row.playedAt ? agoWords(row.playedAt, now) : null,
      ].filter(Boolean);
      break;
    case "yours":
    case "following": {
      const fade = fadeDays(row, now);
      why = fade ? [W.fadesIn(fade)] : lived();
      break;
    }
    case "house":
      why = playing ? [W.playingCount(row.players)] : [];
      break;
    case "new":
      why = playing
        ? [W.playingCount(row.players)]
        : row.games
          ? [W.games(row.games)]
          : [W.noGames];
      break;
    default:
      why = playing
        ? [W.playingCount(row.players)]
        : row.games
          ? [W.games(row.games), ...(last ? [W.lastGame(last)] : [])]
          : [W.noGames];
  }
  parts.push(...why);
  if (filter === "near" && row.km != null)
    parts.push(W.km(Math.max(1, Math.round(row.km))));
  return parts;
}

// The row's word (the Pitches board's one rule): JOIN when a seat is open, WATCH when
// the seats are full and a game is on, a chevron otherwise (the row opens the pitch's
// card). A house pitch always has a seat unless the api says none is free; any other
// pitch has one open only while someone is on it.
export function rowAction(row) {
  const live = row.house || row.players > 0;
  if (live && (row.free == null ? !!row.house : row.free > 0)) return "join";
  if (row.free === 0 && (row.state === "playing" || row.state === "match"))
    return "watch";
  return "open";
}

// ---------- the one field ----------

// What the field was given: { kind: "tag", tag } for "#K7QM3RXT"; { kind: "code", code }
// for a pitch's code or a pasted link; else { kind: "name", q } (a search inside the
// filter that is on), or { kind: "bad-tag" } for "#" and something that is no tag. A
// word that could be a code or a name is a code only when `rows` (the search's rows for
// it) is empty, so a name of eight letters still finds its pitch.
export function fieldIntent(text, { rows = null } = {}) {
  const t = String(text ?? "").trim();
  if (!t) return { kind: "name", q: "" };
  if (t.startsWith("#")) {
    const tag = readTag(t);
    return tag ? { kind: "tag", tag } : { kind: "bad-tag" };
  }
  if (/\/p\//i.test(t)) {
    const code = readCode(t);
    if (code) return { kind: "code", code };
  }
  if (/\/t\//i.test(t)) {
    const m = /\/t\/([^/?#\s]+)/i.exec(t);
    const tag = m ? readTag(m[1]) : null;
    if (tag) return { kind: "tag", tag };
  }
  const code = readCode(t);
  if (code && (rows == null || rows.length === 0))
    return { kind: "code", code };
  return { kind: "name", q: t };
}

// The live search's text: a "#" or a link is not searched as a name.
export const searchText = (text) => {
  const t = String(text ?? "").trim();
  return t.startsWith("#") || /\/[pt]\//i.test(t) ? "" : t;
};

// ---------- empty lists and counts ----------

// A list with no rows says why in one line, and at most one way on (the States and
// Filters boards). { title, text, signIn?, make? }. q: the search; signedIn: false asks
// to sign in on Yours, Following and Played on; sceneName names a By scene pick.
export function emptyWords(
  filter,
  { q = "", signedIn = true, scene = null, sceneName } = {},
) {
  const W = PICK_WORDS;
  if (q) return { title: W.noMatch(q), text: W.noMatchMore };
  if (!signedIn && SIGNED_IN_FILTERS.includes(filter))
    return {
      title: {
        yours: "Sign in to keep pitches.",
        following: "Sign in to follow pitches.",
        played: "Sign in to see where you played.",
      }[filter],
      text: null,
      signIn: true,
    };
  switch (filter) {
    case "playing":
      return {
        title: "Nobody is playing right now.",
        text: "A house pitch always has a seat.",
      };
    case "need":
      return {
        title: "No open seats right now.",
        text: "A house pitch always has one.",
      };
    case "yours":
      return {
        title: "No pitches yet.",
        text: "Pitches you make show here.",
        make: true,
      };
    case "following":
      return {
        title: "No pitches you follow yet.",
        text: "Follow a pitch from its card and it shows here.",
      };
    case "played":
      return {
        title: "No pitches played on yet.",
        text: "Play a game signed in and its pitch shows here.",
      };
    case "near":
      return {
        title: "No pitches near you yet.",
        text: "Make one with New pitch and pick Nearby.",
      };
    case "new":
      return { title: "No new pitches right now.", text: null };
    case "house":
      return { title: "No house pitches right now.", text: null };
    case "scene":
      return {
        title: scene
          ? `No ${sceneName?.(scene) ?? scene} pitches right now.`
          : "Pick a scene.",
        text: null,
      };
    default:
      return { title: "No pitches right now.", text: null };
  }
}

// The line under a whole list that a filter or a search narrowed ("3 pitches you
// follow.", "4 pitches."); none under All.
export function countWords(filter, n, { q = "" } = {}) {
  if (typeof n !== "number" || n < 1) return null;
  if (q) return PICK_WORDS.pitchCount(n);
  const one = n === 1;
  switch (filter) {
    case "following":
      return one ? "1 pitch you follow." : `${n} pitches you follow.`;
    case "yours":
      return one ? "1 pitch you made." : `${n} pitches you made.`;
    case "played":
      return one ? "1 pitch you played on." : `${n} pitches you played on.`;
    case "all":
      return null;
    default:
      return PICK_WORDS.pitchCount(n);
  }
}

// Keep the original rank when pages overlap during a rolling server update.
export function appendRows(previous, incoming) {
  const seen = new Set(previous.map((row) => row.code));
  return [
    ...previous,
    ...incoming.filter(({ code }) => !seen.has(code) && seen.add(code)),
  ];
}
