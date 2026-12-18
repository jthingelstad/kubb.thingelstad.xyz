// The Backyard (Throwing Wood 3.0 polish; the Backyard board, Jamie 2026-12-11): your own
// pitch on this device, you and bots only. It is the engine's match against the computer
// (src/main.js startSolo) with its two teams drawn as seats: Team A is you and 0 to 5
// bots, Team B 1 to 6 bots, each bot at its own level. SIDES makes the teams even; ADD A
// BOT may leave them one apart (the engine takes 1 to 6 a team, core/match.lua). No added players, no typed guest
// names, no signal needed.
//
//   lineupOf(saved)          { sides, A: [level], B: [level] } from the kept options
//   withSides(lineup, n)     the lineup at n a side (SIDES), bots added at the last level
//   addSide(lineup)          the team ADD A BOT seats on: the one with fewer players
//                            (you count on Team A), Team A when they are even
//   addBot(lineup, level)    a bot at `level` on that team; the other stays as it is
//   setBot(lineup, side, i, level)   LEVEL on a bot's seat
//   seatNames(lineup)        each bot's shown name, "Club Bot", "Club Bot 2" (core/botnames)
//   matchTeams(lineup, you)  the newMatch teams and `cpu`: 1 v 1 is the match it always
//                            was (Team B "Computer", cpu "B"); bigger sides seat each bot
//                            as a computer player ({ cpu: true, level })
//
// The lineup is kept with the solo options (prefs "solo": `bots`, with `computer` its
// Team B's first bot, so a page before 3.0 polish reads the same level).
export const SIDES = Object.freeze([1, 2, 3, 6]);
export const MAX_SIDE = 6;
const LEVELS = ["beginner", "club", "pro"];
const LEVEL_WORD = { beginner: "Beginner", club: "Club", pro: "Pro" };
const level = (v, fallback = "beginner") => (LEVELS.includes(v) ? v : fallback);
const clampSides = (n) =>
  Math.min(MAX_SIDE, Math.max(1, Math.floor(Number(n) || 1)));

// The lineup kept with the options, or a 1 v 1 against the kept computer level.
export function lineupOf(saved) {
  const computer = level(saved?.computer);
  const b = saved?.bots;
  if (b && Array.isArray(b.A) && Array.isArray(b.B) && b.B.length) {
    const B = b.B.slice(0, MAX_SIDE).map((v) => level(v, computer));
    const A = b.A.slice(0, MAX_SIDE - 1).map((v) => level(v, computer));
    return { sides: Math.max(B.length, A.length + 1), A, B };
  }
  return { sides: 1, A: [], B: [computer] };
}

// Both teams at `sides` seats: a seat added takes its team's last bot's level.
function fill({ sides, A, B }) {
  const n = clampSides(sides);
  const grow = (list, len, at) => {
    const out = list.slice(0, len);
    while (out.length < len) out.push(out.at(-1) ?? at);
    return out;
  };
  const b = grow(B, n, "club");
  return { sides: n, A: grow(A, n - 1, b[0]), B: b };
}

export const withSides = (lineup, n) => fill({ ...lineup, sides: n });

// ADD A BOT seats the bot on the team with fewer players, you counted on Team A, and on
// Team A when they are even. Six a team is the most.
export const addSide = (lineup) =>
  lineup.B.length < lineup.A.length + 1 ? "B" : "A";

export function addBot(lineup, lvl) {
  if (!canAdd(lineup)) return lineup;
  const side = addSide(lineup);
  const list = [...lineup[side], level(lvl)];
  const A = side === "A" ? list : lineup.A;
  const B = side === "B" ? list : lineup.B;
  return { sides: Math.max(A.length + 1, B.length), A, B };
}

export function setBot(lineup, side, i, lvl) {
  const list = [...lineup[side]];
  if (i < 0 || i >= list.length) return lineup;
  list[i] = level(lvl, list[i]);
  return { ...lineup, [side]: list };
}

export const canAdd = (lineup) =>
  lineup.A.length + 1 < MAX_SIDE || lineup.B.length < MAX_SIDE;

// The bots' names as the engine gives them (core/botnames, engine 3.0.3): the level's
// "Club Bot", then "Club Bot 2" for a second of the same level on the same side.
export function seatNames(lineup) {
  const named = (list) => {
    const seen = {};
    return list.map((v) => {
      seen[v] = (seen[v] ?? 0) + 1;
      const name = `${LEVEL_WORD[v]} Bot`;
      return seen[v] > 1 ? `${name} ${seen[v]}` : name;
    });
  };
  return { A: named(lineup.A), B: named(lineup.B) };
}

// The kept form (prefs "solo"): `bots` and `computer`, Team B's first bot.
export const keptLineup = (lineup) => ({
  computer: lineup.B[0],
  bots: { A: [...lineup.A], B: [...lineup.B] },
});

// The match's teams. `you` is { name, level, ...throwEntry }. 1 v 1 is exactly the match
// against the computer the web always made, so its records and replays read as before.
export function matchTeams(lineup, you) {
  if (lineup.A.length === 0 && lineup.B.length === 1)
    return {
      teams: {
        A: { name: you.name, players: [you] },
        B: {
          name: "Computer",
          players: [{ name: "Computer", level: lineup.B[0] }],
        },
      },
      cpu: "B",
      computer: lineup.B[0],
    };
  const names = seatNames(lineup);
  const seat = (side) => (v, i) => ({
    cpu: true,
    level: v,
    name: names[side][i],
  });
  return {
    teams: {
      // a side of several takes the engine's own team name: a player's name passes as
      // a team's only on a side of one (session/namecheck.lua), and a kept match is
      // checked again on RESUME
      A: { players: [you, ...lineup.A.map(seat("A"))] },
      B: { players: lineup.B.map(seat("B")) },
    },
    computer: lineup.B[0],
  };
}
