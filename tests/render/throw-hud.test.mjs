// The throw's heads-up display keeps its words off the tray (render/throw-hud.js,
// keepOff; QA 2.0: on a phone held upright "TAP ON THE SOLID MARK! · 8 M" ran under the
// ARC plate at the left edge).
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawThrowHud, drawThrowGhost } from "../../src/render/throw-hud.js";
import { linearGeometry } from "../../src/render/linear.js";

// a canvas that only records where its words go: each character 8 px wide
function fakeCtx() {
  const words = [];
  let font = "19px x";
  return {
    words,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeText() {},
    fillText(text, x, y) {
      words.push({ text, x, y, align: this.textAlign, size: parseFloat(font) });
    },
    measureText(text) {
      return { width: text.length * 8 * (parseFloat(font) / 19) };
    },
    set font(f) {
      font = f;
    },
    get font() {
      return font;
    },
  };
}

// a 430 px phone held upright; the bar just right of the middle
const W = 430;
const g = linearGeometry({ x: 250, y: 420, width: 60, height: 300 }, "right");
const st = {
  arm: 30,
  phase: "swing",
  powerLo: 100,
  powerHi: 120,
  releaseLo: 60,
  releaseHi: 70,
  prompt: "TAP ON THE SOLID MARK!",
  distance: "8 M",
};

function leftEdge(w) {
  return w.align === "right" ? w.x - w.text.length * 8 * (w.size / 19) : w.x;
}

test("without the tray the words go toward the middle, on one line", () => {
  const ctx = fakeCtx();
  drawThrowHud(ctx, g, st, { width: W });
  assert.equal(ctx.words.length, 1);
  assert.equal(ctx.words[0].align, "right");
});

test("the tray at the left, at the words' height: the words keep off it", () => {
  const ctx = fakeCtx();
  const x = g.chanX + g.chanW / 2;
  // the tray's column at the left edge, over the whole height of the bar
  const tray = { x: 12, y: 0, width: 80, height: 2000 };
  drawThrowHud(ctx, g, st, { width: W, keepOff: tray });
  assert.ok(ctx.words.length >= 1);
  for (const w of ctx.words) {
    if (w.align === "right")
      assert.ok(
        leftEdge(w) >= tray.x + tray.width,
        `"${w.text}" starts at ${leftEdge(w)}, under the tray`,
      );
    else assert.ok(w.x > x, `"${w.text}" right of the bar`);
  }
});

test("a tray above or below the words takes no room from them", () => {
  const ctx = fakeCtx();
  drawThrowHud(ctx, g, st, {
    width: W,
    keepOff: { x: 12, y: 0, width: 80, height: 10 },
  });
  assert.equal(ctx.words.length, 1);
  assert.equal(ctx.words[0].align, "right");
});

// On touch the game's ghost leaves its fingertip out (web 3.1.15): the THROW button,
// over the canvas, shows the taps itself (Game.drawGhostOn).
test("the ghost without its finger draws the display alone", () => {
  const arcs = (finger) => {
    const ctx = fakeCtx();
    let n = 0;
    ctx.arc = () => n++;
    const f = {
      arm: -100,
      back: 100,
      step: "power",
      finger: 1,
      down: true,
      tap: 0.5,
      alpha: 1,
    };
    drawThrowGhost(ctx, g, st, f, { width: W, finger });
    return n;
  };
  const hud = (() => {
    const ctx = fakeCtx();
    let n = 0;
    ctx.arc = () => n++;
    drawThrowHud(
      ctx,
      g,
      { ...st, arm: -100, back: 100, phase: "winding" },
      {
        width: W,
      },
    );
    return n;
  })();
  assert.equal(arcs(false), hud, "the display's own knob only");
  assert.equal(arcs(true), hud + 2, "the fingertip and its tap's ring");
});
