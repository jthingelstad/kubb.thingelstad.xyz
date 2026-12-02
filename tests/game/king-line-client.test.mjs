// "The king is in the way" in a real browser (engine 1.13.0's aim.kingInLine,
// src/game/coach.js withKing, Hud.showCoach): a baton at a field kubb past the king,
// from a match played in Node as the page plays it (tests/game/king-line.mjs), adopted
// here. The words are not there while the offered aim is clear, come when STAND walks the
// thrower onto the king's line, stay over the meter's prompt clear of the king, the
// target, the meter, the minimap and the tray, and go the moment the line is clear: on the
// clock and the linear meter, by mouse and by finger, with Direct, for a learner, for a
// Kid match and with reduced motion; never on a throw this page only watches.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  open,
  adoptFixture,
  dialGeometry,
  nextFrame,
  openPlate,
} from "./browser.mjs";
import { fieldBaton, stanceThroughKing } from "./king-line.mjs";
import { KING_LINE, LINES } from "../../src/game/coach.js";
import { standSpan, fractionOf } from "../../src/game/stand-pad.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/king-line-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
const positions = {};
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
  for (const [name, o] of Object.entries({
    park: { seed: 1, scene: "day" },
    kid: { seed: 1, scene: "day", computer: "kid" },
  })) {
    const e = await fieldBaton(o);
    assert.ok(e, `${name}: a baton at a field kubb past the king`);
    positions[name] = e.snapshot();
  }
});
after(async () => {
  if (env) await env.close();
});

const overlaps = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

// The page at the adopted position, the person's baton to aim.
async function at(kind, { prefs = {}, position = "park", context = {} } = {}) {
  const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", kind, {
    prefs: { throwsMade: 9, ...prefs },
    context,
  });
  await page.click("[data-test=start]");
  await adoptFixture(page, positions[position]);
  const go = page.locator("[data-test=handoff-go]");
  if (await go.count()) await go.click();
  await page.waitForFunction(() => {
    const g = window.__kubb.game;
    return g.phase === "aim" && !g.modal && g.mayAct();
  });
  await nextFrame(page);
  await nextFrame(page);
  return page;
}

// The words as the page shows them now, and the boxes they must keep clear of.
const shown = (page) =>
  page.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const g = window.__kubb.game;
    const el = document.querySelector("[data-test=coach]");
    const lead = el.querySelector(".coach-lead");
    const line = el.querySelector(".coach-line");
    const king = g.items.find((it) => it.kind === "king");
    const ring = g.targetRing();
    const xs = ring.outline.map((p) => p.x);
    const ys = ring.outline.map((p) => p.y);
    return {
      shown: !el.hidden,
      king: el.dataset.king === "1",
      lead: el.hidden || lead.hidden ? null : lead.textContent,
      line: el.hidden || line.hidden ? null : line.textContent,
      // as it reads on the screen (the chip's capitals)
      text: el.hidden ? "" : el.innerText.trim(),
      engine: !!g.out.aim.kingInLine,
      box: box(el),
      chip: box(el.querySelector(".coach-chip")),
      animation: getComputedStyle(el.querySelector(".coach-chip"))
        .animationName,
      L: { W: g.L.W, meter: g.L.meter, dial: g.L.dial, minimap: g.L.minimap },
      plans: [...document.querySelectorAll("[data-test=plans] > *")]
        .map(box)
        .filter((b) => b.width),
      target: {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      },
      // the king as drawn (its foot to its crown)
      kingBox: g.pieceBox(king),
      aim: {
        marker: g.out.aim.marker,
        thrower: g.out.aim.thrower,
        lineY: g.out.aim.lineY,
        halfWidth: g.out.aim.halfWidth,
        forwardY: g.out.aim.forwardY,
        backMax: g.out.aim.backMax,
        projectile: g.out.aim.projectile,
        kidY: g.out.aim.kidY,
      },
      kingAt: { x: king.x, y: king.y },
    };
  });

// Walk the thrower with STAND (its plate in the tray, src/game/stand-pad.js) to
// ground (x, y), by mouse or finger.
async function standTo(page, x, y, { touch = false } = {}) {
  await openPlate(page, "stand");
  const s = await shown(page);
  const f = fractionOf(standSpan(s.aim), x, y);
  const r = await page.evaluate(() => {
    const b = document
      .querySelector("[data-test=stand] .stand-run")
      .getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const p = [r.x + r.w * f.fx, r.y + r.h * f.fy];
  const from = [p[0] + (f.fx < 0.5 ? 12 : -12), p[1]];
  if (!touch) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await nextFrame(page);
    await page.mouse.move(...p, { steps: 4 });
    await nextFrame(page);
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    const tp = ([px, py]) => [
      { x: px, y: py, id: 3, radiusX: 8, radiusY: 8, force: 1 },
    ];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: tp(from),
    });
    await nextFrame(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: tp(p),
    });
    await nextFrame(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  }
  await nextFrame(page);
  await nextFrame(page);
}

// The meter as drawn: the clock's ring, or the linear meter's box.
async function meterBox(page, L) {
  if (L.meter === "linear") return L.dial;
  const g = await dialGeometry(page);
  return { x: g.cx - g.r, y: g.cy - g.r, width: 2 * g.r, height: 2 * g.r };
}

// The words on, where they must be, then off once the line is clear.
async function onAndOff(page, { touch = false, direct = false } = {}) {
  const before = await shown(page);
  assert.equal(before.engine, false, "the offered aim keeps the king clear");
  assert.equal(before.king, false, "no words while the line is clear");
  const x = stanceThroughKing(before.aim, before.kingAt);
  assert.ok(x != null, "a spot on the line puts the king in the way");
  await standTo(page, x, before.aim.lineY, { touch });
  const on = await shown(page);
  assert.equal(on.engine, true, "the engine says the king is in the line");
  assert.equal(on.aim.thrower.set, true, "STAND set it");
  assert.equal(on.shown, true, "the words show");
  assert.equal(on.king, true);
  assert.equal(on.lead, KING_LINE);
  assert.match(
    on.text,
    /^THE KING IS IN THE WAY/,
    "read in the chip's capitals",
  );
  // where the thrower stands is what the engine reports (the page never makes one)
  assert.ok(Math.abs(on.aim.thrower.x - x) < 0.15, "the stance walked");
  if (!direct) {
    const meter = await meterBox(page, on.L);
    assert.ok(
      !overlaps(on.chip, meter),
      `clear of the meter: ${JSON.stringify([on.chip, meter, on.kingBox])}`,
    );
  }
  if (on.L.minimap)
    assert.ok(!overlaps(on.chip, on.L.minimap), "clear of the minimap");
  assert.ok(!overlaps(on.chip, on.target), "clear of the target");
  if (on.kingBox)
    assert.ok(!overlaps(on.chip, on.kingBox), "clear of the king");
  on.plans.forEach((p, i) =>
    assert.ok(!overlaps(on.chip, p), `clear of tray plate ${i}`),
  );
  assert.ok(
    on.chip.x >= 0 && on.chip.x + on.chip.width <= on.L.W,
    "on the screen",
  );
  // walked off the king's line, straight behind the target: gone at once
  await standTo(page, before.aim.marker.x, before.aim.lineY, { touch });
  const off = await shown(page);
  assert.equal(off.engine, false);
  assert.equal(off.king, false, "the words go with the line");
  assert.notEqual(off.lead, KING_LINE);
  if (!off.line) assert.equal(off.shown, false, "nothing else to say: no chip");
  return on;
}

for (const [kind, prefs, touch, name] of [
  ["desktop", {}, false, "a wide screen, the clock, by mouse"],
  [
    "desktop",
    { meter: "linear", meterSide: "left" },
    false,
    "a wide screen, the linear meter at the left",
  ],
  ["portrait", {}, true, "an upright phone, the clock, by finger"],
  [
    "portrait",
    { meter: "linear" },
    true,
    "an upright phone, the linear meter, by finger",
  ],
  ["landscape", {}, true, "a phone on its side, by finger"],
])
  browserTest(`the king in the line: on and off, ${name}`, async () => {
    const page = await at(kind, { prefs });
    try {
      const on = await onAndOff(page, { touch });
      // a learned device: the words alone, no stroke line
      assert.equal(on.line, null);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  });

browserTest("the king in the line: Direct shows the words too", async () => {
  const page = await at("desktop", { prefs: { meter: "direct" } });
  try {
    await onAndOff(page, { direct: true });
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

browserTest(
  "the king in the line: a learner's chip leads with the words over the stroke's line",
  async () => {
    const page = await at("portrait", { prefs: { throwsMade: 0 } });
    try {
      const before = await shown(page);
      assert.equal(before.line, LINES.rest, "coached as before");
      assert.equal(before.lead, null);
      const x = stanceThroughKing(before.aim, before.kingAt);
      await standTo(page, x, before.aim.lineY, { touch: true });
      // the STAND caption is speaking: the words stay, alone
      let on = await shown(page);
      assert.equal(on.lead, KING_LINE);
      // once the caption has gone the stroke's line is back under the words
      await page.waitForFunction(
        () => document.querySelector("[data-test=plan-caption]").hidden,
        null,
        { timeout: 5000 },
      );
      await nextFrame(page);
      on = await shown(page);
      assert.equal(on.lead, KING_LINE);
      assert.equal(on.line, LINES.rest);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest("the king in the line: a Kid match says so too", async () => {
  const page = await at("portrait", { position: "kid" });
  try {
    await onAndOff(page, { touch: true });
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

browserTest(
  "the king in the line: with reduced motion the words come and go with no animation",
  async () => {
    const page = await at("desktop", {
      context: { reducedMotion: "reduce" },
    });
    try {
      const on = await onAndOff(page);
      assert.equal(on.animation, "none");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "the king in the line: never on a throw this page only watches",
  async () => {
    const page = await at("desktop");
    try {
      const before = await shown(page);
      const x = stanceThroughKing(before.aim, before.kingAt);
      await standTo(page, x, before.aim.lineY);
      assert.equal((await shown(page)).king, true);
      // the same aim as someone else's throw on a shared pitch (game.mayAct false):
      // the engine's aim still says so, the page shows nothing
      await page.evaluate(() => {
        const g = window.__kubb.game;
        g.seat = { ...g.seat, mayAct: () => false };
      });
      await nextFrame(page);
      await nextFrame(page);
      const watched = await shown(page);
      assert.equal(watched.engine, true);
      assert.equal(watched.shown, false, "no words for another's throw");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);
