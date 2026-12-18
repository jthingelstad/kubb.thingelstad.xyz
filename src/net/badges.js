// Badges on the web (Throwing Wood 2.1, behind socialOn("badges"): src/net/social.js;
// the plan's "Badges", Jamie, 2026-12-08). The rules are the engine's (badges.*, the
// engine's docs/BADGES.md); the api keeps the counts (backend/api/API.md "Badges"). This
// is what the page needs for the badge moment at a match's end:
//
//   const b = badgesApi({ base })
//   await b.mine()                      { badges, levels }, or null signed out
//   await b.claim({ pitch, n, proof })  { claimed, pending, ... } (the api's answer)
//   await seatProof(code, n, key)       the proof of a seat (sha256 hex of
//                                       "throwing-wood seat <code> <n> <key>")
//   knownFrom(answer)                   { <id>: [count, level] } from mine()'s answer or
//                                       a card's `badges`
//   await momentSelf(b, signedIn)       { guest, mine } for the person on this device, or
//                                       null when it cannot be told (no moment then)
//   await badgeMoment({ call, inputs, where, date, players, facts? })
//       -> [{ side, seat, name, me, guest, king, changes, after }]
//       the match's facts on its own engine (`call(method, args)`, maybe a worker's;
//       `facts`, the answer of that call begun earlier, when given: factsAhead),
//       each person seat's badges before (`players[i].known`, {} for a guest) and after
//       this match, and what changed (badges.diff). Bots sit out.
//
// What is new is worked out here, at once, with no wait for the server: the badges the
// match's own facts add up (Throws and Matches: sums and counts of matches) on top of
// the counts the player is known to have. The badges counted across matches and cards
// (Together, Rhythm and range) are the api's alone: they show from the next list load.
// The server's count wins wherever they differ, and a level once shown never goes.
import { apiCall, ApiError } from "./api.js";
import { reads } from "./read-cache.js";

export const LEVEL_NAMES = {
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
  // a badge with one level (the served list's event, first and build badges)
  one: "Got it",
};
const LEVELS = ["beginner", "club", "pro"];
// a level's rank: 1 to 3, a one-level badge's "one" 1, anything else 0
const rankOf = (l) => (l === "one" ? 1 : LEVELS.indexOf(l) + 1);
// the families a match's own facts add up (the engine's badges.DEVICE_FAMILIES too)
const LOCAL_FAMILIES = new Set(["throws", "matches"]);
// Badges the moment never adds this match to: a count that is not a sum of matches.
// Win streak (engine 2.1.2) is the most wins in a row across every match the api keeps,
// which this one match cannot tell: the api counts it, and the profile shows it.
const NOT_ADDED = new Set(["winStreak"]);

export function badgesApi({ base, fetch = globalThis.fetch }) {
  const call = (call, opts = {}) =>
    apiCall({ base, call, fetch, credentials: "same-origin", ...opts });
  return {
    // { cached: true, onFresh }: the kept answer at once (src/net/read-cache.js);
    // the badge moment never asks for it, its "before" is the api's own
    async mine({ cached = false, onFresh = null, cache = reads() } = {}) {
      const ask = async () => {
        try {
          return await call("account/badges");
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account/badges", ask, { onFresh, wait: !cached });
    },
    claim({ pitch, n, proof, forAccount }) {
      return call("account/claim", { body: { pitch, n, proof, forAccount } });
    },
  };
}

// Who the badge moment's person on this device is: the api's badges answer (mine():
// null signed out there, a guest), with the account state (src/game/profile.js
// profileSignedIn: true, false or null not known) for when it fails. mine() is always
// asked, since a sign-in since the page loaded (SIGN IN TO KEEP THESE) leaves the
// account state behind. Known signed in or not known, it is asked again once if it
// fails, and a call that fails twice is null: the caller shows no moment, so a
// signed-in player is never told "Sign in to keep these" because the badges call was
// slow or failed. Known signed out, a failed call is a guest's moment.
export async function momentSelf(b, signedIn, { tries = 2 } = {}) {
  const n = signedIn === false ? 1 : tries;
  for (let i = 0; i < n; i++) {
    try {
      const mine = await b.mine();
      return { guest: !mine, mine: mine ?? null };
    } catch {
      // asked again, then no moment
    }
  }
  return signedIn === false ? { guest: true, mine: null } : null;
}

const hex = (buf) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function seatProof(
  code,
  n,
  key,
  subtle = globalThis.crypto?.subtle,
) {
  const text = `throwing-wood seat ${code} ${n} ${key}`;
  return hex(await subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

// { id: [count, level 0..3] } from the api's list or a card's badges.
export function knownFrom(x) {
  const out = {};
  if (!x || typeof x !== "object") return out;
  if (Array.isArray(x.badges)) {
    for (const b of x.badges)
      if (typeof b?.id === "string")
        out[b.id] = [
          Number.isSafeInteger(b.count) ? b.count : 0,
          rankOf(b.level),
        ];
    return out;
  }
  for (const [id, v] of Object.entries(x))
    if (Array.isArray(v) && v.length === 2) out[id] = [v[0] | 0, v[1] | 0];
  return out;
}

// the engine's own badges only: the served list's others are the api's to count
const levelMap = (known, defs) => {
  const out = {};
  for (const [id, [, l]] of Object.entries(known))
    if (defs.has(id) && l >= 1 && l <= 3) out[id] = LEVELS[l - 1];
  return out;
};

// The level a count reaches on a badge of the list ({ beginner, club, pro } counts).
const reached = (levels, n) => {
  let l = 0;
  LEVELS.forEach((name, i) => {
    if (Number.isFinite(levels?.[name]) && n >= levels[name]) l = i + 1;
  });
  return l;
};

// "Triple, Club"
export const changeWords = (c) => `${c.name}, ${LEVEL_NAMES[c.to] ?? c.to}`;

// The best of a pitch's match is a game of, as badges.facts takes it (`series`: the
// engine's session/badgefacts.lua; the api builds the same from the keep push, API.md
// "Badges"): { of, games: [{ n, win }] }, the games before match `n` as the pitch's
// document has them and this one's winner last, or null without a series (a 2.0 host's
// best of on engine 1.13). No badge reads it since engine 2.1.2 (Win streak took Best
// of five's place); the facts still carry it, as the api's do.
export function momentSeries(docSeries, n, win) {
  const sr = docSeries;
  if (!sr || typeof sr !== "object" || !Number.isInteger(sr.of)) return null;
  if (!Array.isArray(sr.games)) return null;
  const before = sr.games
    .filter(
      (g) =>
        g &&
        typeof g === "object" &&
        (g.win === "A" || g.win === "B") &&
        g.n !== n,
    )
    .map((g) => ({ n: g.n, win: g.win }));
  const games = [
    ...before,
    ...(win === "A" || win === "B" ? [{ n, win }] : []),
  ];
  return { of: sr.of, games: games.slice(-7) };
}

export async function badgeMoment({
  call,
  inputs,
  where,
  date,
  players = [],
  facts: ahead = null,
}) {
  // the match played again: the slow part, maybe begun already (factsAhead)
  const facts = await (ahead ??
    call("badges.facts", { ...inputs, where, date }));
  if (facts?.ok !== true) return [];
  const list = await call("badges.list", {});
  const defs = new Map((list?.badges ?? []).map((d) => [d.id, d]));
  const out = [];
  for (const rec of facts.seats ?? []) {
    if (!rec || rec.bot || rec.kid) continue;
    // a player with no seat named stands for the one person on a device
    const p =
      players.find((x) => x.side === rec.side && x.seat === rec.seat) ??
      players.find((x) => x.side == null) ??
      {};
    const known = p.known ?? {};
    const own = await call("badges.count", { matches: [rec] });
    const after = { ...known };
    for (const b of own?.badges ?? []) {
      const def = defs.get(b.id);
      if (
        !def ||
        !LOCAL_FAMILIES.has(def.family) ||
        NOT_ADDED.has(b.id) ||
        !(b.count > 0)
      )
        continue;
      const [had, lvl] = known[b.id] ?? [0, 0];
      const n = had + b.count;
      after[b.id] = [n, Math.max(lvl, reached(def.levels, n))];
    }
    const diff = await call("badges.diff", {
      before: levelMap(known, defs),
      after: levelMap(after, defs),
    });
    out.push({
      side: rec.side,
      seat: rec.seat,
      name: p.name ?? rec.name,
      king: p.king ?? null,
      me: !!p.me,
      guest: !!p.guest,
      changes: diff?.changes ?? [],
      // the counts with this match added ({ id: [count, level] }): the moment's bars
      after,
    });
  }
  // yours first, then the rest in their seats' order
  out.sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0));
  return out;
}

// The day a match was played, as the engine dates facts ("YYYY-MM-DD", UTC, as the api
// dates them).
export const todayUtc = (now = Date.now()) =>
  new Date(now).toISOString().slice(0, 10);
