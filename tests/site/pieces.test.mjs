// /engine/'s pieces in 3D (tools/pieces.mjs, public/js/pieces.js): the build reads every
// set's kubb, king and baton from the vendored engine, and the page names the file and
// offers each set by the engine's own name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { piecesData } from "../../tools/pieces.mjs";
import { PAGES } from "../../src/site/pages.mjs";

test("the pieces come from the engine: every set, its kubb, king and baton", async () => {
  const d = await piecesData();
  assert.match(d.engine, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(
    d.sets.map((s) => s.id),
    ["classic", "usa", "sweden", "minnesota", "wisconsin", "nasa"],
  );
  assert.equal(d.sets.find((s) => s.id === "nasa").name, "NASA");
  for (const kind of ["kubb", "king", "baton"]) {
    const m = d.meshes[kind];
    assert.equal(m.indices.length, 3 * m.parts.length, kind);
    assert.ok(m.positions.length / 3 < 65536, `${kind} fits 16-bit indices`);
    for (const { id } of d.sets)
      assert.ok(d.paints[id][kind].sides, `${id} ${kind}`);
  }
  // the king's crown is gold in every set, painted from the notches up
  assert.equal(d.paints.usa.king.top.base, 0xc9a227);
});

test("/engine/ shows the pieces: the file, the script and a chip per set", () => {
  const page = PAGES.find((p) => p.file === "engine/index.html");
  const config = {
    pieces: {
      url: "/assets/pieces-x.json",
      sets: [
        { id: "classic", name: "Classic" },
        { id: "usa", name: "USA" },
      ],
    },
  };
  const html = page.render({ tinylytics: false, config, assets: {} });
  assert.match(html, /data-pieces="\/assets\/pieces-x\.json"/);
  assert.match(html, /<script src="\/js\/pieces\.js" defer><\/script>/);
  assert.match(html, /data-set="usa" aria-pressed="true">USA</);
  // no file, no section
  const bare = page.render({ tinylytics: false, config: {}, assets: {} });
  assert.doesNotMatch(bare, /data-pieces=/);
});
