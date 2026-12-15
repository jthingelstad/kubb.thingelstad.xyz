// The host's Shuffle teams (web 3.1.4, Pitch.shuffleTeams): the same people and bots
// dealt to the two sides at random, each side keeping its size. A bot only goes to a
// side with room, so a pitch full of bots has to move them in passes (Codex on #474:
// six bots on A, four bots and two people on B left the people unseated).
import { test } from "node:test";
import assert from "node:assert/strict";
import "./room-engine.mjs";
import { Pitch } from "../../src/net/pitch.js";
import { addComputer, joinTeam, lobbyOf } from "../../src/net/lobby.js";

function pitchOn(doc) {
  const p = Object.create(Pitch.prototype);
  p.mode = "lobby";
  p.renderLobby = () => {};
  const said = [];
  p.lobby = {
    announce: (t) => said.push(t),
    say: (t) => said.push(t),
  };
  p.room = {
    doc,
    isHost: () => true,
    async update(fn) {
      const next = fn(this.doc);
      if (next === undefined) return null;
      this.doc = next;
      return next;
    },
  };
  return { p, said };
}

// a small seeded random, so a failure can be played again
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function botHeavy() {
  let d = null;
  for (let i = 0; i < 6; i++) d = addComputer(d, "A", "club", { seed: 10 + i });
  for (let i = 0; i < 4; i++) d = addComputer(d, "B", "club", { seed: 20 + i });
  d = joinTeam(d, "jamie001", "B");
  d = joinTeam(d, "tyler001", "B");
  return d;
}

test("a shuffle keeps everyone seated and each side its size, even with full sides of bots", async () => {
  const start = lobbyOf(botHeavy()).teams;
  const everyone = [...start.A, ...start.B].sort();
  assert.equal(start.A.length, 6);
  assert.equal(start.B.length, 6);
  let moved = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { p, said } = pitchOn(botHeavy());
    await p.shuffleTeams(seeded(seed));
    const t = lobbyOf(p.room.doc).teams;
    assert.deepEqual(said, ["Teams shuffled."], `seed ${seed}`);
    if (!t.B.includes("jamie001") || !t.B.includes("tyler001")) moved++;
    assert.equal(t.A.length, 6, `seed ${seed}: A keeps six`);
    assert.equal(t.B.length, 6, `seed ${seed}: B keeps six`);
    assert.deepEqual([...t.A, ...t.B].sort(), everyone, `seed ${seed}`);
  }
  assert.ok(moved > 30, `the people changed sides in ${moved} of 60 deals`);
});

test("a deal that leaves everyone where they are writes nothing, so the series keeps its results", async () => {
  // one person and one bot, and a random that always deals them back to their seats
  let d = addComputer(null, "A", "club", { seed: 7 });
  d = joinTeam(d, "jamie001", "B");
  const start = lobbyOf(d).teams;
  for (const r of [0, 0.5, 0.99]) {
    const { p, said } = pitchOn(d);
    await p.shuffleTeams(() => r);
    const t = lobbyOf(p.room.doc).teams;
    if (t.B.includes("jamie001")) {
      assert.equal(
        p.room.doc,
        d,
        `rand ${r}: an unchanged deal writes nothing`,
      );
      assert.deepEqual(said, ["Could not shuffle. Try again."]);
    } else {
      assert.deepEqual(t.A, ["jamie001"], `rand ${r}`);
      assert.deepEqual(t.B, start.A, `rand ${r}`);
      assert.deepEqual(said, ["Teams shuffled."]);
    }
  }
});
