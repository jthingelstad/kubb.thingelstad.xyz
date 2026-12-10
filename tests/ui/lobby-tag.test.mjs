// The lobby shows a lasting pitch's tag under its name (3.0, the plan's "Tags"; the
// document's pitchTag, backend/pitch-server/PROTOCOL.md), drawn into the small stand-in
// DOM (src/ui/lobby.js pitchTagRow): none for a Quick Pitch, which has no tag, or for a
// pitch with no name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

// wasmoon reads `document` as it loads: bring the modules in first, then the stand-in.
const { pitchTagRow } = await import("../../src/ui/lobby.js");
fakeDom();

const TAG = "#K7QM3RXT";

test("a lasting pitch's tag shows under its name, with COPY", () => {
  const row = pitchTagRow();
  assert.equal(row.el.hidden, true);
  row.show("Birch Hollow", TAG);
  assert.equal(row.el.hidden, false);
  assert.equal(
    byTest(row.el, "lobby-pitch-tag-line").textContent,
    `${TAG}COPY`,
  );
  assert.ok(byTest(row.el, "lobby-pitch-tag-line-copy"));
});

test("a Quick Pitch (no tag) or a pitch with no name shows no tag", () => {
  const row = pitchTagRow();
  row.show("Birch Hollow", null);
  assert.equal(row.el.hidden, true);
  row.show(null, TAG);
  assert.equal(row.el.hidden, true);
  assert.equal(byTest(row.el, "lobby-pitch-tag-line"), null);
});

test("the line is kept while the tag stays, and goes when it does", () => {
  const row = pitchTagRow();
  row.show("Birch Hollow", TAG);
  const line = byTest(row.el, "lobby-pitch-tag-line");
  row.show("Birch Hollow", TAG);
  assert.equal(byTest(row.el, "lobby-pitch-tag-line"), line);
  row.show("Birch Hollow", null);
  assert.equal(row.el.hidden, true);
});
