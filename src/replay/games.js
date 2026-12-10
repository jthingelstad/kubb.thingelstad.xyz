// A pitch's games (Jamie, 2026-12-04): every match on a pitch is a game of its own,
// with its own replay at `/p/<code>#<n>`. The api lists a pitch's finished games on
// every replay answer (backend/api/API.md "replay": `games`); this file reads that
// list, the fragment and the link. A fragment never reaches a server, so a link's
// preview shows the pitch; the page opens game n's replay.
//
//   gameInHash("#2")                 -> 2 (null for anything else)
//   gameLink(origin, code, 2)        -> "https://play.throwingwood.com/p/<code>#2"
//   gameLines(answer, names)         -> [{ n, v, winner, turn, names: { A, B }, tag }]
//                                       (tag: the game's, "#K7QM3RXT", or null: 3.0)
//   gameWords(line)                  -> "Game 2 · Lucky Larch won · 18 turns"

import { readTag } from "../net/tags.js";

export const MOST_GAMES = 9999; // the api's bound on a match number

export function gameInHash(hash) {
  const m = /^#([1-9][0-9]{0,3})$/.exec(hash ?? "");
  return m ? Number(m[1]) : null;
}

export const gameLink = (origin, code, n) =>
  `${origin}/p/${code}${n ? `#${n}` : ""}`;

// The api's lines, each checked: a whole number, an end time, a side or none, and
// names the engine passes (names: src/game/names.js; anything else is the side's
// default). Sorted by game, one line a game.
export function gameLines(answer, names = null) {
  const list = Array.isArray(answer?.games) ? answer.games : [];
  const seen = new Set();
  const out = [];
  for (const g of list) {
    if (!g || typeof g !== "object") continue;
    const n = g.n;
    if (!Number.isInteger(n) || n < 1 || n > MOST_GAMES || seen.has(n))
      continue;
    seen.add(n);
    const side = (k) => {
      const t = g.names?.[k];
      return typeof t === "string" && names?.teamPasses?.(t, 1)
        ? t
        : `Team ${k}`;
    };
    out.push({
      n,
      v: Number.isSafeInteger(g.v) && g.v > 0 ? g.v : null,
      winner: g.winner === "A" || g.winner === "B" ? g.winner : null,
      turn: Number.isInteger(g.turn) && g.turn > 0 ? g.turn : null,
      names: { A: side("A"), B: side("B") },
      tag: readTag(g.tag),
    });
  }
  return out.sort((a, b) => a.n - b.n);
}

const turnsWord = (t) => (t === 1 ? "1 turn" : `${t} turns`);

export function gameWords(line) {
  const parts = [`Game ${line.n}`];
  parts.push(line.winner ? `${line.names[line.winner]} won` : "Over");
  if (line.turn) parts.push(turnsWord(line.turn));
  return parts.join(" · ");
}

// ---------- evenings (2.1.2, No Games setting; the canvas's "A pitch over time") ----------
// Every START is one game, and the pitch keeps the evening's running score. A new
// evening starts when the lobby has been empty for an hour; the games' end times (`v`,
// the time each match ended) are what the page has, so an evening is a run of games
// with no more than an hour between one's end and the next's, and "tonight" is the last
// run while its last game ended under an hour ago.
//
//   evenings(lines)            -> [{ lines (newest first), wins: { A, B }, end }], newest first
//   tonight(lines, now)        -> { A, B } or null
//   tonightWords({ A, B })     -> "Tonight: Team A 2 · Team B 1"
//   streaks(lines)             -> Map(n -> run length): the game that ends a run of three
//                                 or more wins by one side in an evening, and its length

export const EVENING_GAP_MS = 60 * 60 * 1000;
export const STREAK_FROM = 3;

export function evenings(lines) {
  const sorted = [...(lines ?? [])].sort((a, b) => a.n - b.n);
  const out = [];
  let cur = null;
  let lastV = null;
  for (const line of sorted) {
    const v = line.v ?? null;
    if (!cur || (v !== null && lastV !== null && v - lastV > EVENING_GAP_MS)) {
      cur = { lines: [], wins: { A: 0, B: 0 }, end: null };
      out.push(cur);
    }
    cur.lines.push(line);
    if (line.winner === "A" || line.winner === "B") cur.wins[line.winner]++;
    if (v !== null) {
      lastV = v;
      cur.end = v;
    }
  }
  for (const e of out) e.lines.reverse();
  return out.reverse();
}

export function tonight(lines, now = Date.now()) {
  const last = evenings(lines)[0];
  if (!last || last.end === null || now - last.end > EVENING_GAP_MS)
    return null;
  return { ...last.wins };
}

export const tonightWords = (t) => `Tonight: Team A ${t.A} · Team B ${t.B}`;

export function streaks(lines) {
  const marks = new Map();
  for (const e of evenings(lines)) {
    let side = null;
    let run = 0;
    const inOrder = [...e.lines].reverse();
    inOrder.forEach((line, i) => {
      if (line.winner && line.winner === side) run++;
      else {
        side = line.winner;
        run = line.winner ? 1 : 0;
      }
      const next = inOrder[i + 1];
      const ends = !next || next.winner !== side;
      if (ends && run >= STREAK_FROM) marks.set(line.n, run);
    });
  }
  return marks;
}

// An evening's heading: "TONIGHT · TEAM A 2 · TEAM B 1", or its day's
// ("TUESDAY 8 DEC · TEAM A 4 · TEAM B 1").
export function eveningTitle(e, now = Date.now()) {
  const score = `TEAM A ${e.wins.A} · TEAM B ${e.wins.B}`;
  if (e.end !== null && now - e.end <= EVENING_GAP_MS)
    return `TONIGHT · ${score}`;
  if (e.end === null) return score;
  const day = new Date(e.end)
    .toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "short",
    })
    .replace(",", "")
    .toUpperCase();
  return `${day} · ${score}`;
}
