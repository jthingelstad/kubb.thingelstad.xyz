// dealShard (golden-play.mjs): the golden corpus's shards play every match once.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { carriedEngines } from "../../tools/lua-bundle.mjs";
import { dealShard } from "./golden-play.mjs";

test("the shards of each carried engine's corpus are every match, once", () => {
  for (const { dir, version } of carriedEngines()) {
    const lengths = JSON.parse(
      fs.readFileSync(path.join(dir, "golden/hashes.json")),
    ).matches.map((m) => m.actions.length);
    for (const n of [1, 2, 3, 4]) {
      const shards = Array.from({ length: n }, (_, i) =>
        dealShard(lengths, i + 1, n),
      );
      assert.deepEqual(
        shards.flat().sort((a, b) => a - b),
        [...lengths.keys()],
        `${version}, ${n} shards`,
      );
      const loads = shards.map((s) => s.reduce((a, j) => a + lengths[j], 0));
      assert.ok(
        Math.max(...loads) - Math.min(...loads) <= Math.max(...lengths),
        `${version}, ${n} shards: ${loads}`,
      );
    }
  }
});
