// The Throw to go row on the solo card and the lobby (src/ui/cards.js togoUsed): shown
// only where the engine would throw for who goes first. QA play-through 2026-12-02:
// in a Kid match the row was shown, left On, and did nothing, because the engine skips
// the throw to go in a Kid match (its session.matchOptions). The engine's option rows
// do not say so, so the card's rule is held here to what the engine itself does with
// the same options: for every Computer level, against the computer and with people on
// both sides, on the newest's three levels (engine 2.1.1 has no Kid). The Kid cases on
// 1.13 went with web 3.2.0 (3.2 alone, docs/ENGINES.md).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { togoUsed } from "../../src/ui/cards.js";

let sources;
before(() => {
  sources = bundleLua();
});

const teams = {
  A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
  B: { name: "Lucky Larch", players: [{ name: "Lucky Larch" }] },
};
const start = { year: 2026, month: 12, day: 2, hour: 10, min: 0 };

// Whether the engine starts this match on the throw to go.
async function engineThrowsToGo({ computer, cpu }) {
  const e = await Engine.create({ sources });
  e.newMatch({ seed: 5, start, teams, cpu, computer, togo: true });
  return e.need().kind === "togo";
}

test("the row is shown exactly where the engine throws for who goes first", async () => {
  for (const computer of ["beginner", "club", "pro"]) {
    // a person against the computer (the solo card; a lobby with an empty side)
    assert.equal(
      togoUsed({ computer }, true),
      await engineThrowsToGo({ computer, cpu: "B" }),
      `${computer} against the computer`,
    );
    // people on both sides and no computer: the level touches nothing
    assert.equal(
      togoUsed({ computer }, false),
      await engineThrowsToGo({ computer, cpu: [] }),
      `${computer} with no computer playing`,
    );
  }
  assert.equal(togoUsed({ computer: "kid" }), false, "Kid: no row");
  assert.equal(togoUsed({ computer: "club" }), true);
});
