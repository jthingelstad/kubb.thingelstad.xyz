// What a pitch's link shows before it is opened: its share preview (Jamie,
// 2026-11-16: "can we get the share preview image to reflect the game that it is
// linked to?") and the state an embed starts from. Pure: the pitch's records in,
// words, pieces and HTML out. backend/pages/server.mjs reads the pitch and serves it.
//
// The records are the api function's (backend/api/dynamo-store.mjs): the pitch's
// state (its latest match as far as the pitch server's pushes go) and its kept
// replay. Only what the pitch link itself shows: the team names (each checked: one the
// game did not make is left off, the side shown as "Team A" / "Team B"), the turn,
// the result and where the pieces lie. Never a member id, never anything from the
// games bucket, and nothing that lists a pitch anywhere.
//
// Nothing here imports src/site/site.mjs (it reads a file at load, which the
// package does not carry); tests/pages checks these two against it.
import { gunzipSync } from "node:zlib";
import { reelPath } from "../reels/tag.mjs";
import { NAMES } from "../pitch-server/names.mjs";
import { typedShown } from "../typed-shown.mjs";
import { shownPitchName } from "../pitch-shown.mjs";
import { replayOpen } from "../../src/replay/window.js";
import { botName, botTeam } from "../bot-name.mjs";

// a tag as the api gives it (backend/api/tags.mjs): "#" and eight of its letters
const TAG = /^#[2-9A-HJKMNP-TV-Z]{8}$/;

export const ORIGIN = "https://throwingwood.com";
// The game's host, where a pitch's page lives (the owner, 2026-12-04): its og:url, image
// and video name it. The Smart App Banner's argument stays on ORIGIN, the link every
// released iPhone app reads (appBannerTag).
export const PLAY_ORIGIN = "https://play.throwingwood.com";
export const SITE_NAME = "Kubb: Throwing Wood";
// The iPhone app's App Store id (APP_STORE_ID in src/site/site.mjs), for Safari's
// Smart App Banner on a pitch's page (appBannerTag).
export const APP_STORE_ID = "6836326990";

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const CODE = /^[2-9a-hjkmnp-z]{8,24}$/;

const parse = (text) => {
  try {
    return typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};
const finite = (n) => typeof n === "number" && Number.isFinite(n);
const name = (s, fallback) =>
  typeof s === "string" && s.trim() ? s.trim().slice(0, 40) : fallback;

// A side's name as the link shows it: a generated team name, or (a side of one) its
// player's, or one of the engine's defaults; anything else is left off for the side's
// default (the engine's docs/NAMES.md section 6: the pitch card image). A side of one's
// typed name (3.0) shows when it is the match's start's own (`vouched`: the pitch server
// took it there only from that player's signed card, backend/pitch-server/core.mjs
// badNames), never on a snapshot's word alone.
const teamName = (s, players, fallback, vouched = null) =>
  NAMES.teamPasses(s, players) ||
  (players === 1 && s === vouched && hostShown(s))
    ? s
    : fallback;

// The kept replay is this match's own: the same pitch object (`made`) and match number.
// A rematch that is still in play, or one that ended before its replay was kept,
// leaves the last match's replay in place, which is not this one.
export const sameMatch = (kept, state) =>
  !!kept && !!state && kept.made === state.made && kept.n === state.n;

// The kept replay's result is verified (backend/api/API.md "Verified results"): the api
// played the match again on its own engine and its final snapshot is the engine's
// (`checked` { v, ok } for this very replay), or it is a shared match, checked before it
// was kept (`sealed`). Only then does a link show who won, the turn, how and where the
// pieces lay.
export const verified = (kept) =>
  !!kept &&
  (kept.sealed === true ||
    (kept.checked?.ok === true && kept.checked.v === kept.v));

// A finished match whose result is not verified (not yet, or refused): the teams (their
// names checked as ever) and that it is over, nothing from its final snapshot.
const unverified = (shown) => ({
  ...shown,
  turn: null,
  winner: null,
  how: null,
  pieces: [],
  verified: false,
});

// The pitch's state from its two records:
//
//   state  { v, made, n, seq, over, snap, hash, names?, cpu?, level? } | null
//          the latest match (v: the record's revision, which changes with every push)
//   kept   { v, made, n, snap, hash, cpu?, level?, sealed?, checked? } | null
//          the kept replay of the last finished match (v: when it ended), only when
//          both its halves are in (the replay and its final snapshot); `checked` the
//          verdict on its result
//
//   { state: "none" }
//   { state: "playing", v, teams: { A, B }, turn, pieces }
//   { state: "over", v, teams, turn, winner: "A" | "B" | null, how, replay, pieces,
//     match: { n, hash }, reel: { wide } | null, computer: { side, level } | null,
//     verified }
//
// verified: the result is this match's verified kept replay's (`verified` above), and
// turn, winner, how and pieces are read from that replay's final snapshot; false, they
// are null (pieces empty) and the link says only that the match is over. A forged
// final snapshot never shows a winner.
//
//   { state: "waiting", v, host, pitch?, scene? }   a pitch made and not played since
//     (its `open` record, which the pitch server pushes when the pitch is made:
//     PROTOCOL.md "Pushes"); host its maker's name, or null when that is not a generated
//     name; pitch (3.0) the name the pitch was given, from its record (`place`: the api
//     judged it, typed or made), when it has one and its stakes are not pulled up; scene
//     that record's scene, beside a pitch
//
// A pitch with no record at all (made before the pitch server pushed `open`, or wiped)
// is "none" and the page keeps the site's own preview.
//
// computer: the side the computer played and its level, for a match of a person against
// it (a shared match, backend/api/API.md "share", or a pitch where one side was the
// computer); null otherwise.
//
// reel: the kept replay's finished highlight reel ({ wide: site path }), or null;
// shown beside this match's own kept replay (docs/REEL.md, backend/api/API.md "reel"),
// for as long as the record lives: a reel is a video and needs no engine.
//
// replay: true while this match's kept replay can be watched; false once it is past the
// replay window (src/replay/window.js, judged at `now`, epoch ms; without `now` the
// window is not applied), when the link shows the result alone.
export function pitchState({
  state = null,
  kept = null,
  reel = null,
  open = null,
  place = null,
  now = null,
} = {}) {
  const watchable = (own) => own && (now === null || replayOpen(kept?.v, now));
  // a pitch made after its last match (or with none): waiting, and who made it
  const waiting =
    !state?.sealed && !kept?.sealed && openOf(open, state, kept, place);
  if (waiting) return waiting;
  const shown = state ? fromSnap(state.snap, state.names) : null;
  if (shown) {
    const v = finite(state.v) ? state.v : 0;
    if (state.over === true || shown.over) {
      const checked = sameMatch(kept, state) && verified(kept);
      const own = checked ? fromSnap(kept.snap, state.names) : null;
      return withBot({
        ...(own ? { ...own, verified: true } : unverified(shown)),
        state: "over",
        v,
        ...withReel(
          sameMatch(kept, state),
          watchable(sameMatch(kept, state)),
          reel,
        ),
        match: { n: state.n ?? null, hash: state.hash ?? null },
        computer: computerOf(state),
      });
    }
    return { ...shown, state: "playing", v };
  }
  const last = kept ? fromSnap(kept.snap, kept.names) : null;
  if (last)
    return withBot({
      ...(verified(kept) ? { ...last, verified: true } : unverified(last)),
      state: "over",
      v: finite(kept.v) ? kept.v : 0,
      ...withReel(true, watchable(true), reel),
      match: { n: kept.n ?? null, hash: kept.hash ?? null },
      computer: computerOf(kept),
    });
  return { state: "none" };
}

// A pitch made (its `open` record: { made, host }) and not yet played since: { state:
// "waiting", v, host }, the host's name only when it is a generated player name or (pitch
// server 30 on) the typed name of the host's signed card: the api judged it before
// signing the card, so it is held here to the outline and the never-fine words alone
// (Jamie, 2026-12-10: account holders are their own name everywhere).
export const hostShown = (host) =>
  typeof host === "string" &&
  (NAMES.passes("player", host) || typedShown(host));

function openOf(open, state, kept, place) {
  if (!open || !finite(open.made)) return null;
  const later = (m) => !m || !finite(m.made) || open.made > m.made;
  if (!later(state) || !later(kept)) return null;
  const host = hostShown(open.host) ? open.host : null;
  const pitch = placeName(place);
  // its scene (3.0 polish, the Join board's "What the friend gets"): the card's ground
  // and the description's word, from the record while its stakes are in
  const scene = pitch && SCENE_WORDS[place?.scene] ? place.scene : null;
  return {
    state: "waiting",
    v: open.made,
    host,
    ...(pitch ? { pitch } : {}),
    ...(scene ? { scene } : {}),
  };
}

// A pitch's own name from its record (3.0, backend/api/social.mjs: the api judged it
// before keeping it), else its tag (Jamie, 2026-12-10: a pitch is known by its tag or a
// name given to it, never a spun one: backend/pitch-shown.mjs), or null: neither,
// pulled up (`faded`), or not text a card can show (one line, at most 40 characters).
export function placeName(place) {
  if (!place || Number.isSafeInteger(place.faded)) return null;
  const t = shownPitchName(place.name);
  if (
    typeof t === "string" &&
    t.trim() === t &&
    t.length >= 1 &&
    t.length <= 40 &&
    !/[\p{Cc}\p{Cf}]/u.test(t)
  )
    return t;
  return typeof place.tag === "string" && TAG.test(place.tag)
    ? place.tag
    : null;
}

// A scene's name as a player reads it (src/render/scenes.js sceneName, which this
// function does not bundle: tests/pages/pages.test.mjs holds the two the same).
export const SCENE_WORDS = {
  day: "Park",
  beach: "Beach",
  night: "Camping",
  neon: "Techno",
  minnesota: "Minnesota",
  tournament: "Tournament",
  bw: "Black & White",
  court: "Court",
  mars: "Mars",
  snow: "Snow",
};

const LEVELS = ["beginner", "club", "pro"];

// The side the computer played, alone, and its level: `cpu` "A" or "B", `level`.
function computerOf(m) {
  const side = m?.cpu;
  if (side !== "A" && side !== "B") return null;
  return { side, level: LEVELS.includes(m.level) ? m.level : null };
}

// A state whose computer side carries the engine's "Computer" shows it as "<Level> Bot"
// (backend/bot-name.mjs): on the page, its share card, the embed and the result.
function withBot(s) {
  const c = s.computer;
  if (!c || !s.teams) return s;
  return {
    ...s,
    teams: { ...s.teams, [c.side]: botTeam(s.teams[c.side], c.level) },
  };
}

const withReel = (own, replay, reel) => ({
  replay,
  // this match's replay was kept and is past the window: the link shows the result
  ...(own && !replay ? { expired: true } : {}),
  reel:
    own && reel && typeof reel.wide === "string" ? { wide: reel.wide } : null,
});

// A finished match's result as its link shows it once the replay has expired: the
// team names (each checked, as on the card), the winner, the turn it ended on, how,
// and the computer's side and level. `kept`: { v, made, n, snap, hash, cpu?, level?,
// sealed?, checked? } (the api's kept replay). The winner, turn and how are null
// unless the result is verified. Null when the snapshot shows no finished match.
export function resultOf(kept) {
  const s = pitchState({ kept });
  if (s.state !== "over") return null;
  return {
    teams: s.teams,
    winner: s.winner,
    turn: s.turn,
    how: s.how,
    computer: s.computer,
  };
}

// The kept replay's highlight reel, when it is done and is this replay's (the same
// version): { wide } or null. Anything that fails is no reel.
async function readReel(item, code, keptV) {
  try {
    const r = await item(`pitch#${code}`, "reel", [
      "v",
      "state",
      "wide",
      "exp",
    ]);
    if (!r || r.state !== "done" || r.v !== keptV) return null;
    return reelPath(r.wide, code)?.format === "wide" ? { wide: r.wide } : null;
  } catch {
    return null;
  }
}

const unzip = (z) => gunzipSync(Buffer.from(z)).toString();

// What pitchState needs of one pitch, through item(pk, sk, fields), a GetItem that
// answers null for an item missing or expired (backend/pages/main.mjs): the state,
// and beside a finished match (or with no state) the kept replay's small fields, and
// beside this match's own replay its reel. A match in play costs one read.
// An item as the reader keeps it (backend/pages/main.mjs), `now` in epoch seconds: one
// whose `exp` has passed is gone (DynamoDB deletes it late). A pitch's record (`place`,
// 3.0) lasts and has no `exp`, so its read asks for none: it is kept as it comes.
export function liveItem(sk, item, now) {
  if (!item) return null;
  if (sk === "place")
    return item.exp === undefined || item.exp > now ? item : null;
  return item.exp > now ? item : null;
}

// The page's load(code) over the two tables: `get(table, { pk, sk }, fields)` reads one
// item. The pitch's state, open record, replays and reels are in `table` (the pitches
// table); its record, sk "place", in `accounts` (the api's accounts table). Without
// `accounts` the pitch has no record here and previews unnamed.
export function pitchLoader({
  get,
  table,
  accounts = null,
  now = () => Date.now() / 1000,
}) {
  const reader = (t) => async (pk, sk, fields) =>
    liveItem(sk, await get(t, { pk, sk }, fields), now());
  const item = reader(table);
  const place = accounts ? reader(accounts) : async () => null;
  return (code) => readPitch(item, code, { place });
}

// `place` reads the pitch's record (sk "place"), which the api keeps in the accounts
// table, not the pitches table `item` reads (main.mjs ACCOUNTS_TABLE); one reader for
// both where one store holds everything (the api's tests).
export async function readPitch(item, code, { place: placeItem = item } = {}) {
  const pk = `pitch#${code}`;
  const st = await item(pk, "state", [
    "sealed",
    "rev",
    "made",
    "n",
    "seq",
    "over",
    "z",
    "hash",
    "names",
    "cpu",
    "level",
    "exp",
  ]);
  const state = st
    ? {
        ...(st.sealed && { sealed: true }),
        v: st.rev,
        made: st.made,
        n: st.n,
        seq: st.seq,
        over: st.over === true,
        snap: unzip(st.z),
        hash: st.hash ?? null,
        names: st.names ?? null,
        cpu: st.cpu ?? null,
        level: st.level ?? null,
      }
    : null;
  if (state && pitchState({ state }).state === "playing") return { state };
  // No match in play: the pitch's `open` record (who made it) may be newer than what
  // is retained. A finished match's state and replay live a year, so a code idle-wiped
  // 30 days after its last match and used again would keep showing the old final
  // until its new pitch's first start; an `open` for a later `made` wins (openOf).
  // `open` is read beside the kept replay, in the same round trip: a match in play
  // costs the one read it always did; a finished pitch, or one with nothing on it, one
  // GetItem more than before (state, then open and replay together, then a reel), at
  // no more waiting. (An in-play state is not retained under a reused code: it
  // expires 48 hours after its last push, and the pitch is wiped only 30 days after
  // its last change.)
  const [op, kp, pl] = await Promise.all([
    item(pk, "open", ["made", "host", "exp"]),
    item(pk, "replay", [
      "v",
      "made",
      "n",
      "s",
      "hash",
      "cpu",
      "level",
      "exp",
      "sealed",
      "checked",
    ]),
    // the pitch's record (3.0): its name and tag, unless its stakes are pulled up
    placeItem(pk, "place", ["name", "faded", "tag", "scene"]),
  ]);
  const open = op ? { made: op.made, host: op.host ?? null } : null;
  const place = pl
    ? {
        name: pl.name ?? null,
        faded: pl.faded ?? null,
        tag: pl.tag ?? null,
        scene: pl.scene ?? null,
      }
    : null;
  const kept =
    kp && kp.v && kp.s
      ? {
          ...(kp.sealed && { sealed: true }),
          v: kp.v,
          made: kp.made,
          n: kp.n,
          snap: unzip(kp.s),
          hash: kp.hash ?? null,
          cpu: kp.cpu ?? null,
          level: kp.level ?? null,
          checked: kp.checked ?? null,
        }
      : null;
  if (pitchState({ state, kept, open, place }).state === "waiting")
    return { state, kept, open, place };
  const own = pitchState({ state, kept }).replay; // this match's own (no window)
  return {
    state,
    kept,
    open,
    reel: own ? await readReel(item, code, kept.v) : null,
  };
}

// What a snapshot shows; `names` ({ A, B } from the match's start info) only where
// the snapshot has none.
function fromSnap(snapText, names) {
  const s = parse(snapText);
  const g = s?.save?.game;
  if (!g || typeof g !== "object") return null;
  const side = (k) => {
    const t = g.teams?.[k];
    const n = Array.isArray(t?.players) ? t.players.length : 1;
    return teamName(
      name(t?.name ?? names?.[k], ""),
      n,
      `Team ${k}`,
      names?.[k] ?? null,
    );
  };
  const teams = { A: side("A"), B: side("B") };
  return {
    teams,
    turn: Number.isInteger(g.turn) ? g.turn : 1,
    over: g.phase === "over",
    winner: g.winner === "A" || g.winner === "B" ? g.winner : null,
    how: typeof g.how === "string" ? g.how : null,
    pieces: piecesOf(s),
    // the scene the match is drawn in (its start's options, engine 0.9 on): the
    // card's ground follows it
    scene: sceneOf(s?.opts?.scene),
    surface: s?.opts?.surface,
  };
}

// A scene id as the card draws it (src/site/art.mjs CARD_GROUNDS), else the day.
const sceneOf = (id) =>
  typeof id === "string" && /^[a-z0-9-]{1,24}$/.test(id) ? id : "day";

// The pieces on the ground, in world metres (y = 0 Team A's baseline, y = 8 Team
// B's; x across): { kind: "kubb" | "king" | "baton", x, y, standing, ax, ay },
// (ax, ay) a fallen piece's long axis. Kubbs knocked down this turn lie where they
// fell; a finished match shows its final position, the king down when the match
// ended on him.
export function piecesOf(snap) {
  const g = snap?.save?.game;
  if (!g) return [];
  const debris = snap.save.debris || {};
  const list = Array.isArray(debris.list) ? debris.list : [];
  const exact =
    debris.exact && !Array.isArray(debris.exact) ? debris.exact : {};
  const lying = new Map(list.map((p) => [p?.id, p]));
  const fallen = new Set(["batons", "over"]);
  const axis = (q) => ({
    ax: 2 * (q.qx * q.qz + q.qw * q.qy),
    ay: 2 * (q.qy * q.qz - q.qw * q.qx),
  });
  const quat = (q) => ["qw", "qx", "qy", "qz"].every((k) => finite(q?.[k]));
  const out = [];
  const at = (kind, id, pose, standing) => {
    const d = lying.get(id) || exact[id];
    if (!standing && d && finite(d.x) && finite(d.y))
      return out.push({
        kind,
        x: d.x,
        y: d.y,
        standing: false,
        ...(quat(d) ? axis(d) : { ax: 0, ay: 1 }),
      });
    const e = exact[id];
    const p = e && finite(e.x) && finite(e.y) ? e : pose;
    if (!p || !finite(p.x) || !finite(p.y)) return;
    const a = finite(pose?.angle) ? pose.angle : 0;
    out.push({
      kind,
      x: p.x,
      y: p.y,
      standing,
      ax: Math.sin(a),
      ay: Math.cos(a),
    });
  };
  for (const k of Object.values(g.kubbs || {})) {
    if (!k || typeof k !== "object") continue;
    if (k.where === "pitch")
      at("kubb", k.id, k.pose, k.pose?.standing !== false);
    else if (k.where === "hand" && fallen.has(g.phase))
      at("kubb", k.id, k.pose, false);
  }
  const kingDown =
    g.phase === "over" && typeof g.how === "string" && /^king/.test(g.how);
  if (g.king?.pose)
    at(
      "king",
      "king",
      g.king.pose,
      !kingDown && g.king.pose.standing !== false,
    );
  for (const p of list)
    if (p?.kind === "baton" && finite(p.x) && finite(p.y))
      out.push({
        kind: "baton",
        x: p.x,
        y: p.y,
        standing: false,
        ...(quat(p) ? axis(p) : { ax: 0, ay: 1 }),
      });
  return out;
}

// The pieces as a pitch waiting for players sets them out: five kubbs on each
// baseline, the king in the middle.
export function setOut() {
  const out = [{ kind: "king", x: 0, y: 4, standing: true, ax: 0, ay: 1 }];
  for (const y of [0, 8])
    for (const x of [-2, -1, 0, 1, 2])
      out.push({ kind: "kubb", x, y, standing: true, ax: 0, ay: 1 });
  return out;
}

const turns = (n) => `${n} ${n === 1 ? "turn" : "turns"}`;

// The preview's words. Null for a pitch with nothing to say (no room): the page
// keeps the site's own.
export function previewOf(s) {
  if (!s || s.state === "none") return null;
  // a pitch with a name of its own (3.0) is that name, and says who sent it and its
  // scene (the 3.0 polish's Join board, "What the friend gets": "Kelp Cove", "Sam
  // invites you · Beach"); never its PIN or its code
  if (s.state === "waiting" && s.pitch) {
    const invites = s.host ? `${s.host} invites you` : null;
    const scene = SCENE_WORDS[s.scene] ?? null;
    return {
      title: s.pitch,
      description:
        [invites, scene].filter(Boolean).join(" · ") ||
        "Waiting for players. Join the pitch.",
      line: invites ?? "Is waiting for players",
      host: s.pitch,
      teams: null,
      alt: `${s.pitch}${invites ? `, ${invites}` : ""}: a Kubb pitch from above, set out`,
    };
  }
  if (s.state === "waiting")
    return s.host
      ? {
          title: `${s.host} is waiting for players · ${SITE_NAME}`,
          description: "Waiting for players. Join the pitch.",
          line: "Is waiting for players",
          host: s.host,
          teams: null,
          alt: `${s.host} is waiting for players: a Kubb pitch from above, set out`,
        }
      : {
          title: `A pitch waiting for players · ${SITE_NAME}`,
          description: "Waiting for players. Join the pitch.",
          line: "Waiting for players",
          teams: null,
          alt: "A Kubb pitch from above, set out and waiting for players",
        };
  const vs = `${s.teams.A} vs ${s.teams.B}`;
  if (s.state === "playing")
    return {
      title: `${vs} · ${SITE_NAME}`,
      description: `In play: turn ${s.turn}`,
      line: `In play · turn ${s.turn} · tap to watch`,
      teams: s.teams,
      alt: `${vs}, in play at turn ${s.turn}: the pitch from above as it stands`,
    };
  if (s.verified === false)
    return {
      title: `${vs} · ${SITE_NAME}`,
      description: `The match is over.${s.replay ? " Watch the replay." : ""}${s.reel ? " Watch the highlights." : ""}`,
      line: `Over${s.replay ? " · tap to watch" : ""}`,
      teams: s.teams,
      alt: `${vs}, the match is over: a Kubb pitch from above`,
    };
  const won = s.winner ? s.teams[s.winner] : null;
  const result = won
    ? againstComputer(s) || `${won} won, 1 to 0, in ${turns(s.turn)}.`
    : `Over after ${turns(s.turn)}.`;
  return {
    title: `${vs} · ${SITE_NAME}`,
    description: `Final: ${result}${s.replay ? " Watch the replay." : ""}${s.reel ? " Watch the highlights." : ""}`,
    line: `${won ? `${won} won` : "Over"} · ${turns(s.turn)}${s.replay ? " · tap to watch" : ""}`,
    teams: s.teams,
    alt: `${vs}, final: ${result} The pitch from above as the match ended`,
  };
}

// A match against the computer says so, naming the bot by its level (docs/REEL.md "Links
// and share tags"; the computer's side is "<Level> Bot", withBot): "Mighty Maple won,
// against Club Bot, in 9 turns." or "Pro Bot won, against Mighty Maple, in 9 turns." A
// computer side under a name of its own keeps it, with the bot beside it: "Lucky Larch
// (Club Bot) won, against Mighty Maple, in 9 turns." Null for any other match.
function againstComputer(s) {
  const c = s.computer;
  if (!c || !s.winner) return null;
  const bot = botName(c.level);
  const said = (k) =>
    k === c.side && s.teams[k] !== bot ? `${s.teams[k]} (${bot})` : s.teams[k];
  return `${said(s.winner)} won, against ${said(s.winner === "A" ? "B" : "A")}, in ${turns(s.turn)}.`;
}

// The image's inputs (src/site/art.mjs pitchCardImage) for a state.
export function cardOf(s) {
  const p = previewOf(s);
  if (!p) return null;
  return {
    teams: p.teams,
    host: p.host ?? null,
    line: p.line,
    pieces: s.state === "waiting" ? setOut() : s.pieces,
    scene: s.scene ?? "day",
    surface: s.surface,
  };
}

// The quiet line an embed shows when there is no replay to play.
export function finalLine(s) {
  if (s?.state !== "over") return null;
  if (s.verified === false) return "Match over";
  const won = s.winner ? s.teams[s.winner] : null;
  const lost = s.winner ? s.teams[s.winner === "A" ? "B" : "A"] : null;
  return won ? `Final: ${won} 1, ${lost} 0` : `Final, after ${turns(s.turn)}`;
}

// JSON safe inside a <script type="application/json"> element: "<" written as its
// JSON escape so no value can close the element.
const LT = `${String.fromCharCode(92)}u003c`;
export const jsonBlock = (value) => JSON.stringify(value).replace(/</g, LT);

// The state an embed's client starts from (src/embed/embed.js): nothing
// but what the preview says.
export function embedState(s, code) {
  return {
    code,
    state: s?.state ?? "none",
    teams: s?.teams ?? null,
    turn: s?.turn ?? null,
    final: finalLine(s),
    // its kept replay is past the window (src/replay/window.js): the result alone
    expired: s?.expired === true,
    // a finished match: which one, so an older kept replay is not played for it
    match: s?.state === "over" ? (s.match ?? null) : null,
  };
}

// Safari's Smart App Banner for a pitch's page (Apple's "Promoting apps with Smart App
// Banners"): the app's id, and as its argument the pitch's own link, nothing else (no
// query: the cache key has none, and the app joins from the plain link as from the
// kiosk's QR code). Safari hands the argument to the app when the banner's Open is
// tapped (the app's onOpenURL, which takes a pitch's link: throwingwood-ios PitchLink).
// The argument stays https://throwingwood.com/p/<code>, which every released app takes
// (a browser is sent on to the game's host); move it to PLAY_ORIGIN once the apps in
// people's hands read play.throwingwood.com links.
// The static page (src/site/pages.mjs) carries no banner: it is also every solo match
// and every new pitch at a fresh code, where the browser is the game.
export const appBannerTag = (code) =>
  `<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}, app-argument=${ORIGIN}/p/${code}">`;

const metaRe = (attr, key) =>
  new RegExp(`<meta ${attr}="${key}" content="[^"]*">`);

// Every replacement is a function, so a "$&" in a team name stays literal.
// The page's head with this pitch's preview: title, description, og:*, and the
// image at /og/<code>.png (v: the state's revision, so a changed pitch is a new
// image to a service that caches by URL; a finished match not yet verified adds "-u",
// so its image is a new one once its result is). With `embed`, the state block too.
export function injectPreview(html, { code, s, path, embed = false }) {
  const p = previewOf(s);
  let out = html;
  if (p) {
    const v = s.v ? `${s.v}${s.verified === false ? "-u" : ""}` : "";
    const image = `${PLAY_ORIGIN}/og/${code}.png${v ? `?v=${v}` : ""}`;
    const set = (attr, key, value) => {
      out = out.replace(
        metaRe(attr, key),
        () => `<meta ${attr}="${key}" content="${esc(value)}">`,
      );
    };
    out = out.replace(
      /<title>[^<]*<\/title>/,
      () => `<title>${esc(p.title)}</title>`,
    );
    set("name", "description", p.description);
    set("property", "og:title", p.title);
    set("property", "og:description", p.description);
    set("property", "og:image", image);
    set("property", "og:image:alt", p.alt);
    set("name", "twitter:image", image);
    out = out.replace(
      /<meta property="og:image" /,
      (tag) =>
        `<meta property="og:url" content="${PLAY_ORIGIN}${path}">\n${tag}`,
    );
    // A finished reel: the wide MP4 for services that play a video in the card. The
    // image stays for those that do not. The embed is a player already: no video.
    if (!embed && s.reel?.wide) {
      const video = `${PLAY_ORIGIN}${s.reel.wide}`;
      const tags = [
        ["og:video", video],
        ["og:video:secure_url", video],
        ["og:video:type", "video/mp4"],
        ["og:video:width", "1920"],
        ["og:video:height", "1080"],
      ]
        .map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`)
        .join("\n");
      out = out.replace(
        metaRe("property", "og:image:alt"),
        (tag) => `${tag}\n${tags}`,
      );
    }
  }
  // A pitch that is there (made, in play or over) offers the app; a code with nothing
  // on it is a solo match or a host's new pitch, and the embed is in another site's
  // frame, where Safari shows no banner anyway.
  if (!embed && CODE.test(code) && s && s.state !== "none")
    out = out.replace(
      /<meta name="viewport" [^>]*>/,
      (tag) => `${tag}\n${appBannerTag(code)}`,
    );
  if (embed)
    out = out.replace(
      "</head>",
      () =>
        `<script type="application/json" id="kubb-pitch">${jsonBlock(embedState(s, code))}</script>\n</head>`,
    );
  return out;
}
