// THIS PITCH'S GAMES (src/ui/games-list.js; 2.1.2, the "A pitch over time" board): each
// game's lines, and how long the pitch stays open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES_WORDS, availability } from "../../src/ui/games-list.js";

const line = (o) => ({
  n: 3,
  v: 0,
  winner: "A",
  turn: 14,
  names: { A: "Brave Birch", B: "Salty Moss" },
  ...o,
});

test("a game: who won, who played and how long", () => {
  assert.equal(GAMES_WORDS.won(line()), "Team A won");
  assert.equal(GAMES_WORDS.won(line({ winner: null })), "Over");
  assert.equal(GAMES_WORDS.who(line()), "Brave Birch v Salty Moss · 14 turns");
  assert.equal(
    GAMES_WORDS.who(line({ turn: 1 })),
    "Brave Birch v Salty Moss · 1 turn",
  );
  assert.equal(
    GAMES_WORDS.who(line({ turn: null })),
    "Brave Birch v Salty Moss",
  );
});

test("the sheet uses the pitch's availability, never a replay's date", () => {
  const fadesAt = Date.UTC(2027, 0, 8, 12);
  assert.equal(availability({ quick: true, fadesAt }), "today only");
  assert.equal(availability({ fadesAt }), "open until 8 Jan");
  assert.equal(availability({ faded: "owner", fadesAt }), null);
  assert.equal(availability(null), null);
  assert.equal(GAMES_WORDS.title("Quiet Fjord"), "Quiet Fjord's games");
  assert.equal(GAMES_WORDS.title(null), "This pitch's games");
  assert.match(
    GAMES_WORDS.until(Date.UTC(2027, 0, 8, 12)),
    /^open until 8 Jan$/,
  );
  assert.equal(GAMES_WORDS.open, "THIS PITCH'S GAMES");
});
