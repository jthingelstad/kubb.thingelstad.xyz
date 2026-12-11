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
import { houseOf } from "../pitch-server/src/house.mjs";
import {
  createTags,
  pitchGameTarget,
  pitchTarget,
  playerTarget,
  tagOf,
} from "./tags.mjs";
import { resultOfKept } from "./kept.mjs";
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
});

// ---------- watching on its own ----------
//
// A signed-in player watches every pitch they play on, without asking (Jamie,
// 2026-12-09: "you should just automatically get a notification when a player joins any
// pitch that you have played on. You could then unwatch a pitch"), but never a house
// pitch (shared and busy) and never one they stopped watching: DELETE
// account/watch/<code> leaves an `unwatched#<code>` row that only PUT takes away. Past
// the account's limit nothing more is added. The pushes keep their own guards: never to
// someone on the pitch, once an hour a pitch at most (createWatch lobby).

// A house pitch's code, any copy, whatever the Worker's switch says now.
export const isHouseCode = (code) =>
  houseOf({ HOUSE_PITCHES: "on" }, code) !== null;

// Watch `code` for account `id` as playing there does; true when a watch was added.
export async function autoWatch(
  store,
  id,
  code,
  { limits = SOCIAL_LIMITS, now = Date.now } = {},
) {
  if (typeof id !== "string" || !PITCH_CODE.test(code ?? "")) return false;
  if (isHouseCode(code)) return false;
  if (await store.get(`acct#${id}`, `unwatched#${code}`)) return false;
  if (await store.get(`acct#${id}`, `watch#${code}`)) return false;
  if (
    (await liveWatches(store, id, now(), limits.fadeMs)).length >=
    limits.watchesMax
  )
    return false;
  const at = now();
  await store.put({ pk: `acct#${id}`, sk: `watch#${code}`, at, auto: true });
  if (!(await store.get(`pitch#${code}`, `watcher#${id}`)))
    await store.put({ pk: `pitch#${code}`, sk: `watcher#${id}`, at });
  // a STOP at the same moment wins: unwatch writes its marker before it deletes the
  // rows, so either its deletes come after these writes, or the marker is here to see
  if (await store.get(`acct#${id}`, `unwatched#${code}`)) {
    await store.del(`acct#${id}`, `watch#${code}`);
    await store.del(`pitch#${code}`, `watcher#${id}`);
    return false;
  }
  return true;
}

// An account's watches whose pitch has not faded, each `{ row, place }`: the list and
// what the cap counts. A faded pitch's `watch#` row stays (history) but is on no list.
async function liveWatches(store, id, at, fadeMs = SOCIAL_LIMITS.fadeMs) {
  const rows = (await store.query(`acct#${id}`)).filter((r) =>
    r.sk.startsWith("watch#"),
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
  const from = row.last ?? row.made ?? row.changed ?? null;
  return Number.isSafeInteger(from) && now >= from + fadeMs
    ? from + fadeMs
    : null;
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
  if (path === "/account/pitches")
    return { name: "account/pitches", methods: ["GET"] };
  if (path === "/account/watch")
    return { name: "account/watch", methods: ["GET"] };
  if (path === "/account/device")
    return { name: "account/device", methods: ["PUT", "DELETE"] };
  let m = /^\/account\/watch\/([^/]+)$/.exec(path);
  if (m) return { name: "account/watch/pitch", methods: ["PUT", "DELETE"] };
  m = /^\/pitch\/([^/]+)\/place$/.exec(path);
  if (m) return { name: "pitch/place", methods: ["GET", "PUT"] };
  m = /^\/pitch\/([^/]+)\/scene$/.exec(path);
  if (m) return { name: "pitch/scene", methods: ["PUT"] };
  m = /^\/pitch\/([^/]+)$/.exec(path);
  if (m) return { name: "pitch", methods: ["GET", "DELETE"] };
  if (/^\/tag\/[^/]+$/.test(path)) return { name: "tag", methods: ["GET"] };
  return null;
}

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
}) {
  const seconds = () => Math.floor(now() / 1000);
  const madeBy = (id) => made(id).catch(() => {});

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

  // GET pitch/<code>: anyone with the code, as anyone with it can open the pitch.
  async function getPitch(req, code) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!isRecord(row)) fail("no-pitch", "This pitch has no record.", 404);
    const id = row.maker ? await accountOrNull(req) : null;
    const pitch = pitchAnswer(code, row, {
      mine: id !== null && id === row.maker,
      now: now(),
      fadeMs: limits.fadeMs,
      tag: await tagOfPitch(code, row),
    });
    pitch.players = isQuick(row) ? [] : await regularsOf(code);
    return json(200, { pitch });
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
  // ones marked. A pitch that has faded, a Quick Pitch and a code from before 3.0 with
  // no record are left out.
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
    const t = now();
    const found = [];
    const list = [...codes.entries()];
    for (let i = 0; i < list.length; i += 25) {
      const part = await Promise.all(
        list.slice(i, i + 25).map(async ([code, c]) => {
          const row = await store.get(`pitch#${code}`, "place");
          if (!isRecord(row) || isQuick(row)) return null;
          if (fadedAt(row, t, limits.fadeMs) !== null) return null;
          const mine = row.maker === id;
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

  // ---------- the watch list ----------

  async function watching(id) {
    const out = [];
    for (const { row: r, place } of await liveWatches(
      store,
      id,
      now(),
      limits.fadeMs,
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
    const had = await store.get(`acct#${id}`, `watch#${code}`);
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
    // watched by hand: playing there may add it again later
    await store.del(`acct#${id}`, `unwatched#${code}`);
    if (!(await store.get(`pitch#${code}`, `watcher#${id}`)))
      await store.put({ pk: `pitch#${code}`, sk: `watcher#${id}`, at });
    if (!had) did("watch", { on: true });
    return json(200, { watch: { code, at } });
  }

  async function unwatch(req, code) {
    const { id } = await kit.signedIn(req);
    // stopped: playing there again does not watch it again. The marker goes first, so
    // a watch autoWatch makes at the same moment is either deleted below or sees it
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

  // What export adds about the account: the pitches it made, watches, its devices and
  // the pitches it is a regular on.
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
    return {
      places: made,
      watching: await watching(id),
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
      }
    }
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
    if (found?.kind === "player") out = await playerByTag(found);
    else if (found?.kind === "pitch") out = await pitchByTag(found);
    else if (found?.kind === "game")
      out = found.mk ? await deviceGameByTag(found) : await gameByTag(found);
    did("tag-lookup", { kind: out ? found.kind : "none" });
    if (!out) fail("no-tag", "Nothing has that tag.", 404);
    return json(200, { kind: found.kind, tag, ...out });
  }

  // A player: what the others on a pitch see of their card (its name, avatar, country,
  // the king's adornment and badges), never their id, address or city.
  async function playerByTag({ acct, tag }) {
    const [mail, card, sum] = await Promise.all([
      store.get(`acct#${acct}`, "email"),
      store.get(`acct#${acct}`, "card"),
      store.get(`acct#${acct}`, "badges"),
    ]);
    if (!mail) return null;
    return {
      player: {
        tag,
        name: card?.name ?? null,
        king: card?.king ?? null,
        country: card?.country ?? null,
        ...(sum ? { adorn: sum.adornment ?? 0, badges: sum.b ?? {} } : {}),
        // the pitches its card names (playedMost: Open ones only, by name)
        pitches: await playedMost(acct),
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
  async function seatsOf(item) {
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
        if (typeof acct === "string") {
          name = (await store.get(`acct#${acct}`, "card"))?.name ?? null;
          tag = await kit.tags.tagFor(playerTarget(acct));
        }
        const said = players[i]?.name;
        if (
          !name &&
          !bot &&
          typeof said === "string" &&
          names.valid("player", said)
        )
          name = said;
        out.push({ side, name, tag, bot });
      }
    }
    return out;
  }

  // A game kept on a pitch: its result (as the replay call's, its winner only once
  // verified), its players and, inside the replay window, its replay.
  async function gameByTag({ code, made, n, tag }) {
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
        players: await seatsOf(item),
        expired: !open,
      },
      replay: open ? JSON.parse(item.data) : null,
    };
  }

  // A signed-in player's match on one device against the bot: who won, from the facts
  // kept with it. It has no replay of its own (sharing it makes one: a sealed pitch's
  // game, with its own tag).
  async function deviceGameByTag({ acct, mk, tag }) {
    const [row, card] = await Promise.all([
      store.get(`acct#${acct}`, `match#device#${mk}`),
      store.get(`acct#${acct}`, "card"),
    ]);
    if (!row) return null;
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
              computer: other ? { side: other, level: null } : null,
            }
          : null,
        players: [
          {
            side,
            name: card?.name ?? null,
            tag: await kit.tags.tagFor(playerTarget(acct)),
            bot: false,
          },
          ...(other ? [{ side: other, name: null, tag: null, bot: true }] : []),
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
    if (route.name === "tag") return lookup(req, path.slice("/tag/".length));
    if (route.name === "pitches") {
      if (!isObject(msg)) fail("bad-message", "Send an object.");
      return makePitch(req, msg);
    }
    if (route.name === "account/pitches") return myPitches(req);
    if (route.name === "account/watch") return listWatch(req);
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
    if (req.method === "GET") return getPlace(req, code);
    if (!isObject(msg)) fail("bad-message", "Send an object.");
    return putPlace(req, code, msg);
  }

  return {
    handle,
    exportOf,
    removeAccount,
    seconds,
    // playing there (a claimed seat, accounts.mjs claimRoute) watches it
    autoWatch: (id, code) => autoWatch(store, id, code, { limits, now }),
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
  async function keep({ pitch, at, made, n, accounts = [] }) {
    // the game's tag (API.md "Tags"): every game kept on a pitch, a Quick Pitch's
    // included. One that fails is logged; the backfill gives it.
    if (Number.isSafeInteger(made) && Number.isSafeInteger(n))
      try {
        await tags.assign(pitchGameTarget(pitch, made, n));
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
        // playing there watches it (autoWatch: never a house pitch or one they stopped)
        await autoWatch(store, id, pitch, { limits, now });
        await store.countOnce(
          { pk: `pitch#${pitch}`, sk: `player#${id}`, flag: "counted" },
          { pk: `pitch#${pitch}`, sk: "place", field: "regulars" },
        );
      }
    } catch (error) {
      failed("place tally", error);
    }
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

  return { lobby, keep, record, opened };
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
