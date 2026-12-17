// src/game/hud.js verdictChips: which verdict chips show, which are off
// target and in what order (Tyler's report, 2026-11-16: three throws he took
// for perfect had been judged long). The browser check that the chips draw
// is in client.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { captionOf } from "../../src/game/plan-sliders.js";
import {
  Hud,
  verdictChips,
  verdictSpeech,
  verdictIconSvg,
  VERDICT_ICON,
  mapSummary,
  railCount,
  hintFor,
  pipsFor,
  STEPS,
  restWords,
} from "../../src/game/hud.js";

test("TILT hides the leaning baton only while the throw stays level", () => {
  const hud = {
    cache: new Map(),
    caption: { dataset: {} },
    capText: {},
    capBaton: {},
    capWood: { style: {} },
    tray: {},
  };
  for (const plan of [
    { tilt: 10 },
    { tilt: 10, flatBaton: true },
    { tilt: 10, flatBaton: false },
  ]) {
    Hud.prototype.showCaption.call(hud, captionOf("side", false, plan), plan);
    assert.equal(hud.capBaton.hidden, plan.flatBaton === true);
    if (plan.flatBaton)
      assert.equal(hud.capText.textContent, "Baton stays level.");
    else assert.equal(hud.capWood.style.transform, "rotate(10deg)");
  }
});

const on = {
  power: "ON",
  release: "ON",
  steady: "STEADY",
  side: "STRAIGHT",
};

test("an on-target throw keeps the labelled chips, none off", () => {
  assert.deepEqual(verdictChips(on), [
    { text: "POWER ON", off: false },
    { text: "ARC ON", off: false },
    { text: "STEADY", off: false },
    { text: "STRAIGHT", off: false },
  ]);
});

test("a long throw shows LONG first, as an off chip", () => {
  const chips = verdictChips({ ...on, power: "LONG" });
  assert.deepEqual(chips[0], { text: "LONG", off: true, icon: "up" });
  assert.equal(chips.filter((c) => c.off).length, 1);
  assert.deepEqual(
    chips.slice(1).map((c) => c.text),
    ["ARC ON", "STEADY", "STRAIGHT"],
  );
});

test("every off verdict is the plain word, ahead of the on ones", () => {
  const chips = verdictChips({
    power: "SHORT",
    release: "HIGH",
    steady: "SHAKY",
    side: "PULLED LEFT",
  });
  assert.deepEqual(chips, [
    { text: "SHORT", off: true, icon: "down" },
    { text: "HIGH", off: true, icon: "up" },
    { text: "SHAKY", off: true, icon: "wavy" },
    { text: "PULLED LEFT", off: true, icon: "left" },
  ]);
  const mixed = verdictChips({ ...on, release: "LOW", side: "PULLED RIGHT" });
  assert.deepEqual(
    mixed.map((c) => [c.text, c.off]),
    [
      ["LOW", true],
      ["PULLED RIGHT", true],
      ["POWER ON", false],
      ["STEADY", false],
    ],
  );
  assert.deepEqual(verdictChips({ ...on, power: "SLOW" })[0], {
    text: "SLOW",
    off: true,
    icon: "clock",
  });
});

test("no verdicts, or a match saved before the side verdict", () => {
  assert.deepEqual(verdictChips(null), []);
  const { side, ...noSide } = on;
  assert.equal(side, "STRAIGHT");
  assert.equal(verdictChips(noSide).length, 3);
});

// The rail's counts said "BASE 5", which a new player read as a level.
test("the rail counts kubbs in plain words", () => {
  assert.equal(railCount("BASE 5"), "5 BASE KUBBS");
  assert.equal(railCount("FIELD 1"), "1 FIELD KUBB");
  assert.equal(railCount("KING"), "AT THE KING");
  assert.equal(railCount("2.3 M"), "TARGET 2.3 M");
  assert.equal(railCount(""), "");
});

// The 1.0 design ("Verdict"): the off word with an arrow, so it is not told by
// inversion alone: down for SHORT and LOW, up for LONG and HIGH, left and right
// for PULLED, a wavy line for SHAKY, a clock hand for SLOW.
test("each off word has its arrow, and every arrow is drawn", () => {
  assert.deepEqual(VERDICT_ICON, {
    SHORT: "down",
    LOW: "down",
    LONG: "up",
    HIGH: "up",
    "PULLED LEFT": "left",
    "PULLED RIGHT": "right",
    SHAKY: "wavy",
    SLOW: "clock",
    EARLY: "clock",
    LATE: "clock",
  });
  for (const icon of new Set(Object.values(VERDICT_ICON))) {
    const svg = verdictIconSvg(icon);
    assert.match(svg, /^<svg class="verdict-icon"/, icon);
    assert.match(svg, /aria-hidden="true"/, icon);
    assert.match(svg, /stroke="currentColor"/, icon);
  }
  assert.equal(verdictIconSvg("nothing"), "");
  // on-target chips carry none
  assert.ok(verdictChips(on).every((c) => !c.icon));
});

test("a screen reader hears the verdict once, the off word first", () => {
  assert.equal(
    verdictSpeech("MISS", { ...on, power: "SHORT" }),
    "Short. Miss. Arc on, steady, straight.",
  );
  assert.equal(
    verdictSpeech("2 DOWN!", on),
    "2 down. Power on, arc on, steady, straight.",
  );
  assert.equal(
    verdictSpeech("MISS", {
      power: "SLOW",
      release: "HIGH",
      steady: "SHAKY",
      side: "PULLED RIGHT",
    }),
    "Slow. High. Shaky. Pulled right. Miss.",
  );
  // another player's throw: the flag alone
  assert.equal(verdictSpeech("MISS", null), "Miss.");
});

test("the minimap's spoken summary: the kubbs standing by team, the target", () => {
  const need = {
    standing: { A: 5, B: 1 },
    teams: { A: "Mighty Maple", B: "Computer" },
  };
  assert.equal(
    mapSummary({ need }, "8 metres"),
    "Map of the pitch: Mighty Maple 5 kubbs standing, Computer 1. The target is 8 metres out.",
  );
  assert.equal(mapSummary({ need, practice: true }), "Map of the pitch.");
  assert.equal(mapSummary({ need: null }), "Map of the pitch.");
});

// The hint in the throw tray or the rail (web 3.1.8): one or two words from the timed
// throw's state, gold while POWER and RELEASE run.
test("hintFor: the tray's words from the throw's step", () => {
  const me = { mayAct: true, aiming: true };
  assert.deepEqual(hintFor({ ...me, step: "throw" }), {
    text: "THROW",
    gold: false,
  });
  assert.deepEqual(hintFor({ ...me, step: "power" }), {
    text: "POWER",
    gold: true,
  });
  assert.deepEqual(hintFor({ ...me, step: "release" }), {
    text: "RELEASE",
    gold: true,
  });
  // the last stroke's word while it shows, never over a running stroke
  assert.equal(
    hintFor({ ...me, step: "throw", word: "TOO LATE" }).text,
    "TOO LATE",
  );
  assert.equal(
    hintFor({ ...me, step: "power", word: "TOO LATE" }).text,
    "POWER",
  );
  // after a verdict with throws left: the next piece
  const rail = { n: 3 };
  assert.equal(
    hintFor({ ...me, flag: "HIT", aim: { rail, projectile: "baton" } }).text,
    "NEXT BATON",
  );
  assert.equal(
    hintFor({ ...me, flag: "HIT", aim: { rail, projectile: "kubb" } }).text,
    "NEXT KUBB",
  );
  // the other side's turn, the flight, and not yours: WATCH or nothing
  assert.equal(hintFor({ watching: true }).text, "WATCH");
  assert.equal(hintFor({ ...me, playing: true }).text, "");
  assert.equal(hintFor({ mayAct: false, aiming: true }).text, "");
  // the emote picker open
  assert.equal(hintFor({}, { picker: true }).text, "SEND ONE");
  assert.deepEqual(STEPS, ["THROW", "POWER", "RELEASE"]);
});

test("pipsFor: the kubbs standing, in five places at least", () => {
  assert.deepEqual(pipsFor(3), [true, true, true, false, false]);
  assert.deepEqual(pipsFor(0), [false, false, false, false, false]);
  assert.equal(pipsFor(7).length, 7);
  assert.ok(pipsFor(7).every(Boolean));
  assert.deepEqual(pipsFor(null), []);
  assert.deepEqual(pipsFor(-1), []);
});

test("ARC throws report timing while older replays keep their arc verdict", () => {
  assert.deepEqual(verdictChips({ release: "ON TIME" }), [
    { text: "ON TIME", off: false },
  ]);
  for (const text of ["EARLY", "LATE"])
    assert.deepEqual(verdictChips({ release: text }), [
      { text, off: true, icon: "clock" },
    ]);
});

test("where a throw came to rest keeps each number with its unit", () => {
  assert.equal(
    restWords("Grand Ginkgo 1.06 m · Computer 1.33 m"),
    "Grand Ginkgo 1.06\u00a0m · Computer 1.33\u00a0m",
  );
  assert.equal(restWords("50 CM AWAY"), "50\u00a0CM AWAY");
  assert.equal(restWords("1.2 M AWAY"), "1.2\u00a0M AWAY");
  assert.equal(restWords("Team 2 Maple"), "Team 2 Maple");
  assert.equal(restWords(null), "");
});
