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

import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError, PITCH_CODE, asciiJson, isObject } from "./checks.mjs";
import PITCH_NAME_LIST from "../pitch-server/pitch-names.json" with { type: "json" };
import { houseOf } from "../pitch-server/src/house.mjs";

export const SOCIAL_LIMITS = Object.freeze({
  watchesMax: 50, // pitches one account watches
  devicesMax: 10, // push tokens one account keeps (a new one past it replaces the oldest)
  nearMax: 50, // pitches a near-me answer lists
  nearPerNetworkHour: 120, // near-me searches from one network an hour
  watchGap: 3600, // seconds: at most one push a watcher, a pitch, an hour
  watchersPerJoin: 200, // watchers one lobby push reaches, the earliest first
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
  const count = (await store.query(`acct#${id}`)).filter((r) =>
    r.sk.startsWith("watch#"),
  ).length;
  if (count >= limits.watchesMax) return false;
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
    name: row.name,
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
  if (path === "/account/watch")
    return { name: "account/watch", methods: ["GET"] };
  if (path === "/account/device")
    return { name: "account/device", methods: ["PUT", "DELETE"] };
  let m = /^\/account\/watch\/([^/]+)$/.exec(path);
  if (m) return { name: "account/watch/pitch", methods: ["PUT", "DELETE"] };
  m = /^\/pitch\/([^/]+)\/place$/.exec(path);
  if (m) return { name: "pitch/place", methods: ["GET", "PUT"] };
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
  kit, // from accounts.mjs: { signedIn, within, netKey, searched, failed, hash }
  scenes,
  limits = SOCIAL_LIMITS,
  now = Date.now,
  did = () => {},
}) {
  const seconds = () => Math.floor(now() / 1000);

  // ---------- a pitch's place ----------

  async function getPlace(req, code) {
    const row = await store.get(`pitch#${code}`, "place");
    if (!row || !row.name)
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
      if (!row?.listed || !row.name || row.area !== f.area) continue;
      out.push({
        code: f.code,
        name: row.name,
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
    const rows = (await store.query(`acct#${id}`)).filter((r) =>
      r.sk.startsWith("watch#"),
    );
    const out = [];
    for (const r of rows) {
      const code = r.sk.slice("watch#".length);
      const place = await store.get(`pitch#${code}`, "place");
      out.push({
        code,
        name: place?.name ?? null,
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
      const count = (await store.query(`acct#${id}`)).filter((r) =>
        r.sk.startsWith("watch#"),
      ).length;
      if (count >= limits.watchesMax)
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
        if (p?.maker === id) made.push(placeAnswer(code, p, true));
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

  // ---------- HTTP ----------

  async function handle(req, path, msg) {
    const route = socialRoute(path);
    if (route.name === "pitches/near") return near(req);
    if (route.name === "account/watch") return listWatch(req);
    if (route.name === "account/device")
      return req.method === "PUT" ? putDevice(req, msg) : delDevice(req, msg);
    const code = codeIn(path);
    if (route.name === "account/watch/pitch")
      return req.method === "PUT" ? watch(req, code) : unwatch(req, code);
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
    const text = pushText({ people, name: place?.name ?? null, level });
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
  async function keep({ pitch, at, accounts = [] }) {
    try {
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

  return { lobby, keep };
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
