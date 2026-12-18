// The line under the score strip never sizes the header (3.2 QA, 2026-12-18): the label
// spans the strip's and MENU's columns, and a long one ("SLOW MOTION", the turn line, or
// "YOUR THROW FOR ..." on a shared pitch) made the grid widen MENU's auto column and
// narrow the strip, so the names were cut and the pips crowded "vs". This reads
// public/game.css: the label takes the rail's width without asking for more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../../public/game.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

// the declarations of every top-level rule whose selector list is exactly `selector`
function rules(selector) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sels = m[1].split(",").map((s) => s.trim());
    if (sels.includes(selector)) out.push(m[2]);
  }
  return out;
}

test("the strip's label spans the header without widening it", () => {
  const label = rules(".strip-label");
  assert.ok(label.length >= 1, ".strip-label has a rule");
  assert.ok(
    label.some((r) => /grid-area:\s*label/.test(r)),
    "the label sits in the label row",
  );
  assert.ok(
    label.some((r) => /contain:\s*[^;]*\b(inline-size|size|strict)\b/.test(r)),
    "the label's words do not size the grid's columns",
  );
});
