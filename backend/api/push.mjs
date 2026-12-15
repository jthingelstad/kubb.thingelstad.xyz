// What a pitch pushes to AWS, taken apart: the signature over the raw bytes, the
// envelope, and the pure rules that fold pushes into a pitch's state whatever order they
// arrive in. Pure: no AWS. The sender is backend/pitch-server (its PROTOCOL.md "On the
// wire to AWS"); the contract is backend/api/API.md "Pushes".
//
//   POST /push
//   x-pitch-signature: sha256=<hex HMAC-SHA256 of the raw body, keyed by the shared secret>
//   idempotency-key: <pitch>:<made>:<k>
//   { "v": 1, pitch, made, k, topic, sent, body }
//
// `made` is when the pitch object was made (epoch ms): a code wiped and used again starts
// its keys over, so (pitch, made, k) names one push for good. Pushes are retried until
// answered 2xx and are not ordered across keys.

import { createHmac, timingSafeEqual } from "node:crypto";
import { NAMES } from "../pitch-server/names.mjs";
import { keptEmotesOf, tallyOf } from "./emotes.mjs";
import {
  ApiError,
  LIMITS,
  PITCH_CODE,
  asciiJson,
  isObject,
} from "./checks.mjs";

export const SIGNATURE = /^sha256=([0-9a-f]{64})$/;
const HEX64 = /^[0-9a-f]{64}$/;
// an account's id (accounts.mjs): 12 random bytes, base64url
const ACCOUNT_ID = /^[A-Za-z0-9_-]{16}$/;

// The signature check: HMAC-SHA256 of the exact bytes received, compared in constant time.
// `raw` is a Buffer; `header` the x-pitch-signature value. Never parses the body.
export function signatureValid(raw, header, secret) {
  if (typeof secret !== "string" || !secret) return false;
  const m = SIGNATURE.exec(typeof header === "string" ? header.trim() : "");
  if (!m) return false;
  const want = createHmac("sha256", secret).update(raw).digest();
  const got = Buffer.from(m[1], "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

// The header a sender puts on `raw` (tests and tools; the pitch server has its own).
export const sign = (raw, secret) =>
  `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

const bad = (message) => {
  throw new ApiError("bad-message", message);
};
const int = (x, lo = 0) => Number.isSafeInteger(x) && x >= lo;
const utf8 = (s) => Buffer.byteLength(s, "utf8");
const isHash = (h) =>
  (typeof h === "string" && h.length > 0 && h.length <= 128) ||
  (typeof h === "number" && Number.isFinite(h));

// The envelope, checked against its own key and the idempotency-key header. Returns
// { pitch, made, k, topic, sent, body } with `body` checked for its topic. Throws a
// bad-message ApiError: a signed push this function cannot read is a bug in one of the
// two, and the pitch keeps retrying it until a fixed receiver takes it.
export function readPush(text, idempotencyKey, limits = LIMITS) {
  let env;
  try {
    env = JSON.parse(text);
  } catch {
    bad("A push is JSON.");
  }
  if (!isObject(env) || env.v !== 1) bad("A push is { v: 1, ... }.");
  const { pitch, made, k, topic, body } = env;
  // when the pitch sent this attempt: only for the log's delay figures
  const sent = int(env.sent, 1) ? env.sent : null;
  // the retired dev Worker marked its pushes `dev: true`; the production Worker never
  // has, and no push is taken with the field now
  if (env.dev !== undefined) bad("A push has no `dev` field.");
  if (typeof pitch !== "string" || !PITCH_CODE.test(pitch))
    bad("`pitch` is not a pitch code.");
  if (!int(made, 1)) bad("`made` must be the pitch's epoch ms.");
  if (typeof k !== "string" || k.length > 64) bad("`k` must be the push key.");
  if (idempotencyKey !== `${pitch}:${made}:${k}`)
    bad("The idempotency-key header must be <pitch>:<made>:<k>.");
  if (!isObject(body) || body.pitch !== pitch)
    bad("`body` must be the push for this pitch.");
  // the pitch was made: its host's name, for the link's preview before any match
  if (topic === "open") {
    if (k !== "open") bad("An open's key is open.");
    const host = body.host ?? null;
    if (host !== null && (typeof host !== "string" || host.length > 40))
      bad("`body.host` must be a name or null.");
    // the commitment of the member who made it (API.md "Pitch places"); absent from a
    // pitch server older than it
    const maker = body.maker ?? null;
    if (maker !== null && (typeof maker !== "string" || !HEX64.test(maker)))
      bad("`body.maker` must be a sha256, hex.");
    return { pitch, made, k, topic, sent, body: { pitch, host, maker } };
  }
  // the pitch server reads a pitch's record when the pitch opens (API.md "Pushes",
  // Throwing Wood 3.0): nothing in the body but the code, and nothing kept
  if (topic === "record") {
    if (!/^record:\d{1,16}$/.test(k)) bad("A record's key is record:<time>.");
    return { pitch, made, k, topic, sent, body: { pitch } };
  }
  // people came to the pitch's lobby (API.md "Watch a pitch"): how many players are on
  // it, and, from the pitch servers that know them, the signed-in accounts among them
  if (topic === "lobby") {
    if (!/^lobby:\d{1,16}$/.test(k)) bad("A lobby's key is lobby:<time>.");
    if (!int(body.people, 1) || body.people > 64)
      bad("`body.people` must be how many players are on.");
    const accounts = body.accounts ?? [];
    if (
      !Array.isArray(accounts) ||
      accounts.length > 64 ||
      !accounts.every((a) => typeof a === "string" && ACCOUNT_ID.test(a))
    )
      bad("`body.accounts` must be a list of account ids.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, people: body.people, accounts },
    };
  }
  // emotes sent while no match ran, due before any `keep` carried them (API.md
  // "Emotes", PROTOCOL.md section 5 "emote"): checked, what does not pass left out
  if (topic === "tally") {
    if (!/^tally:\d{1,16}$/.test(k)) bad("A tally's key is tally:<time>.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, tally: tallyOf(body.tally) },
    };
  }
  if (!int(body.n, 1)) bad("`body.n` must be the match number.");
  if (topic === "start") {
    if (k !== `start:${body.n}`) bad("A start's key is start:<n>.");
    checkSnap(body.snap, limits);
    if (!isObject(body.meta ?? {})) bad("`meta` must be an object.");
    if (utf8(JSON.stringify(body.meta ?? {})) > limits.metaBytes)
      bad("`meta` is too big.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: {
        ...body,
        meta: body.meta ?? {},
        accounts: accountsOf(body.accounts),
      },
    };
  }
  if (topic === "act") {
    if (!int(body.seq, 1)) bad("`body.seq` must be the action's sequence.");
    if (k !== `act:${body.n}:${body.seq}`)
      bad("An act's key is act:<n>:<seq>.");
    if (!isObject(body.a)) bad("`body.a` must be the action.");
    if (!isHash(body.h)) bad("`body.h` must be the hash after the action.");
    checkSnap(body.snap, limits);
    return { pitch, made, k, topic, sent, body };
  }
  if (topic === "keep") {
    if (k !== `keep:${body.n}`) bad("A keep's key is keep:<n>.");
    if (!int(body.at, 1)) bad("`body.at` must be when the match ended.");
    if (!isObject(body.meta ?? {})) bad("`meta` must be an object.");
    if (
      !Array.isArray(body.log) ||
      body.log.length > limits.logMax ||
      !body.log.every((e) => isObject(e) && isObject(e.a))
    )
      bad("`log` must be a list of { a, h, ts }.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: {
        ...body,
        meta: body.meta ?? {},
        accounts: accountsOf(body.accounts),
        badge: badgeOf(body),
        watched: watchedOf(body.watched),
        // the emotes kept with the match and those sent between matches (API.md
        // "Emotes"): checked, what does not pass left out, never refused
        emotes: keptEmotesOf(body.emotes),
        tally: tallyOf(body.tally),
      },
    };
  }
  bad("`topic` must be start, act, keep, open, lobby, record or tally.");
}

// Each seat's account, as the pitch names them in a `start` or `keep` (PROTOCOL.md
// section 3b): { A: [acct | null], B: [...] }, each side in the match header's order, an
// account a 16-character id. Null when there is none, or it is not that shape (the push
// is still taken: a match's record is worth more than its accounts).
const ACCOUNT = /^[A-Za-z0-9_-]{16}$/;
export function accountsOf(x) {
  if (!isObject(x)) return null;
  const keys = Object.keys(x);
  if (!keys.every((k) => k === "A" || k === "B")) return null;
  const out = {};
  let any = false;
  for (const side of ["A", "B"]) {
    const list = x[side] ?? [];
    if (!Array.isArray(list) || list.length > 12) return null;
    for (const a of list) {
      if (a === null) continue;
      if (typeof a !== "string" || !ACCOUNT.test(a)) return null;
      any = true;
    }
    out[side] = [...list];
  }
  return any ? out : null;
}

// A keep's `watched` (pitch server 33; API.md "Your games"): the signed-in observers on
// the pitch as the match ended, at most `max` account ids, each once. Anything else, a
// longer list included, is none (the push is still taken).
export function watchedOf(list, max = 50) {
  if (!Array.isArray(list) || list.length > max) return [];
  if (!list.every((a) => typeof a === "string" && ACCOUNT.test(a))) return [];
  return [...new Set(list)];
}

// What a `keep` carries for badges (PROTOCOL.md "Pushes", API.md "Badges"): `host` the
// account of the member who started the match, `series` the pitch's best of as the match
// started ({ of, games: [{ n, win }] }, the games before it), `seats` each seat's key's
// commitment ({ A: [hex | null], B }, for claiming a match: API.md "Claiming a match"),
// `beta` each seat played from a TestFlight build ({ A: [bool], B }, pitch server 37).
// Each part that is not that shape is left out (the push is still taken); null when
// none is there.
export function badgeOf(body) {
  const out = {};
  if (typeof body?.host === "string" && ACCOUNT.test(body.host))
    out.host = body.host;
  const sr = body?.series;
  if (
    isObject(sr) &&
    [3, 5, 7].includes(sr.of) &&
    Array.isArray(sr.games) &&
    sr.games.length <= 7 &&
    sr.games.every(
      (g) =>
        isObject(g) &&
        Number.isSafeInteger(g.n) &&
        (g.win === "A" || g.win === "B"),
    )
  )
    out.series = {
      of: sr.of,
      games: sr.games.map((g) => ({ n: g.n, win: g.win })),
    };
  const seats = body?.seats;
  if (
    isObject(seats) &&
    Object.keys(seats).every((k) => k === "A" || k === "B") &&
    ["A", "B"].every(
      (side) =>
        Array.isArray(seats[side] ?? []) &&
        (seats[side] ?? []).length <= 12 &&
        (seats[side] ?? []).every(
          (c) => c === null || (typeof c === "string" && HEX64.test(c)),
        ),
    ) &&
    [...(seats.A ?? []), ...(seats.B ?? [])].some(Boolean)
  )
    out.seats = { A: [...(seats.A ?? [])], B: [...(seats.B ?? [])] };
  // the seats played from a TestFlight build (pitch server 37; API.md "Chips", the beta
  // bonus): { A: [bool], B }, kept only with at least one true
  const beta = body?.beta;
  if (
    isObject(beta) &&
    Object.keys(beta).every((k) => k === "A" || k === "B") &&
    ["A", "B"].every(
      (side) =>
        Array.isArray(beta[side] ?? []) &&
        (beta[side] ?? []).length <= 12 &&
        (beta[side] ?? []).every((b) => typeof b === "boolean"),
    ) &&
    [...(beta.A ?? []), ...(beta.B ?? [])].some(Boolean)
  )
    out.beta = { A: [...(beta.A ?? [])], B: [...(beta.B ?? [])] };
  return Object.keys(out).length ? out : null;
}

function checkSnap(snap, limits) {
  if (typeof snap !== "string" || !snap) bad("`snap` must be the snapshot.");
  if (utf8(snap) > limits.snapBytes) bad("`snap` is too big.");
}

// ---------- what a match's start info says, for share previews ----------

const LEVELS = ["beginner", "club", "pro"];
const teamName = (s) =>
  typeof s === "string" && s.trim() ? s.trim().slice(0, 40) : null;

// From a match's `meta` (or a replay): the team names, the side the computer
// played alone ("A" or "B") and its level. Only what a pitch's link shows (backend/pages:
// "Club Bot"). The level as the engine resolves it (session.lua newMatch): the side's
// player's own, else the match's `computer` setting (a pitch's empty side carries no
// player level: the engine's lobby.matchOptions), else the engine's default, Club (a
// normalized setup leaves the default out).
const ENGINE_LEVEL = "club"; // the engine's autothrow.tune.level
export function matchInfo(meta) {
  const setup = isObject(meta?.setup) ? meta.setup : null;
  let cpu = meta?.cpu ?? null;
  if (Array.isArray(cpu)) cpu = cpu.length === 1 ? cpu[0] : null;
  if (cpu !== "A" && cpu !== "B") cpu = null;
  const level =
    cpu && setup
      ? (setup.teams?.[cpu]?.players?.[0]?.level ??
        setup.computer ??
        ENGINE_LEVEL)
      : null;
  const names = {
    A: teamName(setup?.teams?.A?.name),
    B: teamName(setup?.teams?.B?.name),
  };
  return {
    names: names.A || names.B ? names : null,
    cpu,
    level: LEVELS.includes(level) ? level : null,
  };
}

// ---------- a pitch's state: the latest match as far as the pushes go ----------
//
//   { made, n, seq, over, snap, hash, names, cpu, level, rev, exp, sealed? }
//
// Pushes are ordered by (made, n, seq), a start being seq 0. A later made or n starts
// the state over; within one match an act moves it on only when its seq is higher; a
// start that comes after the match's first act adds what only it knows (names, the
// computer) and moves nothing back. A sealed state (a shared match) is never replaced.
// Returns the new state without rev and exp, or null when the push changes nothing.

export function mergeState(old, push) {
  const { made, n } = push;
  const seq = push.topic === "start" ? 0 : push.seq;
  const info =
    push.topic === "start"
      ? matchInfo(push.meta)
      : { names: null, cpu: null, level: null };
  const fresh = () => ({
    made,
    n,
    seq,
    over: push.over === true,
    snap: push.snap,
    hash: push.hash ?? null,
    ...info,
  });
  if (!old) return fresh();
  if (old.sealed) return null;
  if (made < old.made) return null;
  if (made > old.made) return fresh();
  if (n < old.n) return null;
  if (n > old.n) return fresh();
  const next = { ...old };
  let changed = false;
  if (push.topic === "start") {
    for (const key of ["names", "cpu", "level"])
      if (next[key] == null && info[key] != null) {
        next[key] = info[key];
        changed = true;
      }
  } else if (seq > old.seq) {
    Object.assign(next, {
      seq,
      over: old.over || push.over === true,
      snap: push.snap,
      hash: push.hash ?? null,
    });
    changed = true;
  }
  if (!changed) return null;
  delete next.rev;
  delete next.exp;
  return next;
}

// The push's part in mergeState: { topic, made, n, seq?, over?, snap, hash?, meta? }.
export function statePush({ made, topic, body }) {
  return topic === "start"
    ? {
        topic,
        made,
        n: body.n,
        snap: body.snap,
        hash: body.h0,
        meta: body.meta,
      }
    : {
        topic,
        made,
        n: body.n,
        seq: body.seq,
        over: body.over === true,
        snap: body.snap,
        hash: body.h,
      };
}

// ---------- the kept replay ----------

// The engine's replay of a finished match from a `keep` push: the start info as the host
// sent it (`v`, `setup`, `engine`, `players`, `cpu`: the client's to fill), then the
// match number, the first hash, the log and the final hash. The final snapshot is not in
// a keep: it comes with the action that ended the match and is put beside it
// (`snap`, read back by the replay endpoint). Returns { text, hash, info } or { why }
// when it is over the limit.
export function keptReplay(body, limits = LIMITS) {
  const log = body.log.map((e) => ({
    a: e.a,
    h: e.h ?? null,
    ts: e.ts ?? null,
  }));
  const last = log.length ? log[log.length - 1].h : body.h0;
  const replay = {
    ...body.meta,
    n: body.n,
    h0: body.h0 ?? null,
    log,
    hash: last ?? null,
  };
  const text = asciiJson(replay);
  if (text.length > limits.replayBytes) return { why: "too-long" };
  return { text, hash: replay.hash, info: matchInfo(body.meta) };
}

// The replay as served: the kept text with the final snapshot set on it (last, so it
// wins over any `snap` the text has). `text` is a JSON object's text, `snap` a string.
export function withSnap(text, snap) {
  const body = text.trim().slice(1, -1).trim();
  return `{${body ? `${body},` : ""}"snap":${asciiJson(snap)}}`;
}

// match n's own replay item (dynamo-store.mjs), one a match number
export const gameKey = (n) => `game#${String(n).padStart(4, "0")}`;

// One finished match as a pitch's list of games shows it (`games` in the replay
// answer, API.md): its number, when it ended, the winning side, its turns and the
// sides' names, read from its final snapshot. Nothing else: no member ids.
export function gameLine({ n, v, snap }) {
  let g = null;
  try {
    g = JSON.parse(snap)?.save?.game;
  } catch {}
  // a generated name, as the pitch's link shows it (backend/pages), else null
  const side = (k) => {
    const t = g?.teams?.[k];
    const players = Array.isArray(t?.players) ? t.players.length : 1;
    const s = typeof t?.name === "string" ? t.name.trim() : "";
    return s && NAMES.teamPasses(s, players) ? s : null;
  };
  return {
    n,
    v,
    winner: g?.winner === "A" || g?.winner === "B" ? g.winner : null,
    turn: Number.isInteger(g?.turn) ? g.turn : null,
    names: { A: side("A"), B: side("B") },
  };
}

// The table key of a replay's half item: one a match, so a later match's pushes never drop one still being put
// together: half#<made, 13 digits>#<n, 4 digits>.
export const halfKey = ({ made, n }) =>
  `half#${String(made).padStart(13, "0")}#${String(n).padStart(4, "0")}`;

// The S3 key a recorded push is kept under, so a retried push lands on the same object:
//   games/pitch/<code>/<made, 13 digits>/<n, 4 digits>-<seq, 6 digits>.json.gz
// (a start is seq 0). "pitch" cannot be a pitch code (codes are 8 to 24 characters).
export function pushKey({ pitch, made, topic, body }) {
  const seq = topic === "start" ? 0 : body.seq;
  return `games/pitch/${pitch}/${String(made).padStart(13, "0")}/${String(body.n).padStart(4, "0")}-${String(seq).padStart(6, "0")}.json.gz`;
}
