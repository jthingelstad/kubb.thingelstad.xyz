// The end of a match (the 3.0 polish's MatchEnd board, "one card in place of three"):
// src/game/badge-flow.js badgesOnCard hands your own seat's new badge levels to the end
// card and shows no moment of its own; src/ui/end-card.js says the result, how and the
// sides as the board does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badgesOnCard } from "../../src/game/badge-flow.js";
import { endSentence, endTitle } from "../../src/ui/end-card.js";

test("badgesOnCard: your seat's changes, nothing for the others, nothing shown", async () => {
  const got = [];
  const r = await new Promise((resolve) =>
    badgesOnCard(
      async ({ open }) => {
        const m = open(null, {
          players: [
            { me: false, changes: [{ id: "double", to: "club" }] },
            {
              me: true,
              guest: false,
              changes: [{ id: "played", to: "beginner" }],
            },
          ],
          list: { badges: [] },
        });
        resolve(m);
        return m;
      },
      (changes, list, me) => got.push({ changes, list, me: me.me }),
    ),
  );
  assert.equal(r.el, null);
  assert.deepEqual(got, [
    {
      changes: [{ id: "played", to: "beginner" }],
      list: { badges: [] },
      me: true,
    },
  ]);
});

test("badgesOnCard: a failure says nothing to the card", async () => {
  let called = 0;
  await badgesOnCard(
    async () => {
      throw new Error("no facts");
    },
    () => called++,
  );
  assert.equal(called, 0);
});

const need = (how, winner, turns, standing = { A: 0, B: 0 }) => ({
  kind: "over",
  how,
  standing,
  winner: { winner, turns, winnerName: "x" },
});

test("the sentence: You for your side, the bot by its words, kubbs left", () => {
  const names = { A: "Marta Lindqvist", B: "Club Bot" };
  assert.equal(
    endSentence(
      need("Marta Lindqvist toppled the king", "A", 9, { A: 2, B: 0 }),
      {
        names,
        me: "A",
      },
    ),
    "You toppled the king on turn 9. Club Bot had 2 kubbs left.",
  );
  assert.equal(
    endSentence(need("Loyal Larch resigned", "B", 1), { names, me: "A" }),
    "You resigned on turn 1.",
  );
  assert.equal(
    endSentence(need("Computer toppled the king with a kubb", "A", 4), {
      names,
      me: null,
    }),
    "Club Bot toppled the king with a kubb on turn 4.",
  );
  assert.equal(
    endSentence(need("Kai hit the king too soon", "B", 3), {
      names: { A: "Brave Birch", B: "Kai Halvorsen" },
      me: "B",
    }),
    "Brave Birch hit the king too soon on turn 3.",
  );
});

test("the title: You win! for your side, an account's first name, a made name whole", () => {
  const sides = {
    A: [{ name: "Brave Birch" }],
    B: [{ name: "Kai Halvorsen", short: "Kai" }],
  };
  const names = { A: "Brave Birch", B: "Kai Halvorsen" };
  assert.equal(
    endTitle(need("", "A", 1), { sides, me: "A", names }),
    "You win!",
  );
  assert.equal(
    endTitle(need("", "B", 1), { sides, me: "A", names }),
    "Kai wins",
  );
  assert.equal(
    endTitle(need("", "A", 1), { sides, me: null, names }),
    "Brave Birch wins",
  );
});
