// The pitch server's one write of the lobby (backend/pitch-server/core.mjs `freshLobby`,
// PROTOCOL.md section 4a) is the engine's own: `backToLobby` with no winner, then
// `pruneTeams` with who is on, and a pending PLAY AGAIN dropped. The server works on the
// document's JSON without the engine, so this holds the two together on documents the
// engine's reducers made, read back through the engine's `lobbyOf`.
import { test } from "node:test";
import assert from "node:assert/strict";
import "./room-engine.mjs";
import {
  addComputer,
  backToLobby,
  joinTeam,
  lobbyOf,
  pruneTeams,
  setOptions,
} from "../../src/net/lobby.js";
import { freshLobby } from "../../backend/pitch-server/core.mjs";

const A1 = "anna-member-0001";
const A2 = "arne-member-0002";
const B1 = "bert-member-0003";

// What the engine makes of a lobby after an hour away.
function engineFresh(doc, present) {
  let d = backToLobby(doc, null) ?? doc;
  d = pruneTeams(d, present) ?? d;
  const l = lobbyOf(d);
  delete l.again;
  return l;
}

// What the pitch makes of it, as every client reads it.
const serverFresh = (doc, present) => lobbyOf(freshLobby(doc, present) ?? doc);

// Lobbies the reducers made: teams of people and computers, options, best of 3 with a
// game counted, a match running, a PLAY AGAIN pending.
function lobbies() {
  let d = joinTeam(null, A1, "A");
  d = joinTeam(d, A2, "A");
  d = joinTeam(d, B1, "B");
  d = addComputer(d, "B", "pro", { seed: 7 }) ?? d;
  d = setOptions(d, { scene: "night", games: "3" }) ?? d;
  const started = {
    ...d,
    started: true,
    n: 1,
    match: { n: 1, players: { A: [{ id: A1 }, { id: A2 }], B: [{ id: B1 }] } },
  };
  const won = backToLobby(started, 1, "A");
  const again = backToLobby({ ...won, started: true, n: 2 }, 2, "B", true);
  return { lobby: d, started, won, again };
}

test("the pitch's fresh lobby is the engine's backToLobby and pruneTeams", () => {
  const docs = lobbies();
  assert.ok(
    lobbyOf(docs.won).series.games.length,
    "a series with a game in it",
  );
  assert.equal(lobbyOf(docs.again).again, true, "a PLAY AGAIN pending");
  const presents = [[], [A1], [A1, A2, B1], [B1, "carl-member-0004"]];
  for (const [name, doc] of Object.entries(docs))
    for (const present of presents)
      assert.deepEqual(
        serverFresh(doc, present),
        engineFresh(doc, present),
        `${name} with ${present.join(", ") || "nobody"} on`,
      );
});

test("nothing to change is nothing written", () => {
  const { lobby } = lobbies();
  assert.equal(freshLobby(lobby, [A1, A2, B1]), null);
  assert.equal(pruneTeams(lobby, [A1, A2, B1]), undefined);
});
