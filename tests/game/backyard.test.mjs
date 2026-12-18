// The Backyard's lineup (src/game/backyard.js): you and bots, kept with the solo
// options; 1 v 1 is exactly the match against the computer the web always made.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addBot,
  addSide,
  canAdd,
  keptLineup,
  lineupOf,
  matchTeams,
  seatNames,
  setBot,
  withSides,
} from "../../src/game/backyard.js";

const you = { name: "Mossy Myrtle", level: "club" };

test("a device with nothing kept plays one bot at the kept computer level", () => {
  assert.deepEqual(lineupOf(null), { sides: 1, A: [], B: ["beginner"] });
  assert.deepEqual(lineupOf({ computer: "pro" }), {
    sides: 1,
    A: [],
    B: ["pro"],
  });
  assert.deepEqual(lineupOf({ computer: "kid" }).B, ["beginner"]);
});

test("1 v 1 is the match it always was: Team B the computer, cpu B", () => {
  const m = matchTeams(lineupOf({ computer: "beginner" }), you);
  assert.deepEqual(m, {
    teams: {
      A: { name: "Mossy Myrtle", players: [you] },
      B: {
        name: "Computer",
        players: [{ name: "Computer", level: "beginner" }],
      },
    },
    cpu: "B",
    computer: "beginner",
  });
});

test("ADD BOT seats the team with fewer players, Team A when even; LEVEL changes one", () => {
  let l = lineupOf({ computer: "club" });
  assert.equal(addSide(l), "A");
  l = addBot(l, "pro");
  // even (you against one bot): Team A, and Team B stays as it is
  assert.deepEqual(l, { sides: 2, A: ["pro"], B: ["club"] });
  assert.equal(addSide(l), "B");
  l = addBot(l, "club");
  assert.deepEqual(l, { sides: 2, A: ["pro"], B: ["club", "club"] });
  assert.deepEqual(seatNames(l), {
    A: ["Pro Bot"],
    B: ["Club Bot", "Club Bot 2"],
  });
  // kept uneven, read back uneven
  const two = addBot(l, "beginner");
  assert.deepEqual(two, {
    sides: 3,
    A: ["pro", "beginner"],
    B: ["club", "club"],
  });
  assert.deepEqual(lineupOf(keptLineup(two)), two);
  assert.deepEqual(matchTeams(addBot(lineupOf({}), "pro"), you).teams.B, {
    players: [{ cpu: true, level: "beginner", name: "Beginner Bot" }],
  });
  l = setBot(l, "B", 1, "beginner");
  assert.deepEqual(seatNames(l).B, ["Club Bot", "Beginner Bot"]);
  const m = matchTeams(l, you);
  assert.equal(m.cpu, undefined);
  // a side of several carries no team name: the engine's own (a player's name passes
  // as a team's only on a side of one)
  assert.deepEqual(m.teams.A, {
    players: [you, { cpu: true, level: "pro", name: "Pro Bot" }],
  });
  assert.deepEqual(m.teams.B, {
    players: [
      { cpu: true, level: "club", name: "Club Bot" },
      { cpu: true, level: "beginner", name: "Beginner Bot" },
    ],
  });
});

test("SIDES sets both teams; six a side at most; the lineup is kept and read back", () => {
  let l = withSides(lineupOf({ computer: "pro" }), 3);
  assert.deepEqual(l, {
    sides: 3,
    A: ["pro", "pro"],
    B: ["pro", "pro", "pro"],
  });
  l = withSides(l, 6);
  assert.equal(canAdd(l), false);
  assert.deepEqual(addBot(l, "club"), l);
  l = withSides(l, 1);
  assert.deepEqual(l, { sides: 1, A: [], B: ["pro"] });
  const kept = keptLineup(addBot(l, "beginner"));
  assert.deepEqual(kept, {
    computer: "pro",
    bots: { A: ["beginner"], B: ["pro"] },
  });
  assert.deepEqual(lineupOf(kept), {
    sides: 2,
    A: ["beginner"],
    B: ["pro"],
  });
  // five against six: the last seat goes to Team A, then no more
  let full = addBot(withSides(l, 6), "club");
  assert.deepEqual(full, withSides(l, 6));
  full = { sides: 6, A: ["pro", "pro", "pro", "pro"], B: Array(6).fill("pro") };
  assert.equal(canAdd(full), true);
  assert.equal(addBot(full, "club").A.length, 5);
  assert.equal(canAdd(addBot(full, "club")), false);
});
