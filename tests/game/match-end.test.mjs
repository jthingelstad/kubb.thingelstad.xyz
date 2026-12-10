// The end of a match (src/game/badge-flow.js momentThenWinner; 2.1.2, the MatchEnd
// board): the badge moment first, then the winner card when it closes; the winner card
// at once when nothing is new or anything failed, and after the wait when the facts are
// slow (a moment ready later is not shown).
import assert from "node:assert/strict";
import { test } from "node:test";
import { momentThenWinner } from "../../src/game/badge-flow.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// a stand-in for openBadgeMoment: remembers its onClose, returns a moment
function opener() {
  const opened = [];
  const open = (root, o) => {
    const m = { close: () => o.onClose?.() };
    opened.push(m);
    return m;
  };
  return { opened, open };
}

test("nothing new: the winner card at once", async () => {
  let shown = 0;
  momentThenWinner(
    async () => null,
    () => shown++,
    { waitMs: 1000 },
  );
  await tick();
  assert.equal(shown, 1);
});

test("a moment: the winner card only when it closes, and once", async () => {
  let shown = 0;
  const { opened, open } = opener();
  momentThenWinner(
    async ({ open: o }) => o(null, { players: [] }),
    () => shown++,
    { waitMs: 1000, open },
  );
  await tick(20);
  assert.equal(opened.length, 1);
  assert.equal(shown, 0, "the winner card waits for the moment");
  opened[0].close();
  opened[0].close();
  assert.equal(shown, 1);
});

test("slow facts: the winner card after the wait, and the late moment is not shown", async () => {
  let shown = 0;
  const { opened, open } = opener();
  let late = null;
  momentThenWinner(
    async ({ open: o }) => {
      await tick(60);
      late = o(null, { players: [] });
      return late;
    },
    () => shown++,
    { waitMs: 20, open },
  );
  await tick(30);
  assert.equal(shown, 1);
  await tick(60);
  assert.equal(late, null);
  assert.equal(opened.length, 0);
  assert.equal(shown, 1);
});

test("a failure: the winner card", async () => {
  let shown = 0;
  momentThenWinner(
    async () => {
      throw new Error("worker gone");
    },
    () => shown++,
    { waitMs: 1000 },
  );
  await tick();
  assert.equal(shown, 1);
});
