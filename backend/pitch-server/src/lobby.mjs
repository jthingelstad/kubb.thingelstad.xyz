// The open games list, as pure logic over a plain store. `LobbyDO` keeps the entries in
// SQLite and calls these; the node tests call them on a Map.
//
// Each pitch reports its own entry (the core's `listing` effect: an entry, or null to
// take it off) with a revision `[at, seq]` that only goes up for one pitch. A report
// older than the one held is ignored, so reports that arrive out of order cannot list a
// pitch again after a later report took it off: a take-off is kept as a tombstone until
// it expires. An entry the pitch has not said again within `ttlMs` expires (the pitch
// says it every 5 minutes while listed, so a pitch that died quietly drops off).

export const LOBBY = Object.freeze({
  ttlMs: 15 * 60 * 1000, // an entry not reported again in this long is gone
  maxAgeMs: 24 * 3600 * 1000, // nothing made longer ago than this is listed
  listMax: 20, // the newest this many
  seatsMax: 12,
});

const STATES = ["waiting", "playing"];
const LEVELS = ["beginner", "club", "pro"];
const SCORE_MAX = 999;
// the engine's nine scenes (Playing now's pictures, 2.1.2)
const SCENES = [
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "bw",
  "neon",
  "mars",
];
const PITCH = /^[2-9a-hjkmnp-z]{8,24}$/;

const isCount = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

// A listing entry from the core, checked, or null when it is not one. Today's fields,
// and Playing now's (2.1, each optional and only when it says something; the core's
// listingEntry): `listed: false` (not in today's `games`: an open game under way with
// no seat free, or a house pitch nobody made open), `house` (a house pitch's level),
// `level` (the bots' level, or "mixed") and `score` ({ A, B }).
export function cleanEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const { made, players, watchers, seats, state } = entry;
  if (!Number.isFinite(made)) return null;
  if (!isCount(seats, LOBBY.seatsMax) || seats < 1) return null;
  if (!isCount(players, 1000) || !isCount(watchers, 1000)) return null;
  if (!STATES.includes(state)) return null;
  const out = { made, players, watchers, seats, state };
  const { listed, house, level, score, pin, scene } = entry;
  if (listed !== undefined && typeof listed !== "boolean") return null;
  if (listed === false) out.listed = false;
  if (pin !== undefined && typeof pin !== "boolean") return null;
  if (pin === true) out.pin = true;
  if (scene !== undefined && scene !== null) {
    if (!SCENES.includes(scene)) return null;
    out.scene = scene;
  }
  if (house !== undefined && house !== null) {
    if (!LEVELS.includes(house)) return null;
    out.house = house;
  }
  if (level !== undefined && level !== null) {
    if (![...LEVELS, "mixed"].includes(level)) return null;
    out.level = level;
  }
  if (score !== undefined && score !== null) {
    if (
      !score ||
      typeof score !== "object" ||
      !isCount(score.A, SCORE_MAX) ||
      !isCount(score.B, SCORE_MAX)
    )
      return null;
    out.score = { A: score.A, B: score.B };
  }
  // a lasting pitch's (server 33, core.mjs lastingOf): its tag, typed name and whether
  // it is Open, and the accounts playing there now (for GET /live alone)
  const { rec, accts, only } = entry;
  if (only !== undefined && typeof only !== "boolean") return null;
  if (only === true) out.only = true;
  if (rec !== undefined && rec !== null) {
    if (!rec || typeof rec !== "object") return null;
    const tag =
      typeof rec.tag === "string" && TAG.test(rec.tag) ? rec.tag : null;
    const name =
      typeof rec.name === "string" && rec.name.length <= 80 ? rec.name : null;
    out.rec = { tag, name, open: rec.open !== false };
  }
  if (accts !== undefined) {
    if (
      !Array.isArray(accts) ||
      accts.length > LOBBY.seatsMax ||
      !accts.every((a) => typeof a === "string" && ACCT.test(a))
    )
      return null;
    if (accts.length) out.accts = [...accts];
  }
  return out;
}

// A pitch's tag (backend/api/API.md "Tags") and an account id (the card's `acct`)
const TAG = /^#[2-9A-HJKMNP-TV-Z]{8}$/;
const ACCT = /^[A-Za-z0-9_-]{8,64}$/;

// A lasting pitch with nobody's open game on it is reported for GET /live alone
// (`only`), never on GET /open.
const hidden = (e) => e.only === true;

// What GET /open's rows add for a lasting Open pitch (server 33): its typed name and
// tag. A key the 2.0 apps ignore, on that row only.
const named = (e) =>
  e.rec ? { name: e.rec.name ?? null, tag: e.rec.tag ?? null } : {};

const newer = (a, b) => a.at > b.at || (a.at === b.at && a.seq > b.seq);

// Apply one report to `store` (get/set/delete by pitch code). Returns true when it
// changed what is held.
export function report(store, { pitch, entry, at, seq = 0 }, now) {
  if (typeof pitch !== "string" || !PITCH.test(pitch)) return false;
  if (!Number.isFinite(at)) return false;
  const held = store.get(pitch);
  const rev = { at, seq };
  if (held && !newer(rev, held)) return false;
  const e = entry === null ? null : cleanEntry(entry);
  if (entry !== null && !e) return false;
  store.set(pitch, { pitch, at, seq, exp: now + LOBBY.ttlMs, entry: e });
  return true;
}

// Live rows made in the last day, newest first.
const recent = (rows, now) =>
  rows
    .filter(
      (r) => r.entry && r.exp > now && now - r.entry.made <= LOBBY.maxAgeMs,
    )
    .sort(
      (a, b) => b.entry.made - a.entry.made || (a.pitch < b.pitch ? -1 : 1),
    );

// What the page gets (`games`): the newest listMax live entries made in the last day
// that today's rule lists, newest first. Counts, state and age only: never names or
// member ids, and exactly the fields it always had (the 2.0 apps read it).
export function listing(rows, now) {
  return rows
    .filter(
      (r) =>
        r.entry &&
        r.entry.listed !== false &&
        !hidden(r.entry) &&
        r.exp > now &&
        now - r.entry.made <= LOBBY.maxAgeMs,
    )
    .sort((a, b) => b.entry.made - a.entry.made || (a.pitch < b.pitch ? -1 : 1))
    .slice(0, LOBBY.listMax)
    .map(({ pitch, entry: e }) => ({
      pitch,
      made: e.made,
      age: Math.max(0, now - e.made),
      players: e.players,
      watchers: e.watchers,
      seats: e.seats,
      state: e.state,
      // a pitch with a PIN, with a lock (PROTOCOL.md section 4c): a key the 2.0 apps
      // ignore, on that entry only
      ...(e.pin ? { pin: true } : {}),
    }));
}

// The copy of a house a newcomer should open (PROTOCOL.md "Nobody waits"): the first
// whose lobby has people waiting and a seat free, else the first nobody plays on (no
// entry: nobody is on; or a lobby with only watchers), else, every copy busy, the last,
// where a join waits as on any pitch (the last copy sends nobody on: core.mjs houseBusy).
export function houseFor(pitches, byPitch) {
  const waiting = (e) => e.state === "waiting" && e.players < e.seats;
  return (
    pitches.find((p) => {
      const e = byPitch.get(p);
      return e && e.players > 0 && waiting(e);
    }) ??
    pitches.find((p) => {
      const e = byPitch.get(p);
      return !e || (e.players === 0 && waiting(e));
    }) ??
    pitches[pitches.length - 1]
  );
}

// Playing now (2.1; PROTOCOL.md section 5 "open"), the sections GET /open adds beside
// `games` while their switches are on. Counts, state, level and score only: never a
// name, a member id or a place.
//
// - `house`: each house in `houses` ([{ level, pitches }], the levels and each one's
//   copies in their order), as the copy a newcomer should open (houseFor), with how
//   many are on it now (0 when its pitch reports nobody);
// - `join`: open games waiting to start with a seat free (today's rule), newest first;
// - `watch`: open games under way with a player on, newest first, with the score so far.
//
// `country` is the host's, once player cards exist: null until then.
export function playing(rows, now, { houses = null, playingNow = false } = {}) {
  const out = {};
  if (houses) {
    const byPitch = new Map(
      rows
        .filter((r) => r.entry?.house && r.exp > now)
        .map((r) => [r.pitch, r.entry]),
    );
    out.house = houses.map(({ level, pitches }) => {
      const pitch = houseFor(pitches, byPitch);
      const e = byPitch.get(pitch);
      return {
        pitch,
        level,
        name: null,
        players: e?.players ?? 0,
        watchers: e?.watchers ?? 0,
        state: e?.state ?? "waiting",
        scene: e?.scene ?? "day",
      };
    });
  }
  if (playingNow) {
    const live = recent(rows, now).filter(
      (r) => !r.entry.house && !hidden(r.entry),
    );
    const row = ({ pitch, entry: e }) => ({
      pitch,
      made: e.made,
      age: Math.max(0, now - e.made),
      players: e.players,
      watchers: e.watchers,
      seats: e.seats,
      free: Math.max(0, e.seats - e.players),
      level: e.level ?? null,
      scene: e.scene ?? "day",
      country: null,
      ...(e.pin ? { pin: true } : {}),
      ...named(e),
    });
    out.join = live
      .filter((r) => r.entry.listed !== false && r.entry.state === "waiting")
      .slice(0, LOBBY.listMax)
      .map(row);
    out.watch = live
      .filter((r) => r.entry.state === "playing" && r.entry.players > 0)
      .slice(0, LOBBY.listMax)
      .map((r) => ({ ...row(r), score: r.entry.score ?? null }));
  }
  return out;
}

// GET /live (server 33; PROTOCOL.md section 5 "live"): every pitch with someone on it,
// for the api's ranked list, signed for and read by the api alone. House copies, open
// games and lasting pitches, Invite only ones included, each with its counts, seats,
// state, scene, level and PIN, and a lasting pitch's tag, name, whether it is Open and
// the accounts playing there now. Never a member id or a place.
export function live(rows, now) {
  return rows
    .filter(
      (r) => r.entry && r.exp > now && r.entry.players + r.entry.watchers > 0,
    )
    .sort((a, b) => b.entry.made - a.entry.made || (a.pitch < b.pitch ? -1 : 1))
    .map(({ pitch, entry: e }) => ({
      pitch,
      made: e.made,
      players: e.players,
      watchers: e.watchers,
      seats: e.seats,
      free: Math.max(0, e.seats - e.players),
      state: e.state,
      scene: e.scene ?? "day",
      level: e.level ?? null,
      house: e.house ?? null,
      listed: e.listed !== false,
      pin: e.pin === true,
      ...(e.score ? { score: e.score } : {}),
      tag: e.rec?.tag ?? null,
      name: e.rec?.name ?? null,
      open: e.rec ? e.rec.open : null,
      accts: e.accts ?? [],
    }));
}
