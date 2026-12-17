// Engine 1.13.0 on the web: the new player who only swings with the aim the game offers
// (the iPhone QA of 2026-12-02: a first match lost on its second baton, "KING TOO EARLY:
// GAME OVER") never fells the king early, and aim.kingInLine, the words "The king is in
// the way" on the page (src/game/coach.js withKing), comes and goes with the line. The
// matches are played here on this checkout's engine as the page plays them
// (tests/game/king-line.mjs); the page's own showing is tests/game/king-line-client.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newEngine,
  matchOptions,
  play,
  fieldBaton,
  stanceThroughKing,
} from "../game/king-line.mjs";

// The swings: the middle of both bars, and steady swings off it inside them (a new player
// is not perfect), one after another through the match.
const SWINGS = [
  { power: 0.5, release: 0.5 },
  { power: 0.2, release: 0.3 },
  { power: 0.8, release: 0.7 },
  { power: 0.35, release: 0.8 },
  { power: 0.65, release: 0.2 },
];

for (const scene of ["day", "court"])
  test(`just swinging with the defaults, the first two turns on ${scene === "day" ? "Park" : "Court"} never fell the king early`, async () => {
    const e = await newEngine();
    let field = 0;
    let lined = 0;
    for (const seed of [1, 2, 3, 4]) {
      for (const computer of ["beginner", "club"]) {
        e.newMatch(matchOptions({ seed, scene, computer }));
        const r = play(e, {
          turns: 2,
          swing: (i) => SWINGS[(i + seed) % SWINGS.length],
          onAim: (aim) => {
            if (aim.projectile !== "baton" || aim.marker.kind !== "field")
              return;
            field++;
            // the aim offered keeps the king out of the line, so no words
            if (aim.kingInLine) lined++;
          },
        });
        assert.equal(
          r.kingEarly,
          false,
          `seed ${seed} against ${computer}: the king fell early`,
        );
      }
    }
    assert.ok(field > 0, "some batons were at field kubbs");
    assert.equal(lined, 0, "no offered line through the king");
  });

test("aim.kingInLine: on while a stance walked puts the king in the line, off once it is clear", async () => {
  const e = await fieldBaton({ seed: 1, scene: "day" });
  assert.ok(e, "seed 1 reaches a baton at a field kubb past the king");
  const offered = e.aim().aim;
  assert.equal(offered.marker.kind, "field");
  assert.equal(offered.thrower.set, false, "the stance is the engine's offer");
  assert.equal(offered.kingInLine, undefined, "offered clear: no words");
  assert.equal(e.need().setup.kingInLine, undefined);
  const king = e.view().items.find((it) => it.kind === "king");
  const x = stanceThroughKing(offered, king);
  assert.ok(x != null, "a spot on the line puts the king in the way");
  // walked onto the king's line: the words, from the aim the call returns
  assert.equal(e.setStance(x, offered.lineY).aim.kingInLine, true);
  assert.equal(e.aim().aim.kingInLine, true);
  // a step along it is not enough while the line still meets the king's reach
  assert.equal(e.setStance(x + 0.05, offered.lineY).aim.kingInLine, true);
  // walked clear: gone at once
  assert.equal(
    e.setStance(offered.marker.x, offered.lineY).aim.kingInLine,
    undefined,
  );
  // the circle moved onto an empty spot: no field kubb, no words (since 3.2's rounded
  // pieces, 0.3, 6.5 is within reach of the group at 0.3, 6.25, so the spot is wider)
  e.setStance(x, offered.lineY);
  assert.equal(e.setTarget(1.2, 6.5, false).aim.kingInLine, undefined);
});
