// Pitches near me and Watch a pitch (Throwing Wood 2.1, the social release; Jamie,
// 2026-12-08; the plan's "Pitches near me" and "Watch a pitch"). The contract is
// backend/api/API.md "Pitch places", "Pitches near me" and "Watch a pitch"; the rows are
// "The accounts table". Two halves, one table:
//
//   createSocial    the client function's calls, beside the account's own (accounts.mjs
//                   hands them on): a pitch's place, the pitches near a point, the
//                   account's watch list and its devices' push tokens
//   createWatch     the push function's part: a `lobby` push (people came to a pitch's
//                   lobby) sends the pitch's watchers an Apple push; a `keep` push (a
//                   match on it ended) counts the pitch's games and its regulars
//
// Nothing here logs an account id, a pitch code, a device token or a name. A push names
// a pitch and how many players are on it, never a player.

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import {
  ApiError,
  PITCH_CODE,
  asciiJson,
  isObject,
  newPitchCode,
} from "./checks.mjs";
import PITCH_NAME_LIST from "../pitch-server/pitch-names.json" with { type: "json" };
import { shownPitchName } from "../pitch-shown.mjs";
import { houseList, houseOf } from "../pitch-server/src/house.mjs";
import { houseFor } from "../pitch-server/src/lobby.mjs";
import RULES from "./typed-rules.json" with { type: "json" };
import {
  FILTERS,
  LIST_LIMITS,
  SIGNED_FILTERS,
  foldName,
  indexRow,
  rankRows,
} from "./pitch-list.mjs";
import {
  createTags,
  deviceGameTarget,
  pitchGameTarget,
  pitchTarget,
  playerTarget,
  tagOf,
} from "./tags.mjs";
import { resultOfKept } from "./kept.mjs";
import { gameLine, matchInfo, watchedOf } from "./push.mjs";
import { NAMES } from "../pitch-server/names.mjs";
import { botName } from "../bot-name.mjs";
import { replayOpen } from "../../src/replay/window.js";

export const SOCIAL_LIMITS = Object.freeze({
  watchesMax: 50, // pitches one account watches
  devicesMax: 10, // push tokens one account keeps (a new one past it replaces the oldest)
  nearMax: 50, // pitches a near-me answer lists
  nearPerNetworkHour: 120, // near-me searches from one network an hour
  watchGap: 3600, // seconds: at most one push a watcher, a pitch, an hour
  watchersPerJoin: 200, // watchers one lobby push reaches, the earliest first
  // the pitch record (Throwing Wood 3.0, "The pitch record" below)
  fadeMs: 90 * 24 * 3600 * 1000, // a pitch with no game this long has faded
  pitchesPerAccountDay: 20, // lasting pitches one account makes a day
  quickPerNetworkHour: 30, // Quick Pitches made from one network an hour
  pitchesMax: 50, // pitches account/pitches lists
  regularsShown: 12, // regulars a pitch's card names
  cardPitches: 3, // pitches a player card names, the ones played on most
  playedRead: 200, // played# rows read for them, the most recently first played
  tagPerNetworkHour: 120, // tag lookups from one network an hour (API.md "Tags")
  // the 3.0 polish (API.md "Your games", "Who played here")
  gamesPage: 20, // games one account/games page lists
  gamesPerAccountHour: 120, // account/games pages one account reads an hour
  playersPage: 20, // players one pitch/<code>/players page lists
  playersPerNetworkHour: 120, // pitch/<code>/players pages from one network an hour
  watchedMax: 50, // signed-in observers a keep's `watched` names
  quickEndMs: 24 * 3600 * 1000, // a Quick Pitch ends this long after the last person leaves
});

// ---------- following ----------
//
// A signed-in player follows a pitch only by a tap (Jamie, 2026-12-11: follow only on a
// tap). From 2026-12-09 to 12-11 playing on a pitch watched it on its own (`watch#`
// rows with `auto: true`); those rows stay as history but are "Played on", not
// "Following": no list shows them, the 50 does not count them, and no lobby push goes
// to them. DELETE account/watch/<code> leaves an `unwatched#<code>` row, as before.

// A house pitch's code, any copy, whatever the Worker's switch says now.
export const isHouseCode = (code) =>
  houseOf({ HOUSE_PITCHES: "on" }, code) !== null;

// An account's follows whose pitch has not faded, each `{ row, place }`: the list and
// what the cap counts. A faded pitch's `watch#` row stays (history) but is on no list,
// and so does one playing there added before follows were taps (`auto`), unless `all`
// (the export).
async function liveWatches(
  store,
  id,
  at,
  fadeMs = SOCIAL_LIMITS.fadeMs,
  { all = false } = {},
) {
  const rows = (await store.query(`acct#${id}`)).filter(
    (r) => r.sk.startsWith("watch#") && (all || r.auto !== true),
  );
  const out = [];
  for (const row of rows) {
    const place = await store.get(
      `pitch#${row.sk.slice("watch#".length)}`,
      "place",
    );
    if (fadedAt(place, at, fadeMs) === null) out.push({ row, place });
  }
  return out;
}

// ---------- the maker ----------
//
// Until player cards ride on the pitch (protocol revision 3), the api cannot ask the
// pitch who made it. The pitch server says it without saying who: its `open` push
// carries `maker`, the commitment of the member whose join made the pitch, and only the
// device holding that member's key can answer it. The device sends `proof`; the api
// takes the first signed-in account to send the proof as the pitch's maker and keeps
// it, and from then on only that account changes the place. The key itself never
// leaves the device or the pitch, and neither the proof nor the key is kept here.
//
//   proof       sha256 hex of "throwing-wood maker <code> <member key>"
//   commitment  sha256 hex of the proof (its 64 hex characters, as ASCII)

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
export const makerProof = (code, key) =>
  sha256(`throwing-wood maker ${code} ${key}`);
export const makerCommitment = (proof) => sha256(proof);
const HEX64 = /^[0-9a-f]{64}$/;

function proves(proof, commitment) {
  if (typeof proof !== "string" || !HEX64.test(proof)) return false;
  if (typeof commitment !== "string" || !HEX64.test(commitment)) return false;
  return timingSafeEqual(
    Buffer.from(makerCommitment(proof)),
    Buffer.from(commitment),
  );
}

// ---------- places on the map ----------
//
// An area is a cell of whole degrees, `<floor lat>:<floor lon>` ("44:-94"): about 111 km
// north to south and less east to west away from the equator. A listed pitch has one
// row in its town's cell; near me reads the cell of the point and the eight around it,
// so it finds every listed pitch within about 111 km (less east to west near the
// poles), and some further.

const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
export function areaOf(lat, lon) {
  const a = Math.min(89, Math.max(-90, Math.floor(lat)));
  const o = Math.floor(wrapLon(lon));
  return `${a}:${o}`;
}
export function areasAround(lat, lon) {
  const out = new Set();
  for (const da of [-1, 0, 1])
    for (const dl of [-1, 0, 1]) out.add(areaOf(lat + da, lon + dl));
  return [...out];
}

// A point as the api keeps one: [lat, lon] rounded to 0.01 degree (about 1 km north to
// south, less east to west), or null when it is not a point on the Earth. A pitch's
// place is a point (Jamie, 2026-12-09: a player's city stays a city, a pitch is "location
// based using coordinates"); 1 km says which part of town without finding a house.
export const POINT_STEP = 100; // 1 / 0.01 degree
export function pointOf(lat, lon) {
  if (typeof lat === "string" && lat.trim() !== "") lat = Number(lat);
  if (typeof lon === "string" && lon.trim() !== "") lon = Number(lon);
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const r = (v) => Math.round(v * POINT_STEP) / POINT_STEP || 0;
  return [r(lat), r(lon)];
}

// Great-circle kilometres between two [lat, lon].
export function km([lat1, lon1], [lat2, lon2]) {
  const r = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ---------- names and words ----------

// A pitch's name: generated, never typed (the plan's "Pitch names"). The engine's pitch
// names, themed to each scene (2.1, `pitch.checkName`), are every name in
// pitch-names.json, which tools/names-words.mjs writes from the vendored engine and
// `check` holds to it (names.words does not carry them). A team name, which a page from
// before 2.1 made, is taken too.
const PITCH_NAMES = new Set(PITCH_NAME_LIST.names ?? []);
export function pitchNameValid(names, text) {
  if (typeof text !== "string") return false;
  return PITCH_NAMES.has(text) || names.valid("team", text);
}

const LEVELS = { beginner: "Beginner", club: "Club", pro: "Pro" };

// What a watcher's phone says: the pitch's name and how many players are on it, never
// who. "2 players on Driftwood Cove (Club). Tap to join."
export function pushText({ people, name = null, level = null }) {
  const who = `${people} ${people === 1 ? "player" : "players"}`;
  const where = name ? name : "a pitch you watch";
  const lv = LEVELS[level] ? ` (${LEVELS[level]})` : "";
  return `${who} on ${where}${lv}. Tap to join.`;
}

// The signed-in accounts a `keep` push names as having played: the seat accounts of
// protocol revision 3 (PROTOCOL.md section 3b), `body.accounts` as push.mjs's
// `accountsOf` leaves it, `{ A: [acct | null], B: [...] }`, or null. Each account once,
// the empty seats left out; none from a pitch server without cards: the place counts
// its games and has no regulars.
export function seatAccounts(body) {
  const seats = body?.accounts;
  if (!seats || typeof seats !== "object" || Array.isArray(seats)) return [];
  const list = ["A", "B"].flatMap((side) =>
    Array.isArray(seats[side]) ? seats[side] : [],
  );
  return [
    ...new Set(
      list.filter(
        (a) => typeof a === "string" && /^[A-Za-z0-9_-]{16}$/.test(a),
      ),
    ),
  ].slice(0, 36);
}

// ---------- friends and the games log (the 3.0 polish) ----------
//
// Friends are the accounts you have shared a game with, on any side (Jamie,
// 2026-12-11): each pair of seat accounts in a kept game adds one to both of their
// `with#` rows. A watcher is not a friend. The games log is a row a game for each
// account in it (API.md "Your games"): a seat on a pitch's game (a `keep`, or a guest
// seat claimed after signing in), a signed-in match on one device (the Backyard: the
// `game` call), or a game watched (a keep's `watched`). Its seats hold account ids, a
// guest's generated name or a bot's level, never a card: names are read when the log is.

const ACCT = /^[A-Za-z0-9_-]{16}$/;
export const LEVEL_IDS = Object.freeze(["beginner", "club", "pro"]);
const pad = (x, n) => String(x).padStart(n, "0");

// A log row's key: its game's time (13 digits, so the newest sorts last) and the game's
// own key, so the same game written again (a keep retried, a claim, a device match sent
// again) is the same row.
export const logKey = (at, source) => `log#${pad(at, 13)}#${source}`;
export const pitchSource = (code, made, n) =>
  `${code}#${pad(made, 13)}#${pad(n, 4)}`;
export const deviceSource = (mk) => `device#${mk}`;

// Each seat of a pitch's game as the log keeps it, { A: [seat], B: [seat] }, from the
// match's start info (`meta`, or a kept replay, which carries it) and its seats'
// accounts: `{ acct }` a signed-in seat, `{ bot }` a bot's level, `{ name }` a guest's
// generated name (one the engine's words make), `{}` a seat with neither.
export function seatsOfMatch(meta, accounts) {
  const setup = isObject(meta?.setup) ? meta.setup : {};
  const info = matchInfo(meta);
  const out = { A: [], B: [] };
  for (const side of ["A", "B"]) {
    const players = Array.isArray(setup.teams?.[side]?.players)
      ? setup.teams[side].players
      : [];
    const accts = Array.isArray(accounts?.[side]) ? accounts[side] : [];
    const n = Math.min(
      12,
      Math.max(players.length, accts.length, info.cpu === side ? 1 : 0),
    );
    for (let i = 0; i < n; i++) {
      const p = isObject(players[i]) ? players[i] : {};
      const a = accts[i];
      if (typeof a === "string" && ACCT.test(a)) out[side].push({ acct: a });
      else if (p.cpu === true || info.cpu === side)
        out[side].push({
          bot: LEVEL_IDS.includes(p.level) ? p.level : (info.level ?? "club"),
        });
      else if (typeof p.name === "string" && NAMES.valid("player", p.name))
        out[side].push({ name: p.name });
      else out[side].push({});
    }
  }
  return out;
}

// A game's log rows and friends: each seat account's row, each pair's `with#` rows, and
// each watcher's row. `won` is the side's, or null while the result is not verified.
// Rows are written whole on their key, so writing a game again changes nothing.
async function logGame(
  store,
  tags,
  { code, at, made, n, seats, gtag, won = {}, watched = [], only = null },
) {
  const tagOf = new Map();
  const tagFor = async (id) => {
    if (!tagOf.has(id))
      tagOf.set(id, (await tags.tagFor(playerTarget(id))) ?? null);
    return tagOf.get(id);
  };
  const kept = { A: [], B: [] };
  const sideOf = new Map();
  for (const side of ["A", "B"])
    for (const seat of seats?.[side] ?? []) {
      if (seat.acct) {
        kept[side].push({ acct: seat.acct, tag: await tagFor(seat.acct) });
        if (!sideOf.has(seat.acct)) sideOf.set(seat.acct, side);
      } else kept[side].push(seat);
    }
  const sk = logKey(at, pitchSource(code, made, n));
  const row = (id, kind, side) => ({
    pk: `acct#${id}`,
    sk,
    at,
    kind,
    pitch: code,
    made,
    n,
    gtag: gtag ?? null,
    side,
    won: side && typeof won[side] === "boolean" ? won[side] : null,
    seats: kept,
  });
  // every seat account's row (a claimed seat writes them all again, so each shows the
  // seats claimed so far)
  for (const [id, side] of sideOf) {
    const next = row(id, "pitch", side);
    if (only) await mergeLogRow(store, next);
    else await store.put(next);
  }
  if (!only)
    for (const id of watched)
      if (!sideOf.has(id)) await store.put(row(id, "watched", null));
  // friends: every pair once (`only`: the pairs with these accounts alone, for a
  // claimed seat, whose other pairs were counted when they were made)
  const ids = [...sideOf.keys()];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = [ids[i], ids[j]].sort();
      if (only && !only.includes(a) && !only.includes(b)) continue;
      // a claim marks the pair for this game first, so two claims at once (each
      // seeing the other's claim row) count it once; eight days, as a claim waits
      if (only) {
        const pair = createHash("sha256").update(`${a} ${b}`).digest("hex");
        const marked = await store.put(
          {
            pk: `pitch#${code}`,
            sk: `pair#${pad(made, 13)}#${pad(n, 4)}#${pair.slice(0, 32)}`,
            exp: Math.floor(at / 1000) + PAIR_TTL,
          },
          { ifAbsent: true },
        );
        if (!marked) continue;
      }
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const tag = await tagFor(y);
        await store.tally(`acct#${x}`, `with#${y}`, {
          add: { games: 1 },
          set: { last: at, ...(tag ? { tag } : {}) },
        });
      }
    }
}

// seconds a claimed pair's marker is kept (badges.mjs BADGE_LIMITS.factsTtl)
const PAIR_TTL = 8 * 24 * 3600;

// A claim's rewrite of a log row: merged with the row that is there, never losing a
// seat account another claim wrote or a result the verify wrote, by a revision each
// write moves on (claims at once retry; a few tries, then the row stays as it is).
async function mergeLogRow(store, next) {
  const { pk, sk } = next;
  for (let tries = 0; tries < 5; tries++) {
    const had = await store.get(pk, sk);
    if (!had) {
      if (await store.put({ ...next, rev: 1 }, { ifAbsent: true })) return;
      continue;
    }
    const seats = {};
    for (const side of ["A", "B"]) {
      const ours = Array.isArray(next.seats?.[side]) ? next.seats[side] : [];
      const theirs = Array.isArray(had.seats?.[side]) ? had.seats[side] : [];
      seats[side] = Array.from(
        { length: Math.max(ours.length, theirs.length) },
        (_, i) =>
          ours[i]?.acct
            ? ours[i]
            : theirs[i]?.acct
              ? theirs[i]
              : (ours[i] ?? theirs[i] ?? {}),
      );
    }
    const won =
      typeof next.won === "boolean"
        ? next.won
        : typeof had.won === "boolean"
          ? had.won
          : null;
    const rev = Number.isSafeInteger(had.rev) ? had.rev : 0;
    const { pk: _pk, sk: _sk, ...fields } = next;
    const done = await store.edit(
      pk,
      sk,
      { set: { ...fields, seats, won, rev: rev + 1 } },
      rev ? { equals: { rev } } : { missing: ["rev"] },
    );
    if (done) return;
  }
}

// ---------- the list index (API.md "The list of pitches") ----------
//
// One partition, `list#open`: a row for each lasting Open or Open nearby pitch, written
// when one is made, refreshed at each keep and scene change, rewritten when it is opened
// again and deleted when its stakes are pulled up. Fading is worked out at read.

// The mode a pitch is listed by, or null: a lasting record (never a Quick Pitch), Open
// or Open nearby (a place from before 3.0 that is listed counts as Open nearby).
export function listedMode(row) {
  if (!isRecord(row) || isQuick(row)) return null;
  const mode = modeOf(row);
  return mode === "open" || mode === "nearby" ? mode : null;
}

// The pitch's index row brought in line with its record: written while it is listed and
// has not been pulled up, deleted otherwise. Best effort for the caller to log.
export async function syncIndex(store, code, row, tag = null) {
  const mode = listedMode(row);
  if (!mode || Number.isSafeInteger(row?.faded)) {
    await store.del("list#open", `pitch#${code}`);
    return false;
  }
  await store.put(
    indexRow(code, row, { shownName: shownPitchName, tag, mode }),
  );
  return true;
}

// The winner of a kept pitch game from its final snapshot, or null.
function winnerOf(item) {
  try {
    return gameLine({ n: item.n, v: item.v, snap: JSON.parse(item.data).snap })
      .winner;
  } catch {
    return null;
  }
}

// ---------- the pitch record (Throwing Wood 3.0) ----------
//
// Jamie, 2026-12-10: "the real nouns are players with their account, the pitches that
// games are played on, and then games themselves." A pitch is made once, by a signed-in
// player who owns it, with its scene, its mode (Invite only, Open, or Open, nearby with
// a place) and an optional PIN, and none of them changes. Or anyone makes a Quick Pitch:
// no owner, Invite only, never listed, no place or PIN.
//
// The record is the pitch's `place` row (pk `pitch#<code>`, sk `place`), grown: the
// place's fields (name, scene, point, area, listed, maker, games, last, regulars) keep
// their meaning, so the map, the regulars, the watch list's names and deleting an
// account work on it unchanged, and `maker` is the owner. A record made by 3.0 has
// `made`; a place from before 3.0 with a maker account is that account's pitch as it
// stands (its mode Open, nearby when it is listed, else as its lobby says: null). A
// place with no maker, and a code no record names, is a pitch from before 3.0: the
// pitch server keeps today's 30-day room for it.
//
//   made     when it was made (epoch ms); absent on a place from before 3.0
//   mode     "invite" | "open" | "nearby"; absent before 3.0
//   quick    true for a Quick Pitch
//   pin      the four digits, said only to the owner; pinSalt and pinHash the pitch
//            server's own salted hash of them (core.mjs pinHash), for the pitch server
//   faded    when its owner pulled up stakes (epoch ms)
//   opened   a Quick Pitch: when the pitch server first opened it (its `open` push)

export const MODES = Object.freeze(["invite", "open", "nearby"]);
const PIN = /^[0-9]{4}$/;

// A Quick Pitch (Jamie, 2026-12-10: "lets officially call ephemeral pitches "Quick
// Pitch"."): made with no sign-in, for the people its link is sent to.
export const isQuick = (row) => row?.quick === true;

// A pitch record, not a place from before 3.0 that nobody owns.
// A record made by 3.0 may have no name (Jamie, 2026-12-10: a pitch is known by its
// tag, or a name its maker typed); a place from before 3.0 always has one.
export const isRecord = (row) =>
  Boolean(
    row &&
    (Number.isSafeInteger(row.made) ||
      (row.name && typeof row.maker === "string")),
  );
export const modeOf = (row) =>
  MODES.includes(row?.mode) ? row.mode : row?.listed ? "nearby" : null;
// what the lobby document's `open` is: Invite only false, Open and Open, nearby true;
// null for a place from before 3.0 that was not listed (its lobby says)
export const openOf = (mode) =>
  mode === "invite"
    ? false
    : mode === "open" || mode === "nearby"
      ? true
      : null;

// When the pitch faded (epoch ms), or null: pulled up, or 90 days (fadeMs) with no game
// since its last or its making. A Quick Pitch never fades this way: it ends 24 hours
// after the last person leaves it, which only the pitch server knows.
export function fadedAt(row, now, fadeMs = SOCIAL_LIMITS.fadeMs) {
  if (Number.isSafeInteger(row?.faded)) return row.faded;
  if (!row || isQuick(row)) return null;
  const from = fadeFrom(row);
  return Number.isSafeInteger(from) && now >= from + fadeMs
    ? from + fadeMs
    : null;
}

// Where a pitch's 90 days run from: its last game, else its making (a place from before
// 3.0: its last change), or its opening again (`reopened`, POST pitch/<code>/open-again)
// when that is later.
function fadeFrom(row) {
  const base = row.last ?? row.made ?? row.changed ?? null;
  if (
    Number.isSafeInteger(row.reopened) &&
    (!Number.isSafeInteger(base) || row.reopened > base)
  )
    return row.reopened;
  return base;
}

// When a pitch will fade (epoch ms), or null: it has faded, or it is a Quick Pitch.
export function fadesAt(row, now, fadeMs = SOCIAL_LIMITS.fadeMs) {
  if (!row || isQuick(row) || fadedAt(row, now, fadeMs) !== null) return null;
  const from = fadeFrom(row);
  return Number.isSafeInteger(from) ? from + fadeMs : null;
}

// A Quick Pitch that has ended, as near as the api can tell: the pitch server ends one
// 24 hours after the last person leaves, and the api sees only its games and its first
// opening, so one with neither for 24 hours is taken as ended.
export function quickEnded(row, now, endMs = SOCIAL_LIMITS.quickEndMs) {
  if (!isQuick(row)) return false;
  const seen = Math.max(row.last ?? 0, row.opened ?? 0, row.made ?? 0);
  return now >= seen + endMs;
}

// The pitch server's PIN hash (backend/pitch-server/core.mjs pinHash): sha256, hex, of
// "throwing-wood pin <code> <salt> <pin>".
export const pinHashOf = (code, salt, pin) =>
  sha256(`throwing-wood pin ${code} ${salt} ${pin}`);
const SALT_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const newSalt = () =>
  Array.from({ length: 32 }, () => SALT_ALPHABET[randomInt(64)]).join("");

// A pitch as the api answers it. `mine` (the owner's session): its point and its PIN's
// digits. Never names its owner.
export function pitchAnswer(
  code,
  row,
  { mine = false, now, fadeMs, tag = null } = {},
) {
  const mode = modeOf(row);
  return {
    code,
    // its tag (API.md "Tags"): null only for a pitch the backfill has not reached
    tag,
    // its typed name, or null: it goes by its tag (shownPitchName)
    name: shownPitchName(row.name),
    scene: row.scene,
    mode,
    open: openOf(mode),
    quick: isQuick(row),
    listed: row.listed === true,
    pin: typeof row.pin === "string",
    ...(mine && typeof row.pin === "string" ? { pinCode: row.pin } : {}),
    point:
      mine && Array.isArray(row.point)
        ? { lat: row.point[0], lon: row.point[1] }
        : null,
    made: row.made ?? null,
    last: row.last ?? null,
    games: row.games ?? 0,
    regulars: row.regulars ?? 0,
    faded: fadedAt(row, now, fadeMs),
    mine,
  };
}

// What the pitch server reads when a pitch opens (a signed `record` push: API.md
// "Pushes"): the fields it writes into the lobby document, whether it is a Quick Pitch
// and has been opened, whether it has faded, and the PIN's salted hash. Null for a code
// with no record.
export function serverRecord(row, now, fadeMs, tag = null) {
  if (!isRecord(row)) return null;
  return {
    // the name the lobby shows: a typed one, never a spun one (null: the tag)
    name: shownPitchName(row.name),
    // the pitch's tag (API.md "Tags"), for the pitch server to write into the document
    tag,
    scene: row.scene,
    open: openOf(modeOf(row)),
    // made as a 3.0 pitch: its name, scene, mode and PIN are fixed (the scene its
    // owner's to change, PUT pitch/<code>/scene); a place from before
    // 3.0 (false) keeps its lobby's own
    fixed: Number.isSafeInteger(row.made),
    quick: isQuick(row),
    opened: row.opened ?? null,
    faded: fadedAt(row, now, fadeMs) !== null,
    pin:
      typeof row.pinSalt === "string" && typeof row.pinHash === "string"
        ? { salt: row.pinSalt, hash: row.pinHash }
        : null,
  };
}

// An APNs device token: hex, as the device gives it (Apple says not to rely on its
// length, which is 64 today).
const TOKEN = /^[0-9a-f]{64,200}$/;
const PLATFORMS = ["ios"];

const fail = (code, message, status) => {
  throw new ApiError(code, message, status);
};

// A place as the api answers it. `mine` only to its maker.
function placeAnswer(code, row, mine) {
  return {
    code,
    name: shownPitchName(row.name),
    tag: typeof row.tag === "string" ? row.tag : null,
    scene: row.scene,
    // the point only to its maker: anyone else sees how far it is in near me
    point:
      mine && Array.isArray(row.point)
        ? { lat: row.point[0], lon: row.point[1] }
        : null,
    listed: row.listed === true,
    regulars: row.regulars ?? 0,
    games: row.games ?? 0,
    last: row.last ?? null,
    mine,
  };
}

// The calls, by path below /api: the methods each takes and its name in the request log
// (never the pitch code). Null when the path is not one of these.
export function socialRoute(path) {
  if (path === "/pitches/near")
    return { name: "pitches/near", methods: ["GET"] };
  if (path === "/pitches") return { name: "pitches", methods: ["POST"] };
  if (path === "/pitches/list")
    return { name: "pitches/list", methods: ["GET"] };
  if (path === "/account/pitches")
    return { name: "account/pitches", methods: ["GET"] };
  if (path === "/account/watch")
    return { name: "account/watch", methods: ["GET"] };
  if (path === "/account/games")
    return { name: "account/games", methods: ["GET"] };
  if (path === "/account/device")
    return { name: "account/device", methods: ["PUT", "DELETE"] };
  let m = /^\/account\/watch\/([^/]+)$/.exec(path);
  if (m) return { name: "account/watch/pitch", methods: ["PUT", "DELETE"] };
  m = /^\/pitch\/([^/]+)\/place$/.exec(path);
  if (m) return { name: "pitch/place", methods: ["GET", "PUT"] };
  m = /^\/pitch\/([^/]+)\/scene$/.exec(path);
  if (m) return { name: "pitch/scene", methods: ["PUT"] };
  m = /^\/pitch\/([^/]+)\/players$/.exec(path);
  if (m) return { name: "pitch/players", methods: ["GET"] };
  m = /^\/pitch\/([^/]+)\/open-again$/.exec(path);
  if (m) return { name: "pitch/open-again", methods: ["POST"] };
  m = /^\/pitch\/([^/]+)$/.exec(path);
  if (m) return { name: "pitch", methods: ["GET", "DELETE"] };
  if (/^\/tag\/[^/]+$/.test(path)) return { name: "tag", methods: ["GET"] };
  return null;
}

// A page's cursor: opaque to the client, base64url JSON here.
const cursorOf = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
function cursorIn(text) {
  if (text === null || text === "") return null;
  try {
    const v = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (isObject(v)) return v;
  } catch {}
  fail("bad-cursor", "That is not a cursor this call gave.");
}
const offsetOf = (text) => {
  const c = cursorIn(text);
  if (c === null) return 0;
  if (!Number.isSafeInteger(c.o) || c.o < 0 || c.o > 100000)
    fail("bad-cursor", "That is not a cursor this call gave.");
  return c.o;
};

const codeIn = (path) => {
  const m = /^\/(?:account\/watch|pitch)\/([^/]+)/.exec(path);
  const code = m?.[1] ?? "";
  if (!PITCH_CODE.test(code)) fail("bad-pitch", "That is not a pitch code.");
  return code;
};

export function createSocial({
  store,
  pitches = null,
  names,
  kit, // from accounts.mjs: { signedIn, within, netKey, searched, failed, hash, nameOf }
  scenes,
  limits = SOCIAL_LIMITS,
  now = Date.now,
  did = () => {},
  // an account made a pitch (its `made#` row is in): its badges settled (badges.mjs,
  // First 25 makers takes its place now). Best effort, logged by the caller: the
  // pitch is made whatever happens to it.
  made = async () => {},
  // the pitch server's live read (pitch-list.mjs liveReader): a Map of code to its
  // /live row, or null; none at all without the production push secret
  live = async () => null,
  listLimits = LIST_LIMITS,
}) {
  const seconds = () => Math.floor(now() / 1000);
  const madeBy = (id) => made(id).catch(() => {});
  const indexed = (code, row, tag) =>
    syncIndex(store, code, row, tag).catch((error) =>
      kit.failed("list index", error),
    );

  // ---------- a pitch's place ----------

  async function getPlace(req, code) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!row || (!row.name && !isRecord(row)))
      fail("no-place", "This pitch has no place yet.", 404);
    // `mine` needs the session; a call without one is simply not the maker's
    let mine = false;
    if (row.maker) {
      try {
        const { id } = await kit.signedIn(req);
        mine = id === row.maker;
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      }
    }
    return json(200, { place: placeAnswer(code, row, mine) });
  }

  async function putPlace(req, code, msg) {
    const { id } = await kit.signedIn(req);
    await kit.within("change", kit.hash("acct", id), kit.changesPerHour);
    if (!pitchNameValid(names, msg.name))
      fail("bad-name", "That is not a name the game makes.");
    if (!scenes.includes(msg.scene)) fail("bad-scene", "That is not a scene.");
    if (typeof msg.listed !== "boolean")
      fail("bad-message", "`listed` must be true or false.");
    // where it is: a point (the maker's device, or a spot they chose), or, from a page
    // made before points, a town the city search gives, taken as its point
    let point = null;
    if (msg.point !== undefined) {
      point = isObject(msg.point)
        ? pointOf(msg.point.lat, msg.point.lon)
        : null;
      if (!point) fail("bad-point", "Give the pitch's `lat` and `lon`.");
    } else {
      const town = kit.cityOf(msg.town);
      if (!town || !(await kit.searched(town)))
        fail("bad-point", "Give the pitch's `lat` and `lon`.");
      point = pointOf(town.lat, town.lon);
    }
    const had = await store.get(`pitch#${code}`, "place");
    // a pitch made by 3.0 is fixed when it is made (Jamie, 2026-12-10)
    if (Number.isSafeInteger(had?.made))
      fail("fixed", "This pitch's place was set when it was made.", 409);
    // who may set it: the maker it has, or, while it has none, the account that proves
    // it holds the key of the member who made the pitch
    if (had?.maker) {
      if (had.maker !== id)
        fail("not-maker", "Only the pitch's maker can change this.", 403);
    } else {
      const open = pitches ? await pitches.getOpen(code) : null;
      if (!open?.maker || !proves(msg.proof, open.maker))
        fail("not-maker", "Only the pitch's maker can change this.", 403);
    }
    const area = areaOf(point[0], point[1]);
    // only the fields the maker edits: the counts a keep adds at the same time (games,
    // regulars, last) are never written back from this call's read
    const fields = {
      name: msg.name,
      scene: msg.scene,
      town: null,
      point,
      area,
      listed: msg.listed,
      maker: id,
      changed: now(),
    };
    // the maker it still has, or the first claim: of two at once, one wins
    const done = await store.edit(
      `pitch#${code}`,
      "place",
      { set: fields },
      had?.maker ? { equals: { maker: id } } : { missing: ["maker"] },
    );
    if (!done)
      fail("not-maker", "Only the pitch's maker can change this.", 403);
    const was = done.old;
    if (!was?.maker) {
      await store.put({ pk: `acct#${id}`, sk: `made#${code}`, at: now() });
      await madeBy(id);
    }
    // its row on the map: in its town's area while listed, nowhere otherwise (the area
    // it had is the row's as the write found it, not this call's read)
    if (was?.area && (was.area !== area || !msg.listed))
      await store.del(`near#${was.area}`, `pitch#${code}`);
    if (msg.listed)
      await store.put({
        pk: `near#${area}`,
        sk: `pitch#${code}`,
        point,
      });
    await indexed(code, { ...(was ?? {}), ...fields });
    did("pitch-place", { listed: msg.listed, first: !was?.maker });
    return json(200, {
      place: placeAnswer(code, { ...(was ?? {}), ...fields }, true),
    });
  }

  // ---------- the pitch record (Throwing Wood 3.0) ----------

  // A session's account, or null: for the calls a guest may make too.
  async function accountOrNull(req) {
    try {
      return (await kit.signedIn(req)).id;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return null;
    }
  }

  // A pitch's tag, or null (the backfill has not reached it). A Quick Pitch has one too
  // since 2026-12-10: one with no name goes by it.
  async function tagOfPitch(code, row) {
    if (!isRecord(row)) return null;
    return kit.tags.tagFor(pitchTarget(code));
  }

  // A code nobody has used: no record or place, and nothing the pitch server pushed
  // (a pitch a client made itself). Codes are never used again.
  async function freshCode() {
    for (let tries = 0; tries < 6; tries++) {
      const code = newPitchCode(randomInt, 12);
      if (await store.get(`pitch#${code}`, "place")) continue;
      if (pitches && (await pitches.getOpen(code))) continue;
      if (pitches?.getState && (await pitches.getState(code))) continue;
      return code;
    }
    fail("failed", "No pitch code was free. Try again.", 500);
  }

  // POST pitches: make a pitch. Signed in, a lasting pitch the account owns; with
  // `quick: true`, a Quick Pitch anyone makes.
  async function makePitch(req, msg) {
    if (msg.quick !== undefined && typeof msg.quick !== "boolean")
      fail("bad-message", "`quick` must be true or false.");
    const quick = msg.quick === true;
    // a pitch's name is typed or absent (Jamie, 2026-12-10: "Never the name
    // generator"): no name, or (an app before that) a name the game makes, keeps none,
    // and the pitch goes by its tag; a lasting pitch's maker may type one, judged below
    // once they are known (API.md "Typed names"). A Quick Pitch takes no typed name.
    const none = msg.name === undefined || msg.name === null;
    const made = !none && pitchNameValid(names, msg.name);
    if (!none && !made && (quick || typeof msg.name !== "string"))
      fail("bad-name", "That is not a name the game makes.");
    let name = none || made ? null : msg.name;
    if (!scenes.includes(msg.scene)) fail("bad-scene", "That is not a scene.");
    let id = null;
    let mode = "invite";
    let point = null;
    let pin = null;
    if (quick) {
      // Invite only, never listed, no owner, place or PIN
      if (msg.mode !== undefined && msg.mode !== "invite")
        fail("bad-mode", "A Quick Pitch is Invite only.");
      if (msg.point !== undefined && msg.point !== null)
        fail("bad-point", "A Quick Pitch has no place.");
      if (msg.pin !== undefined && msg.pin !== null)
        fail("bad-pin", "A Quick Pitch has no PIN.");
      await kit.within(
        "quick-net",
        kit.netKey(req),
        limits.quickPerNetworkHour,
      );
    } else {
      ({ id } = await kit.signedIn(req));
      if (!MODES.includes(msg.mode))
        fail("bad-mode", "`mode` is invite, open or nearby.");
      mode = msg.mode;
      if (mode === "nearby") {
        point = isObject(msg.point)
          ? pointOf(msg.point.lat, msg.point.lon)
          : null;
        if (!point) fail("bad-point", "Give the pitch's `lat` and `lon`.");
      } else if (msg.point !== undefined && msg.point !== null)
        fail("bad-point", "Only an Open, nearby pitch has a place.");
      if (msg.pin !== undefined && msg.pin !== null) {
        if (typeof msg.pin !== "string" || !PIN.test(msg.pin))
          fail("bad-pin", "A PIN is four digits.");
        pin = msg.pin;
      }
      if (name !== null)
        name = await kit.nameOf("pitch", msg.name, id, (t) =>
          pitchNameValid(names, t),
        );
      await kit.within(
        "make",
        kit.hash("acct", id),
        limits.pitchesPerAccountDay,
        24 * 3600,
      );
    }
    const at = now();
    let code = null;
    let row = null;
    for (let tries = 0; tries < 3 && !row; tries++) {
      code = await freshCode();
      const salt = pin ? newSalt() : null;
      const item = {
        pk: `pitch#${code}`,
        sk: "place",
        name,
        scene: msg.scene,
        mode,
        listed: mode === "nearby",
        town: null,
        point,
        area: point ? areaOf(point[0], point[1]) : null,
        made: at,
        games: 0,
        regulars: 0,
        last: null,
        changed: at,
        ...(quick ? { quick: true } : { maker: id }),
        ...(pin
          ? { pin, pinSalt: salt, pinHash: pinHashOf(code, salt, pin) }
          : {}),
      };
      // of two makings at once, one gets the code
      if (await store.put(item, { ifAbsent: true })) row = item;
    }
    if (!row) fail("failed", "No pitch code was free. Try again.", 500);
    if (!quick) {
      await store.put({ pk: `acct#${id}`, sk: `made#${code}`, at });
      await madeBy(id);
    }
    // its tag, at its making, a Quick Pitch's too (API.md "Tags"), kept on the record
    // as well for the link previews (backend/pages). One that fails is given by the
    // backfill.
    let tag = null;
    try {
      tag = await kit.tags.assign(pitchTarget(code));
      if (tag) {
        await store.edit(
          `pitch#${code}`,
          "place",
          { set: { tag } },
          { equals: { sk: "place" } },
        );
        row.tag = tag;
      }
    } catch (error) {
      kit.failed("tag", error);
    }
    if (row.area)
      await store.put({
        pk: `near#${row.area}`,
        sk: `pitch#${code}`,
        point,
      });
    if (!quick) await indexed(code, row, tag);
    did("pitch-make", { kind: quick ? "quick" : mode, pin: Boolean(pin) });
    return json(201, {
      pitch: pitchAnswer(code, row, {
        mine: !quick,
        now: now(),
        fadeMs: limits.fadeMs,
        tag,
      }),
    });
  }

  // The regulars a pitch's card names: the players counted there with a card, most
  // games first. Their generated name and king, as the players on a pitch see them.
  async function regularsOf(code) {
    const rows = (await store.query(`pitch#${code}`))
      .filter((r) => r.sk.startsWith("player#") && r.counted)
      .sort(
        (a, b) =>
          (b.games ?? 0) - (a.games ?? 0) || (b.last ?? 0) - (a.last ?? 0),
      );
    const out = [];
    for (const r of rows) {
      if (out.length >= limits.regularsShown) break;
      const card = await store.get(
        `acct#${r.sk.slice("player#".length)}`,
        "card",
      );
      if (!card?.name) continue;
      const id = r.sk.slice("player#".length);
      out.push({
        name: card.name,
        king: card.king ?? null,
        games: r.games ?? 0,
        tag: (await kit.tags.tagFor(playerTarget(id))) ?? null,
      });
    }
    return out;
  }

  // A pitch's maker as anyone who can open the pitch sees them: their card's name and
  // king and their tag, or null (a Quick Pitch, a place nobody claimed, an account
  // deleted). Never their id, city or address.
  async function makerOf(row) {
    if (typeof row?.maker !== "string") return null;
    const [mail, card] = await Promise.all([
      store.get(`acct#${row.maker}`, "email"),
      store.get(`acct#${row.maker}`, "card"),
    ]);
    if (!mail) return null;
    return {
      name: card?.name ?? null,
      king: card?.king ?? null,
      tag: (await kit.tags.tagFor(playerTarget(row.maker))) ?? null,
    };
  }

  // What a pitch's card adds to pitchAnswer for a viewer (`viewer` the session's
  // account, or null): its maker, the viewer's own games there (`you`, signed in only),
  // how many are on it now (`on`: players and watchers, null without the live read)
  // and its regulars.
  async function withCard(code, row, pitch, viewer) {
    pitch.maker = await makerOf(row);
    if (viewer)
      pitch.you = {
        games:
          (await store.get(`pitch#${code}`, `player#${viewer}`))?.games ?? 0,
      };
    pitch.on = await onNow(code);
    pitch.players = isQuick(row) ? [] : await regularsOf(code);
    return pitch;
  }

  // How many are on a pitch now (players and watchers), from the live read (API.md
  // "The list of pitches"), or null when there is no live read.
  async function onNow(code) {
    const map = await live();
    if (!map) return null;
    const p = map.get(code);
    return p ? (p.players ?? 0) + (p.watchers ?? 0) : 0;
  }

  // GET pitch/<code>: anyone with the code, as anyone with it can open the pitch.
  async function getPitch(req, code) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row)) fail("no-pitch", "This pitch has no record.", 404);
    const id = await accountOrNull(req);
    const pitch = pitchAnswer(code, row, {
      mine: id !== null && id === row.maker,
      now: now(),
      fadeMs: limits.fadeMs,
      tag: await tagOfPitch(code, row),
    });
    return json(200, { pitch: await withCard(code, row, pitch, id) });
  }

  // POST pitch/<code>/open-again: the owner opens a faded pitch again (the 3.0 polish).
  // Its fading is taken away and its 90 days start again from now (`reopened`, which
  // fadedAt reads), an Open, nearby pitch goes back on the map, and its games and tag
  // stay as they were.
  async function openAgain(req, code) {
    const { id } = await kit.signedIn(req);
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row)) fail("no-pitch", "This pitch has no record.", 404);
    if (row.maker !== id)
      fail("not-owner", "Only the pitch's owner can open it again.", 403);
    if (fadedAt(row, now(), limits.fadeMs) === null)
      fail("not-faded", "This pitch has not faded.", 409);
    const at = now();
    // a 3.0 pitch made Open, nearby is on the map again; a place from before 3.0 keeps
    // the listing its pulling up took away (its maker lists it again)
    const relist =
      Number.isSafeInteger(row.made) &&
      row.mode === "nearby" &&
      Array.isArray(row.point) &&
      typeof row.area === "string";
    const done = await store.edit(
      `pitch#${code}`,
      "place",
      {
        set: { reopened: at, changed: at, ...(relist ? { listed: true } : {}) },
        unset: ["faded"],
      },
      { equals: { maker: id } },
    );
    if (!done)
      fail("not-owner", "Only the pitch's owner can open it again.", 403);
    const kept = { ...done.old, reopened: at, changed: at };
    delete kept.faded;
    if (relist) {
      kept.listed = true;
      await store.put({
        pk: `near#${row.area}`,
        sk: `pitch#${code}`,
        point: row.point,
      });
    }
    await reopened(code, kept);
    did("pitch-reopen", {});
    const pitch = pitchAnswer(code, kept, {
      mine: true,
      now: now(),
      fadeMs: limits.fadeMs,
      tag: await tagOfPitch(code, kept),
    });
    return json(200, { pitch: await withCard(code, kept, pitch, id) });
  }

  // A pitch opened again: its row on the ranked list (API.md "The list of pitches").
  async function reopened(code, row) {
    await indexed(code, row, await tagOfPitch(code, row));
  }

  // GET pitch/<code>/players: who played here, accounts only (a guest has no lasting id,
  // a bot is no one), from the pitch's `player#` rows; the maker first whatever the sort
  // ("Made it"). No session is needed; with one, `you` marks the session's own row.
  async function playersOf(req, code) {
    await kit.within(
      "players-net",
      kit.netKey(req),
      limits.playersPerNetworkHour,
    );
    const sort = req.query.get("sort") ?? "games";
    if (sort !== "games" && sort !== "last")
      fail("bad-message", "`sort` is games or last.");
    const offset = offsetOf(req.query.get("cursor"));
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row)) fail("no-pitch", "This pitch has no record.", 404);
    if (isQuick(row)) return json(200, { players: [], total: 0, next: null });
    const viewer = await accountOrNull(req);
    const rows = (await store.query(`pitch#${code}`))
      .filter((r) => r.sk.startsWith("player#"))
      .map((r) => ({
        id: r.sk.slice("player#".length),
        games: r.games ?? 0,
        last: r.last ?? null,
      }));
    rows.sort((a, b) =>
      sort === "last"
        ? (b.last ?? 0) - (a.last ?? 0) ||
          b.games - a.games ||
          (a.id < b.id ? -1 : 1)
        : b.games - a.games ||
          (b.last ?? 0) - (a.last ?? 0) ||
          (a.id < b.id ? -1 : 1),
    );
    // the maker first, with their games there or none (a maker who never played)
    let list = rows;
    if (typeof row.maker === "string") {
      const mine = rows.find((r) => r.id === row.maker);
      const maker =
        mine ??
        ((await store.get(`acct#${row.maker}`, "email"))
          ? { id: row.maker, games: 0, last: null }
          : null);
      if (maker) list = [maker, ...rows.filter((r) => r.id !== row.maker)];
    }
    const page = list.slice(offset, offset + limits.playersPage);
    const players = [];
    for (const r of page) {
      const card = await store.get(`acct#${r.id}`, "card");
      players.push({
        name: card?.name ?? null,
        king: card?.king ?? null,
        tag: (await kit.tags.tagFor(playerTarget(r.id))) ?? null,
        games: r.games,
        last: r.last,
        maker: r.id === row.maker,
        you: viewer !== null && r.id === viewer,
      });
    }
    const end = offset + page.length;
    return json(200, {
      players,
      total: list.length,
      next: end < list.length ? cursorOf({ o: end }) : null,
    });
  }

  // DELETE pitch/<code>: the owner pulls up stakes. It fades at once, as at 90 days:
  // off every list and the map; its games, replays, badges and streaks stay (Jamie,
  // 2026-12-10: "That should not change any history for players that played on the
  // pitch.").
  async function pullUpStakes(req, code) {
    const { id } = await kit.signedIn(req);
    const done = await store.edit(
      `pitch#${code}`,
      "place",
      { set: { faded: now(), listed: false, changed: now() } },
      { equals: { maker: id } },
    );
    if (!done)
      fail("not-owner", "Only the pitch's owner can pull up stakes.", 403);
    if (done.old?.area)
      await store.del(`near#${done.old.area}`, `pitch#${code}`);
    await store.del("list#open", `pitch#${code}`);
    if (!Number.isSafeInteger(done.old?.faded)) did("pitch-stakes", {});
    return empty(204);
  }

  // PUT pitch/<code>/scene: the owner changes a lasting pitch's scene (Jamie,
  // 2026-12-11: "the owner of a pitch should be able to change its scene."). Its mode
  // and PIN stay as made. The pitch server takes the new scene when it next reads the
  // record (PROTOCOL.md "The pitch record"): a match being played keeps its scene, and
  // the next game is on the new one.
  async function changeScene(req, code, msg) {
    const { id } = await kit.signedIn(req);
    if (!scenes.includes(msg.scene)) fail("bad-scene", "That is not a scene.");
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row)) fail("no-pitch", "This pitch has no record.", 404);
    if (row.maker !== id)
      fail("not-owner", "Only the pitch's owner can change its scene.", 403);
    // a place from before 3.0 keeps its lobby's own scene (PUT pitch/<code>/place)
    if (!Number.isSafeInteger(row.made))
      fail("not-made", "This pitch's scene is its lobby's.", 409);
    if (fadedAt(row, now(), limits.fadeMs) !== null)
      fail("faded", "This pitch has faded.", 409);
    let kept = row;
    if (row.scene !== msg.scene) {
      const at = now();
      const done = await store.edit(
        `pitch#${code}`,
        "place",
        { set: { scene: msg.scene, changed: at } },
        { equals: { maker: id }, missing: ["faded"] },
      );
      if (!done) fail("faded", "This pitch has faded.", 409);
      kept = { ...done.old, scene: msg.scene, changed: at };
      await indexed(code, kept, await tagOfPitch(code, kept));
    }
    return json(200, {
      pitch: pitchAnswer(code, kept, {
        mine: true,
        now: now(),
        fadeMs: limits.fadeMs,
        tag: await tagOfPitch(code, kept),
      }),
    });
  }

  // GET account/pitches: the pitches the account made, plays on and follows, at most
  // pitchesMax, the most recent game first (a pitch with none by its making), the made
  // ones marked. A Quick Pitch and a code from before 3.0 with no record are left out,
  // and so is a pitch played or followed that has faded; the account's own faded
  // pitches stay, to open again (the 3.0 polish).
  async function myPitches(req) {
    const { id } = await kit.signedIn(req);
    const rows = await store.query(`acct#${id}`);
    const codes = new Map(); // code -> { made, played, followed }
    const mark = (prefix, what) => {
      for (const r of rows)
        if (r.sk.startsWith(prefix)) {
          const code = r.sk.slice(prefix.length);
          const c = codes.get(code) ?? {
            made: false,
            played: false,
            followed: false,
          };
          c[what] = true;
          codes.set(code, c);
        }
    };
    mark("made#", "made");
    mark("played#", "played");
    mark("watch#", "followed");
    // followed by a tap: a watch playing there added before 3.0's polish is not one
    for (const r of rows)
      if (r.sk.startsWith("watch#") && r.auto === true) {
        const c = codes.get(r.sk.slice("watch#".length));
        if (c) c.followed = false;
      }
    for (const [code, c] of codes)
      if (!c.made && !c.played && !c.followed) codes.delete(code);
    const t = now();
    const found = [];
    const list = [...codes.entries()];
    for (let i = 0; i < list.length; i += 25) {
      const part = await Promise.all(
        list.slice(i, i + 25).map(async ([code, c]) => {
          const row = await store.get(`pitch#${code}`, "place");
          if (!isRecord(row) || isQuick(row)) return null;
          const mine = row.maker === id;
          // the account's own pitch stays when it fades, to open again; one it played
          // or followed leaves
          if (!mine && fadedAt(row, t, limits.fadeMs) !== null) return null;
          const me = c.played
            ? await store.get(`pitch#${code}`, `player#${id}`)
            : null;
          return {
            ...pitchAnswer(code, row, {
              mine,
              now: t,
              fadeMs: limits.fadeMs,
              tag: await tagOfPitch(code, row),
            }),
            played: c.played,
            followed: c.followed,
            // the account's own games there (its profile's "Pitches you play on most")
            plays: me?.games ?? 0,
            // when it will fade (epoch ms), null once it has
            fadesAt: fadesAt(row, t, limits.fadeMs),
          };
        }),
      );
      for (const p of part) if (p) found.push(p);
    }
    found.sort(
      (a, b) =>
        (b.last ?? b.made ?? 0) - (a.last ?? a.made ?? 0) ||
        (a.code < b.code ? -1 : 1),
    );
    return json(200, { pitches: found.slice(0, limits.pitchesMax) });
  }

  // The names (typed, else tags) of the pitches an account plays on most (its games there, then its last
  // game), for its player card (accounts.mjs cardToken; API.md "The card token"): at
  // most limits.cardPitches, only Open and Open, nearby pitches, never a Quick Pitch,
  // one with no record or one that has faded. An Invite only pitch is a private group's,
  // and its name does not travel on a card (Jamie's coordinator, 2026-12-10).
  async function playedMost(id) {
    const rows = (await store.query(`acct#${id}`))
      .filter((r) => r.sk.startsWith("played#"))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .slice(0, limits.playedRead);
    const t = now();
    const found = [];
    for (let i = 0; i < rows.length; i += 25) {
      const part = await Promise.all(
        rows.slice(i, i + 25).map(async (r) => {
          const code = r.sk.slice("played#".length);
          const row = await store.get(`pitch#${code}`, "place");
          if (!isRecord(row) || isQuick(row)) return null;
          if (fadedAt(row, t, limits.fadeMs) !== null) return null;
          const mode = modeOf(row);
          if (mode !== "open" && mode !== "nearby") return null;
          const me = await store.get(`pitch#${code}`, `player#${id}`);
          // its typed name, else its tag (a pitch with neither yet is left off)
          const name =
            shownPitchName(row.name) ?? (await tagOfPitch(code, row));
          if (!name) return null;
          return { name, games: me?.games ?? 0, last: me?.last ?? 0 };
        }),
      );
      for (const p of part) if (p) found.push(p);
    }
    found.sort((a, b) => b.games - a.games || b.last - a.last);
    const names = [];
    for (const p of found) {
      if (names.length >= limits.cardPitches) break;
      if (!names.includes(p.name)) names.push(p.name);
    }
    return names;
  }

  // ---------- near me ----------

  async function near(req) {
    await kit.within("near-net", kit.netKey(req), limits.nearPerNetworkHour);
    const q = req.query;
    let point = null;
    if (q.has("lat") || q.has("lon")) {
      // the device's location, to 0.01 degree as a pitch's point is; not kept
      point = pointOf(q.get("lat") ?? "", q.get("lon") ?? "");
      if (!point)
        fail("bad-place", "Give `lat` and `lon`, or sign in with a city.");
    } else {
      let acct = null;
      try {
        ({ acct } = await kit.signedIn(req));
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      }
      const city = acct?.card?.city;
      if (!city)
        fail("bad-place", "Give `lat` and `lon`, or sign in with a city.");
      point = [city.lat, city.lon];
    }
    const found = [];
    for (const area of areasAround(point[0], point[1]))
      for (const row of await store.query(`near#${area}`))
        found.push({
          code: row.sk.slice("pitch#".length),
          area,
          km: km(point, row.point),
        });
    found.sort((a, b) => a.km - b.km || (a.code < b.code ? -1 : 1));
    const out = [];
    for (const f of found) {
      if (out.length >= limits.nearMax) break;
      const row = await store.get(`pitch#${f.code}`, "place");
      // a row on the map whose place is gone, unlisted or moved to another area (two
      // changes at once can leave one behind) is not listed
      if (!row?.listed || !isRecord(row) || row.area !== f.area) continue;
      // a pitch that has faded leaves every list (Throwing Wood 3.0)
      if (fadedAt(row, now(), limits.fadeMs) !== null) continue;
      out.push({
        code: f.code,
        name: shownPitchName(row.name),
        tag: typeof row.tag === "string" ? row.tag : null,
        scene: row.scene,
        // whole kilometres, at least 1: a point is kept to about 1 km
        km: Math.max(1, Math.round(f.km)),
        regulars: row.regulars ?? 0,
        games: row.games ?? 0,
        last: row.last ?? null,
      });
    }
    return json(200, { pitches: out });
  }

  // ---------- the list of pitches (API.md "The list of pitches") ----------

  // The index partition, read at most once every listLimits.indexMs in this function's
  // instance: a pitch made a moment ago may take that long to show to others.
  let indexKept = null;
  async function indexRows() {
    const t = now();
    if (indexKept && t < indexKept.until) return indexKept.rows;
    const rows = await store.query("list#open");
    indexKept = { rows, until: t + listLimits.indexMs };
    return rows;
  }

  async function listPitches(req) {
    await kit.within("list-net", kit.netKey(req), listLimits.perNetworkHour);
    const q = req.query;
    const filter = q.get("filter") || "all";
    if (!FILTERS.includes(filter))
      fail("bad-filter", `\`filter\` is one of ${FILTERS.join(", ")}.`);
    const level = q.get("level") || "club";
    if (!LEVEL_IDS.includes(level))
      fail("bad-level", "`level` is beginner, club or pro.");
    const text = q.get("q") ?? "";
    if (text.length > listLimits.qMax)
      fail("bad-query", `\`q\` is at most ${listLimits.qMax} characters.`);
    const fold = foldName(text.trim());
    const scene = q.get("scene") || null;
    if (scene !== null && !/^[a-z0-9-]{1,24}$/.test(scene))
      fail("bad-scene", "That is not a scene.");
    const offset = offsetOf(q.get("cursor"));
    // a session makes it personal; none (or one that has ended) is a guest
    let viewer = null;
    try {
      viewer = await kit.signedIn(req);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
    if (SIGNED_FILTERS.includes(filter) && !viewer)
      fail("signed-out", "Sign in first.", 401);
    // near: where the viewer is, as GET pitches/near takes it
    let near = null;
    if (filter === "near") {
      let point = null;
      if (q.has("lat") || q.has("lon"))
        point = pointOf(q.get("lat") ?? "", q.get("lon") ?? "");
      else if (viewer?.acct?.card?.city)
        point = [viewer.acct.card.city.lat, viewer.acct.card.city.lon];
      if (!point)
        fail("bad-place", "Give `lat` and `lon`, or sign in with a city.");
      near = new Map();
      for (const area of areasAround(point[0], point[1]))
        for (const r of await store.query(`near#${area}`))
          near.set(r.sk.slice("pitch#".length), km(point, r.point));
    }
    const t = now();
    const [index, liveMap, own] = await Promise.all([
      indexRows(),
      live(),
      viewer ? store.query(`acct#${viewer.id}`) : [],
    ]);
    const rows = new Map(); // code -> row
    const base = (code, r, tag) => ({
      code,
      tag: tag ?? null,
      name: r.name ?? null,
      scene: r.scene ?? null,
      mode: r.mode,
      house: false,
      level: null,
      pin: r.pin === true,
      quick: false,
      games: r.games ?? 0,
      last: r.last ?? null,
      made: r.made ?? null,
      faded: false,
      fadesAt: fadesAt(r, t, limits.fadeMs),
      mine: false,
      followed: false,
      played: false,
    });
    for (const r of index) {
      const code = r.sk.slice("pitch#".length);
      if (fadedAt(r, t, limits.fadeMs) !== null) continue;
      rows.set(code, base(code, r, r.tag));
    }
    // the viewer's own: made, followed by a tap, played (newest first, at most ownRead),
    // Invite only among them
    const marks = new Map(); // code -> { mine, followed, played, at }
    for (const r of own) {
      const m = /^(made|watch|played)#(.+)$/.exec(r.sk);
      if (!m || (m[1] === "watch" && r.auto === true)) continue;
      const c = marks.get(m[2]) ?? {
        mine: false,
        followed: false,
        played: false,
        at: 0,
      };
      c[{ made: "mine", watch: "followed", played: "played" }[m[1]]] = true;
      c.at = Math.max(c.at, r.at ?? 0);
      marks.set(m[2], c);
    }
    const ownCodes = [...marks.entries()]
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, listLimits.ownRead);
    for (let i = 0; i < ownCodes.length; i += 25)
      await Promise.all(
        ownCodes.slice(i, i + 25).map(async ([code, c]) => {
          if (!rows.has(code)) {
            if (isHouseCode(code)) return;
            const place = await store.get(`pitch#${code}`, "place");
            const mode = modeOf(place);
            if (!isRecord(place) || isQuick(place) || !mode) return;
            if (fadedAt(place, t, limits.fadeMs) !== null) return;
            rows.set(
              code,
              base(
                code,
                {
                  ...place,
                  name: shownPitchName(place.name),
                  mode,
                  pin: typeof place.pinHash === "string",
                },
                await tagOfPitch(code, place),
              ),
            );
          }
          const row = rows.get(code);
          row.mine = c.mine;
          row.followed = c.followed;
          row.played = c.played;
        }),
      );
    // the three houses, one row each: the copy a newcomer should open, everyone on any
    // copy counted
    for (const { level: lv, pitches: copies } of houseList({
      HOUSE_PITCHES: "on",
    })) {
      const byPitch = new Map();
      let players = 0;
      let watchers = 0;
      const accts = [];
      for (const c of copies) {
        const e = liveMap?.get(c);
        if (!e) continue;
        byPitch.set(c, e);
        players += e.players ?? 0;
        watchers += e.watchers ?? 0;
        if (Array.isArray(e.accts)) accts.push(...e.accts);
      }
      const code = houseFor(copies, byPitch);
      const e = byPitch.get(code);
      rows.set(code, {
        ...base(code, { mode: "open" }, null),
        name: RULES.house?.[lv] ?? null,
        scene: e?.scene ?? "day",
        house: true,
        level: lv,
        fadesAt: null,
        live: {
          players,
          watchers,
          seats: e?.seats ?? null,
          free: e?.free ?? null,
          state: e?.state ?? "waiting",
          score: e?.score ?? null,
          accts,
        },
      });
    }
    // who is on each, from the live read (none: 0 on, waiting, seats unknown)
    const friendIds = new Set(
      own.filter((r) => r.sk.startsWith("with#")).map((r) => r.sk.slice(5)),
    );
    const cards = new Map();
    const friendOf = async (id) => {
      if (!cards.has(id))
        cards.set(
          id,
          (async () => ({
            name: (await store.get(`acct#${id}`, "card"))?.name ?? null,
            tag: (await kit.tags.tagFor(playerTarget(id))) ?? null,
          }))(),
        );
      return cards.get(id);
    };
    const all = [];
    for (const row of rows.values()) {
      const e = row.live ?? liveMap?.get(row.code) ?? null;
      delete row.live;
      row.players = e?.players ?? 0;
      row.watchers = e?.watchers ?? 0;
      row.seats = e?.seats ?? null;
      row.free = e?.free ?? null;
      row.state = e?.state === "playing" ? "playing" : "waiting";
      row.score = e?.score ?? null;
      if (!row.house && LEVEL_IDS.includes(e?.level)) row.level = e.level;
      const mates = Array.isArray(e?.accts)
        ? [...new Set(e.accts)].filter(
            (id) => friendIds.has(id) && id !== viewer?.id,
          )
        : [];
      row.friends = await Promise.all(
        mates.slice(0, listLimits.friendsShown).map(friendOf),
      );
      row.open = row.mode === "open" || row.mode === "nearby";
      row.isNew =
        !row.house && row.made !== null && t - row.made < listLimits.newMs;
      if (near) {
        if (row.house || !near.has(row.code)) {
          if (filter === "near") continue;
        } else row.km = Math.max(1, Math.round(near.get(row.code)));
      }
      all.push(row);
    }
    const keep = {
      all: () => true,
      playing: (r) => r.players > 0,
      need: (r) =>
        !r.house &&
        r.open &&
        r.free > 0 &&
        r.players > 0 &&
        r.state === "waiting",
      yours: (r) => r.mine,
      following: (r) => r.followed,
      played: (r) => r.played,
      house: (r) => r.house,
      near: (r) => r.km !== undefined,
      new: (r) => r.isNew,
    }[filter];
    const chosen = all.filter(
      (r) =>
        keep(r) &&
        (scene === null || r.scene === scene) &&
        (!fold || foldName(r.name ?? "").includes(fold)),
    );
    const ranked = rankRows(chosen, { signedIn: Boolean(viewer), level });
    const shown = ({ open, isNew, ...out }) => out;
    const pageRows = ranked.slice(offset, offset + listLimits.page).map(shown);
    let fallback = null;
    if (filter === "need" && ranked.length === 0) {
      const h = all.find((r) => r.house && r.level === level);
      if (h) fallback = shown({ ...h, why: "house" });
    }
    did("pitches-list", { filter, n: pageRows.length });
    return json(200, {
      pitches: pageRows,
      next:
        offset + listLimits.page < ranked.length
          ? cursorOf({ o: offset + listLimits.page })
          : null,
      total: ranked.length,
      fallback,
    });
  }

  // ---------- the watch list ----------

  async function watching(id, { all = false } = {}) {
    const out = [];
    for (const { row: r, place } of await liveWatches(
      store,
      id,
      now(),
      limits.fadeMs,
      { all },
    )) {
      const code = r.sk.slice("watch#".length);
      out.push({
        code,
        name: shownPitchName(place?.name),
        tag: typeof place?.tag === "string" ? place.tag : null,
        scene: place?.scene ?? null,
        at: r.at,
        // added by playing there, not by WATCH
        auto: r.auto === true,
      });
    }
    return out;
  }

  async function listWatch(req) {
    const { id } = await kit.signedIn(req);
    return json(200, { watching: await watching(id) });
  }

  async function watch(req, code) {
    const { id } = await kit.signedIn(req);
    await kit.within("change", kit.hash("acct", id), kit.changesPerHour);
    const got = await store.get(`acct#${id}`, `watch#${code}`);
    // a watch playing there added (`auto`) is not a follow: tapping makes it one
    const had = got?.auto === true ? null : got;
    if (!had) {
      // faded pitches are not counted: they are on no list
      if ((await watching(id)).length >= limits.watchesMax)
        fail(
          "too-many",
          `You can watch ${limits.watchesMax} pitches. Stop watching one first.`,
        );
    }
    const at = had?.at ?? now();
    await store.put({ pk: `acct#${id}`, sk: `watch#${code}`, at });
    await store.del(`acct#${id}`, `unwatched#${code}`);
    if (!(await store.get(`pitch#${code}`, `watcher#${id}`)))
      await store.put({ pk: `pitch#${code}`, sk: `watcher#${id}`, at });
    if (!had) did("watch", { on: true });
    return json(200, { watch: { code, at } });
  }

  async function unwatch(req, code) {
    const { id } = await kit.signedIn(req);
    // stopped: the marker is kept as before the 3.0 polish, when playing there
    // watched a pitch
    await store.put({ pk: `acct#${id}`, sk: `unwatched#${code}`, at: now() });
    await store.del(`acct#${id}`, `watch#${code}`);
    await store.del(`pitch#${code}`, `watcher#${id}`);
    did("watch", { on: false });
    return empty(204);
  }

  // ---------- devices ----------

  const tokenOf = (msg) => {
    const t = typeof msg.token === "string" ? msg.token.toLowerCase() : "";
    if (!TOKEN.test(t)) fail("bad-token", "That is not a device token.");
    return t;
  };

  async function putDevice(req, msg) {
    const { id } = await kit.signedIn(req);
    await kit.within("change", kit.hash("acct", id), kit.changesPerHour);
    const token = tokenOf(msg);
    if (!PLATFORMS.includes(msg.platform))
      fail("bad-platform", "Pushes go to iPhone and iPad.");
    if (msg.sandbox !== undefined && typeof msg.sandbox !== "boolean")
      fail("bad-message", "`sandbox` must be true or false.");
    const th = kit.hash("device", token);
    // one account a device: a token another account had (signed out there, signed in
    // here) is that account's no longer
    const owner = await store.get(`device#${th}`, "acct");
    if (owner && owner.id !== id)
      await store.del(`acct#${owner.id}`, `device#${th}`);
    const devices = (await store.query(`acct#${id}`))
      .filter((r) => r.sk.startsWith("device#") && r.sk !== `device#${th}`)
      .sort((a, b) => a.at - b.at);
    // past the most, the oldest goes
    for (const old of devices.slice(
      0,
      Math.max(0, devices.length - limits.devicesMax + 1),
    )) {
      await store.del(old.pk, old.sk);
      await dropOwner(old.sk.slice("device#".length), id);
    }
    await store.put({
      pk: `acct#${id}`,
      sk: `device#${th}`,
      token,
      platform: msg.platform,
      sandbox: msg.sandbox === true,
      at: now(),
    });
    await store.put({ pk: `device#${th}`, sk: "acct", id });
    return empty(204);
  }

  async function dropOwner(th, id) {
    const owner = await store.get(`device#${th}`, "acct");
    if (owner?.id === id) await store.del(`device#${th}`, "acct");
  }

  async function delDevice(req, msg) {
    const { id } = await kit.signedIn(req);
    const th = kit.hash("device", tokenOf(msg));
    await store.del(`acct#${id}`, `device#${th}`);
    await dropOwner(th, id);
    return empty(204);
  }

  // ---------- download my data, delete the account ----------

  // What export adds about the account: the pitches it made, watches, its devices, the
  // pitches it is a regular on and the accounts it shared games with. Its games log
  // rows come with the account's own rows.
  async function exportOf(id, rows) {
    const made = [];
    const played = [];
    for (const r of rows) {
      if (r.sk.startsWith("made#")) {
        const code = r.sk.slice("made#".length);
        const p = await store.get(`pitch#${code}`, "place");
        if (p?.maker === id)
          made.push(
            pitchAnswer(code, p, {
              mine: true,
              now: now(),
              fadeMs: limits.fadeMs,
              tag: await tagOfPitch(code, p),
            }),
          );
      } else if (r.sk.startsWith("played#")) {
        const code = r.sk.slice("played#".length);
        const p = await store.get(`pitch#${code}`, `player#${id}`);
        if (p) played.push({ code, games: p.games ?? 0, last: p.last ?? null });
      }
    }
    // the accounts it shared games with, by tag (never an id)
    const friends = rows
      .filter((r) => r.sk.startsWith("with#"))
      .map((r) => ({
        tag: r.tag ?? null,
        games: r.games ?? 0,
        last: r.last ?? null,
      }));
    // its games log, each seat by tag, bot level or generated name (never an id)
    const seatOut = (seat) =>
      typeof seat?.acct === "string"
        ? { tag: seat.tag ?? null }
        : LEVEL_IDS.includes(seat?.bot)
          ? { bot: seat.bot }
          : { name: typeof seat?.name === "string" ? seat.name : null };
    const games = rows
      .filter((r) => r.sk.startsWith("log#"))
      .map((r) => ({
        at: r.at ?? null,
        kind: r.kind ?? null,
        pitch: r.pitch ?? null,
        tag: r.gtag ?? null,
        side: r.side ?? null,
        won: typeof r.won === "boolean" ? r.won : null,
        seats: {
          A: (Array.isArray(r.seats?.A) ? r.seats.A : []).map(seatOut),
          B: (Array.isArray(r.seats?.B) ? r.seats.B : []).map(seatOut),
        },
      }));
    return {
      places: made,
      watching: await watching(id, { all: true }),
      with: friends,
      games,
      unwatched: rows
        .filter((r) => r.sk.startsWith("unwatched#"))
        .map((r) => ({ code: r.sk.slice("unwatched#".length), at: r.at })),
      devices: rows
        .filter((r) => r.sk.startsWith("device#"))
        .map((r) => ({
          token: r.token,
          platform: r.platform,
          sandbox: r.sandbox === true,
          at: r.at,
        })),
      regular: played,
    };
  }

  // Before the account's own rows go: every row elsewhere that names it. Its places
  // stay with their names (a pitch's name shows in its lobby) but are taken off the
  // map and have no maker, so the next maker's proof claims them again.
  async function removeAccount(id, rows) {
    for (const r of rows) {
      if (r.sk.startsWith("watch#"))
        await store.del(
          `pitch#${r.sk.slice("watch#".length)}`,
          `watcher#${id}`,
        );
      else if (r.sk.startsWith("device#"))
        await dropOwner(r.sk.slice("device#".length), id);
      else if (r.sk.startsWith("played#")) {
        const code = r.sk.slice("played#".length);
        // only a player the place counted is taken off it, and never below none
        if ((await store.take(`pitch#${code}`, `player#${id}`))?.counted)
          await store.tally(
            `pitch#${code}`,
            "place",
            { add: { regulars: -1 } },
            { ifPresent: true, atLeast: { regulars: 1 } },
          );
      } else if (r.sk.startsWith("made#")) {
        const code = r.sk.slice("made#".length);
        // only its own fields: the place's counts stay as a keep leaves them
        const done = await store.edit(
          `pitch#${code}`,
          "place",
          { set: { listed: false }, unset: ["maker"] },
          { equals: { maker: id } },
        );
        if (done?.old?.area)
          await store.del(`near#${done.old.area}`, `pitch#${code}`);
        // and off the list of pitches (the index row would list it until it faded)
        if (done) await store.del("list#open", `pitch#${code}`);
      }
    }
  }

  // ---------- your games (the 3.0 polish) ----------

  // A claimed seat (accounts.mjs claimRoute, a 200 or 202): the game's row in the
  // account's log and its friends. Its result when the match is verified already, else
  // null until the verify sets it (createWatch verified).
  async function claimed(id, { code, item, side, seat }) {
    if (
      !item ||
      !Number.isSafeInteger(item.made) ||
      !Number.isSafeInteger(item.n)
    )
      return;
    let meta = null;
    try {
      meta = JSON.parse(item.data);
    } catch {}
    const accounts = {
      A: [...(item.accounts?.A ?? [])],
      B: [...(item.accounts?.B ?? [])],
    };
    // the seats claimed before this one (their `claim#` rows; item.accounts names only
    // the accounts that were signed in on the pitch), so each claimant's friends and log
    // include the others
    const claims = `claim#${pad(item.made, 13)}#${pad(item.n, 4)}#`;
    for (const r of await store.query(`pitch#${code}`)) {
      if (!r.sk.startsWith(claims) || typeof r.acct !== "string") continue;
      const s = r.sk.slice(claims.length, claims.length + 1);
      const k = Number(r.sk.slice(claims.length + 1));
      if ((s === "A" || s === "B") && Number.isInteger(k) && k >= 1 && k <= 12)
        if (!accounts[s][k - 1]) accounts[s][k - 1] = r.acct;
    }
    accounts[side][seat - 1] = id;
    const verdict = (it) =>
      it?.checked?.ok === true && it.checked.v === it.v ? winnerOf(it) : null;
    const winner = verdict(item);
    await logGame(store, kit.tags, {
      code,
      at: item.v,
      made: item.made,
      n: item.n,
      seats: seatsOfMatch(meta, accounts),
      gtag: await kit.tags.tagFor(pitchGameTarget(code, item.made, item.n)),
      won: winner ? { A: winner === "A", B: winner === "B" } : {},
      only: [id],
    });
    // the verify may have finished while the rows were written (it skips a row not
    // written yet): read the game again, and give every seat its result if it has one
    if (winner || !pitches?.getGame) return;
    let fresh = null;
    try {
      fresh = await pitches.getGame(code, item.n);
    } catch {}
    const late = verdict(fresh);
    if (!late) return;
    const sk = logKey(item.v, pitchSource(code, item.made, item.n));
    for (const s of ["A", "B"])
      for (const a of accounts[s])
        if (typeof a === "string" && ACCT.test(a))
          await store.edit(
            `acct#${a}`,
            sk,
            { set: { won: s === late } },
            { equals: { kind: "pitch" } },
          );
  }

  // A signed-in match on one device kept (core.mjs game, after badges.deviceGame): its
  // row in the account's log, the Backyard's games. Keyed on the match, so the same
  // match sent again writes the same row.
  async function deviceLogged(acct, mk, level = null) {
    const row = await store.get(`acct#${acct}`, `match#device#${mk}`);
    if (!row || !Number.isSafeInteger(row.at)) return;
    const rec = isObject(row.rec) ? row.rec : {};
    const side = rec.side === "A" || rec.side === "B" ? rec.side : "A";
    const other = side === "A" ? "B" : "A";
    const seats = {
      [side]: [
        { acct, tag: (await kit.tags.tagFor(playerTarget(acct))) ?? null },
      ],
      [other]: [{ bot: LEVEL_IDS.includes(level) ? level : "club" }],
    };
    await store.put({
      pk: `acct#${acct}`,
      sk: logKey(row.at, deviceSource(mk)),
      at: row.at,
      kind: "device",
      gtag: (await kit.tags.tagFor(deviceGameTarget(acct, mk))) ?? null,
      side,
      won: rec.result === "won" ? true : rec.result === "lost" ? false : null,
      seats: { A: seats.A, B: seats.B },
    });
    return true;
  }

  // A seat of a logged game as a page shows it (API.md "Your games"): a player's card
  // name, king and tag; a bot by its level; a guest by its generated name; an account
  // deleted since by the tag it had.
  function seatShower() {
    const cards = new Map();
    return async (seat) => {
      if (typeof seat?.acct === "string") {
        if (!cards.has(seat.acct)) {
          const [mail, card] = await Promise.all([
            store.get(`acct#${seat.acct}`, "email"),
            store.get(`acct#${seat.acct}`, "card"),
          ]);
          cards.set(
            seat.acct,
            mail
              ? {
                  name: card?.name ?? null,
                  king: card?.king ?? null,
                  tag:
                    (await kit.tags.tagFor(playerTarget(seat.acct))) ??
                    seat.tag ??
                    null,
                  bot: null,
                  gone: false,
                }
              : {
                  name: null,
                  king: null,
                  tag: seat.tag ?? null,
                  bot: null,
                  gone: true,
                },
          );
        }
        return cards.get(seat.acct);
      }
      if (LEVEL_IDS.includes(seat?.bot))
        return {
          name: botName(seat.bot),
          king: null,
          tag: null,
          bot: seat.bot,
          gone: false,
        };
      return {
        name: typeof seat?.name === "string" ? seat.name : null,
        king: null,
        tag: null,
        bot: null,
        gone: false,
      };
    };
  }

  // GET account/games: the account's games, newest first, a page at a time.
  async function myGames(req) {
    const { id } = await kit.signedIn(req);
    await kit.within("games", kit.hash("acct", id), limits.gamesPerAccountHour);
    const c = cursorIn(req.query.get("cursor"));
    let before = null;
    if (c !== null) {
      if (typeof c.k !== "string" || !c.k.startsWith("log#"))
        fail("bad-cursor", "That is not a cursor this call gave.");
      before = c.k;
    }
    const rows = await store.page(`acct#${id}`, "log#", {
      before,
      limit: limits.gamesPage + 1,
    });
    const list = rows.slice(0, limits.gamesPage);
    const show = seatShower();
    const places = new Map();
    const t = now();
    const placeOf = async (code) => {
      if (!places.has(code)) {
        const row = await store.get(`pitch#${code}`, "place");
        let pitch = null;
        if (row) {
          const faded =
            fadedAt(row, t, limits.fadeMs) !== null || quickEnded(row, t);
          pitch = {
            tag: (isRecord(row) ? await tagOfPitch(code, row) : null) ?? null,
            name: shownPitchName(row.name),
            scene: row.scene ?? null,
            ...(faded ? {} : { code }),
            faded,
          };
        } else
          pitch = { tag: null, name: null, scene: null, code, faded: false };
        places.set(code, pitch);
      }
      return places.get(code);
    };
    const games = [];
    for (const r of list) {
      const seats = isObject(r.seats) ? r.seats : {};
      const A = Array.isArray(seats.A) ? seats.A : [];
      const B = Array.isArray(seats.B) ? seats.B : [];
      let mine = [];
      let theirs = [];
      if (r.kind === "watched") theirs = [...A, ...B];
      else {
        const own = r.side === "B" ? B : A;
        mine = own.filter((s) => s?.acct !== id);
        theirs = r.side === "B" ? A : B;
      }
      games.push({
        tag: r.gtag ?? null,
        at: r.at,
        kind: r.kind,
        won: typeof r.won === "boolean" ? r.won : null,
        pitch:
          r.kind === "device" || typeof r.pitch !== "string"
            ? null
            : await placeOf(r.pitch),
        with: await Promise.all(mine.map(show)),
        vs: await Promise.all(theirs.map(show)),
        // a watched game's team boundary: the first `split` of `vs` are side A
        ...(r.kind === "watched" ? { split: A.length } : {}),
      });
    }
    return json(200, {
      games,
      next:
        rows.length > limits.gamesPage
          ? cursorOf({ k: list[list.length - 1].sk })
          : null,
    });
  }

  // ---------- lookup by tag (API.md "Tags") ----------

  // GET tag/<TAG>: what a tag names, by kind, to anyone (a tag is safe to show
  // anywhere). Never a pitch's code but an Open one's, to JOIN; never an account's id.
  async function lookup(req, raw) {
    await kit.within("tag-net", kit.netKey(req), limits.tagPerNetworkHour);
    let text = raw;
    try {
      text = decodeURIComponent(raw);
    } catch {}
    const tag = tagOf(text);
    const found = tag ? await kit.tags.resolve(tag) : null;
    let out = null;
    const viewer = found ? await accountOrNull(req) : null;
    if (found?.kind === "player") out = await playerByTag(found, viewer);
    else if (found?.kind === "pitch") out = await pitchByTag(found);
    else if (found?.kind === "game")
      out = found.mk
        ? await deviceGameByTag(found, viewer)
        : await gameByTag(found, viewer);
    did("tag-lookup", { kind: out ? found.kind : "none" });
    if (!out) fail("no-tag", "Nothing has that tag.", 404);
    return json(200, { kind: found.kind, tag, ...out });
  }

  // Games two accounts shared (their `with#` row), or 0.
  async function gamesWith(viewer, acct) {
    if (!viewer || viewer === acct) return 0;
    return (await store.get(`acct#${viewer}`, `with#${acct}`))?.games ?? 0;
  }

  // The Open and Open, nearby pitches an account made or plays on that have not faded,
  // each { tag, name, scene, games (theirs there), made (theirs), code }, their most
  // games first: what its profile lists.
  async function profilePitches(acct, rows) {
    const codes = new Map();
    for (const r of rows) {
      const made = r.sk.startsWith("made#");
      if (!made && !r.sk.startsWith("played#")) continue;
      const code = r.sk.slice(made ? 5 : 7);
      codes.set(code, (codes.get(code) ?? false) || made);
    }
    const t = now();
    const found = [];
    const list = [...codes.entries()].slice(0, limits.playedRead);
    for (let i = 0; i < list.length; i += 25) {
      const part = await Promise.all(
        list.slice(i, i + 25).map(async ([code, made]) => {
          const row = await store.get(`pitch#${code}`, "place");
          if (!isRecord(row) || isQuick(row)) return null;
          if (fadedAt(row, t, limits.fadeMs) !== null) return null;
          const mode = modeOf(row);
          if (mode !== "open" && mode !== "nearby") return null;
          const me = await store.get(`pitch#${code}`, `player#${acct}`);
          return {
            tag: (await tagOfPitch(code, row)) ?? null,
            name: shownPitchName(row.name),
            scene: row.scene ?? null,
            games: me?.games ?? 0,
            made: made && row.maker === acct,
            code,
            last: me?.last ?? 0,
          };
        }),
      );
      for (const p of part) if (p) found.push(p);
    }
    found.sort(
      (a, b) =>
        b.games - a.games || b.last - a.last || (a.code < b.code ? -1 : 1),
    );
    return {
      list: found
        .slice(0, limits.cardPitches)
        .map(({ last: _last, ...p }) => p),
      total: found.length,
    };
  }

  // A player: what the others on a pitch see of their card (its name, avatar, country,
  // the king's adornment and badges), its city when it set one, the Open pitches it
  // plays on, and the games it shared with the viewer. Never its id or address.
  async function playerByTag({ acct, tag }, viewer = null) {
    const rows = await store.query(`acct#${acct}`);
    const row = (sk) => rows.find((r) => r.sk === sk) ?? null;
    const mail = row("email");
    if (!mail) return null;
    const card = row("card");
    const sum = row("badges");
    // when each badge was earned at the level it shows (ms): that level's time, else the
    // latest (an older row keeps milliseconds, a newer level seconds: each is made ms
    // before they are compared)
    const ms = (x) => (x < 1e12 ? x * 1000 : x);
    const earned = {};
    for (const r of rows)
      if (r.sk.startsWith("badge#") && typeof r.id === "string") {
        const at = isObject(r.earned) ? r.earned : {};
        const shown = Array.isArray(sum?.b?.[r.id]) ? sum.b[r.id][1] : null;
        const times = Object.values(at)
          .filter((x) => Number.isFinite(x))
          .map(ms);
        if (typeof shown === "string" && Number.isFinite(at[shown]))
          earned[r.id] = ms(at[shown]);
        else if (times.length) earned[r.id] = Math.max(...times);
      }
    const city = isObject(card?.city) ? card.city : null;
    const { list, total } = await profilePitches(acct, rows);
    const withYou = await gamesWith(viewer, acct);
    return {
      player: {
        tag,
        name: card?.name ?? null,
        king: card?.king ?? null,
        country: card?.country ?? null,
        ...(city?.name
          ? { city: { name: city.name, region: city.region ?? null } }
          : {}),
        ...(sum
          ? { adorn: sum.adornment ?? 0, badges: sum.b ?? {}, earned }
          : {}),
        // the pitches its card names (playedMost: Open ones only, by name)
        pitches: await playedMost(acct),
        // the same pitches whole, for the profile (the 3.0 polish)
        pitchList: list,
        pitchesTotal: total,
        ...(withYou ? { withYou } : {}),
      },
    };
  }

  // A pitch: its card. Its code (for JOIN) only when it is Open (or Open, nearby) and
  // has not faded: an Invite only pitch shows its name and "Invite only" (the code is
  // the invitation). Never its point, its PIN or its owner.
  async function pitchByTag({ code, tag }) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row) || isQuick(row)) return null;
    const {
      code: _code,
      point: _point,
      mine: _mine,
      ...card
    } = pitchAnswer(code, row, { now: now(), fadeMs: limits.fadeMs, tag });
    const join =
      (card.mode === "open" || card.mode === "nearby") && !card.faded;
    return {
      pitch: {
        ...card,
        join,
        ...(join ? { code } : {}),
        players: await regularsOf(code),
      },
    };
  }

  // The pitch a game was played on, as its game shows it: its tag and name when it is
  // a lasting pitch, else null. Never its code.
  async function gamePitch(code) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row) || isQuick(row)) return null;
    return {
      tag: await tagOfPitch(code, row),
      name: shownPitchName(row.name),
    };
  }

  // Each seat of a kept game: its side, its name (a signed-in player's card name, else
  // the snapshot's when the game makes it), its tag (signed-in players only) and
  // whether it is the bot.
  async function seatsOf(item, viewer = null) {
    let teams = null;
    try {
      teams = JSON.parse(JSON.parse(item.data).snap)?.save?.game?.teams ?? null;
    } catch {
      teams = null;
    }
    const out = [];
    for (const side of ["A", "B"]) {
      const players = Array.isArray(teams?.[side]?.players)
        ? teams[side].players
        : [];
      for (let i = 0; i < players.length; i++) {
        const acct = item.accounts?.[side]?.[i] ?? null;
        const bot = item.cpu === side;
        let name = null;
        let tag = null;
        let gone = false;
        let withYou = 0;
        if (typeof acct === "string") {
          const [mail, card] = await Promise.all([
            store.get(`acct#${acct}`, "email"),
            store.get(`acct#${acct}`, "card"),
          ]);
          gone = !mail;
          name = gone ? null : (card?.name ?? null);
          tag = await kit.tags.tagFor(playerTarget(acct));
          withYou = gone ? 0 : await gamesWith(viewer, acct);
        }
        const said = players[i]?.name;
        if (
          !name &&
          !gone &&
          !bot &&
          typeof said === "string" &&
          names.valid("player", said)
        )
          name = said;
        // the bot by its level, "Club Bot" (API.md "Bots are named by level")
        const level = bot
          ? LEVEL_IDS.includes(players[i]?.level)
            ? players[i].level
            : LEVEL_IDS.includes(item.level)
              ? item.level
              : null
          : null;
        if (bot) name = botName(level);
        out.push({
          side,
          name,
          tag,
          bot,
          ...(bot ? { level } : {}),
          ...(gone ? { gone: true } : {}),
          ...(withYou ? { withYou } : {}),
        });
      }
    }
    return out;
  }

  // A game kept on a pitch: its result (as the replay call's, its winner only once
  // verified), its players and, inside the replay window, its replay.
  async function gameByTag({ code, made, n, tag }, viewer = null) {
    if (!pitches?.getGame) return null;
    const item = await pitches.getGame(code, n);
    if (!item || item.made !== made) return null;
    const open = replayOpen(item.v, now());
    return {
      game: {
        tag,
        n,
        at: item.v,
        sealed: item.sealed === true,
        pitch: item.sealed ? null : await gamePitch(code),
        result: resultOfKept(item),
        players: await seatsOf(item, viewer),
        expired: !open,
      },
      replay: open ? JSON.parse(item.data) : null,
    };
  }

  // A signed-in player's match on one device against the bot: who won, from the facts
  // kept with it. It has no replay of its own (sharing it makes one: a sealed pitch's
  // game, with its own tag).
  async function deviceGameByTag({ acct, mk, tag }, viewer = null) {
    const [row, card] = await Promise.all([
      store.get(`acct#${acct}`, `match#device#${mk}`),
      store.get(`acct#${acct}`, "card"),
    ]);
    if (!row) return null;
    // the bot's level, from the game's row in the account's log (a match from before
    // the log has none: "Bot")
    const log = Number.isSafeInteger(row.at)
      ? await store.get(`acct#${acct}`, logKey(row.at, deviceSource(mk)))
      : null;
    const level =
      [...(log?.seats?.A ?? []), ...(log?.seats?.B ?? [])].find((s) =>
        LEVEL_IDS.includes(s?.bot),
      )?.bot ?? null;
    const withYou = await gamesWith(viewer, acct);
    const rec = isObject(row.rec) ? row.rec : {};
    const side = rec.side === "A" || rec.side === "B" ? rec.side : null;
    const other = side === "A" ? "B" : side === "B" ? "A" : null;
    const winner =
      rec.result === "won" ? side : rec.result === "lost" ? other : null;
    return {
      game: {
        tag,
        n: null,
        at: row.at ?? null,
        sealed: false,
        pitch: null,
        result: side
          ? {
              teams: null,
              winner,
              turn: null,
              how: null,
              computer: other ? { side: other, level } : null,
            }
          : null,
        players: [
          {
            side,
            name: card?.name ?? null,
            tag: await kit.tags.tagFor(playerTarget(acct)),
            bot: false,
            ...(withYou ? { withYou } : {}),
          },
          ...(other
            ? [
                {
                  side: other,
                  name: botName(level),
                  tag: null,
                  bot: true,
                  level,
                },
              ]
            : []),
        ],
        expired: true,
      },
      replay: null,
    };
  }

  // ---------- HTTP ----------

  async function handle(req, path, msg) {
    const route = socialRoute(path);
    if (route.name === "pitches/near") return near(req);
    if (route.name === "pitches/list") return listPitches(req);
    if (route.name === "tag") return lookup(req, path.slice("/tag/".length));
    if (route.name === "pitches") {
      if (!isObject(msg)) fail("bad-message", "Send an object.");
      return makePitch(req, msg);
    }
    if (route.name === "account/pitches") return myPitches(req);
    if (route.name === "account/watch") return listWatch(req);
    if (route.name === "account/games") return myGames(req);
    if (route.name === "account/device")
      return req.method === "PUT" ? putDevice(req, msg) : delDevice(req, msg);
    const code = codeIn(path);
    if (route.name === "account/watch/pitch")
      return req.method === "PUT" ? watch(req, code) : unwatch(req, code);
    if (route.name === "pitch")
      return req.method === "GET"
        ? getPitch(req, code)
        : pullUpStakes(req, code);
    if (route.name === "pitch/scene") {
      if (!isObject(msg)) fail("bad-message", "Send an object.");
      return changeScene(req, code, msg);
    }
    if (route.name === "pitch/players") return playersOf(req, code);
    if (route.name === "pitch/open-again") return openAgain(req, code);
    if (req.method === "GET") return getPlace(req, code);
    if (!isObject(msg)) fail("bad-message", "Send an object.");
    return putPlace(req, code, msg);
  }

  return {
    handle,
    exportOf,
    removeAccount,
    seconds,
    // a claimed seat's game in the account's log (accounts.mjs claimRoute)
    claimed,
    // a signed-in match on one device in the account's log (core.mjs game)
    deviceLogged,
    // the pitches a player card names (accounts.mjs cardToken)
    playedMost,
  };
}

// ---------- the push function's part ----------

export function createWatch({
  store,
  pitches = null,
  apns = null, // apnsSender (accounts-services.mjs), or null: no pushes go
  limits = SOCIAL_LIMITS,
  now = Date.now,
  log = () => {},
  did = () => {},
}) {
  const seconds = () => Math.floor(now() / 1000);
  const failed = (where, error) =>
    log({
      event: "error",
      error: where,
      name: error?.name,
      message: error?.message,
    });
  const tags = createTags({ store, now });

  // People came to a pitch's lobby: each watcher not on it, not pushed about this pitch
  // in the last hour, gets one push on each of their devices. A token Apple says is no
  // longer good goes. Answers what it did, for the push log: counts only.
  async function lobby({ pitch, people, accounts = [] }) {
    const rows = await store.query(`pitch#${pitch}`);
    const watchers = rows
      .filter((r) => r.sk.startsWith("watcher#"))
      .sort((a, b) => a.at - b.at)
      .slice(0, limits.watchersPerJoin);
    const out = { watchers: watchers.length, pushed: 0, devices: 0, gone: 0 };
    if (!watchers.length || !apns) return out;
    const on = new Set(accounts);
    const place = rows.find((r) => r.sk === "place") ?? null;
    let level = null;
    try {
      level = (await pitches?.getState(pitch))?.level ?? null;
    } catch (error) {
      failed("watch state", error);
    }
    const text = pushText({
      people,
      name: shownPitchName(place?.name) ?? place?.tag ?? null,
      level,
    });
    const t = seconds();
    for (const w of watchers) {
      const id = w.sk.slice("watcher#".length);
      // never to someone on the pitch: they caused the join, or are in the lobby
      if (on.has(id)) continue;
      // only to a follow by a tap: a watch playing there added before the 3.0 polish
      // (`auto`) is not one (its row may be gone too: the account stopped following)
      const follow = await store.get(`acct#${id}`, `watch#${pitch}`);
      if (!follow || follow.auto === true) continue;
      if (!(await store.claim(w.pk, w.sk, "pushed", t - limits.watchGap, t)))
        continue;
      out.pushed++;
      const devices = (await store.query(`acct#${id}`)).filter((r) =>
        r.sk.startsWith("device#"),
      );
      for (const d of devices) {
        let res;
        try {
          res = await apns.send({
            token: d.token,
            sandbox: d.sandbox === true,
            text,
            pitch,
          });
        } catch (error) {
          failed("apns", error);
          continue;
        }
        if (res.ok) out.devices++;
        else if (res.gone) {
          out.gone++;
          await store.del(d.pk, d.sk);
          const owner = await store.get(d.sk, "acct");
          if (owner?.id === id) await store.del(d.sk, "acct");
        } else
          log({
            event: "error",
            error: "apns",
            status: res.status,
            reason: res.reason,
          });
      }
    }
    did("watch-push", {
      watchers: out.watchers,
      pushed: out.pushed,
      devices: out.devices,
      gone: out.gone,
    });
    return out;
  }

  // A match on the pitch ended (its `keep`, the first time): the place's games and when
  // it was last played, and each signed-in player's games there (a regular). A player
  // is counted among the place's regulars once, in the same write that marks their row
  // `counted`: one who played before the pitch had a place is counted at their first
  // match after it has one. Best effort: what fails is logged, and the keep is taken
  // all the same.
  async function keep({
    pitch,
    at,
    made,
    n,
    accounts = [],
    seats = null,
    watched = [],
  }) {
    // the game's tag (API.md "Tags"): every game kept on a pitch, a Quick Pitch's
    // included. One that fails is logged; the backfill gives it.
    let gtag = null;
    if (Number.isSafeInteger(made) && Number.isSafeInteger(n))
      try {
        gtag = await tags.assign(pitchGameTarget(pitch, made, n));
      } catch (error) {
        failed("game tag", error);
      }
    try {
      // a Quick Pitch counts its games, and nobody's: it is in no one's pitches
      if (isQuick(await store.get(`pitch#${pitch}`, "place"))) accounts = [];
      await store.tally(
        `pitch#${pitch}`,
        "place",
        { add: { games: 1 }, set: { last: at } },
        { ifPresent: true },
      );
      for (const id of accounts) {
        const fresh = await store.put(
          { pk: `pitch#${pitch}`, sk: `player#${id}`, games: 0, first: at },
          { ifAbsent: true },
        );
        await store.tally(`pitch#${pitch}`, `player#${id}`, {
          add: { games: 1 },
          set: { last: at },
        });
        if (fresh)
          await store.put({ pk: `acct#${id}`, sk: `played#${pitch}`, at });
        await store.countOnce(
          { pk: `pitch#${pitch}`, sk: `player#${id}`, flag: "counted" },
          { pk: `pitch#${pitch}`, sk: "place", field: "regulars" },
        );
      }
    } catch (error) {
      failed("place tally", error);
    }
    // its row on the list of pitches, with the game counted
    try {
      const place = await store.get(`pitch#${pitch}`, "place");
      if (listedMode(place)) await syncIndex(store, pitch, place, place.tag);
    } catch (error) {
      failed("list index", error);
    }
    // the game in each player's and watcher's log, and its friends (a Quick Pitch's
    // too: the log is the players', not the pitch's). Its result comes with the verify.
    if (seats && Number.isSafeInteger(made) && Number.isSafeInteger(n))
      try {
        await logGame(store, tags, {
          code: pitch,
          at,
          made,
          n,
          seats,
          gtag,
          watched: watchedOf(watched, limits.watchedMax),
        });
        // the verify may have finished while the rows were written (a last `act` push
        // can verify before the keep is done; it skips rows not written yet, and the
        // keep's own verify then skips a match already checked): read the game again
        // and give the rows its result
        const item = pitches?.getGame ? await pitches.getGame(pitch, n) : null;
        if (
          item?.checked?.ok === true &&
          item.checked.v === item.v &&
          item.made === made
        )
          await verified({ code: pitch, item });
      } catch (error) {
        failed("games log", error);
      }
  }

  // A kept match verified (core.mjs verify): who won, on each seat account's row in
  // its log, the claimed seats' too. A row the keep has not written yet is left alone.
  async function verified({ code, item }) {
    const winner = winnerOf(item);
    if (!winner || !Number.isSafeInteger(item?.made)) return;
    const sk = logKey(item.v, pitchSource(code, item.made, item.n));
    const sides = new Map();
    for (const side of ["A", "B"])
      for (const a of item.accounts?.[side] ?? [])
        if (typeof a === "string" && ACCT.test(a) && !sides.has(a))
          sides.set(a, side);
    const claims = `claim#${pad(item.made, 13)}#${pad(item.n, 4)}#`;
    for (const r of await store.query(`pitch#${code}`))
      if (r.sk.startsWith(claims) && typeof r.acct === "string") {
        const side = r.sk.slice(claims.length, claims.length + 1);
        if ((side === "A" || side === "B") && !sides.has(r.acct))
          sides.set(r.acct, side);
      }
    for (const [id, side] of sides)
      await store.edit(
        `acct#${id}`,
        sk,
        { set: { won: side === winner } },
        { equals: { kind: "pitch" } },
      );
  }

  // The pitch server reads the record when a pitch opens (a signed `record` push):
  // serverRecord, or null for a code with no record.
  async function record({ pitch }) {
    const row = await store.get(`pitch#${pitch}`, "place");
    const tag = isRecord(row) ? await tags.tagFor(pitchTarget(pitch)) : null;
    return serverRecord(row, now(), limits.fadeMs, tag);
  }

  // A pitch was opened (its `open` push): a Quick Pitch remembers its first opening, so
  // the pitch server can tell a Quick Pitch that ended (its room cleared 24 hours after
  // the last person left) from one nobody has opened yet.
  async function opened({ pitch, made }) {
    const row = await store.get(`pitch#${pitch}`, "place");
    if (!isQuick(row) || row.opened) return;
    await store.edit(
      `pitch#${pitch}`,
      "place",
      { set: { opened: made } },
      { equals: { quick: true }, missing: ["opened"] },
    );
  }

  return { lobby, keep, verified, record, opened };
}

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (status, value) => ({
  status,
  headers: { ...HEADERS },
  body: asciiJson(value),
});
const empty = (status) => ({
  status,
  headers: { "cache-control": "no-store" },
  body: "",
});
