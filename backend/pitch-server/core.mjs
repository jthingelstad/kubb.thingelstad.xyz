// The pitch core: everything a live pitch decides, as pure logic. The wire protocol is
// PROTOCOL.md beside this file; the design is docs/PITCH-SERVER.md.
//
// No Cloudflare APIs, no network, no timers, no storage calls. The Durable Object
// (build step 2) owns the sockets, the SQLite storage and the alarm, and drives this:
//
//   let { state, effects } = rebuildPitch({ code, stored, conns, now, options });
//   ({ state, effects } = step(state, { type: "frame", conn, text, now }));
//   ({ state, effects } = step(state, { type: "close", conn, now }));
//   ({ state, effects } = step(state, { type: "tick", now }));        // the alarm fired
//   ({ state, effects } = step(state, { type: "pushed", k, now }));   // AWS took push k
//   ({ state, effects } = step(state, { type: "dropped", k, now }));  // push k given up
//
// and carries out the effects in the order given (PROTOCOL.md "Effects"). `step`
// changes `state` in place and returns it: the state is the core's, opaque to the
// caller. What must be persisted comes out as one `persist` effect per event, so the
// object can sleep and `rebuildPitch` gives back the same pitch from it.
//
// The pitch knows no Kubb. It keeps the members, the host, one lobby document
// (compare-and-set), the match's head (sequence, hash, snapshot) and its action log,
// and relays casts. Clients run the engine and cross-check hashes. The one thing it
// reads is names (PROTOCOL.md "Names"): a member's name that is not a generated name or
// a default is dropped, and a lobby write or start naming one is refused.

import { NAMES, typedOutline } from "./names.mjs";
import PITCH_NAME_LIST from "./pitch-names.json" with { type: "json" };
import { ownsEmote, publicCard, readCard, sha256 } from "./card.mjs";
import EMOTE_CATALOG from "./emotes.json" with { type: "json" };

export const PITCH_CODE = /^[2-9a-hjkmnp-z]{8,24}$/;
export const MEMBER_ID = /^[A-Za-z0-9_-]{8,40}$/;
export const ACT_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const CLIENT_TAG = /^[a-z0-9.-]{1,32}$/;
// A member's key (PROTOCOL.md section 3a): minted here, 32 of A-Z a-z 0-9 _ -, 192 bits.
export const MEMBER_KEY = /^[A-Za-z0-9_-]{32}$/;
// The protocol revision this pitch speaks, and the only one it takes (PROTOCOL.md
// section 3a): every join says `rev: 2` and every member gets a key. A join that says
// nothing, or 1, is an old build's and is refused `update` (revision 1, where a member
// id was its only credential, was removed on 2026-12-01).
export const REVISION = 2;
// The newest revision this pitch speaks (PROTOCOL.md section 3b): a join that says
// `rev: 3` may carry a player card, and its connection is sent the cards of the others.
// A join above 3 is taken as 3; a revision 2 join is answered exactly as before.
export const CARD_REVISION = 3;
export const ROLES = Object.freeze(["player", "observer"]);
export const OPEN_STATES = Object.freeze(["waiting", "playing", "over"]);

export const LIMITS = Object.freeze({
  players: 16, // members who join as players: 12 seats (6 v 6) and 4 more in the lobby
  observers: 20, // members who join as observers (OPTION: the owner's call, 20 or 100)
  messageBytes: 128 * 1024, // one incoming message, UTF-8
  docBytes: 64 * 1024, // the lobby document, as JSON
  metaBytes: 16 * 1024, // a match's opaque start info (`meta`), as JSON
  snapBytes: 64 * 1024, // one snapshot (opaque text)
  actionBytes: 4 * 1024, // one action (`a`), as JSON
  hashChars: 128, // a hash given as text
  // How deep a client's JSON may nest (the lobby document, a start's `meta`, an action,
  // `me`, a cast's `d`). Honest ones are under 12 deep; a document thousands deep fits
  // in 64 KB and overflowed the stack when the pitch wrote a `joined` out again, and the
  // iPhone app reads nothing past 512.
  nestMax: 32,
  meBytes: 512, // a member's own fields, as JSON
  castBytes: 2 * 1024, // a whole `cast` message
  msgRate: 30, // messages a second for one connection ...
  msgBurst: 60, // ... after a burst of this many
  castRate: 16, // casts a second for one connection (aim at up to 15 Hz) ...
  castBurst: 24, // ... after a burst of this many
  // The frames that cost the pitch far more than they cost the sender, each per
  // connection (PROTOCOL.md section 9). Honest clients are far under every one: a client
  // asks for the whole pitch on a gap, a hash that differs or a refusal; sends `me` when
  // its seat, the host or the members change; joins once a socket (twice after
  // `bad-key`); and writes the lobby when a person taps.
  resyncRate: 1, // `state` frames a second (a `state` is up to about 130 KB) ...
  resyncBurst: 3, // ... after a burst of this many; a resync past it waits, never dropped
  meRate: 2, // `member` frames a second from one connection's `me` (each goes to all) ...
  meBurst: 4, // ... after a burst of this many; a `me` past it is kept and told later
  joinRate: 0.1, // joins on one connection a second (a `joined` and a `member` each) ...
  joinBurst: 4, // ... after a burst of this many; refused `rate` past it
  setRate: 4, // lobby writes a second (each relays up to 64 KB to everyone) ...
  setBurst: 12, // ... after a burst of this many; refused `rate` past it
  observerCastMs: 100, // observers: one cast per sender per this, on average ...
  observerCastGapMs: 50, // ... and never two from one sender closer than this
  // The crowd hollers (2.1.2): a revision 3 observer's shout, one in this long a
  // connection, only while the Worker's CROWD_HOLLERS is on (the core's `crowdShout`)
  crowdShoutMs: 2000,
  // Emotes (Throwing Wood 3.0, PROTOCOL.md section 5 "emote"): one in this long a
  // connection, refused `rate` past it ...
  emoteMs: 2000,
  // ... at most this many kept with a match (about 25 KB in its `keep`); past it they
  // are relayed and not kept ...
  emotesKept: 300,
  // ... and those sent while no match runs counted in the pitch's tally, which goes to
  // the api with the next `keep`, or as a `tally` push of its own this long after its
  // first count, or at once when it holds tallyCells (account, emote) counts
  tallyMs: 60_000,
  tallyCells: 256,
  resumeMax: 64, // a resume further behind than this many actions gets the state
  // Actions one match may log: a safety net, far above a real match. The engine's
  // golden corpus has 40 to 62 actions a match (7 to 9 turns), the kept replay fixture
  // 78; the slowest level averages about 25 turns, and even a turn of every action a
  // turn can hold (ten kubbs thrown in, each again, the raises, six batons) is under
  // 40: 3000 is 75 such turns. (It was 10 000, which made a 40 MB kept replay.)
  actsMax: 3_000,
  // The pitch's own budgets, whoever sends (a per-connection rate does not stop one
  // client from pushing a stored action, with its snapshot, to AWS every 33 ms for
  // ever). Honest play is far under both: a throw is about 1 to 4 s of flight and
  // 0.8 s of rest (src/game/pacing.js), so even the computer playing both sides
  // commits under 40 actions a minute, and a reconnect's backlog is one turn's worth.
  actsPerMinute: 120, // stored actions a minute, for the whole pitch ...
  actsBurst: 240, // ... after a burst of this many
  startsPerHour: 30, // matches started an hour (one every two minutes) ...
  startsBurst: 10, // ... after a burst of this many
  // `record` frames (server 32: read the pitch record again, after the owner changed
  // the scene): a read of the api each, for the whole pitch
  recordReadsPerHour: 30, // ... an hour ...
  recordReadsBurst: 5, // ... after a burst of this many
  // What one pitch may have the api record, a day (PROTOCOL.md "Pushes"): its `start`
  // and `act` pushes, by count and by bytes, each a bucket that fills over 24 hours.
  // Past either the push is not made (the action is still played and relayed; only its
  // record is not kept) and the pitch logs `push-capped`. A match's end (the `act` with
  // `over`, and `keep`) is always pushed: there is one a match, and matches have their
  // own budget. A real match is at most a few hundred actions of about 5 to 20 KB; a
  // pitch played all evening is some thousands. Without these a pitch at the action
  // budget had the api keep 172 800 pushes, about 11 GB, a day.
  pushesPerDay: 10_000,
  pushBytesPerDay: 256 * 1024 * 1024,
  // The pushes not yet taken by AWS, held in memory and in the outbox table. Over
  // either, the oldest `act` pushes go first (the kept replay and the state the api
  // folds come from later pushes), then the oldest of any other.
  outboxMax: 500,
  outboxBytes: 8 * 1024 * 1024,
  // The biggest kept replay the receiver keeps (backend/api/checks.mjs replayBytes,
  // measured as it measures it). A longer match's `keep` is not pushed: the receiver
  // would answer it `kept: false`, or refuse it whole.
  keepBytes: 256 * 1024,
  // Revision 2's log (PROTOCOL.md "The log"): the match's start and actions after a
  // full `joined` or `state`, in pages of at most this many bytes of JSON each, so no
  // frame comes near the iPhone's 256 KB (a page holds the start's snapshot, 64 KB, and
  // meta, 16 KB, at most, then actions of 4 KB at most) ...
  logPageBytes: 96 * 1024,
  // ... and at most this many bytes of log a minute for the whole pitch, after a burst
  // of the same (a resync loop cannot make the pitch send megabytes a second). A real
  // match's log is 20 to 60 KB; past the budget `log` is null and the client asks again.
  logBytesPerMinute: 16 * 1024 * 1024, // above the biggest log (3000 actions of 4 KB)
  kickedMax: 64, // members the host has taken off, remembered for the pitch's life
  // The PIN (2.1.2, PROTOCOL.md section 4c): wrong tries one place may make before it
  // waits, how long it waits, and how many places' tries the pitch remembers
  pinTries: 5,
  pinWaitMs: 10 * 60 * 1000,
  pinPlacesMax: 64,
  // Members one place (an address; an IPv6 /64) may have on an OPEN pitch (one its host
  // lists on the open games list), both roles together; past it a new member from there
  // is refused `full`. An invite-only pitch has no such cap: a house on one Wi-Fi, six a
  // side on their own phones, an Apple TV hosting and people watching, is the main way
  // the game is played. Only where the object knows the place (PROTOCOL.md section 3).
  membersPerPlace: 8,
  seatsMax: 12, // the most seats an open game may say it has
  hostGraceMs: 15_000, // how long the host may be away before the host passes on
  listRefreshMs: 5 * 60 * 1000, // an open game's listing is pushed again this often
  // A pitch that lasts (PROTOCOL.md section 4a; the owner, 2026-12-08: "30 days, 1 hour,
  // 10 minutes"): a group's link is played over days and weeks, so a pitch nobody is on
  // is kept 30 days after its last change (it was 48 hours) ...
  idleMs: 30 * 24 * 3600 * 1000,
  // ... a player who joins after no player has been on for an hour finds the lobby as
  // the group comes back to it: last time's people off the teams, the last match's
  // winner card and a pending PLAY AGAIN gone (freshLobby) ...
  freshGapMs: 3600 * 1000,
  // ... and a running match none of whose people has been on for 10 minutes is ended,
  // the pitch back in its lobby, so whoever is on can play (it waited for them before).
  abandonMs: 10 * 60 * 1000,
  // A Quick Pitch (Throwing Wood 3.0: the api's pitch record says `quick`) ends 24 hours
  // after the last person leaves it, not 30 days; its games are kept (the api's).
  quickIdleMs: 24 * 3600 * 1000,
});

// The owner's open calls (docs/PITCH-SERVER.md section 11), each a named option with
// the spec's recommended default where it gives one.
export const OPTIONS = Object.freeze({
  // "relay-first": relay an action (and a lobby write) and then persist it, 25 ms
  // median against 42 to 51 for "write-first" (section 6). Recommended, to confirm.
  commitOrder: "relay-first",
  // "open": joining a code nobody has used opens an empty pitch (today's behaviour).
  // "refuse": such a join is answered `no-pitch` unless it says `create: true`.
  unknownPitch: "open",
  // The key player cards are checked with (PROTOCOL.md section 3b; the Worker's
  // CARD_KEY, the pitches stack's `throwing-wood/card-key`). Null: no card is taken, and
  // a revision 3 join that carries one joins as a guest, told `why: "off"`.
  cardKey: null,
  // null: an ordinary pitch. "beginner", "club" or "pro": one of the three house pitches
  // (PROTOCOL.md "House pitches"; the plan's "House pitches", Jamie, 2026-12-08), at that
  // level: its lobby made by the pitch with the bots at that level, kept for good, and
  // always in the open games list's `house`. The object sets it for the three fixed codes
  // only while the Worker's HOUSE_PITCHES is "on" (src/house.mjs); off, those codes are
  // pitches like any other.
  house: null,
  // On a house pitch, the code of the copy of the same house a newcomer is sent to when
  // this one's match is under way or its lobby is full (PROTOCOL.md "Nobody waits"),
  // a revision 3 player only; null on the last copy and on any other pitch.
  houseNext: null,
  // false: the open games list hears of a pitch only while it is listed, as before.
  // true (the Worker's PLAYING_NOW "on"): an open game under way is reported to it
  // whether or not a seat is free, for Playing now's games to watch.
  playingNow: false,
  // false: a card's city stays with the pitch (as before). true (the Worker's CARD_CITY
  // "on"): a revision 3 member view's `card` carries the card's `city` beside `country`
  // (PROTOCOL.md section 3b; Jamie, 2026-12-09). Revision 2 never sees it.
  cardCity: false,
  // false: an observer never casts (as before). true (the Worker's CROWD_HOLLERS "on"):
  // a revision 3 observer may cast a shout, one in crowdShoutMs, which reaches only
  // revision 3 connections (PROTOCOL.md section 5 "cast"; the plan's "The crowd hollers").
  crowdShout: false,
  // false: a pitch has no PIN (as before). true (the Worker's PITCH_PIN "on"): the host
  // of a revision 3 connection may set a four-digit PIN that every new member's join
  // must carry, a lock and not a way in (PROTOCOL.md section 4c; the plan's "The PIN").
  pin: false,
  // false: nothing is said when people come to the lobby (today's behaviour). true: a
  // player coming to the lobby is a `lobby` effect, which the object sends on to the
  // api for Watch a pitch (PROTOCOL.md "Watch a pitch"). Off until release day.
  watchPush: false,
});

// The house pitches' levels, the engine's seat levels (its lobby.SEAT_LEVELS).
export const HOUSE_LEVELS = Object.freeze(["beginner", "club", "pro"]);

// Watch a pitch: a player back after being away at least this long counts as coming
// to the lobby again; one away for less (a dropped connection) does not.
export const WATCH = Object.freeze({ awayMs: 10 * 60 * 1000 });

export class PitchError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.extra = extra;
  }
}

export function resolveOptions(options = {}) {
  const limits = Object.freeze({ ...LIMITS, ...(options.limits ?? {}) });
  const commitOrder = options.commitOrder ?? OPTIONS.commitOrder;
  const unknownPitch = options.unknownPitch ?? OPTIONS.unknownPitch;
  const cardKey = options.cardKey ?? OPTIONS.cardKey;
  const watchPush = options.watchPush ?? OPTIONS.watchPush;
  if (!["relay-first", "write-first"].includes(commitOrder))
    throw new TypeError(`commitOrder: ${commitOrder}`);
  if (!["open", "refuse"].includes(unknownPitch))
    throw new TypeError(`unknownPitch: ${unknownPitch}`);
  if (cardKey !== null && (typeof cardKey !== "string" || !cardKey))
    throw new TypeError("cardKey must be a key or null");
  const house = options.house ?? OPTIONS.house;
  if (house !== null && !HOUSE_LEVELS.includes(house))
    throw new TypeError(`house: ${house}`);
  const houseNext = house ? (options.houseNext ?? OPTIONS.houseNext) : null;
  if (
    houseNext !== null &&
    (typeof houseNext !== "string" || !PITCH_CODE.test(houseNext))
  )
    throw new TypeError(`houseNext: ${houseNext}`);
  const playingNow = options.playingNow ?? OPTIONS.playingNow;
  if (typeof playingNow !== "boolean")
    throw new TypeError(`playingNow: ${playingNow}`);
  if (typeof watchPush !== "boolean")
    throw new TypeError(`watchPush: ${watchPush}`);
  const cardCity = options.cardCity ?? OPTIONS.cardCity;
  if (typeof cardCity !== "boolean")
    throw new TypeError(`cardCity: ${cardCity}`);
  const crowdShout = options.crowdShout ?? OPTIONS.crowdShout;
  if (typeof crowdShout !== "boolean")
    throw new TypeError(`crowdShout: ${crowdShout}`);
  const pin = options.pin ?? OPTIONS.pin;
  if (typeof pin !== "boolean") throw new TypeError(`pin: ${pin}`);
  return Object.freeze({
    limits,
    commitOrder,
    unknownPitch,
    cardKey,
    house,
    houseNext,
    playingNow,
    watchPush,
    cardCity,
    crowdShout,
    pin,
  });
}

// The size of text as UTF-8, without TextEncoder's copy.
export function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

const jsonBytes = (v) => utf8Length(JSON.stringify(v));
const isObject = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const isHash = (h, limits) =>
  (typeof h === "string" && h.length >= 1 && h.length <= limits.hashChars) ||
  (typeof h === "number" && Number.isFinite(h));
// A JSON value nested deeper than `max` objects and arrays, found without recursion (a
// value too deep to write out again must not be walked by a call per level either).
export function tooDeep(value, max) {
  const stack = [[value, 1]];
  while (stack.length) {
    const [v, d] = stack.pop();
    if (v === null || typeof v !== "object") continue;
    if (d > max) return true;
    for (const x of Object.values(v))
      if (x !== null && typeof x === "object") stack.push([x, d + 1]);
  }
  return false;
}

// Refused before anything measures or keeps it (PROTOCOL.md section 9, "nesting").
function shallow(value, what, limits) {
  if (tooDeep(value, limits.nestMax))
    throw new PitchError(
      "bad-message",
      `${what} nests more than ${limits.nestMax} deep.`,
    );
}

const optId = (id) =>
  id === undefined ||
  id === null ||
  (typeof id === "string" && ACT_ID.test(id)) ||
  Number.isSafeInteger(id);

// ---------- state ----------

// A pitch nobody has joined. `fresh` until its first member: nothing is persisted yet.
export function createPitch({ code, now, options } = {}) {
  if (typeof code !== "string" || !PITCH_CODE.test(code))
    throw new TypeError("not a pitch code");
  return blank(code, now, resolveOptions(options));
}

function blank(code, now, opts) {
  return {
    code,
    opts,
    fresh: true,
    made: null,
    touched: now ?? 0,
    s: 0,
    host: null,
    hostAway: null,
    // the host the host passed from while it was away (never one who left): it hosts
    // again when it is back (PROTOCOL.md section 4), and no host it passed to takes it off
    hostHome: null,
    // when the last player went (no player connected since), for the hour's gap
    // (freshGapMs); null while a player is on, or for a pitch never played
    playerGone: null,
    matchLeft: null,
    members: new Map(), // id -> { joined, since, role, me, conn }
    conns: new Map(), // conn -> { member, msg, cast, msgWarned, castWarned }
    doc: { v: 0, by: null, sid: null, value: null },
    match: null, // { n, meta, h0, at, seq, h, snap, over, acts, ids }
    open: null, // { made, seats, state }
    listing: { entry: null, at: null },
    alarmAt: null,
    thin: new Map(), // sender member -> the time its next cast may reach observers
    outbox: new Map(), // k -> { k, topic, body, bytes }: pushes not yet confirmed delivered
    outboxBytes: 0,
    // the pitch's buckets, persisted: acts, starts, pushes and pushBytes
    budget: { acts: null, starts: null },
    capped: 0, // pushes not made since the pitch woke, for the log (memory only)
    kicked: [], // member ids the host took off: refused for the pitch's life, persisted
    // [id, key] of members with a key who left or gave up their place: their id is
    // still theirs, so a join with it needs that key (persisted, at most kickedMax)
    retired: [],
    // The places (src/pitch-do.mjs names them, PROTOCOL.md section 3) of members the host
    // took off: refused a new member for the pitch's life (persisted, at most kickedMax).
    // Never in a frame, a push or a log line.
    kickedPlaces: [],
    // The PIN (PROTOCOL.md section 4c): { salt, hash } of the four digits, never the
    // digits, or null; and each place's wrong tries, { place, n, until, t } (persisted,
    // at most pinPlacesMax). Never in a frame, a push or a log line.
    pin: null,
    pinTries: [],
    // The pitch's record (Throwing Wood 3.0, PROTOCOL.md "The pitch record"), as the api
    // answered the object's `record` read when the pitch opened: cleanRecord's, or null
    // for a pitch with none (from before 3.0, or never read); and when it was read
    // (persisted with the pitch once it is played)
    record: null,
    recordAt: null,
    logBudget: null, // bytes of log the pitch may still send (memory only, like rates)
    // Emotes sent while no match ran (PROTOCOL.md section 5 "emote"), not yet in a push:
    // { at, last, cells, counts: { <acct>: { <id>: count } } }, `at` when its first count
    // came (null when empty), `last` the time in the last `tally:<time>` key (persisted,
    // the `tally` record). Accounts: only ever in a push, like `accounts`.
    tally: emptyTally(0),
  };
}

const emptyTally = (last) => ({ at: null, last, cells: 0, counts: {} });

const bucket = (burst, now) => ({ tokens: burst, t: now });

function take(b, rate, burst, now) {
  b.tokens = Math.min(burst, b.tokens + (Math.max(0, now - b.t) / 1000) * rate);
  b.t = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

// The pitch's budget `name` ("acts" or "starts"): a bucket of `burst` filled at
// `perSecond`, kept in the pitch record so sleeping and waking does not refill it.
// True, and one taken, when there is one.
function spend(st, name, perSecond, burst, now) {
  const b = st.budget[name] ?? bucket(burst, now);
  const ok = take(b, perSecond, burst, now);
  st.budget[name] = b;
  return ok;
}

function connState(st, conn, now) {
  let c = st.conns.get(conn);
  if (!c) {
    const L = st.opts.limits;
    c = {
      member: null,
      rev: REVISION, // the revision its join spoke (CARD_REVISION: it is sent cards)
      emotes: false, // its revision 3 join said `emotes: 1`: it is sent emote frames
      msg: bucket(L.msgBurst, now),
      cast: bucket(L.castBurst, now),
      resync: bucket(L.resyncBurst, now),
      me: bucket(L.meBurst, now),
      join: bucket(L.joinBurst, now),
      set: bucket(L.setBurst, now),
      msgWarned: false,
      castWarned: false,
      owedState: false, // a resync past resyncRate: its `state` goes when one is due
      owedMe: false, // a `me` past meRate: its `member` frame goes when one is due
    };
    st.conns.set(conn, c);
  }
  return c;
}

// The observer feed's thinning, decided on arrival (no timers, so the object can
// sleep). A cast reaches observers when it arrives at or after its sender's due time;
// each one let through moves the due time on by observerCastMs from the last due time,
// but never to less than observerCastGapMs after now. So a steady stream is thinned to
// 1000 / observerCastMs a second on average (15 Hz in, 10 Hz out), never two closer
// than the gap, and at most T / observerCastMs + 2 in any span T. Dropped, not delayed.
export function thinAllow(thin, sender, now, limits = LIMITS) {
  const due = thin.get(sender) ?? -Infinity;
  if (now < due) return false;
  thin.set(
    sender,
    Math.max(due + limits.observerCastMs, now + limits.observerCastGapMs),
  );
  return true;
}

// ---------- the event loop ----------

function context(st, now) {
  return {
    st,
    now,
    out: [], // send, close, attach: in order
    dirty: {
      pitch: false,
      doc: false,
      members: false,
      match: false,
      head: false,
      tally: false,
    },
    acts: [],
    emotes: [], // emotes kept with the match, to append: { n, i, ...entry }
    clearActs: false,
    pushes: [], // new pushes: persisted to the outbox, then sent
    resend: [], // pending pushes from the outbox, sent again on waking
    unbox: [],
    listing: null,
    lobby: null, // people came to the lobby: { kind: "lobby", people } (watchPush)
    notes: [], // what the object should log: { what, ...fields }
    wipe: false,
    readRecord: false, // a player asked for the record again: { kind: "read-record" }
  };
}

function send(cx, to, frame) {
  const list = Array.isArray(to) ? to : [to];
  if (list.length) cx.out.push({ kind: "send", to: list, frame });
}

function stamp(cx) {
  cx.st.s += 1;
  cx.dirty.pitch = true;
  return { s: cx.st.s, ts: cx.now };
}

// Connections of joined members, in join order: all, or one role, less one.
function joinedConns(st, { role = null, except = null } = {}) {
  const out = [];
  for (const m of st.members.values())
    if (m.conn && m.conn !== except && (!role || m.role === role))
      out.push(m.conn);
  return out;
}

export function step(st, event) {
  const now = event.now;
  if (!Number.isFinite(now)) throw new TypeError("event.now must be a time");
  const cx = context(st, now);
  if (event.type === "frame") {
    if (typeof event.addr === "string" && event.addr)
      connState(st, event.conn, now).addr = event.addr;
    onFrame(cx, event.conn, event.text);
  } else if (event.type === "close") onClose(cx, event.conn);
  else if (event.type === "pushed" || event.type === "dropped")
    onPushed(cx, event.k);
  else if (event.type === "record") onRecord(cx, event.record);
  else if (event.type === "tick") {
    // nothing but what settle does
  } else throw new TypeError(`unknown event ${event.type}`);
  settle(cx);
  return { state: st, effects: finish(cx) };
}

function onFrame(cx, conn, text) {
  const { st, now } = cx;
  const L = st.opts.limits;
  const c = connState(st, conn, now);
  if (!take(c.msg, L.msgRate, L.msgBurst, now)) {
    if (!c.msgWarned) {
      c.msgWarned = true;
      send(cx, conn, err("rate", "Too many messages. Slow down."));
    }
    return;
  }
  c.msgWarned = false;
  let msg = null;
  try {
    if (typeof text !== "string")
      throw new PitchError("bad-message", "Messages are text.");
    const bytes = utf8Length(text);
    if (bytes > L.messageBytes)
      throw new PitchError(
        "too-big",
        `A message is limited to ${L.messageBytes} bytes.`,
      );
    try {
      msg = JSON.parse(text);
    } catch {
      throw new PitchError("bad-message", "Messages are JSON.");
    }
    if (!isObject(msg) || typeof msg.t !== "string")
      throw new PitchError("bad-message", "Messages are { t, ... }.");
    dispatch(cx, conn, c, msg, bytes);
  } catch (error) {
    if (!(error instanceof PitchError)) throw error;
    const extra = { ...error.extra };
    if (msg && typeof msg.t === "string") extra.re = msg.t.slice(0, 20);
    if (msg && optId(msg.id) && msg.id !== undefined) extra.id = msg.id;
    send(cx, conn, err(error.code, error.message, extra));
  }
}

const err = (code, message, extra = {}) => ({
  t: "error",
  code,
  message,
  ...extra,
});

function dispatch(cx, conn, c, msg, bytes) {
  if (msg.t === "ping") return send(cx, conn, { t: "pong", ts: cx.now });
  if (msg.t === "join") return onJoin(cx, conn, c, msg);
  const m = c.member ? cx.st.members.get(c.member) : null;
  if (!m || m.conn !== conn)
    throw new PitchError("not-joined", "Join the pitch first.");
  const who = { id: c.member, m };
  switch (msg.t) {
    case "me":
      return onMe(cx, c, who, msg);
    case "set":
      return onSet(cx, conn, c, who, msg);
    case "start":
      return onStart(cx, conn, who, msg);
    case "act":
      return onAct(cx, conn, who, msg);
    case "cast":
      return onCast(cx, conn, c, who, msg, bytes);
    case "open":
      return onOpen(cx, who, msg);
    case "resync":
      return onResync(cx, conn, c);
    case "kick":
      return onKick(cx, who, msg);
    case "leave":
      return onLeave(cx, conn, c, who);
    case "emote":
      // revision 3's (Throwing Wood 3.0); to a revision 2 connection it is the unknown
      // message it always was
      if (c.rev >= CARD_REVISION) return onEmote(cx, conn, c, who, msg);
      throw new PitchError(
        "bad-message",
        `Unknown message "${msg.t.slice(0, 20)}".`,
      );
    case "record":
      // revision 3's (server 32); to anyone else it is the unknown message it always was
      if (c.rev >= CARD_REVISION) return onRecordAsk(cx, who);
      throw new PitchError(
        "bad-message",
        `Unknown message "${msg.t.slice(0, 20)}".`,
      );
    case "pin":
      // revision 3's, while the switch is on; to anyone else it is the unknown message
      // it always was
      if (cx.st.opts.pin && c.rev >= CARD_REVISION)
        return onPin(cx, c, who, msg);
    // falls through
    default:
      throw new PitchError(
        "bad-message",
        `Unknown message "${msg.t.slice(0, 20)}".`,
      );
  }
}

// ---------- views ----------

// A member as a connection of revision `rev` is shown it. A revision 3 connection also
// sees a member's card (`card`: its public fields, never the account), when it has one;
// a revision 2 connection is shown exactly what it was before cards (PROTOCOL.md 3b).
const memberView = (st, id, m, rev = REVISION) => {
  const v = {
    id,
    role: m.role,
    connected: Boolean(m.conn),
    joined: m.joined,
    since: m.since,
    // a revision 2 connection (2.1 and older, which take generated names alone) never
    // sees a typed name (PROTOCOL.md "Typed names"): the member is "Player n" to it
    me: rev >= CARD_REVISION ? m.me : checkedMe(m.me),
  };
  if (rev >= CARD_REVISION && m.card)
    v.card = publicCard(m.card, { city: st.opts.cardCity });
  return v;
};

const membersView = (st, rev = REVISION) =>
  [...st.members.entries()]
    .map(([id, m]) => memberView(st, id, m, rev))
    .sort((a, b) => a.joined - b.joined);

const connRev = (st, conn) => st.conns.get(conn)?.rev ?? REVISION;

// A frame that shows members (`frameFor(rev)`, built with that revision's views) sent
// to `conns`: one frame to all when nothing in it differs by revision (`carded` false:
// no member it shows has a card), else the revision 2 frame to revision 2 connections
// and the revision 3 frame to the rest, both with the same stamp.
function sendViews(cx, conns, carded, frameFor) {
  if (!carded) return send(cx, conns, frameFor(REVISION));
  const old = conns.filter((c) => connRev(cx.st, c) < CARD_REVISION);
  const neu = conns.filter((c) => connRev(cx.st, c) >= CARD_REVISION);
  send(cx, old, frameFor(REVISION));
  send(cx, neu, frameFor(CARD_REVISION));
}

function publicLimits(L) {
  const keys = [
    "players",
    "observers",
    "messageBytes",
    "docBytes",
    "metaBytes",
    "snapBytes",
    "actionBytes",
    "meBytes",
    "castBytes",
    "msgRate",
    "msgBurst",
    "castRate",
    "castBurst",
    "resyncRate",
    "resyncBurst",
    "meRate",
    "meBurst",
    "observerCastMs",
    "resumeMax",
    "seatsMax",
    "hostGraceMs",
    "actsMax",
    "actsPerMinute",
    "actsBurst",
    "startsPerHour",
    "startsBurst",
  ];
  return Object.fromEntries(keys.map((k) => [k, L[k]]));
}

// An action as it is relayed: never the snapshot.
const relayAct = (n, r) => {
  const f = {
    t: "act",
    m: r.m,
    s: r.s,
    ts: r.ts,
    id: r.id,
    n,
    seq: r.seq,
    a: r.a,
    h: r.h,
  };
  if (r.over) f.over = true;
  return f;
};

// The match as a joining or resuming client needs it. With the client's own `n` and
// `seq`, and that match still in play here, close enough behind: the actions it missed
// (`full: false`). Otherwise the whole state (`full: true`): the start info, the hash
// at the start and the snapshot at the head.
export function matchView(st, n, seq, forceFull = false) {
  const M = st.match;
  if (!M) return null;
  const head = { n: M.n, seq: M.seq, h: M.h, over: M.over };
  if (
    !forceFull &&
    n === M.n &&
    Number.isSafeInteger(seq) &&
    seq >= 0 &&
    seq <= M.seq &&
    M.seq - seq <= st.opts.limits.resumeMax
  )
    return {
      ...head,
      full: false,
      acts: M.acts.slice(seq).map((r) => relayAct(M.n, r)),
    };
  return {
    ...head,
    full: true,
    at: M.at,
    h0: M.h0,
    meta: M.meta,
    snap: M.snap,
  };
}

function stateFrame(st, now, rev = REVISION) {
  const f = {
    t: "state",
    s: st.s,
    ts: now,
    host: st.host,
    members: membersView(st, rev),
    v: st.doc.v,
    by: st.doc.by,
    doc: st.doc.value,
    match: matchView(st, null, null, true),
  };
  if (rev >= CARD_REVISION && hasPin(st)) f.pin = true;
  return f;
}

// ---------- revision 2: the log ----------
//
// A revision 2 client given the whole match (`full: true`) is also given what the
// engine's `rebuild` needs to make it again rather than take the head on trust: the
// match's start (its first snapshot, `h0`, `meta`, and every member who has been host
// during it) and its ordered log, each action with its sender `m`. It comes as `log`
// frames straight after the `joined` or `state`, in pages of at most logPageBytes, and
// the `match` there says how many (`log`), or null when the pitch's log budget is spent
// (ask again with `resync` in a little while).

const logEntry = (r) => {
  const e = { seq: r.seq, id: r.id, m: r.m, a: r.a, h: r.h, ts: r.ts };
  if (r.over) e.over = true;
  return e;
};

// The log as pages of frames, or null when the budget has no room for it now.
function logPages(cx) {
  const { st, now } = cx;
  const M = st.match;
  const L = st.opts.limits;
  const start = {
    snap: M.snap0 ?? null, // null for a match started before revision 2 was deployed
    h0: M.h0,
    meta: M.meta,
    at: M.at,
    hosts: [...M.hosts],
  };
  const pages = [];
  let page = { start, acts: [] };
  let bytes = jsonBytes(start);
  let total = bytes;
  for (const r of M.acts) {
    const e = logEntry(r);
    const b = jsonBytes(e) + 1;
    if (page.acts.length && bytes + b > L.logPageBytes) {
      pages.push(page);
      page = { acts: [] };
      bytes = 0;
    }
    page.acts.push(e);
    bytes += b;
    total += b;
  }
  pages.push(page);
  // the pitch's byte budget, in memory as the rates are
  const rate = L.logBytesPerMinute / 60;
  const burst = L.logBytesPerMinute;
  const b = st.logBudget ?? { tokens: burst, t: now };
  b.tokens = Math.min(burst, b.tokens + (Math.max(0, now - b.t) / 1000) * rate);
  b.t = now;
  st.logBudget = b;
  if (b.tokens < total) return null;
  b.tokens -= total;
  return pages.map((p, i) => ({
    t: "log",
    n: M.n,
    i,
    of: pages.length,
    ...p,
  }));
}

// Send a whole-pitch frame (`joined` or `state`) and, to a connection given the whole
// match, its log after it.
function sendWhole(cx, conn, frame) {
  // a resume (`full: false`) carries every host of the match instead: one may have
  // changed while this client was away, and its `host` frames are not replayed
  if (frame.match?.full === false) frame.match.hosts = [...cx.st.match.hosts];
  const pages = frame.match?.full === true ? logPages(cx) : undefined;
  if (pages !== undefined) frame.match.log = pages ? pages.length : null;
  send(cx, conn, frame);
  for (const p of pages ?? []) send(cx, conn, p);
}

// A resync past the connection's resyncRate is not dropped (every client waits for its
// `state` and takes no stamped frame until it comes) and not answered at once: it is
// owed, and the one `state` goes when the connection's bucket has room (settle, woken by
// the alarm), however many resyncs came meanwhile.
function onResync(cx, conn, c) {
  const L = cx.st.opts.limits;
  if (!take(c.resync, L.resyncRate, L.resyncBurst, cx.now)) {
    c.owedState = true;
    return;
  }
  c.owedState = false;
  sendWhole(cx, conn, stateFrame(cx.st, cx.now, c.rev));
}

// What each connection is owed (a `state`, its member's `member` frame), sent now if its
// bucket has room.
function payOwed(cx) {
  const { st, now } = cx;
  const L = st.opts.limits;
  for (const [conn, c] of st.conns) {
    if (!c.owedState && !c.owedMe) continue;
    const m = c.member ? st.members.get(c.member) : null;
    if (!m || m.conn !== conn) {
      c.owedState = c.owedMe = false;
      continue;
    }
    if (c.owedMe && take(c.me, L.meRate, L.meBurst, now)) {
      c.owedMe = false;
      tellMe(cx, c.member, m);
    }
    if (c.owedState && take(c.resync, L.resyncRate, L.resyncBurst, now)) {
      c.owedState = false;
      sendWhole(cx, conn, stateFrame(st, now, c.rev));
    }
  }
}

// When the first owed frame may go: the earliest a bucket of an owing connection has a
// whole token again. Null when nothing is owed.
function owedAt(st) {
  const L = st.opts.limits;
  const ready = (b, rate) =>
    b.t + Math.ceil((Math.max(0, 1 - b.tokens) / rate) * 1000);
  let at = null;
  for (const c of st.conns.values()) {
    if (c.owedState) {
      const t = ready(c.resync, L.resyncRate);
      if (at === null || t < at) at = t;
    }
    if (c.owedMe) {
      const t = ready(c.me, L.meRate);
      if (at === null || t < at) at = t;
    }
  }
  return at;
}

// ---------- revision 2: member keys ----------

const KEY_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

// A new member key: 32 random bytes as 32 characters, each byte's 6 low bits (256 is a
// multiple of 64, so every character is as likely as the next): 192 bits. The Workers runtime and
// Node both have crypto.getRandomValues.
export function mintKey() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  let out = "";
  for (const b of bytes) out += KEY_ALPHABET[b & 63];
  return out;
}

// The key a join presents against the member's, in time that does not depend on where
// they differ.
function sameKey(given, kept) {
  if (typeof given !== "string" || typeof kept !== "string") return false;
  if (given.length !== kept.length) return false;
  let d = 0;
  for (let i = 0; i < kept.length; i++)
    d |= given.charCodeAt(i) ^ kept.charCodeAt(i);
  return d === 0;
}

// A player is connected: an observer may watch (PROTOCOL.md "Who may watch"), and the
// object does not count a connection as one that may make a pitch.
// A member's key, kept or retired, or null: the object's, to make the `open` push's
// maker commitment (src/push.mjs sealPush). Never in a frame, record or push.
export function memberKey(st, id) {
  return (
    st.members.get(id)?.key ?? st.retired.find(([r]) => r === id)?.[1] ?? null
  );
}

export function playerOn(st) {
  for (const m of st.members.values())
    if (m.conn && m.role === "player") return true;
  return false;
}

// The member ids that play the running match, from the lobby document's match header
// (`doc.match.players`: { A: [{ id, cpu? }], B: [...] }; a computer seat's id has a
// colon, which no member id has). Null when the header names nobody that way (a match
// started by a client that writes no such header): then every player may act, as in
// revision 1.
function matchPlayers(st) {
  const players = st.doc.value?.match?.players;
  if (!isObject(players)) return null;
  const ids = new Set();
  let lists = 0;
  for (const list of Object.values(players)) {
    if (!Array.isArray(list)) continue;
    lists++;
    for (const p of list)
      if (typeof p?.id === "string" && MEMBER_ID.test(p.id)) ids.add(p.id);
  }
  return lists ? ids : null;
}

const running = (st) => Boolean(st.match && !st.match.over);

// ---------- a pitch that lasts (PROTOCOL.md section 4a) ----------

const SEAT_ID = /^cpu:[1-9]\d?$/; // the engine's lobby.isSeat: a computer seat
const SIDES = ["A", "B"];

// The lobby document as a group comes back to it: the engine's own `backToLobby` (no
// winner counted) and `pruneTeams(present)`, and a PLAY AGAIN nobody stayed for is
// dropped. Teams keep the computer seats and the members in `present`; a change of
// team clears a series' games, as the engine does (its length stays); options, team
// names, computers, the access and `n` are kept as they are. Null when nothing changes
// (or there is no document). The pitch's one write of the lobby: it knows these few
// fields of the engine's document, and tests/net/fresh-lobby.test.mjs holds them to
// the engine's reducers.
export function freshLobby(doc, present) {
  if (!isObject(doc)) return null;
  const here = new Set(present);
  const out = { ...doc };
  let changed = false;
  if (out.started) {
    out.started = false;
    out.match = null;
    changed = true;
  }
  if ("again" in out) {
    delete out.again;
    changed = true;
  }
  let reseated = false;
  if (isObject(out.teams)) {
    const teams = { ...out.teams };
    for (const side of SIDES) {
      const list = teams[side];
      if (!Array.isArray(list)) continue;
      const kept = list.filter(
        (x) => typeof x === "string" && (SEAT_ID.test(x) || here.has(x)),
      );
      if (kept.length !== list.length) {
        teams[side] = kept;
        reseated = true;
      }
    }
    if (reseated) out.teams = teams;
  }
  if (
    reseated &&
    isObject(out.series) &&
    Array.isArray(out.series.games) &&
    out.series.games.length
  )
    out.series = { ...out.series, games: [] };
  return changed || reseated ? out : null;
}

// The pitch writes the lobby (freshLobby) as a member's `set` is relayed: a new
// version, by nobody (`by: null`), to everyone on.
function writeFresh(cx, value, except = null) {
  const st = cx.st;
  st.doc = { v: st.doc.v + 1, by: null, sid: null, value };
  cx.dirty.doc = true;
  send(cx, joinedConns(st, { except }), {
    t: "doc",
    v: st.doc.v,
    by: null,
    doc: value,
    ...stamp(cx),
  });
}

// The ids of the members connected now.
const connectedIds = (st) => {
  const out = [];
  for (const [id, m] of st.members) if (m.conn) out.push(id);
  return out;
};

// No player is on any more: remember when, for the hour's gap.
function markGone(cx) {
  const st = cx.st;
  if (st.playerGone !== null || playerOn(st)) return;
  st.playerGone = cx.now;
  cx.dirty.pitch = true;
}

// When the last player went: as kept, or, for a pitch stored before it was kept, the
// latest a player member went away (else the pitch's last change).
function playerGoneAt(st) {
  if (st.playerGone !== null) return st.playerGone;
  let at = null;
  for (const m of st.members.values())
    if (m.role === "player" && !m.conn && (at === null || m.since > at))
      at = m.since;
  return at ?? st.touched;
}

// The people of the running match (its header's members; every player member when
// the header names nobody), and since when none of them has been on: null while one
// is, or when no match runs.
function matchAwaySince(st) {
  if (!running(st)) return null;
  const people =
    matchPlayers(st) ??
    new Set(
      [...st.members].filter(([, m]) => m.role === "player").map(([id]) => id),
    );
  const M = st.match;
  let since = M.at;
  const last = M.acts.at(-1);
  if (last && last.ts > since) since = last.ts;
  // one of them who left, was taken off or gave up their place is no longer a member
  // to read `since` from: the time is kept apart (`dropMember`)
  if (st.matchLeft !== null && st.matchLeft > since) since = st.matchLeft;
  for (const id of people) {
    const m = st.members.get(id);
    if (!m) continue;
    if (m.conn) return null;
    if (m.since > since) since = m.since;
  }
  return since;
}

// A member goes from the pitch (leave, kick, or a full pitch's place given up). While a
// match runs, a person of it going is a departure the 10 minutes count from.
function dropMember(cx, id) {
  const { st } = cx;
  const m = st.members.get(id);
  st.members.delete(id);
  if (!m || !running(st)) return;
  const people = matchPlayers(st);
  if (people ? !people.has(id) : m.role !== "player") return;
  st.matchLeft = cx.now;
  cx.dirty.pitch = true;
}

// A running match nobody of it has been on for abandonMs ends here: it takes no more
// actions (`over`), keeps no replay (it never finished; its actions were recorded as
// they came), and the lobby goes back to its teams of whoever is on.
function abandonIfDue(cx) {
  const { st, now } = cx;
  const since = matchAwaySince(st);
  if (since === null) return;
  if (now - since < st.opts.limits.abandonMs && !houseMatchLeft(st)) return;
  const M = st.match;
  // it keeps no replay: its emotes are counted in the tally
  foldEmotes(cx);
  M.over = true;
  readAfterMatch(cx);
  cx.dirty.head = true;
  cx.notes.push({ what: "abandoned", n: M.n, seq: M.seq });
  const doc = freshLobby(st.doc.value, connectedIds(st));
  if (doc) writeFresh(cx, doc);
}

// ---------- house pitches (PROTOCOL.md "House pitches") ----------

// A house pitch's running match none of whose people is a member any more (each sent
// `leave` or gave up their place; nobody is taken off one): nobody can come back to it as its
// player, so it ends now rather than after abandonMs, and whoever is in the lobby (a
// stranger from the open games list) can play. Only a header that names its people.
function houseMatchLeft(st) {
  if (!st.opts.house || !running(st)) return false;
  const people = matchPlayers(st);
  if (!people || people.size === 0) return false;
  for (const id of people) if (st.members.has(id)) return false;
  return true;
}

// Why a player joining a house pitch would wait there, or null when it would not:
// `playing`, a match runs that is not theirs (the header's people; with a header that
// names none, they are not a member yet), or `full`, a new member finds every player's
// place taken by someone connected. Null on any other pitch, for an observer (watching
// a match under way stays open to anyone), and on the last copy (`houseNext` null),
// where they join and wait as on any pitch.
function houseBusy(st, id, m, role, ownAway = []) {
  if (!st.opts.house || !st.opts.houseNext || role !== "player") return null;
  if (running(st)) {
    const people = matchPlayers(st);
    if (!(people ? people.has(id) : Boolean(m))) return "playing";
  }
  if (m) return null;
  let players = 0;
  let room = false;
  for (const [mid, x] of st.members)
    if (x.role === "player" && !ownAway.includes(mid)) {
      players++;
      if (!x.conn && mid !== st.host && mid !== st.hostHome) room = true;
    }
  return players >= st.opts.limits.players && !room ? "full" : null;
}

// Your other device (PROTOCOL.md section 3b): the away player members of the account on
// `card` (a card that passed, or null), but `id` itself and any seated in a running match.
function ownAwayOf(st, id, role, card) {
  if (role !== "player" || !card?.acct) return [];
  const seated = running(st) ? matchPlayers(st) : new Set();
  if (!seated) return [];
  const out = [];
  for (const [mid, x] of st.members)
    if (
      mid !== id &&
      !x.conn &&
      x.role === "player" &&
      x.card?.acct === card.acct &&
      !seated.has(mid)
    )
      out.push(mid);
  return out;
}

// A house pitch's lobby as the pitch makes it: the engine's lobby document (its
// lobbyOf of nothing) with the bots at the house's level (`settings.computer`: an empty
// side is the computer's, at that level), the throw to go on (the clients' default for
// a new pitch), open (on the open games list), and `house`, which marks it: the level,
// and the name, which comes from the engine's `pitch.houseNames` once the clients carry
// it (null until then). Every engine since 0.17 keeps a top-level key it does not know
// (its lobbyOf), so the 2.0 apps keep `house` through every write.
export function houseDoc(level) {
  return {
    v: 1,
    teams: { A: [], B: [] },
    options: {},
    settings: { computer: level, togo: "on" },
    open: true,
    started: false,
    n: 0,
    match: null,
    house: { level, name: null },
  };
}

// The document `doc` made a house pitch's at `level`, or null when it is one already:
// a pitch with no document gets houseDoc; one with a document (a code played before
// the switch went on) keeps its teams and options and gets the house's level, its
// computer seats at that level, open, and the mark.
export function houseLobby(doc, level) {
  if (!isObject(doc)) return houseDoc(level);
  const out = { ...doc };
  let changed = false;
  if (!isObject(out.house) || out.house.level !== level) {
    out.house = {
      level,
      name: isObject(out.house) ? (out.house.name ?? null) : null,
    };
    changed = true;
  }
  if (!isObject(out.settings) || out.settings.computer !== level) {
    out.settings = {
      ...(isObject(out.settings) ? out.settings : {}),
      computer: level,
    };
    changed = true;
  }
  if (isObject(out.computers)) {
    const cs = {};
    let moved = false;
    for (const [k, r] of Object.entries(out.computers)) {
      if (isObject(r) && r.level !== level) {
        cs[k] = { ...r, level };
        moved = true;
      } else cs[k] = r;
    }
    if (moved) {
      out.computers = cs;
      changed = true;
    }
  }
  if (out.open !== true) {
    out.open = true;
    changed = true;
  }
  return changed ? out : null;
}

// Why a lobby write or a start's document does not keep a house pitch what it is, or
// null when it does: the mark and its level, the bots' level (`settings.computer` and
// every computer seat's), and open. Refused `house` (section 5): every client takes an
// error to a write as a write that did not land.
export function houseProblem(doc, level) {
  if (!isObject(doc)) return "doc";
  if (!isObject(doc.house) || doc.house.level !== level) return "house";
  if (!isObject(doc.settings) || doc.settings.computer !== level)
    return "level";
  if (isObject(doc.computers))
    for (const r of Object.values(doc.computers))
      if (isObject(r) && r.level !== level) return "level";
  if (doc.open !== true) return "open";
  return null;
}

// The level the bots play at on a pitch, from its lobby document, for the open games
// list: a house pitch's level; else the level of its computer seats, and of the
// computer that plays an empty side when one side has people and the other none
// (`settings.computer`, the engine's default "club"); "mixed" when they differ; null
// when no bot plays (people on both sides and no seats) or for Kid, which is no level.
export function docLevel(doc, house = null) {
  if (house) return house;
  if (!isObject(doc)) return null;
  const levels = new Set();
  if (isObject(doc.computers))
    for (const r of Object.values(doc.computers))
      if (isObject(r) && typeof r.level === "string") levels.add(r.level);
  const teams = isObject(doc.teams) ? doc.teams : {};
  const size = (side) => (Array.isArray(teams[side]) ? teams[side].length : 0);
  if ((size("A") === 0) !== (size("B") === 0)) {
    const c = isObject(doc.settings) ? doc.settings.computer : undefined;
    levels.add(typeof c === "string" ? c : "club");
  }
  const known = [...levels].filter((l) => HOUSE_LEVELS.includes(l));
  if (known.length !== levels.size || known.length === 0) return null;
  return known.length === 1 ? known[0] : "mixed";
}

// The member ids the pitch's own records give a place: the lobby document's teams
// (`doc.teams`: { A: [id], B: [id] }) and match header (matchPlayers), every host of
// the current match, and the host the host passed from (`hostHome`). Such an id is never handed to a join that holds no key for it,
// even once the `retired` list (bounded, and filled by anyone who joins and leaves) has
// forgotten its key: that would give the joiner the seat and the actions of its owner.
function placedIds(st) {
  const ids = new Set(matchPlayers(st) ?? []);
  const teams = st.doc.value?.teams;
  if (isObject(teams))
    for (const list of Object.values(teams))
      if (Array.isArray(list))
        for (const x of list)
          if (typeof x === "string" && MEMBER_ID.test(x)) ids.add(x);
  for (const x of st.match?.hosts ?? []) ids.add(x);
  // the host the host passed from while it was away: it hosts again on its return
  if (st.hostHome !== null) ids.add(st.hostHome);
  return ids;
}

// The host may act for a side only while none of that side's own people is connected
// (the engine's docs/SECURITY.md, "Know who is connected": only the server knows). The
// pitch does not look inside an action, so it cannot tell which side one is for; what it
// can tell is whether the host may stand in for anyone at all: some side of the match is
// the computer's (an empty side), holds a computer player (a seat: `cpu: true`, or an id
// with a colon, which no member has), or has none of its people connected. A host who
// plays the match is let through as a player is (its own side's actions are its own).
function standInOpen(st) {
  const players = st.doc.value?.match?.players;
  if (!isObject(players)) return true;
  for (const side of ["A", "B"]) {
    const list = Array.isArray(players[side]) ? players[side] : [];
    let people = 0;
    let on = 0;
    for (const p of list) {
      if (p?.cpu === true || typeof p?.id !== "string" || !MEMBER_ID.test(p.id))
        return true;
      people++;
      if (st.members.get(p.id)?.conn) on++;
    }
    if (people === 0 || on === 0) return true;
  }
  return false;
}

// ---------- members ----------

// `typed`: the member's typed name (typedOf), or null; undefined leaves the name
// unchecked, for a join, which checks it once it has read the card.
function mergeMe(me, fields, L, typed) {
  if (fields === undefined)
    return typed === undefined ? me : checkedMe(me, typed);
  if (!isObject(fields))
    throw new PitchError("bad-message", "`me` must be an object.");
  shallow(fields, "`me`", L);
  const next = { ...me };
  for (const [k, v] of Object.entries(fields)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  if (jsonBytes(next) > L.meBytes)
    throw new PitchError(
      "too-big",
      `A member's fields are limited to ${L.meBytes} bytes.`,
    );
  return typed === undefined ? next : checkedMe(next, typed);
}

// A member's fields with its name checked (PROTOCOL.md "Names", "Typed names"): a `name` that is not a
// generated player name or one of the engine's defaults is dropped, never refused, so
// the member stays and everyone (the member too) shows them as "Player n", the
// engine's name for a player with none. On a 3.0 pitch a member signed in with a typed
// name (`typed`, typedOf) keeps that one name too, and no other typed one.
export function checkedMe(me, typed = null) {
  if (!isObject(me) || !("name" in me) || NAMES.passes("player", me.name))
    return me;
  if (typeof typed === "string" && me.name === typed) return me;
  const out = { ...me };
  delete out.name;
  return out;
}

// A member's typed name (Throwing Wood 3.0, PROTOCOL.md "Typed names"): its signed card's
// name, when that is not a name the game makes but a typed name the api judged; else
// null. The pitch takes a typed name from nowhere else. Any pitch (3.0.x: a Quick Pitch
// and a pitch from before 3.0 too, so a signed-in player is never "Player n" there); a
// document still carries one only on a match whose engine takes it (typedAllowed).
export function typedOf(st, m) {
  const name = m?.card?.name;
  return typeof name === "string" &&
    !NAMES.valid("player", name) &&
    typedOutline(name)
    ? name
    : null;
}

// An engine that takes typed names: 3.0 and later (a start's `meta.engine`, "3.0").
const takesTyped = (engine) =>
  typeof engine === "string" && Number(/^(\d+)\./.exec(engine)?.[1]) >= 3;

// The typed names a lobby write or a start may carry: its members' (typedOf), when the
// match is on an engine that takes them (a start's own `meta.engine`; a `set`, the
// running or last match's, or any while there has been none). Never on a 2.1 or 1.13
// match: their clients name a typed player by the engine's names.fallback.
export function typedAllowed(st, msg) {
  const out = new Set();
  const engine =
    msg?.t === "start" ? msg.meta?.engine : (st.match?.meta?.engine ?? "3.0");
  if (!takesTyped(engine)) return out;
  for (const m of st.members.values()) {
    const t = typedOf(st, m);
    if (t) out.add(t);
  }
  return out;
}

// The names a lobby write or a start carries that do not pass (PROTOCOL.md "Names"):
// the document's team names (`teamNames`, a generated team name each), its computer
// seats' names (`computers[id].name`, engine 0.17: player names), the match header's
// players (`doc.match.players`), and a start's `meta`: its players and its setup's teams
// (a side of one is named after its player). [] when every one passes. A player's name
// in `typed` (typedAllowed) passes too; a team's or a computer seat's never does.
export function badNames(doc, meta = null, typed = new Set()) {
  const bad = [];
  // a bot name ("Club Bot", engine 3.0.3) passes only where the name is a computer's,
  // and in a start only on a 3.0 engine (an older start never carries one)
  const bots = meta === null || engineMajor(meta?.engine) >= 3;
  const isBot = (n) => bots && BOT_NAMES.has(n);
  const person = (n) => NAMES.passes("player", n) || typed.has(n);
  const cpuEntry = (p) =>
    isObject(p) &&
    (p.cpu === true || (typeof p.id === "string" && CPU_SEAT.test(p.id)));
  const player = (p, cpu = cpuEntry(p)) => {
    const n = p?.name;
    if (n !== undefined && !person(n) && !(cpu && isBot(n))) bad.push(n);
  };
  if (isObject(doc?.teamNames))
    for (const v of Object.values(doc.teamNames))
      if (!NAMES.passes("team", v)) bad.push(v);
  const sides = (players) => {
    if (!isObject(players)) return;
    for (const list of Object.values(players))
      if (Array.isArray(list)) for (const p of list) player(p);
  };
  sides(doc?.match?.players);
  // a computer seat's name (engine 0.17, its docs/PITCH.md "Computer seats"): a player
  // name or (3.0.3) a bot name, absent when the seat keeps none
  if (isObject(doc?.computers))
    for (const r of Object.values(doc.computers))
      if (
        isObject(r) &&
        r.name !== undefined &&
        !NAMES.passes("player", r.name) &&
        !isBot(r.name)
      )
        bad.push(r.name);
  sides(meta?.players);
  const teams = meta?.setup?.teams;
  const cpuSides = Array.isArray(meta?.setup?.cpu) ? meta.setup.cpu : [];
  if (isObject(teams))
    for (const [side, t] of Object.entries(teams)) {
      if (!isObject(t)) continue;
      const ps = Array.isArray(t.players) ? t.players : [];
      const allCpu = cpuSides.includes(side);
      // a side of one is named after its player, typed or not; a side the computer
      // plays whole, or a side of one computer player, may carry a bot name
      const botTeam =
        allCpu || (ps.length === 1 && isObject(ps[0]) && ps[0].cpu === true);
      if (
        t.name !== undefined &&
        !NAMES.teamPasses(t.name, ps.length) &&
        !(ps.length === 1 && typed.has(t.name)) &&
        !(botTeam && isBot(t.name))
      )
        bad.push(t.name);
      for (const p of ps) player(p, allCpu || (isObject(p) && p.cpu === true));
    }
  return bad;
}

// Bot names (engine 3.0.3, its core/botnames and names.botRules): "<Level> Bot", the
// second and later of a level on a side numbered up to 6 ("Club Bot 2").
const CPU_SEAT = /^cpu:[0-9]+$/;
const BOT_NAMES = new Set(
  ["Beginner", "Club", "Pro"].flatMap((w) =>
    [1, 2, 3, 4, 5, 6].map((n) => (n === 1 ? `${w} Bot` : `${w} Bot ${n}`)),
  ),
);
const engineMajor = (e) => {
  const m = typeof e === "string" ? /^([0-9]+)\./.exec(e) : null;
  return m ? Number(m[1]) : 0;
};

// The earliest-joined connected player other than the host: who the host passes to.
// Observers never host. While a match runs, only a player of that match (the header's
// people, matchPlayers) may take it: a member who plays no side, a stranger from the open
// games list among them, would otherwise hold the computer's throws, the lobby and the
// kick. With none of them connected the match waits, its host away.
function nextHost(st) {
  const only = running(st) ? matchPlayers(st) : null;
  let best = null;
  for (const [id, m] of st.members)
    if (m.conn && m.role === "player" && id !== st.host)
      if (!only || only.has(id))
        if (!best || m.joined < best[1].joined) best = [id, m];
  return best ? best[0] : null;
}

// The host passes on when it is gone (left: host null) or has been away hostGraceMs,
// and someone may take it; and comes back to the host it passed from (`hostHome`, a
// host that went away without leaving, such as an Apple TV that sleeps) as soon as that
// member is connected again. True when the host changed.
function succeed(cx) {
  const { st, now } = cx;
  if (st.host !== null && !st.members.has(st.host)) {
    st.host = null;
    st.hostAway = null;
    cx.dirty.pitch = true;
  }
  // A house pitch has no host to come back: its members are strangers who come and
  // go, so a host that went away does not take the host (and the bots' throws) back
  // from whoever has it now (PROTOCOL.md "House pitches").
  if (st.opts.house && st.hostHome !== null) {
    st.hostHome = null;
    cx.dirty.pitch = true;
  }
  const home = st.hostHome === null ? null : st.members.get(st.hostHome);
  if (home?.conn && home.role === "player") {
    const back = st.host !== st.hostHome;
    st.host = st.hostHome;
    st.hostHome = null;
    st.hostAway = null;
    cx.dirty.pitch = true;
    if (back) noteHost(cx);
    return back;
  }
  const due =
    st.host === null ||
    (st.hostAway !== null && now - st.hostAway >= st.opts.limits.hostGraceMs);
  if (!due) return false;
  const next = nextHost(st);
  if (!next) return false;
  // passed from a host that is away, not gone: it is the one that hosts again on its
  // return (the first such, through any number of hands)
  if (st.host !== null && st.hostHome === null && !st.opts.house)
    st.hostHome = st.host;
  st.host = next;
  st.hostAway = null;
  cx.dirty.pitch = true;
  noteHost(cx);
  return true;
}

// Every member who has been host during the running match, for the log's start: the
// engine's `rebuild` takes the computer's actions from any of them.
function noteHost(cx) {
  const M = cx.st.match;
  if (!M || M.over || !cx.st.host || M.hosts.includes(cx.st.host)) return;
  M.hosts.push(cx.st.host);
  cx.dirty.match = true;
}

function onJoin(cx, conn, c, msg) {
  const { st, now } = cx;
  const L = st.opts.limits;
  // A join answers `joined` (the whole pitch, as large as a `state`) and tells everyone:
  // a few on one connection, then refused (section 9). Honest clients join once a socket.
  if (!take(c.join, L.joinRate, L.joinBurst, now))
    throw new PitchError("rate", "Too many joins on this connection.");
  // Revision 2 only (PROTOCOL.md section 3a): a join that says nothing, or 1, comes from
  // a build older than member keys and is refused before anything else, with what to do.
  if (
    msg.rev !== undefined &&
    msg.rev !== null &&
    !Number.isSafeInteger(msg.rev)
  )
    throw new PitchError("bad-message", "`rev` must be a revision number.");
  if (!(msg.rev >= REVISION))
    throw new PitchError(
      "update",
      "This version of the game is too old to play online. Update it to play.",
      { rev: REVISION },
    );
  // the revision this connection speaks from here on: 2, or 3 for any above
  const rev = Math.min(msg.rev, CARD_REVISION);
  const role = msg.role ?? "player";
  if (!ROLES.includes(role))
    throw new PitchError("bad-message", "`role` is player or observer.");
  // A pitch that has faded (PROTOCOL.md "The pitch record"): pulled up, 90 days with no
  // game, or a Quick Pitch that ended. Revision 2 cannot say so: no-pitch, as a code
  // nobody has used.
  if (recordFaded(st)) {
    if (rev >= CARD_REVISION)
      throw new PitchError("faded", "This pitch has faded.", {
        pitch: { name: st.record.name, scene: st.record.scene },
      });
    throw new PitchError("no-pitch", "There is no such pitch.");
  }
  const id = msg.member;
  if (typeof id !== "string" || !MEMBER_ID.test(id))
    throw new PitchError("bad-member", "That is not a member id.");
  if (c.member && c.member !== id)
    throw new PitchError(
      "already-joined",
      "This connection is already in the pitch as another member.",
    );
  let m = st.members.get(id);
  // Who may watch: an observer who is not a member yet watches only while a player is
  // connected, and is otherwise answered exactly as at a code nobody has used, so a
  // join cannot tell a pitch that is not being played from one that does not exist.
  if (role === "observer" && !m && (st.fresh || !playerOn(st)))
    throw new PitchError("no-pitch", "Nobody is on this pitch.");
  if (
    st.fresh &&
    st.opts.unknownPitch === "refuse" &&
    msg.create !== true &&
    !st.opts.house &&
    !st.record
  )
    throw new PitchError("no-pitch", "There is no such pitch.");
  // Taken off by the host: refused for the pitch's life. `replaced` is what every
  // client already takes as the end (closed for good, "Open somewhere else"); `why`
  // tells a revision 2 client what happened.
  if (st.kicked.includes(id))
    throw new PitchError(
      "replaced",
      "The host took this member off the pitch.",
      { why: "kicked" },
    );
  // Every member has a key and is joined only with it: the member id is not a
  // credential. So is a member that left or gave up its place (`retired`).
  const kept = m ? m.key : (st.retired.find(([r]) => r === id)?.[1] ?? null);
  if (kept !== null && !sameKey(msg.key, kept))
    throw new PitchError(
      "bad-key",
      "That member is on this pitch with a key, and this is not it.",
    );
  // A key forgotten (its member left long ago) does not free a seat for someone else.
  if (kept === null && placedIds(st).has(id))
    throw new PitchError(
      "bad-key",
      "That member is on this pitch with a key, and this is not it.",
    );
  if (msg.n !== undefined && msg.n !== null && !Number.isSafeInteger(msg.n))
    throw new PitchError("bad-message", "`n` must be a match number.");
  if (
    msg.seq !== undefined &&
    msg.seq !== null &&
    !Number.isSafeInteger(msg.seq)
  )
    throw new PitchError("bad-message", "`seq` must be a sequence.");

  if (m && m.role !== role)
    throw new PitchError(
      "bad-role",
      `This member joined as ${m.role === "player" ? "a player" : "an observer"}. Leave first, or join with another member id.`,
    );
  // The PIN (PROTOCOL.md section 4c): a new member's join carries it; one already on the
  // pitch is never asked again. A revision 2 client cannot ask for one: update.
  if (!m && hasPin(st)) checkPin(cx, conn, c, msg, rev);
  // checked once the card is read (typedOf), below
  const me = mergeMe(m ? m.me : {}, msg.me, L, undefined);

  // Your other device (PROTOCOL.md section 3b): the account's own away members, found
  // before any count, so a full pitch neither refuses the device whose place is here
  // nor gives up someone else's place for it. They go once the join is taken, below.
  const ownAway =
    rev >= CARD_REVISION && msg.card !== undefined && msg.card !== null
      ? ownAwayOf(st, id, role, readCard(msg.card, st.opts.cardKey, now).card)
      : [];
  // Nobody waits on a house pitch (PROTOCOL.md "Nobody waits"): a revision 3 player
  // who would wait here goes to the next copy of the house instead, told where.
  const away =
    rev >= CARD_REVISION ? houseBusy(st, id, m, role, ownAway) : null;
  if (away) {
    send(cx, conn, { t: "house", go: st.opts.houseNext, why: away });
    return;
  }

  // From one place (PROTOCOL.md section 3): a new member from a place a kick bound is
  // refused as the member taken off is, and on an open pitch one place has at most
  // membersPerPlace members. A member already on the pitch comes back from anywhere.
  const place = c.addr ?? null;
  if (!m && place) {
    if (st.kickedPlaces.includes(place))
      throw new PitchError(
        "replaced",
        "The host took this member off the pitch.",
        { why: "kicked" },
      );
    let here = 0;
    for (const [mid, x] of st.members)
      if (x.addr === place && !ownAway.includes(mid)) here++;
    if ((st.open || st.opts.house) && here >= L.membersPerPlace)
      throw new PitchError(
        "full",
        `This pitch has all the members one place can have (${L.membersPerPlace}).`,
      );
  }

  // read before a new member is made: its own `since` is now
  const goneAt = playerGoneAt(st);
  const frames = [];
  const isNew = !m;
  if (!m) {
    const same = [...st.members.entries()].filter(
      ([mid, x]) => x.role === role && !ownAway.includes(mid),
    );
    const cap = role === "player" ? L.players : L.observers;
    if (same.length >= cap) {
      // Full: the member of this role away longest gives up their place, never the host
      // nor the host it passed from (it hosts again when it is back: section 4).
      const away = same
        .filter(([mid, x]) => !x.conn && mid !== st.host && mid !== st.hostHome)
        .sort((a, b) => a[1].since - b[1].since)[0];
      if (!away)
        throw new PitchError(
          "full",
          role === "player"
            ? `This pitch is full (${cap} players).`
            : `This pitch has all the watchers it can take (${cap}).`,
        );
      dropMember(cx, away[0]);
      st.thin.delete(away[0]);
      retire(st, away[0], away[1]);
      frames.push(away[0]);
    }
    const last = Math.max(0, ...[...st.members.values()].map((x) => x.joined));
    m = {
      joined: Math.max(now, last + 1),
      since: now,
      role,
      me: {},
      conn: null,
      // its own key again when it left before, else a new one
      key: kept ?? mintKey(),
    };
    st.members.set(id, m);
    if (kept) st.retired = st.retired.filter(([r]) => r !== id);
  }
  // A pitch that lasts: a stuck match ends first (the alarm may not have come yet), and
  // a player arriving after an hour with no player on finds the lobby fresh, in its
  // `joined`; anyone else on (observers who were members) gets it as a `doc`.
  abandonIfDue(cx);
  if (role === "player" && !playerOn(st)) {
    if (!st.fresh && !running(st) && now - goneAt >= L.freshGapMs) {
      const doc = freshLobby(st.doc.value, [...connectedIds(st), id]);
      if (doc) writeFresh(cx, doc);
    }
    if (st.playerGone !== null) {
      st.playerGone = null;
      cx.dirty.pitch = true;
    }
  }
  // A player card (revision 3, PROTOCOL.md section 3b): checked as a key is, and kept
  // with the member for as long as it stays on this connection. Every join sets it
  // again: a join without one (a revision 2 join, a guest, a card that does not pass)
  // leaves the member with none. A card that does not pass never refuses the join.
  let cardCheck = null;
  if (rev >= CARD_REVISION && msg.card !== undefined && msg.card !== null) {
    const r = readCard(msg.card, st.opts.cardKey, now);
    m.card = r.card
      ? {
          acct: r.card.acct,
          name: r.card.name,
          king: r.card.king,
          country: r.card.country,
          ...(r.card.city ? { city: r.card.city } : {}),
          ...(r.card.adorn !== undefined ? { adorn: r.card.adorn } : {}),
          ...(r.card.b ? { b: r.card.b } : {}),
          // the pitches the player plays on most (3.0; card.mjs `p`)
          ...(r.card.p ? { p: r.card.p } : {}),
          ...(r.card.t ? { t: r.card.t } : {}),
          // the emotes it owns (3.0; card.mjs `e`), read by `emote` and never shown
          ...(r.card.e !== undefined ? { e: r.card.e } : {}),
          // the build it was made for (server 37; card.mjs `ch`), read by badgeFacts
          // for the keep push's `beta` and never shown
          ...(r.card.ch ? { ch: r.card.ch } : {}),
          exp: r.card.exp,
        }
      : null;
    cardCheck = r.card
      ? { taken: true }
      : { taken: false, why: r.why, message: CARD_WHY[r.why] };
  } else m.card = null;
  if (!m.card) delete m.card;
  // The app this member plays from (server 39; PROTOCOL.md section 5 "join", `c`): a
  // client tag as an action's, for the counts the `start` and `keep` pushes carry and
  // nothing else. Every join sets it again; one that is not a tag is dropped, never
  // refused, so a join without one (an app from before) leaves the member with none.
  if (typeof msg.c === "string" && CLIENT_TAG.test(msg.c)) m.c = msg.c;
  else delete m.c;
  // One player, one place (3.0; PROTOCOL.md section 3b, "Your other device"): a player
  // whose card's account already has a member here that is away (the browser or iPad it
  // played on before) takes that member's place. The away one goes as if it gave up its
  // place, and hosting comes to the device that arrived. A member seated in a running
  // match is never taken; two devices both connected stay two members.
  for (const mid of ownAway) {
    const x = st.members.get(mid);
    if (!x || x.conn || x.card?.acct !== m.card?.acct) continue;
    if (st.host === mid) {
      st.host = id;
      st.hostAway = null;
      noteHost(cx);
    }
    if (st.hostHome === mid) st.hostHome = st.host === id ? null : id;
    dropMember(cx, mid);
    st.thin.delete(mid);
    retire(st, mid, x);
    frames.push(mid);
    cx.notes.push({ what: "own-away" });
  }
  // A house pitch's lobby is the pitch's to make, on its first use (and kept so between
  // matches): in the joiner's `joined`, as a `doc` to anyone else on.
  if (st.opts.house && role === "player" && !running(st)) {
    const doc = houseLobby(st.doc.value, st.opts.house);
    if (doc) writeFresh(cx, doc);
  }
  // A 3.0 pitch's name, scene and who can join are its record's, written into the lobby
  // by the pitch the same way (PROTOCOL.md "The pitch record").
  if (fixedRecord(st) && role === "player" && !running(st)) {
    const doc = recordLobby(st.doc.value, st.record);
    if (doc) writeFresh(cx, doc);
  }
  const old = m.conn;
  // Watch a pitch: a player new to the pitch, or back after a while, while no match
  // runs (read before `since` moves)
  const arrived =
    role === "player" && (isNew || (!old && now - m.since >= WATCH.awayMs));
  m.me = checkedMe(me, typedOf(st, m));
  m.conn = conn;
  if (place) m.addr = place;
  m.since = now;
  c.member = id;
  c.rev = rev;
  // Emotes (3.0, PROTOCOL.md section 5 "emote"): only a connection whose revision 3 join
  // said `emotes: 1` is sent emote frames. Every join sets it again.
  c.emotes = rev >= CARD_REVISION && msg.emotes === 1;
  let opened = false;
  if (st.fresh) {
    st.fresh = false;
    st.made = now;
    cx.dirty.doc = true;
    opened = true;
  }
  if (id === st.host) st.hostAway = null;
  succeed(cx);
  cx.dirty.members = true;
  cx.dirty.pitch = true;

  cx.out.push({
    kind: "attach",
    conn,
    member: id,
    role,
    rev,
    ...(c.emotes ? { emotes: true } : {}),
  });
  // A pitch just made says so, with the name of the player who made it (the host),
  // so its link's preview is that pitch's from the first moment ("CHEERFUL CEDAR IS
  // WAITING FOR PLAYERS"; backend/pages). The name is the checked one (checkedMe):
  // a generated player name, the host's card's typed name, or none.
  // `by` names the member who made it, for the object alone: before sending, the
  // object puts the commitment of that member's key in its place (`maker`) and the id
  // never leaves the pitch (PROTOCOL.md "Pushes", backend/api/API.md "Pitch places").
  if (opened)
    queuePush(cx, "open", "open", {
      pitch: st.code,
      // a generated name, or (pitch server 30; Jamie, 2026-12-10: account holders go
      // by their own names, previews too) the typed name of the host's signed card
      host:
        typedOf(st, m) ??
        (typeof m.me.name === "string" && NAMES.passes("player", m.me.name)
          ? m.me.name
          : null),
      by: id,
    });
  if (st.opts.watchPush && arrived && !running(st)) {
    // the signed-in players among them (their cards, section 3b), so the api pushes
    // none of the watchers already here; never a member id
    let people = 0;
    const accounts = new Set();
    for (const x of st.members.values())
      if (x.role === "player" && x.conn) {
        people++;
        if (x.card?.acct) accounts.add(x.card.acct);
      }
    cx.lobby = { kind: "lobby", people, accounts: [...accounts] };
  }
  for (const gone of frames)
    send(cx, joinedConns(st, { except: conn }), {
      t: "left",
      id: gone,
      host: st.host,
      ...stamp(cx),
    });
  const told = stamp(cx);
  sendViews(cx, joinedConns(st, { except: conn }), Boolean(m.card), (r) => ({
    t: "member",
    member: memberView(st, id, m, r),
    host: st.host,
    ...told,
  }));
  if (old && old !== conn) {
    // The same member on a second connection replaces the first.
    const oc = st.conns.get(old);
    if (oc) oc.member = null;
    send(cx, old, err("replaced", "This member connected somewhere else."));
    cx.out.push({ kind: "attach", conn: old, member: null, role: null });
    cx.out.push({ kind: "close", conn: old, code: 4001, reason: "replaced" });
  }
  const frame = {
    t: "joined",
    pitch: st.code,
    you: id,
    role,
    host: st.host,
    s: st.s,
    ts: now,
    members: membersView(st, rev),
    limits: publicLimits(L),
    v: st.doc.v,
    by: st.doc.by,
    match: matchView(st, msg.n ?? null, msg.seq ?? null),
  };
  // A client that already holds this version of the document says so and is not sent it.
  if (!(msg.v === st.doc.v && st.doc.v > 0)) frame.doc = st.doc.value;
  // The revision, and the member's key, to this socket only. Never in any other frame,
  // record or push.
  frame.rev = rev;
  frame.key = m.key;
  // revision 3: what became of the card this join carried (section 3b)
  if (cardCheck) frame.card = cardCheck;
  // revision 3: the pitch has a PIN (section 4c)
  if (rev >= CARD_REVISION && hasPin(st)) frame.pin = true;
  sendWhole(cx, conn, frame);
}

// `me` goes to everyone. Past the connection's meRate it is still merged and kept at
// once, and its `member` frame (with the fields as they are then) goes when one is due:
// several `me` in a burst reach the others as one.
function onMe(cx, c, who, msg) {
  const L = cx.st.opts.limits;
  who.m.me = mergeMe(who.m.me, msg.me ?? {}, L, typedOf(cx.st, who.m));
  cx.dirty.members = true;
  if (!take(c.me, L.meRate, L.meBurst, cx.now)) {
    c.owedMe = true;
    return;
  }
  c.owedMe = false;
  tellMe(cx, who.id, who.m);
}

function tellMe(cx, id, m) {
  const t = stamp(cx);
  sendViews(cx, joinedConns(cx.st), Boolean(m.card), (r) => ({
    t: "member",
    member: memberView(cx.st, id, m, r),
    host: cx.st.host,
    ...t,
  }));
}

// What a revision 3 `joined` says of a card that was not taken (`card.why`).
const CARD_WHY = Object.freeze({
  off: "This pitch does not show player cards yet. You are playing as a guest.",
  invalid: "Your player card could not be checked. You are playing as a guest.",
  expired:
    "Your player card has run out. You are playing as a guest until it is renewed.",
  name: "The name on your player card cannot be used here. You are playing as a guest.",
});

// ---------- the PIN (PROTOCOL.md section 4c) ----------

const PIN = /^[0-9]{4}$/;
const PIN_WHY = Object.freeze({
  needed: "This pitch has a PIN. Ask the host for it.",
  wrong: "That is not this pitch's PIN.",
  wait: "Too many tries. Try again in a few minutes.",
});

// What a refused joiner may know of the pitch, so its welcome card can say whose
// pitch it is (the Pin board's "Brave Birch's pitch has a PIN"): its name, scene and
// host, each checked as the link's own preview checks them (backend/pages), so nothing
// here is more than the link already shows. Null where a name does not pass.
const PITCH_NAMES = new Set(PITCH_NAME_LIST.names ?? []);
const SCENES = Object.freeze([
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "bw",
  "neon",
  "mars",
]);
// A lobby document's scene: one of the nine, else the engine's default, day.
function docScene(doc) {
  const scene = isObject(doc?.settings) ? doc.settings.scene : undefined;
  return SCENES.includes(scene) ? scene : "day";
}
function pinPreview(st) {
  // a 3.0 pitch's name and scene are its record's, before its lobby is written
  const doc = fixedRecord(st)
    ? (recordLobby(st.doc.value, st.record) ?? st.doc.value)
    : isObject(st.doc.value)
      ? st.doc.value
      : {};
  const name = doc.pitchName;
  const hostM = st.host ? st.members.get(st.host) : undefined;
  const host = hostM?.me?.name;
  return {
    // a 3.0 pitch's typed name is its record's, which the api judged
    name:
      typeof name === "string" &&
      (PITCH_NAMES.has(name) ||
        NAMES.valid("team", name) ||
        (fixedRecord(st) && name === st.record.name))
        ? name
        : null,
    scene: docScene(doc),
    host:
      typeof host === "string" &&
      (NAMES.valid("player", host) || host === typedOf(st, hostM))
        ? host
        : null,
  };
}

// The pitch has a PIN that counts: set, and the switch on (off, a PIN set before is
// kept but asks nothing).
const hasPin = (st) => Boolean(st.opts.pin && st.pin);

const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
function pinHash(code, salt, pin) {
  return hex(
    sha256(
      new TextEncoder().encode(`throwing-wood pin ${code} ${salt} ${pin}`),
    ),
  );
}

// A new member's join to a pitch with a PIN: refused `pin` (why `needed`, `wrong` or
// `wait`), or `update` for revision 2, and no member is made. Five wrong tries from one
// place (the address, section 3; the connection where no address is known) and it
// waits pinWaitMs. A join with no PIN at all is not a try.
function checkPin(cx, conn, c, msg, rev) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (rev < CARD_REVISION)
    throw new PitchError(
      "update",
      "This pitch needs a newer version of the game. Update it to play online.",
      { rev: CARD_REVISION },
    );
  const place = c.addr ?? `conn:${conn}`;
  let tries = st.pinTries.find((x) => x.place === place);
  if (tries && tries.until > now)
    throw new PitchError("pin", PIN_WHY.wait, {
      why: "wait",
      retry: tries.until - now,
      pitch: pinPreview(st),
    });
  if (msg.pin === undefined || msg.pin === null)
    throw new PitchError("pin", PIN_WHY.needed, {
      why: "needed",
      pitch: pinPreview(st),
    });
  const given = typeof msg.pin === "string" && PIN.test(msg.pin) ? msg.pin : "";
  if (given && sameKey(pinHash(st.code, st.pin.salt, given), st.pin.hash)) {
    if (tries) {
      st.pinTries = st.pinTries.filter((x) => x !== tries);
      cx.dirty.pitch = true;
    }
    return;
  }
  if (!tries) {
    tries = { place, n: 0, until: 0, t: now };
    st.pinTries.push(tries);
    // the oldest place forgotten first
    if (st.pinTries.length > L.pinPlacesMax)
      st.pinTries = st.pinTries
        .sort((a, b) => a.t - b.t)
        .slice(-L.pinPlacesMax);
  }
  tries.n += 1;
  tries.t = now;
  if (tries.n >= L.pinTries) {
    tries.n = 0;
    tries.until = now + L.pinWaitMs;
  }
  cx.dirty.pitch = true;
  throw new PitchError("pin", PIN_WHY.wrong, {
    why: "wrong",
    pitch: pinPreview(st),
  });
}

// `pin`: the host sets the PIN (four digits) or clears it (null). The pitch keeps a
// salted hash only, and tells every revision 3 connection whether there is one (an
// unstamped `pin` frame: a revision 2 connection's `s` never moves for it). Nobody is
// taken off by a change. Never on a house pitch.
function onPin(cx, c, who, msg) {
  const { st, now } = cx;
  if (who.m.role === "observer")
    throw new PitchError("observer", "Observers do not set the PIN.");
  if (who.id !== st.host)
    throw new PitchError("not-host", "Only the host sets the PIN.");
  if (st.opts.house) throw new PitchError("house", "A house pitch has no PIN.");
  if (fixedRecord(st))
    throw new PitchError("fixed", "This pitch's PIN was set when it was made.");
  const pin = msg.pin;
  if (pin !== null && !(typeof pin === "string" && PIN.test(pin)))
    throw new PitchError("bad-message", "`pin` must be four digits, or null.");
  if (pin === null) st.pin = null;
  else {
    const salt = mintKey();
    st.pin = { salt, hash: pinHash(st.code, salt, pin) };
  }
  cx.dirty.pitch = true;
  const to = joinedConns(st).filter((k) => connRev(st, k) >= CARD_REVISION);
  send(cx, to, { t: "pin", pin: pin !== null, by: who.id, ts: now });
}

// The host takes a member off the pitch (never on a house pitch): gone as with `leave`, told `replaced` (with
// `why: "kicked"`) and closed 4001 as every client already handles, and refused
// whenever that member id joins again, for the pitch's life. A member is its key's
// holder, so the refusal is of that identity.
function onKick(cx, who, msg) {
  const { st } = cx;
  // Nobody is taken off a house pitch (Jamie, 2026-12-08): its members are strangers,
  // and whoever holds the host for the moment does not choose who plays. Refused
  // whatever the frame says, so its `kicked` and `kickedPlaces` never grow.
  if (st.opts.house)
    throw new PitchError("house", "Nobody is taken off a house pitch.");
  if (who.m.role === "observer")
    throw new PitchError("observer", "Observers do not take anyone off.");
  if (who.id !== st.host)
    throw new PitchError("not-host", "Only the host takes a member off.");
  const id = msg.member;
  if (typeof id !== "string" || !MEMBER_ID.test(id))
    throw new PitchError("bad-member", "That is not a member id.");
  if (id === who.id)
    throw new PitchError(
      "bad-member",
      "The host is not taken off; leave the pitch instead.",
    );
  // A host that took over from an away host never takes that host off: it gets the host
  // back when it returns (section 4). Otherwise whoever inherited the host could keep it
  // for good.
  if (id === st.hostHome)
    throw new PitchError(
      "bad-member",
      "The host this pitch passed from is not taken off; it hosts again when it is back.",
    );
  const m = st.members.get(id);
  if (!m)
    throw new PitchError("bad-member", "That member is not on the pitch.");
  dropMember(cx, id);
  st.thin.delete(id);
  if (!st.kicked.includes(id)) {
    st.kicked.push(id);
    if (st.kicked.length > st.opts.limits.kickedMax) st.kicked.shift();
  }
  // and the place it came from, so a new member id from there is refused too, unless it
  // is the host's own place, or that of the host it took over from (`hostHome`,
  // PROTOCOL.md section 4): taking off one guest in your own house never stops the others, or one who
  // arrives later, from joining from there. Then the kick binds the member id alone, as
  // it always did.
  const home = st.hostHome ? (st.members.get(st.hostHome)?.addr ?? null) : null;
  if (
    m.addr &&
    m.addr !== who.m.addr &&
    m.addr !== home &&
    !st.kickedPlaces.includes(m.addr)
  ) {
    st.kickedPlaces.push(m.addr);
    if (st.kickedPlaces.length > st.opts.limits.kickedMax)
      st.kickedPlaces.shift();
  }
  cx.dirty.members = true;
  cx.dirty.pitch = true;
  if (m.conn) {
    const kc = st.conns.get(m.conn);
    if (kc) kc.member = null;
    send(
      cx,
      m.conn,
      err("replaced", "The host took you off this pitch.", { why: "kicked" }),
    );
    cx.out.push({ kind: "attach", conn: m.conn, member: null, role: null });
    cx.out.push({ kind: "close", conn: m.conn, code: 4001, reason: "kicked" });
  }
  send(cx, joinedConns(st), {
    t: "left",
    id,
    host: st.host,
    kicked: true,
    ...stamp(cx),
  });
}

// A member gone from the pitch (left, or gave up their place) keeps its id: a later
// join with it needs the key, so nobody else takes its seat in the document.
function retire(st, id, m) {
  if (!m?.key) return;
  st.retired = st.retired.filter(([r]) => r !== id);
  st.retired.push([id, m.key]);
  if (st.retired.length <= st.opts.limits.kickedMax) return;
  // over the bound: forget the oldest that has no place, so a seated member pushed out
  // while away can still come back with its own key however many come and go
  const placed = placedIds(st);
  const i = st.retired.findIndex(([r]) => !placed.has(r));
  st.retired.splice(i >= 0 ? i : 0, 1);
}

function onLeave(cx, conn, c, who) {
  const { st } = cx;
  dropMember(cx, who.id);
  retire(st, who.id, who.m);
  st.thin.delete(who.id);
  c.member = null;
  cx.dirty.members = true;
  cx.dirty.pitch = true;
  if (st.host === who.id) {
    st.host = null;
    st.hostAway = null;
  }
  // a host that left for good does not take the host back
  if (st.hostHome === who.id) st.hostHome = null;
  markGone(cx);
  succeed(cx);
  cx.out.push({ kind: "attach", conn, member: null, role: null });
  send(cx, joinedConns(st), {
    t: "left",
    id: who.id,
    host: st.host,
    ...stamp(cx),
  });
  send(cx, conn, { t: "bye", ts: cx.now });
}

function onClose(cx, conn) {
  const { st, now } = cx;
  const c = st.conns.get(conn);
  st.conns.delete(conn);
  if (!c || !c.member) return;
  const m = st.members.get(c.member);
  if (!m || m.conn !== conn) return;
  m.conn = null;
  m.since = now;
  if (c.member === st.host) st.hostAway = now;
  markGone(cx);
  cx.dirty.members = true;
  const t = stamp(cx);
  sendViews(cx, joinedConns(st), Boolean(m.card), (r) => ({
    t: "member",
    member: memberView(st, c.member, m, r),
    host: st.host,
    ...t,
  }));
}

// ---------- the pitch record (Throwing Wood 3.0) ----------
//
// The api keeps each 3.0 pitch's record (backend/api/API.md "The pitch record"): its
// name, scene, who can join (`open`), whether it is a Quick Pitch, whether it has faded
// and its PIN's salted hash. The object reads it when a pitch opens (a signed `record`
// read, src/pitch-do.mjs) and hands it in as a `record` event. A record that is `fixed`
// (made as a 3.0 pitch) writes its fields into the lobby where the engine's PITCH_FIELDS
// says (settings.scene, open, pitchName) and holds them there; a place from before 3.0
// (`fixed` false) only fades. No record: a pitch as before.

const SALT = /^[A-Za-z0-9_-]{16,64}$/;
// a pitch's tag, the engine's one form (core/tags, 3.0.2): "#" and 8 of its alphabet
const PITCH_TAG = /^#[2-9A-HJKMNP-TV-Z]{8}$/;
const HEX64 = /^[0-9a-f]{64}$/;

// The api's record, checked field by field, or null.
export function cleanRecord(r) {
  if (!isObject(r)) return null;
  const str = (v, max) =>
    typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
  return {
    name: str(r.name, 80),
    scene: str(r.scene, 40),
    open: typeof r.open === "boolean" ? r.open : null,
    fixed: r.fixed === true,
    quick: r.quick === true,
    // the pitch's tag (backend/api/API.md "Tags"), a Quick Pitch's too (from server 31)
    tag: typeof r.tag === "string" && PITCH_TAG.test(r.tag) ? r.tag : null,
    opened: Number.isSafeInteger(r.opened) ? r.opened : null,
    faded: r.faded === true,
    pin:
      isObject(r.pin) &&
      SALT.test(r.pin.salt ?? "") &&
      HEX64.test(r.pin.hash ?? "")
        ? { salt: r.pin.salt, hash: r.pin.hash }
        : null,
  };
}

const fixedRecord = (st) => Boolean(st.record?.fixed) && !st.opts.house;

// Faded: pulled up or 90 days with no game (the api says), or a Quick Pitch that was
// opened and has since ended (the object wiped it 24 hours after the last person left,
// so it is fresh again).
export const recordFaded = (st) =>
  Boolean(st.record) &&
  !st.opts.house &&
  (st.record.faded ||
    (st.fresh && st.record.quick && st.record.opened !== null));

// How long the pitch is kept with nobody on it.
const idleOf = (st) =>
  st.record?.quick ? st.opts.limits.quickIdleMs : st.opts.limits.idleMs;

// The record read. The PIN is a 3.0 pitch's from its making: the record's hash, or none.
function onRecord(cx, record) {
  const st = cx.st;
  st.record = cleanRecord(record);
  st.recordAt = cx.now;
  if (fixedRecord(st)) st.pin = st.record.pin;
  // a pitch nobody has played keeps nothing (it stays fresh); its first join persists
  if (!st.fresh) cx.dirty.pitch = true;
}

// A player asks the pitch to read its record again (a `record` frame, server 32): the
// owner changed the pitch's scene (backend/api/API.md "The pitch record"). Anyone
// playing may ask; the pitch's own budget bounds the reads. The read is the object's
// (a `read-record` effect); its answer comes back as a `record` event, and holdScene
// writes the new scene into the lobby. A house pitch has no record to read.
function onRecordAsk(cx, who) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (who.m.role === "observer")
    throw new PitchError("observer", "Observers do not ask for the record.");
  if (st.opts.house) return;
  if (!spend(st, "reads", L.recordReadsPerHour / 3600, L.recordReadsBurst, now))
    throw new PitchError(
      "rate",
      "Too many asks for this pitch's record. Wait a few minutes.",
    );
  cx.readRecord = true;
}

// A match on a 3.0 pitch is over (its last action, or abandoned): the pitch reads its
// record again, players on or not, so a scene the owner changed from the pitch's card
// (no `record` frame from anyone on it) reaches the next game (server 32). From the
// same budget as the asks; past it, the next ask or quiet open reads it.
function readAfterMatch(cx) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (!fixedRecord(st) || st.opts.house) return;
  if (spend(st, "reads", L.recordReadsPerHour / 3600, L.recordReadsBurst, now))
    cx.readRecord = true;
}

// A fixed pitch's lobby holds its record's scene (PROTOCOL.md "The pitch record",
// server 32): once no match runs and a player is on, a lobby whose scene differs (the
// owner changed it; a match was being played when the record was read) takes the
// record's, as the pitch's own write. A running match keeps the scene it started on.
function holdScene(cx) {
  const st = cx.st;
  if (!fixedRecord(st) || !st.record.scene || running(st) || !playerOn(st))
    return;
  const doc = st.doc.value;
  if (!isObject(doc)) return;
  const settings = isObject(doc.settings) ? doc.settings : {};
  if (settings.scene === st.record.scene) return;
  writeFresh(cx, {
    ...doc,
    settings: { ...settings, scene: st.record.scene },
  });
}

// The lobby document with the record's fields written, or null when it has them: a
// pitch with no document gets a fresh lobby, as houseDoc; settings.scene merged into
// settings, `open` only when the record says (true or false), pitchName.
export function recordLobby(doc, record) {
  if (!isObject(doc))
    return {
      v: 1,
      teams: { A: [], B: [] },
      options: {},
      settings: record.scene ? { scene: record.scene } : {},
      open: record.open === true,
      started: false,
      n: 0,
      match: null,
      ...(record.name ? { pitchName: record.name } : {}),
      ...(record.tag ? { pitchTag: record.tag } : {}),
    };
  const out = { ...doc };
  let changed = false;
  const settings = isObject(out.settings) ? out.settings : {};
  if (record.scene && settings.scene !== record.scene) {
    out.settings = { ...settings, scene: record.scene };
    changed = true;
  }
  // who can join is the record's when the lobby is first written; after that the
  // document's, which only a 2.0 host's setAccess moves (recordProblem)
  if (typeof record.open === "boolean" && typeof out.open !== "boolean") {
    out.open = record.open;
    changed = true;
  }
  // the name is the record's, or none: a pitch made unnamed (or whose spun name the api
  // dropped, 3.0) goes by its tag, and nobody may give it one in the lobby
  if (record.name && out.pitchName !== record.name) {
    out.pitchName = record.name;
    changed = true;
  } else if (!record.name && "pitchName" in out) {
    delete out.pitchName;
    changed = true;
  }
  // the pitch's tag, the engine's `pitchTag` (its setPitch writes it once; 3.0.2)
  if (record.tag && out.pitchTag !== record.tag) {
    out.pitchTag = record.tag;
    changed = true;
  }
  return changed ? out : null;
}

// Why a write `next` (over the document `prev`) does not keep a 3.0 pitch's fields, or
// null when it does. The scene and the name are the record's; a write that keeps the
// document's scene is taken too (server 32: the owner changed the record's while a
// match was played, and the pitch writes it in when the match is over). Who can join is the
// record's too, except that a 2.0 host's setAccess (a revision 2 connection) is still
// taken (the engine's CLIENTS.md 3.0.0), and a write that leaves it as the document
// has it is never refused for it. The record itself never changes.
export function recordProblem(record, prev, next, rev = CARD_REVISION) {
  if (!isObject(next)) return "doc";
  const scene = isObject(next.settings) ? next.settings.scene : undefined;
  const had = isObject(prev?.settings) ? prev.settings.scene : undefined;
  if (
    record.scene &&
    scene !== record.scene &&
    !(typeof had === "string" && scene === had)
  )
    return "scene";
  // a record with no name holds the document to none; a name the game makes is still
  // taken, for the 3.0 iPhone builds that spun one when the api gave none (build 696:
  // made from the game's own words, so nothing unjudged), and taken out at the next join
  const name = next.pitchName ?? null;
  if (
    name !== (record.name ?? null) &&
    !(record.name == null && PITCH_NAMES.has(name))
  )
    return "name";
  // the tag, once the document holds it (a lobby written before tags gets it at the
  // next join, as recordLobby puts it there)
  if (
    record.tag &&
    isObject(prev) &&
    prev.pitchTag === record.tag &&
    next.pitchTag !== record.tag
  )
    return "tag";
  if (
    typeof record.open === "boolean" &&
    next.open !== record.open &&
    !(isObject(prev) && next.open === prev.open) &&
    rev >= CARD_REVISION
  )
    return "open";
  return null;
}

// Whether `next` changes a game option `prev` holds (the host's alone): a value in
// `options` or `settings` both hold (a key one engine does not know and drops is not a
// change), the bot seats (their levels, names and places in the teams), or the length
// of a series both hold.
export function gameChanged(prev, next) {
  if (!isObject(prev) || !isObject(next)) return false;
  const both = (a, b) => {
    if (!isObject(a) || !isObject(b)) return false;
    for (const k of Object.keys(a))
      if (k in b && JSON.stringify(a[k]) !== JSON.stringify(b[k])) return true;
    return false;
  };
  if (both(prev.options, next.options)) return true;
  if (both(prev.settings, next.settings)) return true;
  const seats = (d) => {
    const cs = isObject(d.computers) ? d.computers : {};
    const out = {};
    for (const k of Object.keys(cs).sort())
      out[k] = isObject(cs[k])
        ? { level: cs[k].level ?? null, name: cs[k].name ?? null }
        : null;
    const order = {};
    for (const side of ["A", "B"]) {
      const t = isObject(d.teams) ? d.teams[side] : null;
      order[side] = Array.isArray(t)
        ? t.filter((x) => typeof x === "string" && x.startsWith("cpu:"))
        : [];
    }
    return JSON.stringify([out, order]);
  };
  if (seats(prev) !== seats(next)) return true;
  if (
    isObject(prev.series) &&
    isObject(next.series) &&
    prev.series.of !== next.series.of
  )
    return true;
  return false;
}

// ---------- the lobby document ----------

function checkDocWrite(cx, who, msg) {
  const L = cx.st.opts.limits;
  if (who.m.role === "observer")
    throw new PitchError("observer", "Observers do not write the pitch.");
  if (!optId(msg.id))
    throw new PitchError("bad-message", "`id` must be a short id.");
  if (!Number.isSafeInteger(msg.base) || msg.base < 0)
    throw new PitchError("bad-message", "`base` must be a version.");
  if (msg.doc === undefined)
    throw new PitchError("bad-message", "`doc` is missing.");
  shallow(msg.doc, "The document", L);
  if (msg.t === "start") shallow(msg.meta, "`meta`", L);
  if (jsonBytes(msg.doc) > L.docBytes)
    throw new PitchError(
      "too-big",
      `The document is limited to ${L.docBytes} bytes.`,
    );
  if (
    badNames(
      msg.doc,
      msg.t === "start" ? msg.meta : null,
      typedAllowed(cx.st, msg),
    ).length
  )
    throw new PitchError(
      "bad-name",
      "A name here is not one the game makes. Pick names with the game.",
    );
  // A house pitch stays at its level and open (PROTOCOL.md "House pitches").
  const house = cx.st.opts.house;
  if (house && houseProblem(msg.doc, house))
    throw new PitchError(
      "house",
      "This is a house pitch: its level and its place on the open games list stay as they are.",
    );
  // A 3.0 pitch keeps its name, scene and who can join (PROTOCOL.md "The pitch record").
  // a write on an older version is never written (it is answered `no` with the
  // document), so only a current one is judged: a stale one gets its retry
  if (
    fixedRecord(cx.st) &&
    msg.base === cx.st.doc.v &&
    recordProblem(cx.st.record, cx.st.doc.value, msg.doc, whoRev(cx.st, who))
  )
    throw new PitchError(
      "fixed",
      "This pitch's name, scene and who can join were set when it was made.",
    );
}

// The revision the member's connection speaks.
const whoRev = (st, who) =>
  (who.m.conn ? st.conns.get(who.m.conn)?.rev : null) ?? REVISION;

function refuseWrite(cx, conn, msg) {
  const d = cx.st.doc;
  send(cx, conn, {
    t: "no",
    re: msg.t,
    id: msg.id ?? null,
    v: d.v,
    by: d.by,
    sid: d.sid,
    doc: d.value,
  });
}

function writeDoc(cx, who, msg) {
  const st = cx.st;
  st.doc = {
    v: msg.base + 1,
    by: who.id,
    sid: msg.id === undefined || msg.id === null ? null : String(msg.id),
    value: msg.doc,
  };
  cx.dirty.doc = true;
}

function onSet(cx, conn, c, who, msg) {
  checkDocWrite(cx, who, msg);
  // Refused as `start` past its budget is (section 9): every client takes a lobby write
  // refused with an error as one that did not land.
  const L = cx.st.opts.limits;
  if (!take(c.set, L.setRate, L.setBurst, cx.now))
    throw new PitchError(
      "rate",
      "Too many lobby writes. Wait a moment and try again.",
    );
  // While a match is played the lobby is the host's alone (sending everyone back to
  // the lobby, or reseating the match, is not another player's to do). `not-host` is
  // what every client already takes as a write refused: the web says "The pitch did
  // not take that. Try again.", the iPhone app's write throws.
  if (running(cx.st) && who.id !== cx.st.host)
    throw new PitchError(
      "not-host",
      "Only the host changes the lobby while a match is played.",
    );
  // The game's options are the host's (Throwing Wood 3.0; the engine's GAME_OPTIONS and
  // the bot seats): anyone else's write that changes one is refused, as above. A write
  // on an older version is answered `no` first, so its client retries on the new one.
  if (msg.base !== cx.st.doc.v) return refuseWrite(cx, conn, msg);
  if (who.id !== cx.st.host && gameChanged(cx.st.doc.value, msg.doc))
    throw new PitchError("not-host", "Only the host sets the game's options.");
  writeDoc(cx, who, msg);
  const st = cx.st;
  const t = stamp(cx);
  send(cx, joinedConns(st, { except: conn }), {
    t: "doc",
    v: st.doc.v,
    by: who.id,
    doc: st.doc.value,
    ...t,
  });
  send(cx, conn, { t: "ok", re: "set", id: msg.id ?? null, v: st.doc.v, ...t });
}

// ---------- matches ----------

function onStart(cx, conn, who, msg) {
  const { st, now } = cx;
  const L = st.opts.limits;
  checkDocWrite(cx, who, msg);
  if (who.id !== st.host)
    throw new PitchError("not-host", "Only the host starts a match.");
  const n = (st.match?.n ?? 0) + 1;
  if (msg.n !== n)
    throw new PitchError("bad-match", `The next match here is ${n}.`, {
      n: st.match?.n ?? 0,
    });
  if (!isHash(msg.h, L))
    throw new PitchError("bad-message", "`h` must be the hash at the start.");
  if (typeof msg.snap !== "string" || !msg.snap)
    throw new PitchError("bad-message", "`snap` must be the first snapshot.");
  if (utf8Length(msg.snap) > L.snapBytes)
    throw new PitchError(
      "too-big",
      `A snapshot is limited to ${L.snapBytes} bytes.`,
    );
  const meta = msg.meta ?? {};
  if (!isObject(meta))
    throw new PitchError("bad-message", "`meta` must be an object.");
  if (jsonBytes(meta) > L.metaBytes)
    throw new PitchError(
      "too-big",
      `A match's meta is limited to ${L.metaBytes} bytes.`,
    );
  if (msg.base !== st.doc.v) return refuseWrite(cx, conn, msg);
  // Refused as the message rate is (PROTOCOL.md section 9): the web takes it as a
  // start that did not land and stays in the lobby; the iPhone app says "The pitch did
  // not take that. Try again."
  if (!spend(st, "starts", L.startsPerHour / 3600, L.startsBurst, now))
    throw new PitchError(
      "rate",
      "Too many matches started on this pitch. Wait a few minutes.",
    );

  writeDoc(cx, who, msg);
  // a match replaced while it ran keeps no replay: its emotes are counted all the same
  if (running(st)) foldEmotes(cx);
  st.match = {
    n,
    meta,
    h0: msg.h,
    at: now,
    seq: 0,
    h: msg.h,
    snap: msg.snap,
    over: false,
    acts: [],
    ids: new Map(),
    snap0: msg.snap, // the first snapshot: the log's start (revision 2)
    hosts: [who.id], // every member who has been host during the match
    accounts: null,
    badge: null,
    emotes: [], // the emotes kept with it (PROTOCOL.md section 5 "emote")
  };
  // each seat's account as the cards stood at the start (section 3b), for the pushes only
  st.match.accounts = seatAccounts(st);
  // what the api's badges need that the log does not say (backend/api/API.md "Badges"):
  // who started it, the series it is a game of, and each person seat's member, whose
  // key's commitment the keep push carries in its place (src/push.mjs sealPush)
  st.match.badge = badgeFacts(st, who);
  cx.dirty.match = true;
  cx.dirty.head = true;
  cx.clearActs = true;
  const t = stamp(cx);
  send(cx, joinedConns(st, { except: conn }), {
    t: "start",
    m: who.id,
    v: st.doc.v,
    by: who.id,
    doc: st.doc.value,
    n,
    h: msg.h,
    snap: msg.snap,
    meta,
    ...t,
  });
  send(cx, conn, {
    t: "ok",
    re: "start",
    id: msg.id ?? null,
    v: st.doc.v,
    n,
    ...t,
  });
  queuePush(cx, `start:${n}`, "start", {
    pitch: st.code,
    n,
    m: who.id,
    ts: now,
    v: st.doc.v,
    doc: st.doc.value,
    meta,
    h0: msg.h,
    snap: msg.snap,
    ...(st.match.accounts ? { accounts: st.match.accounts } : {}),
    ...appCounts(st),
  });
}

// Which apps a match is played and watched on (server 39; PROTOCOL.md "Pushes"), for
// the api's product lines alone: `apps`, the match header's person seats counted by
// their member's client tag ({ web: 2, ios: 1 }), and `watching`, the members connected
// now who have no seat in it (observers, and players who sit it out, such as an Apple TV
// that hosts) counted the same way. A member whose join said no tag is the last tag its
// own actions in this match carried (`act`'s `c`, which the apps sent before server 39),
// else `unknown`. Counts only: never a member id, a seat or a name. Each is left out
// when it would be empty.
function appCounts(st) {
  const lastTag = new Map();
  for (const r of st.match?.acts ?? []) if (r.c) lastTag.set(r.m, r.c);
  const tagOf = (id) => st.members.get(id)?.c ?? lastTag.get(id) ?? "unknown";
  const apps = {};
  const seated = new Set();
  const players = st.doc.value?.match?.players;
  if (isObject(players))
    for (const side of SIDES)
      for (const p of Array.isArray(players[side]) ? players[side] : [])
        if (typeof p?.id === "string" && MEMBER_ID.test(p.id)) {
          seated.add(p.id);
          const t = tagOf(p.id);
          apps[t] = (apps[t] ?? 0) + 1;
        }
  const watching = {};
  for (const [id, m] of st.members)
    if (m.conn && !seated.has(id)) {
      const t = tagOf(id);
      watching[t] = (watching[t] ?? 0) + 1;
    }
  return {
    ...(Object.keys(apps).length ? { apps } : {}),
    ...(Object.keys(watching).length ? { watching } : {}),
  };
}

// The account of each seat of the match the document's header names (`match.players`,
// side by side in its order), from the cards its members hold: { A: [acct | null],
// B: [...] }, null for a computer seat or a member with no card. Null when no seat has
// an account (or the header names nobody), so a match of guests pushes what it always
// did. Only ever in the `start` and `keep` pushes to the api (PROTOCOL.md section 3b):
// never in a frame, a log line or the `/dev` view.
function seatAccounts(st) {
  const players = st.doc.value?.match?.players;
  if (!isObject(players)) return null;
  const out = {};
  let any = false;
  for (const side of SIDES) {
    const list = Array.isArray(players[side]) ? players[side] : [];
    out[side] = list.map((p) => {
      const id = typeof p?.id === "string" ? p.id : null;
      const acct = (id && st.members.get(id)?.card?.acct) || null;
      if (acct) any = true;
      return acct;
    });
  }
  return any ? out : null;
}

// What the `keep` push carries for badges (PROTOCOL.md "Pushes", backend/api/API.md
// "Badges"), as the match starts: `host` the account of the member who started it (null
// without a card), `series` the document's best of as it stood (the games before this
// one), `seatIds` each seat's member id ({ A: [id | null], B }, null for a computer
// seat), for the object alone: the push carries each key's commitment in its place,
// never an id. Null when the header names nobody.
function badgeFacts(st, who) {
  const players = st.doc.value?.match?.players;
  if (!isObject(players)) return null;
  const seatIds = {};
  // each seat played from a TestFlight build, as its card said at the start (server 37:
  // the card's `ch`, backend/api/API.md "Chips", the beta bonus); null when none was
  const beta = {};
  let anyBeta = false;
  for (const side of SIDES) {
    const list = Array.isArray(players[side]) ? players[side] : [];
    seatIds[side] = list.map((p) => {
      const id = typeof p?.id === "string" ? p.id : null;
      return id && st.members.has(id) ? id : null;
    });
    beta[side] = seatIds[side].map((id) => {
      const on =
        !!id &&
        ["testflight", "play-beta"].includes(st.members.get(id)?.card?.ch);
      if (on) anyBeta = true;
      return on;
    });
  }
  const sr = st.doc.value?.series;
  const series =
    isObject(sr) && Number.isInteger(sr.of) && Array.isArray(sr.games)
      ? {
          of: sr.of,
          games: sr.games
            .filter((g) => isObject(g) && (g.win === "A" || g.win === "B"))
            .slice(0, 7)
            .map((g) => ({ n: g.n, win: g.win })),
        }
      : null;
  return {
    host: st.members.get(who.id)?.card?.acct ?? null,
    series,
    seatIds,
    ...(anyBeta ? { beta } : {}),
  };
}

// A card as the members record keeps it (on waking): its fields, or nothing.
function keptCard(c) {
  return (
    isObject(c) &&
    typeof c.acct === "string" &&
    typeof c.name === "string" &&
    typeof c.king === "string" &&
    (typeof c.country === "string" || c.country == null)
  );
}

function onAct(cx, conn, who, msg) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (who.m.role === "observer")
    throw new PitchError("observer", "Observers do not act.");
  if (typeof msg.id !== "string" || !ACT_ID.test(msg.id))
    throw new PitchError("bad-message", "`id` must be the action's own id.");
  if (!Number.isSafeInteger(msg.n) || !Number.isSafeInteger(msg.seq))
    throw new PitchError("bad-message", "`n` and `seq` must be integers.");
  if (!isObject(msg.a))
    throw new PitchError("bad-message", "`a` must be the action.");
  shallow(msg.a, "An action", L);
  if (jsonBytes(msg.a) > L.actionBytes)
    throw new PitchError(
      "too-big",
      `An action is limited to ${L.actionBytes} bytes.`,
    );
  if (!isHash(msg.h, L))
    throw new PitchError("bad-message", "`h` must be the hash after it.");
  if (typeof msg.snap !== "string" || !msg.snap)
    throw new PitchError(
      "bad-message",
      "`snap` must be the snapshot after it.",
    );
  if (utf8Length(msg.snap) > L.snapBytes)
    throw new PitchError(
      "too-big",
      `A snapshot is limited to ${L.snapBytes} bytes.`,
    );
  if (msg.over !== undefined && typeof msg.over !== "boolean")
    throw new PitchError("bad-message", "`over` is true or absent.");
  if (
    msg.c !== undefined &&
    (typeof msg.c !== "string" || !CLIENT_TAG.test(msg.c))
  )
    throw new PitchError("bad-message", "`c` must be a client tag.");

  const M = st.match;
  // Already stored: ack again with its stored place, whatever it claims now.
  const known = M && msg.n === M.n ? M.ids.get(msg.id) : undefined;
  if (known !== undefined) {
    const r = M.acts[known];
    return send(cx, conn, {
      t: "ok",
      re: "act",
      id: r.id,
      n: M.n,
      seq: r.seq,
      s: r.s,
      ts: r.ts,
      dup: true,
    });
  }
  const players = M ? matchPlayers(st) : null;
  const why = !M
    ? "no-match"
    : msg.n !== M.n
      ? "match"
      : M.over
        ? "over"
        : // only a player of this match, or the host (who throws for the computer and
          // for players who have gone, so a host who plays no side only while it may
          // stand in for someone: standInOpen), commits its actions; whose turn it is
          // stays the engine's, on the clients, from the relayed `m`
          players &&
            !players.has(who.id) &&
            !(who.id === st.host && standInOpen(st))
          ? "sender"
          : msg.seq !== M.seq + 1
            ? "seq"
            : M.acts.length >= L.actsMax
              ? "full"
              : // over the pitch's budget: refused as a full match is, which every
                // client takes as any refusal (back to the head, resync)
                !spend(st, "acts", L.actsPerMinute / 60, L.actsBurst, now)
                ? "full"
                : null;
  if (why)
    return send(cx, conn, {
      t: "refused",
      id: msg.id,
      n: msg.n,
      seq: msg.seq,
      why,
      head: M ? { n: M.n, seq: M.seq, h: M.h, over: M.over } : null,
    });

  const t = stamp(cx);
  const r = {
    id: msg.id,
    seq: msg.seq,
    m: who.id,
    a: msg.a,
    h: msg.h,
    s: t.s,
    ts: t.ts,
    over: msg.over === true,
  };
  if (msg.c) r.c = msg.c;
  M.ids.set(r.id, M.acts.length);
  M.acts.push(r);
  M.seq = r.seq;
  M.h = r.h;
  M.snap = msg.snap;
  if (r.over) {
    M.over = true;
    readAfterMatch(cx);
  }
  cx.dirty.head = true;
  cx.acts.push({ n: M.n, ...r });

  send(cx, joinedConns(st, { except: conn }), relayAct(M.n, r));
  send(cx, conn, {
    t: "ok",
    re: "act",
    id: r.id,
    n: M.n,
    seq: r.seq,
    ...t,
  });
  queuePush(cx, `act:${M.n}:${r.seq}`, "act", {
    pitch: st.code,
    n: M.n,
    ...r,
    snap: msg.snap,
  });
  if (r.over) {
    const keep = keptReplay(st, now);
    const bytes = replayBytes(keep);
    if (bytes <= L.keepBytes) {
      // the tally of emotes between games rides it, and is cleared as it goes in the
      // outbox (a keep is never held back by the push budget)
      const tally = takeTally(cx);
      queuePush(cx, `keep:${M.n}`, "keep", tally ? { ...keep, tally } : keep);
    } else {
      // not pushed: its emotes are counted in the tally instead
      foldEmotes(cx);
      cx.notes.push({
        what: "keep-too-long",
        n: M.n,
        acts: M.acts.length,
        bytes,
      });
    }
  }
}

// ---------- pushes to AWS, through an outbox ----------
//
// A push is written to the outbox in the same persist as the change it reports, and
// stays there until the object confirms delivery with a `pushed` event. A pitch that
// restarts between its write and its push sends every pending push again on waking, so
// the receiver must take a push idempotently by (pitch, made, k).

function queuePush(cx, k, topic, body) {
  const st = cx.st;
  const entry = { k, topic, body, bytes: jsonBytes(body) };
  if (!withinPushBudget(cx, entry)) return;
  const had = st.outbox.get(k);
  if (had) st.outboxBytes -= had.bytes;
  st.outbox.set(k, entry);
  st.outboxBytes += entry.bytes;
  cx.pushes.push(entry);
  boundOutbox(cx, k);
}

// The outbox kept within outboxMax and outboxBytes (a receiver down for hours, or a
// pitch with no receiver at all): the oldest act pushes go first (but a match's last,
// the replay's final snapshot), then the oldest of the rest, never the push just made. What goes is unboxed as if it had been taken.
function boundOutbox(cx, keep) {
  const st = cx.st;
  const L = st.opts.limits;
  const over = () =>
    st.outbox.size > L.outboxMax || st.outboxBytes > L.outboxBytes;
  if (!over()) return;
  let dropped = 0;
  for (const pass of ["act", null]) {
    for (const e of [...st.outbox.values()]) {
      if (!over()) break;
      if (e.k === keep) continue;
      // the first pass keeps a match's last action: its snapshot is the kept
      // replay's other half (the api's putFinal), not made again by a later push
      if (pass && (e.topic !== pass || e.body?.over === true)) continue;
      st.outbox.delete(e.k);
      st.outboxBytes -= e.bytes;
      cx.unbox.push(e.k);
      const i = cx.pushes.indexOf(e);
      if (i >= 0) cx.pushes.splice(i, 1);
      dropped++;
    }
  }
  if (dropped)
    cx.notes.push({ what: "outbox-full", dropped, held: st.outbox.size });
}

// The pitch's day of pushes (pushesPerDay, pushBytesPerDay): a `start` or an `act` that
// does not end its match takes one push and its bytes; a match's end, `keep` and `open`
// are never held back. Past either budget the push is not made: logged `push-capped`
// on the first and every hundredth.
function withinPushBudget(cx, e) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (!(e.topic === "start" || (e.topic === "act" && e.body?.over !== true)))
    return true;
  const day = 24 * 3600;
  const count = st.budget.pushes ?? bucket(L.pushesPerDay, now);
  const bytes = st.budget.pushBytes ?? bucket(L.pushBytesPerDay, now);
  const fill = (b, burst) => {
    b.tokens = Math.min(
      burst,
      b.tokens + (Math.max(0, now - b.t) / 1000) * (burst / day),
    );
    b.t = now;
  };
  fill(count, L.pushesPerDay);
  fill(bytes, L.pushBytesPerDay);
  st.budget.pushes = count;
  st.budget.pushBytes = bytes;
  cx.dirty.pitch = true;
  if (count.tokens >= 1 && bytes.tokens >= e.bytes) {
    count.tokens -= 1;
    bytes.tokens -= e.bytes;
    return true;
  }
  if (st.capped++ % 100 === 0)
    cx.notes.push({ what: "push-capped", k: e.k, capped: st.capped });
  return false;
}

const pushEffect = (st, e) => ({
  kind: "push",
  k: e.k,
  made: st.made,
  topic: e.topic,
  body: e.body,
});

function onPushed(cx, k) {
  const e = cx.st.outbox.get(k);
  if (!e) return;
  cx.st.outbox.delete(k);
  cx.st.outboxBytes -= e.bytes ?? 0;
  cx.unbox.push(k);
}

// The kept replay of a finished match, built from the pitch's own log: the start info
// as the host sent it, the hash at the start, and every action with the hash after it.
export function keptReplay(st, now) {
  const M = st.match;
  return {
    pitch: st.code,
    n: M.n,
    at: now,
    started: M.at,
    meta: M.meta,
    h0: M.h0,
    log: M.acts.map((r) => ({ a: r.a, h: r.h, ts: r.ts })),
    ...(M.accounts ? { accounts: M.accounts } : {}),
    // the emotes kept with it, beside the log and never in it (replayBytes measures the
    // replay alone): each { s, d, by, seat?, id, acct }; none, no field
    ...(M.emotes?.length ? { emotes: M.emotes } : {}),
    ...watchedBy(st),
    ...(M.badge?.host ? { host: M.badge.host } : {}),
    ...(M.badge?.series ? { series: M.badge.series } : {}),
    // member ids, for the object alone: sealPush puts their keys' commitments in
    // their place (`seats`) before the push goes
    ...(M.badge?.seatIds ? { seatIds: M.badge.seatIds } : {}),
    // the seats played from a TestFlight build (server 37), for the api's beta bonus
    ...(M.badge?.beta ? { beta: M.badge.beta } : {}),
    // the apps it was played and watched on, as it ends (server 39), for the api's
    // product line alone
    ...appCounts(st),
  };
}

// The signed-in observers connected as a match ends (their cards' `acct`, section 3b),
// at most 50, for their game logs ("Your games", backend/api/API.md "Your games"; server
// 33). Only in the `keep` push; nothing when none is signed in.
function watchedBy(st) {
  const out = new Set();
  for (const m of st.members.values())
    if (m.role !== "player" && m.conn && m.card?.acct && out.size < 50)
      out.add(m.card.acct);
  return out.size ? { watched: [...out] } : {};
}

// The size of the replay the receiver makes from a `keep` (backend/api/push.mjs
// keptReplay: the start info spread, the match number, the first hash, the log and the
// last hash, as JSON with every character above "~" written as a 6-character escape),
// which it keeps only up to its replayBytes.
export function replayBytes(keep) {
  const log = keep.log.map((e) => ({
    a: e.a,
    h: e.h ?? null,
    ts: e.ts ?? null,
  }));
  const last = log.length ? log[log.length - 1].h : keep.h0;
  const text = JSON.stringify({
    ...keep.meta,
    n: keep.n,
    h0: keep.h0 ?? null,
    log,
    hash: last ?? null,
  });
  let n = 0;
  for (let i = 0; i < text.length; i++) n += text.charCodeAt(i) > 0x7e ? 6 : 1;
  return n;
}

// ---------- casts ----------

function onCast(cx, conn, c, who, msg, bytes) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (who.m.role === "observer")
    return onCrowdShout(cx, conn, c, who, msg, bytes);
  if (bytes > L.castBytes)
    throw new PitchError(
      "too-big",
      `A cast is limited to ${L.castBytes} bytes.`,
    );
  if (!take(c.cast, L.castRate, L.castBurst, now)) {
    // Dropped. Said once, not once a message.
    if (!c.castWarned) {
      c.castWarned = true;
      send(cx, conn, err("rate", "Too many casts. Slow down.", { re: "cast" }));
    }
    return;
  }
  c.castWarned = false;
  shallow(msg.d, "A cast", L);
  const frame = { t: "cast", m: who.id, s: st.s, ts: now, d: msg.d ?? null };
  send(cx, joinedConns(st, { role: "player", except: conn }), frame);
  const thinned = thinAllow(st.thin, who.id, now, L);
  if (msg.all === true || thinned)
    send(cx, joinedConns(st, { role: "observer" }), frame);
}

// The crowd hollers (Throwing Wood 2.1.2; PROTOCOL.md section 5 "cast"): with the
// Worker's CROWD_HOLLERS on, a revision 3 observer may cast a shout (`d.t` "shout") and
// nothing else, at most one in crowdShoutMs. It reaches every other revision 3
// connection, players and observers, unthinned, and no revision 2 connection: the 2.0
// apps never meet a holler from a watcher. Anything else from an observer is refused
// `observer`, as every observer's cast was before.
function onCrowdShout(cx, conn, c, who, msg, bytes) {
  const { st, now } = cx;
  const L = st.opts.limits;
  if (
    !st.opts.crowdShout ||
    c.rev < CARD_REVISION ||
    !isObject(msg.d) ||
    msg.d.t !== "shout"
  )
    throw new PitchError("observer", "Observers do not cast.");
  if (bytes > L.castBytes)
    throw new PitchError(
      "too-big",
      `A cast is limited to ${L.castBytes} bytes.`,
    );
  // one a gap, dropped past it and said once until it slows
  c.shout ??= bucket(1, now);
  if (!take(c.shout, 1000 / L.crowdShoutMs, 1, now)) {
    if (!c.castWarned) {
      c.castWarned = true;
      send(
        cx,
        conn,
        err("rate", "One holler every 2 seconds.", { re: "cast" }),
      );
    }
    return;
  }
  c.castWarned = false;
  shallow(msg.d, "A cast", L);
  const to = joinedConns(st, { except: conn }).filter(
    (k) => connRev(st, k) >= CARD_REVISION,
  );
  send(cx, to, { t: "cast", m: who.id, s: st.s, ts: now, d: msg.d });
}

// ---------- emotes ----------
//
// Throwing Wood 3.0 (docs/EMOTES.md, PROTOCOL.md section 5 "emote"). A revision 3 member
// with a card that passed sends `{ t: "emote", id }`, player or observer; the pitch
// relays `{ t: "emote", m, id }` to every other connection whose join said `emotes: 1`,
// unthinned, and to no other, so an older app's frames are what they were. While a match
// runs it keeps each one with the match, for the `keep` push; between games it counts
// them in the tally. The account is only ever in a push.

const EMOTE_N = new Map(Object.entries(EMOTE_CATALOG.emotes));
const EMOTE_FREE = new Set(EMOTE_CATALOG.free);
const EMOTE_ID = /^[a-z0-9-]{1,40}$/;

function onEmote(cx, conn, c, who, msg) {
  const { st, now } = cx;
  const L = st.opts.limits;
  const id = msg.id;
  if (typeof id !== "string" || !EMOTE_ID.test(id))
    throw new PitchError("bad-message", "`id` must be an emote's id.");
  const n = EMOTE_N.get(id);
  if (n === undefined)
    throw new PitchError(
      "unknown-emote",
      "This pitch does not know that emote.",
    );
  const card = who.m.card;
  if (!card?.acct) throw new PitchError("no-card", "Sign in to send emotes.");
  if (!EMOTE_FREE.has(id) && !ownsEmote(card.e, n))
    throw new PitchError("not-owned", "That emote is not yours yet.");
  // one a gap a connection (the crowd's hollers' bucket), each one past it refused
  c.emote ??= bucket(1, now);
  if (!take(c.emote, 1000 / L.emoteMs, 1, now))
    throw new PitchError("rate", "One emote every 2 seconds.");
  const to = joinedConns(st, { except: conn }).filter(
    (k) => st.conns.get(k)?.emotes === true,
  );
  send(cx, to, { t: "emote", m: who.id, id });
  if (running(st)) keepEmote(cx, who, id, card.acct);
  else tallyAdd(cx, card.acct, id);
}

// An emote kept with the running match: `s` the seq of the last stored action (0 before
// the first), `d` the ms after it (or the start), `by` the sender's side as the match's
// header seated it ("w" for a watcher or anyone not seated), `seat` its place on that
// side, and the sender's account. Past emotesKept it was relayed and is not kept.
function keepEmote(cx, who, id, acct) {
  const { st, now } = cx;
  const M = st.match;
  if (M.emotes.length >= st.opts.limits.emotesKept) return;
  const last = M.acts.at(-1);
  const since = last ? last.ts : M.at;
  const e = { s: M.seq, d: Math.max(0, now - since), by: "w", id, acct };
  const seats = M.badge?.seatIds;
  for (const side of SIDES) {
    const i = Array.isArray(seats?.[side]) ? seats[side].indexOf(who.id) : -1;
    if (i >= 0) {
      e.by = side;
      e.seat = i;
      break;
    }
  }
  const entry = {
    s: e.s,
    d: e.d,
    by: e.by,
    ...(e.seat !== undefined ? { seat: e.seat } : {}),
    id,
    acct,
  };
  cx.emotes.push({ n: M.n, i: M.emotes.length, ...entry });
  M.emotes.push(entry);
}

// A match that ends with no `keep` (abandoned, replaced while it ran, or too long to
// keep): its kept emotes go to the tally, so each is counted once all the same.
function foldEmotes(cx) {
  const M = cx.st.match;
  if (!M?.emotes?.length) return;
  for (const e of M.emotes) tallyAdd(cx, e.acct, e.id);
}

// One emote counted in the tally. A count for a new (account, emote) past tallyCells
// sends the tally first, as its own push.
function tallyAdd(cx, acct, id) {
  const { st, now } = cx;
  let T = st.tally;
  const fresh = !T.counts[acct]?.[id];
  if (fresh && T.cells >= st.opts.limits.tallyCells) {
    pushTally(cx);
    T = st.tally;
  }
  T.counts[acct] ??= {};
  T.counts[acct][id] = (T.counts[acct][id] ?? 0) + 1;
  if (fresh) T.cells += 1;
  if (T.at === null) T.at = now;
  cx.dirty.tally = true;
}

// The tally's counts, cleared, for a push that is going in the outbox now; null when it
// holds none.
function takeTally(cx) {
  const T = cx.st.tally;
  if (T.at === null) return null;
  cx.st.tally = emptyTally(T.last);
  cx.dirty.tally = true;
  return T.counts;
}

// The tally as a push of its own (topic `tally`, key `tally:<time>`, a time after the
// last key's so no two of a pitch's life share one), through the outbox.
function pushTally(cx) {
  const { st, now } = cx;
  const t = Math.max(now, st.tally.last + 1);
  const tally = takeTally(cx);
  if (!tally) return;
  st.tally.last = t;
  queuePush(cx, `tally:${t}`, "tally", { pitch: st.code, tally });
}

// ---------- the open games list ----------

function onOpen(cx, who, msg) {
  const { st, now } = cx;
  if (who.id !== st.host)
    throw new PitchError("not-host", "Only the host opens a game.");
  const o = msg.open;
  if (o === null || o === false) {
    if (st.open) {
      st.open = null;
      cx.dirty.pitch = true;
    }
    return;
  }
  const L = st.opts.limits;
  if (
    !isObject(o) ||
    !Number.isInteger(o.seats) ||
    o.seats < 1 ||
    o.seats > L.seatsMax ||
    !OPEN_STATES.includes(o.state)
  )
    throw new PitchError(
      "bad-message",
      "`open` must be { seats, state } or null.",
    );
  // the score so far, for Playing now's games under way (2.1; optional, so every
  // client before it sends none): { A, B }, whole numbers 0 to SCORE_MAX
  const score = o.score ?? null;
  if (score !== null && !isScore(score))
    throw new PitchError(
      "bad-message",
      "`open.score` must be { A, B }, whole numbers, or null.",
    );
  st.open = {
    made: st.open?.made ?? now,
    seats: o.seats,
    state: o.state,
    ...(score ? { score: { A: score.A, B: score.B } } : {}),
  };
  cx.dirty.pitch = true;
}

const SCORE_MAX = 999;
const isScore = (x) =>
  isObject(x) &&
  SIDES.every((k) => Number.isInteger(x[k]) && x[k] >= 0 && x[k] <= SCORE_MAX);

// What the open games list holds of this pitch, or null when it holds nothing:
//
// - `listed`: today's open games (`games` in GET /open): open, waiting or playing,
//   someone on it, a free seat, and room for one more player;
// - with `playingNow`, an open game under way (`state` playing, a player on), listed
//   or not, for Playing now's games to watch (2.1);
// - a house pitch while anyone is on it, open or not, for Playing now's `house`.
//
// Counts, state, level and score: never a name or a member id.
export function listingEntry(st) {
  const o = st.open;
  const house = st.opts.house;
  // a lasting pitch (a 3.0 record, not a Quick Pitch) is reported while anyone is on it,
  // open or not, for the api's ranked list alone (GET /live, server 33)
  const lasting = fixedRecord(st) && !st.record.quick;
  if (!house && !lasting && (!o || o.state === "over")) return null;
  let players = 0;
  let watchers = 0;
  let playerMembers = 0;
  let evictable = false;
  for (const [id, m] of st.members) {
    if (m.role === "player") {
      playerMembers++;
      if (m.conn) players++;
      else if (id !== st.host && id !== st.hostHome) evictable = true;
    } else if (m.conn) watchers++;
  }
  const roomy = !(playerMembers >= st.opts.limits.players && !evictable);
  const listed = Boolean(
    o && o.state !== "over" && players > 0 && players < o.seats && roomy,
  );
  // What Playing now shows besides today's counts, only while one of its switches is
  // on: with both off an entry is exactly what it was (2.0's list, byte for byte). Each
  // field only when it says something: `listed` when false, `house`, `level`, `score`.
  const more = {};
  if (house || st.opts.playingNow) {
    if (!listed) more.listed = false;
    if (house) more.house = house;
    const level = docLevel(st.doc.value, house);
    if (level) more.level = level;
    if (o?.score) more.score = o.score;
    // the scene, for Playing now's pictures (2.1.2); never the host's city
    more.scene = docScene(st.doc.value);
  }
  if (house) {
    if (players + watchers === 0) return null;
    const seats = Math.max(1, LIMITS.seatsMax - seatCount(st.doc.value));
    return {
      made: st.made ?? 0,
      players,
      watchers,
      seats: o?.seats ?? seats,
      // the pitch's own word: a match runs or it does not
      state: running(st) ? "playing" : "waiting",
      ...more,
    };
  }
  const shown = Boolean(o && o.state !== "over");
  const watchable =
    shown && st.opts.playingNow && o.state === "playing" && players > 0;
  if (!listed && !watchable && !(lasting && players + watchers > 0))
    return null;
  return {
    made: shown ? o.made : (st.made ?? 0),
    players,
    watchers,
    seats: shown
      ? o.seats
      : Math.max(1, LIMITS.seatsMax - seatCount(st.doc.value)),
    state: shown ? o.state : running(st) ? "playing" : "waiting",
    ...more,
    ...(lasting ? lastingOf(st, listed || watchable) : {}),
    // a pitch with a PIN is still listed, with a lock (section 4c)
    ...(hasPin(st) ? { pin: true } : {}),
  };
}

// What a lasting pitch's entry adds for GET /live (server 33), never for GET /open's own
// rows but `name` and `tag`: `rec` its tag, its typed name and whether it is Open (an
// Invite only pitch is `open: false`, and is never on /open at all), and `accts` the
// accounts of the players connected now (their cards' `acct`), for the api's friends
// ranking. `listed` false and `only` when the host has not made it open (GET /open
// leaves it out), and `scene` and `level`,
// so the api can show the row whatever Playing now's switch says.
function lastingOf(st, shown) {
  const accts = [];
  for (const m of st.members.values())
    if (m.role === "player" && m.conn && m.card?.acct && accts.length < 12)
      if (!accts.includes(m.card.acct)) accts.push(m.card.acct);
  const level = docLevel(st.doc.value, null);
  return {
    ...(shown ? {} : { listed: false, only: true }),
    scene: docScene(st.doc.value),
    ...(level ? { level } : {}),
    rec: {
      tag: st.record.tag,
      name: st.record.name,
      open: st.record.open !== false,
    },
    ...(accts.length ? { accts } : {}),
  };
}

// The computer seats a lobby document holds (engine 0.17's `computers`).
const seatCount = (doc) =>
  isObject(doc?.computers) ? Object.keys(doc.computers).length : 0;

const sameEntry = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- after every event ----------

const anyoneOn = (st) => [...st.members.values()].some((m) => m.conn);

function settle(cx) {
  const { st, now } = cx;
  // before the host is looked at: a match ended here frees the host from its players
  abandonIfDue(cx);
  // a fixed pitch's lobby takes its record's scene once no match runs (server 32)
  holdScene(cx);
  if (succeed(cx))
    send(cx, joinedConns(st), { t: "host", host: st.host, ...stamp(cx) });
  payOwed(cx);

  const entry = listingEntry(st);
  const L = st.opts.limits;
  if (
    !sameEntry(entry, st.listing.entry) ||
    (entry && now - st.listing.at >= L.listRefreshMs)
  ) {
    st.listing = { entry, at: now };
    cx.listing = { kind: "listing", pitch: st.code, entry };
    cx.dirty.pitch = true;
  }

  // emotes counted between games go to the api once the tally has waited tallyMs
  if (st.tally.at !== null && now >= st.tally.at + L.tallyMs) pushTally(cx);

  // a house pitch is kept for good (PROTOCOL.md "House pitches")
  if (
    !st.fresh &&
    !st.opts.house &&
    !anyoneOn(st) &&
    st.tally.at === null &&
    now - st.touched >= idleOf(st) &&
    st.outbox.size === 0 &&
    !cx.unbox.length &&
    !Object.values(cx.dirty).some(Boolean)
  )
    cx.wipe = true;
}

// When the pitch next needs a tick: the host's grace running out, the listing's
// refresh, or the idle wipe. Null when nothing is due.
function nextAlarm(st, now) {
  const L = st.opts.limits;
  const due = [];
  if (st.hostAway !== null) {
    const at = st.hostAway + L.hostGraceMs;
    if (at > now) due.push(at);
  }
  if (st.listing.entry) due.push(st.listing.at + L.listRefreshMs);
  const owed = owedAt(st);
  if (owed !== null) due.push(Math.max(owed, now + 1));
  if (!st.fresh && !st.opts.house && !anyoneOn(st) && st.outbox.size === 0)
    due.push(st.touched + idleOf(st));
  const away = matchAwaySince(st);
  if (away !== null) due.push(Math.max(away + L.abandonMs, now + 1));
  if (st.tally.at !== null)
    due.push(Math.max(st.tally.at + L.tallyMs, now + 1));
  return due.length ? Math.min(...due) : null;
}

function finish(cx) {
  const { st, now } = cx;
  if (cx.wipe) {
    const had = st.alarmAt;
    const conns = st.conns;
    Object.assign(st, blank(st.code, now, st.opts));
    st.conns = conns;
    const effects = [...cx.out];
    for (const n of cx.notes) effects.push({ kind: "note", ...n });
    if (cx.listing) effects.push(cx.listing);
    effects.push({ kind: "wipe" });
    if (had !== null) effects.push({ kind: "alarm", at: null });
    return effects;
  }
  const d = cx.dirty;
  const changed =
    d.pitch ||
    d.doc ||
    d.members ||
    d.match ||
    d.head ||
    d.tally ||
    cx.acts.length > 0 ||
    cx.emotes.length > 0;
  if (changed) {
    st.touched = now;
    d.pitch = true;
  }
  const alarm = nextAlarm(st, now);
  let alarmEffect = null;
  if (alarm !== st.alarmAt) {
    st.alarmAt = alarm;
    d.pitch = true;
    alarmEffect = { kind: "alarm", at: alarm };
  }
  const persist = buildPersist(cx);
  const effects =
    persist && st.opts.commitOrder === "write-first"
      ? [persist, ...cx.out]
      : persist
        ? [...cx.out, persist]
        : [...cx.out];
  for (const e of [...cx.resend, ...cx.pushes]) effects.push(pushEffect(st, e));
  for (const n of cx.notes) effects.push({ kind: "note", ...n });
  if (cx.listing) effects.push(cx.listing);
  if (cx.lobby) effects.push(cx.lobby);
  if (cx.readRecord) effects.push({ kind: "read-record" });
  if (alarmEffect) effects.push(alarmEffect);
  return effects;
}

// ---------- persistence ----------
//
// Six records (PROTOCOL.md "Persisted records"), written whole except the log, which
// only grows within a match and is cleared when the next one starts:
//   pitch    { code, made, s, host, hostAway, hostHome, open, listing, alarmAt,
//              touched, budget, kicked, retired }
//   doc      { v, by, sid, text }                    text: the document as JSON
//   members  [{ id, joined, since, role, me, on, key }]   on: connected when written;
//                                                key: the member's key
//   match    { n, meta, h0, at, snap0, hosts }       the current match's start
//   head     { n, seq, h, snap, over }               where it stands
//   act      { n, seq, id, m, a, h, s, ts, over, c? }  one per committed action
//   outbox   { k, topic, body }                   one per push until `pushed` or `dropped`
//                                                (unbox: [k]), or pushed out by outboxMax

const pitchRecord = (st) => ({
  code: st.code,
  made: st.made,
  s: st.s,
  host: st.host,
  hostAway: st.hostAway,
  hostHome: st.hostHome,
  playerGone: st.playerGone,
  matchLeft: st.matchLeft,
  open: st.open,
  listing: st.listing,
  alarmAt: st.alarmAt,
  touched: st.touched,
  budget: st.budget,
  kicked: st.kicked,
  retired: st.retired,
  kickedPlaces: st.kickedPlaces,
  ...(st.pin ? { pin: st.pin } : {}),
  ...(st.pinTries.length ? { pinTries: st.pinTries } : {}),
  ...(st.record ? { record: st.record } : {}),
  ...(st.recordAt !== null ? { recordAt: st.recordAt } : {}),
});

const membersRecord = (st) =>
  [...st.members.entries()].map(([id, m]) => ({
    id,
    joined: m.joined,
    since: m.since,
    role: m.role,
    me: m.me,
    on: Boolean(m.conn),
    key: m.key,
    ...(m.addr ? { addr: m.addr } : {}),
    ...(m.card ? { card: m.card } : {}),
    ...(m.c ? { c: m.c } : {}),
  }));

function matchRecord(m) {
  return {
    n: m.n,
    meta: m.meta,
    h0: m.h0,
    at: m.at,
    snap0: m.snap0 ?? null,
    hosts: m.hosts,
    ...(m.accounts ? { accounts: m.accounts } : {}),
    ...(m.badge ? { badge: m.badge } : {}),
  };
}

// The tally as persisted: null when empty and no key has been used.
const tallyRecord = (T) =>
  T.at === null && !T.last
    ? null
    : { at: T.at, last: T.last, counts: T.counts };

// The tally again from its record, its counts checked.
function readTally(r) {
  const T = emptyTally(Number.isSafeInteger(r?.last) ? r.last : 0);
  if (!isObject(r?.counts) || !Number.isSafeInteger(r.at)) return T;
  for (const [acct, ids] of Object.entries(r.counts)) {
    if (!isObject(ids)) continue;
    for (const [id, k] of Object.entries(ids)) {
      if (!EMOTE_N.has(id) || !Number.isSafeInteger(k) || k < 1) continue;
      T.counts[acct] ??= {};
      T.counts[acct][id] = k;
      T.cells += 1;
    }
  }
  if (T.cells) T.at = r.at;
  return T;
}

// A kept emote again from its row, or null.
function readEmote(r) {
  if (
    !isObject(r) ||
    !Number.isSafeInteger(r.s) ||
    !Number.isSafeInteger(r.d) ||
    !["A", "B", "w"].includes(r.by) ||
    typeof r.id !== "string" ||
    typeof r.acct !== "string"
  )
    return null;
  return {
    s: r.s,
    d: r.d,
    by: r.by,
    ...(Number.isSafeInteger(r.seat) ? { seat: r.seat } : {}),
    id: r.id,
    acct: r.acct,
  };
}

function headRecord(m) {
  return { n: m.n, seq: m.seq, h: m.h, snap: m.snap, over: m.over };
}

function readMatch(stored) {
  const { match, head } = stored;
  if (!match || !head || head.n !== match.n) return null;
  const acts = (stored.acts ?? [])
    .filter((a) => a.n === match.n)
    .sort((a, b) => a.seq - b.seq)
    .map(({ n: _n, ...r }) => r);
  return {
    n: match.n,
    meta: match.meta,
    h0: match.h0,
    at: match.at,
    seq: head.seq,
    h: head.h,
    snap: head.snap,
    over: head.over,
    acts,
    ids: new Map(acts.map((r, i) => [r.id, i])),
    snap0: match.snap0 ?? null,
    hosts: Array.isArray(match.hosts)
      ? match.hosts
      : [stored.pitch.host].filter(Boolean),
    accounts: isObject(match.accounts) ? match.accounts : null,
    badge: isObject(match.badge) ? match.badge : null,
    // the emotes kept with it, in the order they came (PROTOCOL.md section 5 "emote")
    emotes: (stored.emotes ?? [])
      .filter((e) => e?.n === match.n)
      .sort((a, b) => a.i - b.i)
      .map(readEmote)
      .filter(Boolean),
  };
}

function buildPersist(cx) {
  const { st, dirty: d } = cx;
  const p = { kind: "persist" };
  let any = false;
  const put = (k, v) => {
    p[k] = v;
    any = true;
  };
  if (d.pitch) put("pitch", pitchRecord(st));
  if (d.doc)
    put("doc", {
      v: st.doc.v,
      by: st.doc.by,
      sid: st.doc.sid,
      text: JSON.stringify(st.doc.value),
    });
  if (d.members) put("members", membersRecord(st));
  if (d.match && st.match) put("match", matchRecord(st.match));
  if (d.head && st.match) put("head", headRecord(st.match));
  if (cx.clearActs) put("clearActs", true);
  if (cx.pushes.length) put("outbox", cx.pushes);
  if (cx.unbox.length) put("unbox", cx.unbox);
  if (cx.acts.length) put("acts", cx.acts);
  if (cx.emotes.length) put("emotes", cx.emotes);
  if (d.tally) put("tally", tallyRecord(st.tally));
  return any ? p : null;
}

// The pitch again from what was persisted, after the object slept or restarted.
// `stored` is { pitch, doc, members, match, head, acts } as the persist effects left
// them (all absent for a pitch never joined); `conns` is the sockets still open, each
// { conn, member, role } from its attachment. A member written as connected whose
// socket is gone is marked away now and the others are told. `alarm` is the alarm
// actually scheduled (the object's getAlarm(), null for none): the saved `alarmAt`
// can be ahead of it when the object died between the persist and the alarm effect,
// so the core compares against the real one and sets it again when they differ.
// Left out, the alarm is unknown and is always set again.
export function rebuildPitch({
  code,
  stored,
  conns = [],
  now,
  options,
  alarm,
} = {}) {
  if (typeof code !== "string" || !PITCH_CODE.test(code))
    throw new TypeError("not a pitch code");
  const st = blank(code, now, resolveOptions(options));
  const cx = context(st, now);
  for (const k of conns) {
    const c = connState(st, k.conn, now);
    if (typeof k.addr === "string" && k.addr) c.addr = k.addr;
    if (Number.isSafeInteger(k.rev) && k.rev >= REVISION)
      c.rev = Math.min(k.rev, CARD_REVISION);
    // a connection whose join said `emotes: 1` (its attachment), revision 3 only
    c.emotes = k.emotes === true && c.rev >= CARD_REVISION;
  }
  if (!stored?.pitch) return { state: st, effects: [] };

  const P = stored.pitch;
  Object.assign(st, {
    fresh: false,
    made: P.made,
    s: P.s,
    host: P.host,
    hostAway: P.hostAway,
    hostHome: typeof P.hostHome === "string" ? P.hostHome : null,
    playerGone: Number.isFinite(P.playerGone) ? P.playerGone : null,
    matchLeft: Number.isFinite(P.matchLeft) ? P.matchLeft : null,
    open: P.open,
    listing: P.listing ?? { entry: null, at: null },
    // undefined (unknown) differs from any deadline, so finish() always sets it
    alarmAt: alarm === undefined ? undefined : alarm,
    touched: P.touched ?? now,
    budget: P.budget ?? { acts: null, starts: null },
    kicked: Array.isArray(P.kicked) ? P.kicked : [],
    retired: Array.isArray(P.retired) ? P.retired : [],
    kickedPlaces: Array.isArray(P.kickedPlaces) ? P.kickedPlaces : [],
    pin:
      isObject(P.pin) &&
      typeof P.pin.salt === "string" &&
      typeof P.pin.hash === "string"
        ? { salt: P.pin.salt, hash: P.pin.hash }
        : null,
    pinTries: Array.isArray(P.pinTries)
      ? P.pinTries.filter((x) => isObject(x) && typeof x.place === "string")
      : [],
    record: cleanRecord(P.record),
    recordAt: Number.isSafeInteger(P.recordAt) ? P.recordAt : null,
    tally: readTally(stored.tally),
  });
  if (stored.doc)
    st.doc = {
      v: stored.doc.v,
      by: stored.doc.by,
      sid: stored.doc.sid,
      value: JSON.parse(stored.doc.text),
    };
  const wasOn = [];
  const wasOff = new Set();
  for (const r of stored.members ?? []) {
    // A member a revision 1 join made before revision 1 was removed has no key. It gets
    // one now that nobody holds, so its id can no longer be joined (`bad-key`): the
    // client that made it takes a new member id, as on any `bad-key`. No member is
    // without a key.
    const keyed = typeof r.key === "string" && MEMBER_KEY.test(r.key);
    if (!keyed) cx.dirty.members = true;
    st.members.set(r.id, {
      joined: r.joined,
      since: r.since,
      role: r.role,
      // a name kept from before names were checked is dropped as a new one would be
      me: checkedMe(
        r.me,
        keptCard(r.card) ? typedOf(st, { card: r.card }) : null,
      ),
      conn: null,
      key: keyed ? r.key : mintKey(),
      ...(typeof r.addr === "string" ? { addr: r.addr } : {}),
      ...(keptCard(r.card) ? { card: r.card } : {}),
      ...(typeof r.c === "string" && CLIENT_TAG.test(r.c) ? { c: r.c } : {}),
    });
    if (r.on) wasOn.push(r.id);
    else wasOff.add(r.id);
  }
  for (const e of stored.outbox ?? []) {
    const entry = {
      k: e.k,
      topic: e.topic,
      body: e.body,
      bytes: jsonBytes(e.body),
    };
    st.outbox.set(e.k, entry);
    st.outboxBytes += entry.bytes;
    cx.resend.push(entry); // it may never have gone
  }
  st.match = readMatch(stored);
  for (const k of conns) {
    const m = k.member ? st.members.get(k.member) : null;
    // A socket a revision 1 join opened before revision 1 was removed (its attachment
    // says no revision 2): told to update and closed. Its member is away, as any
    // member whose socket is gone.
    if (k.member && !(k.rev >= REVISION)) {
      send(
        cx,
        k.conn,
        err(
          "update",
          "This version of the game is too old to play online. Update it to play.",
          { rev: REVISION },
        ),
      );
      cx.out.push({ kind: "attach", conn: k.conn, member: null, role: null });
      cx.out.push({
        kind: "close",
        conn: k.conn,
        code: 4003,
        reason: "update",
      });
      continue;
    }
    if (m && !m.conn && m.role === k.role) {
      m.conn = k.conn;
      const kc = st.conns.get(k.conn);
      kc.member = k.member;
      // back on a socket the object attached before dying, ahead of the write
      // (relay-first): the records follow the socket, and a returning host keeps it
      if (wasOff.has(k.member)) {
        m.since = now;
        cx.dirty.members = true;
      }
      if (k.member === st.host && st.hostAway !== null) {
        st.hostAway = null;
        cx.dirty.pitch = true;
      }
    } else if (k.member) {
      cx.out.push({ kind: "attach", conn: k.conn, member: null, role: null });
    }
  }
  for (const id of wasOn) {
    const m = st.members.get(id);
    if (m.conn) continue;
    m.since = now;
    if (id === st.host) st.hostAway = now;
    cx.dirty.members = true;
    const t = stamp(cx);
    sendViews(cx, joinedConns(st), Boolean(m.card), (r) => ({
      t: "member",
      member: memberView(st, id, m, r),
      host: st.host,
      ...t,
    }));
  }
  if (wasOn.length) markGone(cx);
  settle(cx);
  return { state: st, effects: finish(cx) };
}
