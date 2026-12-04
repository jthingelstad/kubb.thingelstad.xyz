// "The king is in the way" in a real browser (engine 1.13.0's aim.kingInLine,
// src/game/coach.js withKing, Hud.showCoach): a baton at a field kubb past the king,
// from a match played in Node as the page plays it (tests/game/king-line.mjs), adopted
// here. The words are not there while the offered aim is clear, come when STAND walks the
// thrower onto the king's line (two fingers, or a sideways scroll, since web 1.26.0), stay
// clear of the king, the target, the bar, the minimap and the tray, and go the moment the
// line is clear: by mouse and by finger, for a learner, for a Kid match and with reduced
// motion; never on a throw this page only watches.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, adoptFixture, nextFrame } from "./browser.mjs";
import { fieldBaton, stanceThroughKing } from "./king-line.mjs";
import { KING_LINE } from "../../src/game/coach.js";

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

const stanceY = (page) =>
  page.evaluate(() => window.__kubb.game.out.aim.thrower.y);

// Walk the thrower to ground (x, y) as a player does since web 1.26.0 (STAND has no
// plate): two fingers dragged on the pitch, or a sideways scroll and W/S with a mouse
// (src/game/game.js twoFingers, standBy, wheel). A few strokes, each from where the
// engine put the stance, so its clamps and the screen's scale are its own.
async function standTo(page, x, y, { touch = false } = {}) {
  for (let i = 0; i < 4; i++) {
    const m = await page.evaluate(
      ([x, y]) => {
        const g = window.__kubb.game;
        const a = g.out.aim;
        const t = a.thrower;
        const hw = a.halfWidth ?? 2.5;
        const lineY = a.lineY ?? 0;
        const fwd = Math.max(lineY, a.forwardY ?? lineY);
        const limit = a.projectile === "kubb" && a.kidY == null ? lineY : fwd;
        // stand-pad.js standSpan, as game.js standBy reads it
        const depth = limit + 0.6 - (lineY - (a.backMax ?? 3));
        const r = g.canvas.getBoundingClientRect();
        return {
          dx: ((x - t.x) / (2 * hw)) * g.W,
          dy: g.out.aim.thrower.y === y ? 0 : (-(y - t.y) / depth) * g.H,
          left: r.left,
          top: r.top,
          W: g.W,
          H: g.H,
          off: Math.hypot(x - t.x, y - t.y),
        };
      },
      [x, y],
    );
    if (m.off < 0.05) break;
    if (!touch) {
      await page.mouse.move(m.left + m.W * 0.3, m.top + m.H * 0.3);
      await page.mouse.wheel(m.dx, 0);
      // a mouse has no depth to scroll: W and S step forward and back
      const key = y > (await stanceY(page)) ? "w" : "s";
      for (let k = 0; k < 400; k++) {
        const now = await stanceY(page);
        if (Math.abs(now - y) < 0.04 || (key === "w") !== y > now) break;
        await page.keyboard.down(key);
        await nextFrame(page);
        await page.keyboard.up(key);
      }
    } else {
      const cdp = await page.context().newCDPSession(page);
      const f1 = [m.left + m.W * 0.3, m.top + m.H * 0.3];
      const f2 = [m.left + m.W * 0.6, m.top + m.H * 0.3];
      const tp = (d, e) => [
        { x: f1[0] + d, y: f1[1] + e, id: 1, radiusX: 8, radiusY: 8, force: 1 },
        { x: f2[0] + d, y: f2[1] + e, id: 2, radiusX: 8, radiusY: 8, force: 1 },
      ];
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [tp(0, 0)[0]],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: tp(0, 0),
      });
      await nextFrame(page);
      for (let k = 1; k <= 6; k++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: tp((m.dx * k) / 6, (m.dy * k) / 6),
        });
        await nextFrame(page);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await cdp.detach();
    }
    await nextFrame(page);
    await nextFrame(page);
  }
  await nextFrame(page);
}

// The meter as drawn: the bar's box where it shows (with a mouse; on touch it is
// hidden until a pull).
async function meterBox(page, L) {
  const hidden = await page.evaluate(() => window.__kubb.game.hiddenOn());
  return hidden ? null : L.dial;
}

// The words on, where they must be, then off once the line is clear.
async function onAndOff(page, { touch = false } = {}) {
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
  const meter = await meterBox(page, on.L);
  if (meter) {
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
  ["desktop", {}, false, "a wide screen, by mouse"],
  [
    "desktop",
    { meterSide: "left" },
    false,
    "a wide screen, the bar at the left",
  ],
  ["portrait", {}, true, "an upright phone, by finger"],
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

browserTest(
  "the king in the line: a learner sees the words alone, the throw teaching itself",
  async () => {
    const page = await at("portrait", { prefs: { throwsMade: 0 } });
    try {
      const before = await shown(page);
      assert.equal(before.shown, false, "the bar's hint teaches: no chip");
      const x = stanceThroughKing(before.aim, before.kingAt);
      await standTo(page, x, before.aim.lineY, { touch: true });
      const on = await shown(page);
      assert.equal(on.lead, KING_LINE);
      assert.equal(on.line, null);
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
