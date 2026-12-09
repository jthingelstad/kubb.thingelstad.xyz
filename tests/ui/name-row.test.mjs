// The name picker's words (src/ui/name-row.js; 2.1.2, the Names board, option A): a
// slot's words grouped by theme, the classic words first, from the engine's own calls;
// four different names to take. A stand-in for src/game/names.js's door.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  wordGroups,
  suggestions,
  NAME_TEXT,
  SUGGESTIONS,
} from "../../src/ui/name-row.js";

function fakeNames({ themes = true } = {}) {
  let n = 0;
  const spun = [
    "Brave Birch",
    "Brave Birch",
    "Calm Cedar",
    "Frosty Elm",
    "Jolly Pine",
    "Noble Ash",
  ];
  return {
    words: () => ({
      shapes: {
        player: [{ id: "adj", prefix: null, slots: ["adjectives", "woods"] }],
      },
    }),
    call(name, args) {
      if (name === "choices") {
        if (!themes) throw new Error("no whole");
        assert.equal(args.whole, true);
        // "Mossy Oak" is on the never list: the engine leaves Oak out after Mossy
        return { words: ["Birch", "Cedar", "Dogwood", "Ironwood"] };
      }
      if (name === "themes") {
        if (!themes) throw new Error("before 2.1.0");
        return {
          themes: [
            {
              id: "weather",
              name: "Weather",
              lists: { adjectives: ["Frosty"], woods: [] },
            },
            {
              id: "wood",
              name: "Wood",
              lists: { adjectives: [], woods: ["Dogwood", "Ironwood"] },
            },
          ],
        };
      }
      throw new Error(name);
    },
    choices: () => ["Birch", "Cedar"],
    spin: () => ({
      text: spun[n++ % spun.length],
      parts: { shape: "adj", words: [] },
    }),
  };
}

test("a slot's words by theme: the classic words first, each theme's under its name", () => {
  const groups = wordGroups(
    fakeNames(),
    "player",
    { shape: "adj", words: ["Mossy", "Birch"] },
    1,
  );
  assert.deepEqual(groups, [
    { name: NAME_TEXT.classic, words: ["Birch", "Cedar"] },
    { name: "Wood", words: ["Dogwood", "Ironwood"] },
  ]);
});

test("an engine before the themes: the classic words alone", () => {
  const groups = wordGroups(
    fakeNames({ themes: false }),
    "player",
    { shape: "adj", words: ["Brave", "Birch"] },
    1,
  );
  assert.deepEqual(groups, [{ name: "Classic", words: ["Birch", "Cedar"] }]);
});

test("four different names to take, never the one shown", () => {
  const four = suggestions(fakeNames(), "player", "Calm Cedar");
  assert.equal(SUGGESTIONS, 4);
  assert.deepEqual(
    four.map((s) => s.text),
    ["Brave Birch", "Frosty Elm", "Jolly Pine", "Noble Ash"],
  );
});

test("the words the picker says", () => {
  assert.equal(NAME_TEXT.shuffle, "SHUFFLE THESE");
  assert.equal(NAME_TEXT.choose.woods, "Choose a tree");
  assert.equal(
    NAME_TEXT.chooseWord("Tree", "Birch"),
    "Tree: Birch. Choose another",
  );
  for (const w of Object.values(NAME_TEXT).filter((v) => typeof v === "string"))
    assert.doesNotMatch(w, /\b(SPIN|HOLD|HELD|SURPRISE)\b/, w);
});
