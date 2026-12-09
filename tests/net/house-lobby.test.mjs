// A house pitch's lobby (backend/pitch-server/core.mjs `houseDoc`, PROTOCOL.md "House
// pitches") as the engine reads and writes it: the pitch makes it without the engine,
// so this holds it to the engine's own reducers (the 1.13 engine the 2.0 apps carry):
// its mark, level and door survive every write a client makes in the lobby, one person
// plays the bots at the house's level, and the bots' throws are the host's client's.
import { test } from "node:test";
import assert from "node:assert/strict";
import "./room-engine.mjs";
import {
  addComputer,
  backToLobby,
  joinTeam,
  lineup,
  lobbyOf,
  openListing,
  pruneTeams,
  setOptions,
} from "../../src/net/lobby.js";
import { controlFor } from "../../src/net/seats.js";
import { houseDoc, houseProblem } from "../../backend/pitch-server/core.mjs";

const ANNA = "anna-member-0001";
const BERT = "bert-member-0002";

for (const level of ["beginner", "club", "pro"]) {
  test(`the ${level} house's lobby is the engine's, and its writes keep it a house`, () => {
    const seed = houseDoc(level);
    const l = lobbyOf(seed);
    assert.deepEqual(l.house, { level, name: null }, "the mark is kept");
    assert.equal(l.settings.computer, level);
    assert.equal(l.open, true);
    assert.equal(houseProblem(l, level), null);
    // what clients write in the lobby keeps it what it is
    let d = joinTeam(seed, ANNA, "A");
    assert.equal(houseProblem(d, level), null, "a side");
    d = setOptions(d, { scene: "night" }) ?? d;
    assert.equal(houseProblem(d, level), null, "the scene");
    d = addComputer(d, "A", level, { seed: 3 }) ?? d;
    assert.equal(houseProblem(d, level), null, "a seat at the level");
    d = pruneTeams(d, [ANNA]) ?? d;
    assert.equal(houseProblem(d, level), null);
    const started = { ...d, started: true, n: 1, match: { n: 1 } };
    assert.equal(houseProblem(backToLobby(started, 1, "A"), level), null);
    // what the pitch refuses: another level, a seat at another, invite only
    const other = level === "pro" ? "club" : "pro";
    assert.equal(
      houseProblem(setOptions(d, { computer: other }) ?? d, level),
      "level",
    );
    assert.equal(
      houseProblem(addComputer(d, "B", other, { seed: 4 }), level),
      "level",
    );
    // an open listing, as a host's client sends it
    assert.equal(
      openListing(d, [{ id: ANNA, connected: true }]).state,
      "waiting",
    );
  });
}

test("one person on a house pitch plays the bots at its level", () => {
  const d = joinTeam(houseDoc("pro"), ANNA, "A");
  const lu = lineup(d, [{ id: ANNA, me: { name: "Mighty Maple" } }]);
  assert.equal(lu.cpu, "B", "the empty side is the computer's");
});

test("the bots' throws are the host's: they move with the host", () => {
  const ctx = (host) => ({
    players: { A: [{ id: ANNA }, { id: BERT }], B: [] },
    cpu: "B",
    host,
    connected: [ANNA, BERT],
  });
  assert.equal(controlFor(ctx(ANNA), ANNA).cpu, true);
  assert.equal(controlFor(ctx(ANNA), BERT).cpu, false);
  // Anna leaves; the pitch hands the host to Bert, and with it the bots
  assert.equal(controlFor(ctx(BERT), BERT).cpu, true);
});
