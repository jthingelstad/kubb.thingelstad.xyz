// A tab's page scrolls up and down only (3.2 QA, 2026-12-18): in the Locker the art
// that pops out of an emote's bubble (.emote-art draws it 1.15 times its tile) reached
// past the page's right edge in the grid's last column, and on a phone on its side or a
// 1024 px laptop the page scrolled sideways. This reads public/game.css: the tab page's
// scroller clips what reaches past it, and the emote art is still drawn larger than
// its tile (the reason for the clip).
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

test("a tab's page scrolls up and down, never sideways", () => {
  const main = rules(".lk-page-main");
  assert.equal(main.length, 1, ".lk-page-main is one rule");
  assert.match(main[0], /overflow-y:\s*auto/);
  assert.match(main[0], /overflow-x:\s*(hidden|clip)/);
});

test("the reason: an emote's art is drawn past its tile", () => {
  const art = rules(".emote-art");
  assert.ok(
    art.some((r) => /--emote-k:\s*1\.\d+/.test(r)),
    "the art is drawn larger than its tile",
  );
});
