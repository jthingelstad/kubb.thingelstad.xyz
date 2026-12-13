import { playerTarget } from "./tags.mjs";
import { isObject } from "./checks.mjs";
import { matchInfo } from "./push.mjs";
import { NAMES } from "../pitch-server/names.mjs";
import { once, receipt, openGate, closed } from "./social-writes.mjs";

// ---------- friends and the games log (the 3.0 polish) ----------
//
// Friends are the accounts you have shared a game with, on any side (Jamie,
// 2026-12-11): each pair of seat accounts in a kept game adds one to both of their
// `with#` rows. A watcher is not a friend. The games log is a row a game for each
// account in it (API.md "Your games"): a seat on a pitch's game (a `keep`, or a guest
// seat claimed after signing in), a signed-in match on one device (the Backyard: the
// `game` call), or a game watched (a keep's `watched`). Its seats hold account ids, a
// guest's generated name or a bot's level, never a card: names are read when the log is.

export const ACCT = /^[A-Za-z0-9_-]{16}$/;
export const LEVEL_IDS = Object.freeze(["beginner", "club", "pro"]);
export const pad = (x, n) => String(x).padStart(n, "0");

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
export async function logGame(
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
    else await store.put(next, { ifAbsent: true, guard: openGate(id) });
  }
  if (!only)
    for (const id of watched)
      if (!sideOf.has(id))
        await store.put(row(id, "watched", null), {
          ifAbsent: true,
          guard: openGate(id),
        });
  // friends: every pair once (`only`: the pairs with these accounts alone, for a
  // claimed seat, whose other pairs were counted when they were made)
  const ids = [...sideOf.keys()];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = [ids[i], ids[j]].sort();
      if (only && !only.includes(a) && !only.includes(b)) continue;
      // The pair and both counters are indivisible, including guest claims.
      const friend = (x, y) => ({
        pk: `acct#${x}`,
        sk: `with#${y}`,
        add: { games: 1 },
        set: { last: at, ...(tagOf.get(y) ? { tag: tagOf.get(y) } : {}) },
      });
      await once(
        store,
        receipt(code, made, n, at),
        `pair#${a}#${b}`,
        [friend(a, b), friend(b, a)],
        [a, b],
      );
    }
}

// A claim's rewrite of a log row: merged with the row that is there, never losing a
// seat account another claim wrote or a result the verify wrote, by a revision each
// write moves on (claims at once retry; a few tries, then the caller retries).
async function mergeLogRow(store, next) {
  const { pk, sk } = next;
  const id = pk.slice(5);
  for (let tries = 0; tries < 5; tries++) {
    if (await closed(store, id)) return;
    const had = await store.get(pk, sk);
    if (!had) {
      if (
        await store.put(
          { ...next, rev: 1 },
          { ifAbsent: true, guard: openGate(id) },
        )
      )
        return;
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
      rev ? { equals: { rev } } : { ifPresent: true, missing: ["rev"] },
    );
    if (done) return;
  }
  throw new Error("log row changed during claim");
}
