// Finding a game (Throwing Wood 2.1, the plan's "Finding a game"; Jamie, 2026-12-08),
// behind socialOn("pitches") (src/net/social.js): the house pitches, Playing now, pitches
// near me, a pitch's place for its maker, Watch a pitch, and the player card a signed-in
// player shows on a pitch (protocol revision 3). The wire is the pitch server's GET /open
// (backend/pitch-server/PROTOCOL.md section 5 "open") and the api's place, near, watch
// and card-token calls (backend/api/API.md); docs/MULTIPLAYER.md "Finding a game" says
// how the game uses them. Nothing here decides what the server does not decide again.
//
//   readOpen(answer)                 GET /open's answer, checked: { games, house, join,
//                                    watch }, a section null when the server sent none
//   fetchOpen({ pitchUrl, fetch })   one GET of the list (no cookie, no-store)
//   houseNames(engine)               the engine's house names (pitch.houseNames), or {}
//   findingApi({ base, fetch })      the api's calls (the sign-in cookie, same origin)
//   cardKeeper({ api, now })         the signed-in player's card token, kept in memory
//   makerProof(code, key)            the maker's proof of a pitch's member key (sha256)
//
// The words a person reads are FIND_WORDS, in one place (docs/SYSTEM.md "Words").
// "Bot" is the word in these new pieces (Jamie, 2026-12-08: "'bot' is a better name than
// 'computer'"); the rest of the game says "computer" until the rename lands everywhere.
import { apiCall, ApiError } from "./api.js";
import { readTag, tagApi } from "./tags.js";
import { reads } from "./read-cache.js";

export const HOUSE_LEVELS = Object.freeze(["beginner", "club", "pro"]);
export const LEVEL_WORD = Object.freeze({
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
  mixed: "Mixed",
});
// The same pattern as the pitch server's and src/net/pitch-client.js PITCH_CODE.
const CODE = /^[2-9a-hjkmnp-z]{8,24}$/;
// A scene's id as the engine's catalogue has them ("day", "tournament")
const SCENE_ID = /^[a-z]{2,16}$/;
// A country as the card carries it: a few words of letters, at most 60 characters.
const COUNTRY = /^[\p{L}][\p{L}\p{M} .'()-]{0,59}$/u;

// Poll the list this often while it is on screen (PROTOCOL.md: "every 30 s or so").
export const OPEN_EVERY_MS = 30000;
// A card token is asked for again when it has less than this left (API.md "The card
// token": "a client keeps one until it has under five minutes left").
export const CARD_RENEW_MS = 5 * 60 * 1000;
// how long before a card stops being fresh the keeper asks for the next
export const CARD_LEAD_MS = 60 * 1000;

// "today", "yesterday", "Sunday" within the week, else "3 Jan": when a pitch's last game was
export function dayWords(at, now = Date.now()) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x) => {
    const t = new Date(x);
    t.setHours(0, 0, 0, 0);
    return t.getTime();
  };
  const days = Math.round((day(now) - day(at)) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "long" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const FIND_WORDS = {
  playingNow: "Playing now",
  houseTitle: "House pitches",
  houseLead:
    "Always open, with bots ready at each level. Open one and play at once; people play together and bots fill the empty seats.",
  houseLine: (name, level) =>
    name ? `${name} · ${LEVEL_WORD[level]}` : LEVEL_WORD[level],
  onNow: (n) =>
    n === 0 ? "Nobody on now" : n === 1 ? "1 on now" : `${n} on now`,
  joinTitle: "Join a pitch",
  joinNone: "No open games want players right now.",
  watchTitle: "Watch a pitch",
  watchNone: "No open games are under way right now.",
  seatsFree: (n) => (n === 1 ? "1 seat free" : `${n} seats free`),
  bots: (level) => (level ? `${LEVEL_WORD[level] ?? level} bots` : "No bots"),
  score: (s) => (s ? `${s.A} to ${s.B}` : "Score not shown"),
  players: (n) => (n === 1 ? "1 player" : `${n} players`),
  open: "Open",
  join: "Join",
  watch: "Watch",
  // the States board's lines (the same on the web and iPhone)
  offline: "Couldn't load pitches.",
  offlineNow: "You're offline. Practice and bots still work.",
  staleSince: (at) =>
    at instanceof Date
      ? `Couldn't load pitches. This list is from ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`
      : "Couldn't load pitches.",
  tryAgain: "TRY AGAIN",
  nobodyOn:
    "Nobody is on a pitch right now. The house pitches always have bots.",
  startPitch: "START A PITCH",
  looking: "Loading pitches",
  nearTitle: "Pitches near me",
  nearLead: "Pitches their makers listed, nearest first. Anyone can open one.",
  nearByCity: "Nearest to your profile's city.",
  nearByHere: "Nearest to where you are.",
  nearAsk: "Use your location to see listed pitches near you.",
  nearUse: "USE MY LOCATION",
  nearNone: "No pitches near you yet. Start one and make it Open, nearby.",
  nearDenied:
    "The browser did not share your location. Allow it for this site, or add a city to your profile in Settings to search from it.",
  nearNoFix: "Your location could not be found just now. Try again.",
  nearLine: (p) =>
    [
      typeof p.km === "number" ? `${Math.max(1, Math.round(p.km))} km` : null,
      p.regulars === 1 ? "1 regular" : `${p.regulars ?? 0} regulars`,
      p.games === 1 ? "1 game" : `${p.games ?? 0} games`,
    ]
      .filter(Boolean)
      .join(" · "),
  // Your pitches (3.0): one list of the pitches you made, play on and follow
  yourTitle: "Your pitches",
  yourLead:
    "Pitches you made, play on and follow, the latest game first. Tap a name to see who plays there.",
  yourNone:
    "No pitches yet. START A PITCH, or play on one signed in, and it shows here.",
  yourMade: "YOURS",
  yourLine: (p) =>
    [
      p.last ? `Last game ${dayWords(p.last)}` : "No games yet",
      p.plays === 1 ? "you played 1" : p.plays ? `you played ${p.plays}` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  watchingTitle: "Pitches you follow",
  watchingNone:
    "No pitches yet. Every pitch you play on signed in is followed for you, but the house pitches.",
  watchingNote:
    "You follow every pitch you play on, but the house pitches, so you can find it again. UNFOLLOW takes one off.",
  unwatch: "Unfollow",
  aPitch: "A pitch",
  bot: "BOT",
  botSpoken: "bot",
  signedIn: "Signed in",
  // a pitch's place: its lobby (src/ui/pitch-place.js) and the card that makes it
  // (src/ui/make-pitch.js)
  placeTitle: "About this pitch",
  placeNone: "No place yet.",
  placeWhere: "Where",
  placeUseHere: "USE MY LOCATION",
  placeHereSet: "Your location, to about 1 km",
  placeKept:
    "Its spot is kept to about 1 km. Others see only how far away it is.",
  placeOrTown: "Or pick a town",
  placeWords: {
    "not-maker": "Only the player who made this pitch can set its place.",
    "bad-name": "That name cannot be used. Shuffle for another.",
    "bad-point": "Set where it is: use your location or pick a town.",
    denied:
      "The browser did not share your location. Allow it for this site, or pick a town.",
    noFix:
      "Your location could not be found just now. Try again, or pick a town.",
    "bad-town": "Pick a town from the list.",
    "signed-out": "Sign in to set this pitch's place.",
    "slow-down": "Too many changes. Wait a few minutes and try again.",
  },
  // Who can find it (2.1.2): one choice in place of Who can join and Listed
  visTitle: "Who can find it",
  visInvite: "Invite only",
  visOpen: "Open",
  visNearby: "Open, nearby",
  visSignIn: "Sign in to put this pitch in Pitches near me.",
  visFailed: "Couldn't make the pitch. Try again.",
  visNote: {
    invite: "Only people with the link can join.",
    open: "On Playing now: anyone can join.",
    nearby:
      "On Playing now, and in Pitches near me for players nearby: anyone can join.",
  },
  watchPitch: "FOLLOW",
  watchingPitch: "FOLLOWING",
  unfollowPitch: "Following. Press to unfollow",
  followSignedOut: "Sign in to follow this pitch.",
  watchPitchNote:
    "Pitches you play on are followed for you, so you can find them again. Tap FOLLOWING to unfollow.",
};

const whole = (n, max = 1e6) =>
  Number.isInteger(n) && n >= 0 && n <= max ? n : null;
const levelOf = (v) => (HOUSE_LEVELS.includes(v) || v === "mixed" ? v : null);
const countryOf = (v) => (typeof v === "string" && COUNTRY.test(v) ? v : null);

function scoreOf(s) {
  if (!s || typeof s !== "object") return null;
  const A = whole(s.A, 999);
  const B = whole(s.B, 999);
  return A === null || B === null ? null : { A, B };
}

function rowOf(r) {
  if (!r || typeof r !== "object" || !CODE.test(r.pitch ?? "")) return null;
  const players = whole(r.players, 64) ?? 0;
  const seats = whole(r.seats, 64) ?? 0;
  return {
    pitch: r.pitch,
    made: whole(r.made, 2 ** 53) ?? 0,
    age: whole(r.age, 2 ** 53) ?? 0,
    players,
    watchers: whole(r.watchers, 1e5) ?? 0,
    seats,
    free: whole(r.free, 64) ?? Math.max(0, seats - players),
    level: levelOf(r.level),
    country: countryOf(r.country),
    // the pitch's scene, when the server lists it (a scene id, else null): Playing
    // now's picture (2.1.2, scene first)
    scene:
      typeof r.scene === "string" && SCENE_ID.test(r.scene) ? r.scene : null,
    // the pitch has a PIN (PROTOCOL.md 4c): a lock, and its welcome asks for it
    pin: r.pin === true,
  };
}

// GET /open's answer, checked row by row: anything not as PROTOCOL.md says is left out.
// `house` holds the three houses in order when the server sent them (each the copy a
// newcomer should open), else null; `join` and `watch` likewise.
export function readOpen(msg) {
  const out = { now: null, games: [], house: null, join: null, watch: null };
  if (!msg || typeof msg !== "object") return out;
  out.now = whole(msg.now, 2 ** 53);
  if (Array.isArray(msg.games))
    out.games = msg.games
      .filter((g) => g && CODE.test(g.pitch ?? ""))
      .map((g) => ({
        ...rowOf(g),
        state: g.state === "playing" ? "playing" : "waiting",
      }));
  if (Array.isArray(msg.house)) {
    const by = new Map();
    for (const h of msg.house)
      if (
        h &&
        HOUSE_LEVELS.includes(h.level) &&
        CODE.test(h.pitch ?? "") &&
        !by.has(h.level)
      )
        by.set(h.level, {
          pitch: h.pitch,
          level: h.level,
          players: whole(h.players, 64) ?? 0,
          watchers: whole(h.watchers, 1e5) ?? 0,
          state: h.state === "playing" ? "playing" : "waiting",
        });
    out.house = HOUSE_LEVELS.filter((l) => by.has(l)).map((l) => by.get(l));
  }
  if (Array.isArray(msg.join))
    out.join = msg.join.map(rowOf).filter((r) => r && r.free > 0);
  if (Array.isArray(msg.watch))
    out.watch = msg.watch
      .map((r) => {
        const row = rowOf(r);
        return row && { ...row, score: scoreOf(r.score) };
      })
      .filter(Boolean);
  return out;
}

// The list's address from the socket's: wss://host -> https://host/open.
export const openUrlOf = (pitchUrl) =>
  String(pitchUrl).replace(/^ws/, "http").replace(/\/+$/, "") + "/open";

export async function fetchOpen({
  pitchUrl,
  fetch = globalThis.fetch,
  timeoutMs = 10000,
}) {
  const ctl =
    typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), timeoutMs);
  try {
    const res = await fetch(openUrlOf(pitchUrl), {
      cache: "no-store",
      credentials: "omit",
      signal: ctl?.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return readOpen(await res.json());
  } finally {
    clearTimeout(timer);
  }
}

// The house pitches' names, the engine's (2.1: pitch.houseNames): { beginner, club,
// pro }, or {} from an engine without them.
export function houseNames(engine) {
  try {
    const v = engine?.call("pitch.houseNames", {})?.value;
    const out = {};
    for (const l of HOUSE_LEVELS)
      if (typeof v?.[l] === "string" && v[l]) out[l] = v[l];
    return out;
  } catch {
    return {};
  }
}

// What a pitch goes by (Jamie, 2026-12-10: "the pitches should either be known by their
// tag, or a name given to them. Never the name generator."): the name its maker typed
// (the api answers a spun one as null, backend/pitch-shown.mjs), else its tag, else
// "A pitch". Its tag goes under it only under a name: one known by its tag shows it once.
export const pitchTitle = (p) =>
  (typeof p?.name === "string" && p.name) ||
  (typeof p?.tag === "string" && p.tag) ||
  FIND_WORDS.aPitch;
export const tagUnderTitle = (p) =>
  typeof p?.name === "string" && p.name ? (p.tag ?? null) : null;

// A pitch's generated name (2.1: pitch.name, themed to its scene): { name, parts } or
// null. seed: a whole number; parts and lock hold words the maker kept.
export function pitchName(engine, { scene, seed, parts = null, lock = null }) {
  try {
    const v = engine?.call("pitch.name", {
      scene,
      seed,
      ...(parts ? { parts } : {}),
      ...(lock ? { lock } : {}),
    })?.value;
    return typeof v?.name === "string" ? v : null;
  } catch {
    return null;
  }
}

// ---------- the api ----------

export function findingApi({ base, fetch = globalThis.fetch }) {
  const call = (name, opts = {}) =>
    apiCall({ base, call: name, fetch, credentials: "same-origin", ...opts });
  const path = (code) => `pitch/${encodeURIComponent(code)}/place`;
  return {
    // POST account/card-token: { card, expires }
    cardToken() {
      return call("account/card-token", { method: "POST" });
    },
    // GET pitch/<code>/place: the place, or null before it has one
    async place(code) {
      try {
        return (await call(path(code))).place ?? null;
      } catch (err) {
        // an answer that there is none: the api's no-place, any 404, or no api on
        // this page at all (nothing can be listed without one)
        if (
          err instanceof ApiError &&
          (err.code === "no-place" ||
            err.status === 404 ||
            (err.code === "unavailable" && err.status == null))
        )
          return null;
        throw err;
      }
    },
    // PUT pitch/<code>/place: { name, scene, point: { lat, lon }, listed, proof? }
    // -> the place
    async setPlace(code, { name, scene, point, listed, proof = null }) {
      const body = {
        name,
        scene,
        point: { lat: point?.lat, lon: point?.lon },
        listed: listed === true,
      };
      if (proof) body.proof = proof;
      return (await call(path(code), { method: "PUT", body })).place;
    },
    // POST pitches (3.0, API.md "The pitch record"): a lasting pitch, signed in,
    // { name, scene, mode, point?, pin? }, or a Quick Pitch, { name, scene, quick: true }
    // -> the pitch, its `code` the api's
    async makePitch(body) {
      return (await call("pitches", { method: "POST", body })).pitch ?? null;
    },
    // GET pitch/<code>: the pitch's record, or null when it has none (a pitch from
    // before 3.0). A code with no record is a 404 that may be CloudFront's HTML, so
    // the status decides, not the body.
    async pitchRecord(code) {
      try {
        return (await call(`pitch/${encodeURIComponent(code)}`)).pitch ?? null;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    // GET pitches/near: from a point (the device's, src/net/where.js), else by the
    // session card's city
    async near(point = null) {
      const r = await call(
        "pitches/near",
        point ? { query: { lat: point.lat, lon: point.lon } } : {},
      );
      return Array.isArray(r.pitches)
        ? r.pitches.filter((p) => CODE.test(p?.code ?? ""))
        : [];
    },
    // GET account/pitches (3.0): the pitches the player made, plays on and follows,
    // the most recent game first, at most 50, each with `mine`, `played`, `followed` and
    // `plays` (their own games there)
    // { cached: true, onFresh }: the kept answer at once (src/net/read-cache.js)
    async myPitches({ cached = false, onFresh = null, cache = reads() } = {}) {
      const ask = async () => {
        const r = await call("account/pitches");
        return Array.isArray(r.pitches)
          ? r.pitches.filter((p) => CODE.test(p?.code ?? ""))
          : [];
      };
      return cache.read("account/pitches", ask, { onFresh, wait: !cached });
    },
    // PUT pitch/<code>/scene (3.0): the owner changes the pitch's scene -> the pitch
    // as its owner reads it
    async setScene(code, scene) {
      return (
        (
          await call(`pitch/${encodeURIComponent(code)}/scene`, {
            method: "PUT",
            body: { scene },
          })
        ).pitch ?? null
      );
    },
    // DELETE pitch/<code> (3.0): the owner pulls up stakes. The pitch fades at once;
    // its games stay.
    pullUpStakes(code) {
      return call(`pitch/${encodeURIComponent(code)}`, { method: "DELETE" });
    },
    // GET pitch/<code>/players (the 3.0 polish): who played here, 20 a page, the maker
    // first; sort "games" or "last" -> { players, total, next }
    async pitchPlayers(code, { sort = "games", cursor = null } = {}) {
      const query = { sort };
      if (cursor) query.cursor = cursor;
      const r = await call(`pitch/${encodeURIComponent(code)}/players`, {
        query,
      });
      return {
        players: Array.isArray(r.players) ? r.players : [],
        total: Number.isSafeInteger(r.total) ? r.total : 0,
        next: typeof r.next === "string" && r.next ? r.next : null,
      };
    },
    // POST pitch/<code>/open-again (the 3.0 polish): the owner opens a faded pitch
    // again -> the pitch as its owner reads it
    async openAgain(code) {
      return (
        (
          await call(`pitch/${encodeURIComponent(code)}/open-again`, {
            method: "POST",
            body: {},
          })
        ).pitch ?? null
      );
    },
    // GET tag/<TAG>: a player's, pitch's or game's public card (src/net/tags.js)
    lookup(tag) {
      return tagApi({ base, fetch, credentials: "same-origin" }).lookup(tag);
    },
    // GET account/watch: the pitches the player follows (401 signed out)
    async watching() {
      const r = await call("account/watch");
      return Array.isArray(r.watching)
        ? r.watching.filter((w) => CODE.test(w?.code ?? ""))
        : [];
    },
    watch(code) {
      return call(`account/watch/${encodeURIComponent(code)}`, {
        method: "PUT",
      });
    },
    unwatch(code) {
      return call(`account/watch/${encodeURIComponent(code)}`, {
        method: "DELETE",
      });
    },
  };
}

// The signed-in player's card token (PROTOCOL.md section 3b), in memory only: `get()`
// the token while it has at least CARD_RENEW_MS left, else null; `ensure()` asks the api
// for a new one when it has to (signed out or no card: null, never a rejection);
// `renew()` asks again whatever is kept (a pitch said `expired`). A refresh is started
// CARD_LEAD_MS before the kept one stops being fresh, and `get()` on a stale token starts
// one, so a reconnect after most of an hour still shows a card (a join without one makes
// the member a guest); `forget()` stops it.
export function cardKeeper({
  api,
  now = () => Date.now(),
  timers = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (t) => clearTimeout(t),
  },
}) {
  let token = null;
  let expires = 0;
  let asking = null;
  let timer = null;
  let none = false; // the api said there is no card to have (signed out, no card)
  const fresh = () => token && expires - now() >= CARD_RENEW_MS;
  function schedule() {
    if (timer !== null) timers.clear(timer);
    timer = null;
    if (!token) return;
    const wait = Math.max(1000, expires - now() - CARD_RENEW_MS - CARD_LEAD_MS);
    timer = timers.set(() => {
      timer = null;
      ask();
    }, wait);
  }
  async function ask() {
    if (asking) return asking;
    asking = (async () => {
      try {
        const r = await api.cardToken();
        if (typeof r?.card === "string" && r.card.startsWith("tw1.")) {
          token = r.card;
          expires = Number(r.expires) || 0;
          none = false;
          schedule();
        }
      } catch (err) {
        if (
          err instanceof ApiError &&
          ["signed-out", "no-card", "accounts-off"].includes(err.code)
        ) {
          token = null;
          none = true;
        }
      } finally {
        asking = null;
      }
      return fresh() ? token : null;
    })();
    return asking;
  }
  return {
    get() {
      if (fresh()) return token;
      // stale: this join goes without, the next has one
      if (token && !none) ask();
      return null;
    },
    async ensure() {
      if (fresh()) return token;
      if (none) return null;
      return ask();
    },
    renew() {
      token = null;
      none = false;
      return ask();
    },
    forget() {
      token = null;
      expires = 0;
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}

// ---------- the maker's proof (API.md "Pitch places") ----------

const hex = (buf) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  return hex(await globalThis.crypto.subtle.digest("SHA-256", bytes));
}

// sha256, hex, of `throwing-wood maker <code> <member key>`: what proves this device
// holds the key of the member whose join made the pitch. The key never leaves the device;
// the api keeps the hash of this proof as the commitment and compares.
export function makerProof(code, key) {
  if (!CODE.test(code ?? "") || typeof key !== "string" || !key)
    return Promise.resolve(null);
  return sha256(`throwing-wood maker ${code} ${key}`);
}

// A member's card as another sees it (PROTOCOL.md 3b): { name, king, country,
// signedIn, city?, badges?, pitches? } or null.
export function cardOf(member) {
  const c = member?.card;
  if (!c || typeof c !== "object" || c.signedIn !== true) return null;
  const out = {
    name: typeof c.name === "string" ? c.name : null,
    king: typeof c.king === "string" ? c.king : null,
    country: countryOf(c.country),
    signedIn: true,
  };
  // the city (while the pitch server's CARD_CITY is on) and the badges, when the card
  // carries them (PROTOCOL.md 3b), read as strictly: the Player board's sheet shows them
  const city = cityOf(c.city);
  if (city) out.city = city;
  // the account's tag (PROTOCOL.md "The player's tag on the card"): VIEW PROFILE opens
  // their Player page from it (src/ui/you.js openPlayer)
  const tag = readTag(c.tag);
  if (tag) out.tag = tag;
  const badges = badgesOf(c.badges);
  if (badges) out.badges = badges;
  // the pitches they play on most (3.0: Open pitches only, names only), when the card
  // carries them
  const pitches = Array.isArray(c.pitches)
    ? c.pitches.filter((x) => shortText(x) && x).slice(0, 3)
    : [];
  if (pitches.length) out.pitches = pitches;
  return out;
}

const shortText = (v) => typeof v === "string" && v.length <= 80;
function cityOf(v) {
  if (!v || typeof v !== "object" || !shortText(v.name) || !v.name) return null;
  return { name: v.name, region: shortText(v.region) ? v.region : "" };
}
function badgesOf(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out = {};
  let n = 0;
  for (const [id, x] of Object.entries(v)) {
    if (++n > 40) break;
    if (!/^[A-Za-z]{1,32}$/.test(id) || !Array.isArray(x) || x.length !== 2)
      continue;
    const [count, level] = x;
    if (!Number.isSafeInteger(count) || count < 0) continue;
    if (!Number.isInteger(level) || level < 0 || level > 3) continue;
    out[id] = [count, level];
  }
  return Object.keys(out).length ? out : null;
}

// What a card token says (its payload, PROTOCOL.md 3b), read only for the player's own
// name on the pitch: { name, king, country } or null. The token stays opaque otherwise;
// the pitch checks its mac.
export function cardPayload(token) {
  if (typeof token !== "string") return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const p = JSON.parse(new TextDecoder().decode(bytes));
    return typeof p?.name === "string"
      ? { name: p.name, king: p.king ?? null, country: p.country ?? null }
      : null;
  } catch {
    return null;
  }
}
