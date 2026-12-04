// A pitch's games (Jamie, 2026-12-04): every match on a pitch is a game of its own,
// with its own replay at `/p/<code>#<n>`. The api lists a pitch's finished games on
// every replay answer (backend/api/API.md "replay": `games`); this file reads that
// list, the fragment and the link. A fragment never reaches a server, so a link's
// preview shows the pitch; the page opens game n's replay.
//
//   gameInHash("#2")                 -> 2 (null for anything else)
//   gameLink(origin, code, 2)        -> "https://play.throwingwood.com/p/<code>#2"
//   gameLines(answer, names)         -> [{ n, v, winner, turn, names: { A, B } }]
//   gameWords(line)                  -> "Game 2 · Lucky Larch won · 18 turns"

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
