// Fewer boxes (the canvas's "Decided, 9 Dec"; web 1.53.0): outlines are for things you
// can press. A group is rows with hairlines between them, or a band, never a card
// inside a card: the lobby's teams and rows, the profile, Playing now and the watch
// card. This reads public/game.css and holds the parts that are not pressed to no
// outline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../../public/game.css", import.meta.url),
  "utf8",
);

// every rule whose selector list is exactly `selector`, top level or in a block
function rules(selector) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sels = m[1]
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(",")
      .map((s) => s.trim());
    if (sels.includes(selector)) out.push(m[2]);
  }
  return out;
}

const OUTLINE =
  /(^|;|\s)border(-(top|bottom|left|right|block|inline))?\s*:\s*\d+px solid var\(--ink\)/;

test("what you don't press has no outline", () => {
  for (const sel of [
    ".team",
    ".card .team-head",
    ".you.boxed",
    ".tag",
    ".seat-kid",
    ".seat-host",
    ".account-king",
    ".find-row",
    ".lobby-options",
    ".lobby .start-row",
  ]) {
    const found = rules(sel);
    assert.ok(found.length, `${sel} is in game.css`);
    for (const body of found) assert.doesNotMatch(body, OUTLINE, sel);
  }
});

test("groups are rows with hairlines between them", () => {
  assert.match(css, /--hairline:/);
  for (const sel of [
    ".lobby-options > .opt",
    ".watch-card .watch-team",
    ".account > .opt",
    ".find-row",
    ".team-b",
  ])
    assert.ok(
      rules(sel).some((b) => /var\(--hairline\)/.test(b)),
      `${sel} has a hairline`,
    );
});

test("what you press keeps its outline", () => {
  // your face and name on Pick a pitch is a plain button (.btn), which keeps its line
  assert.match(
    readFileSync(
      new URL("../../src/ui/home-account.js", import.meta.url),
      "utf8",
    ),
    /"button\.btn\.home-account-card"/,
  );
  // the filters are pills with a 2 px ink line
  assert.ok(
    rules(".pick-filter").some((b) =>
      /border:\s*2px solid var\(--ink\)/.test(b),
    ),
  );
  // the name picker's word buttons and names to take (2.1.2, option A)
  assert.ok(
    rules(".name-word").some((b) =>
      /border:\s*var\(--line\) solid var\(--ink\)/.test(b),
    ),
  );
});
