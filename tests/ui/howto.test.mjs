// HOW TO THROW's picture is the game's own throw display (Jamie, 2026-12-11: "this
// dialog shows the OLD 1.x throwing controls"): src/ui/howto.js draws the heads-up bar
// and the idle ghost with render/throw-hud.js's drawThrowGhost, the same call the game
// makes over a match (Game.drawGhostOn), and nothing of its own but the patch of pitch
// behind it. If the throw's display changes, the picture changes with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  STEPS,
  HOWTO_BANDS,
  drawHowto,
  ghostTime,
  ghostWindow,
  howtoGeometry,
} from "../../src/ui/howto.js";
import {
  GHOST_WORDS,
  drawThrowGhost,
  ghostAt,
  ghostTune,
} from "../../src/render/throw-hud.js";
import { descentFor, sweepFor } from "../../src/game/timed.js";

// a canvas that records every call and every property set, in order
function recorder() {
  const log = [];
  const ctx = new Proxy(
    {},
    {
      get(_, key) {
        if (key === "measureText")
          return (text) => {
            log.push(["measureText", text]);
            return { width: String(text).length * 8 };
          };
        return (...args) => log.push([key, ...args]);
      },
      set(_, key, value) {
        log.push(["set", key, value]);
        return true;
      },
    },
  );
  return { ctx, log };
}

const BOX = { width: 240, height: 260 };
const BACKGROUND = 5; // clearRect, fillStyle, beginPath, roundRect, fill

test("the picture is drawThrowGhost's drawing, call for call, over the pitch's green", () => {
  const sweep = sweepFor("standard");
  for (const touch of [false, true])
    for (const side of ["right", "left"])
      for (const [i, s] of STEPS.entries())
        for (const t of [0, 0.4, 1.2, 1.9, 2.6, 3.4]) {
          const a = recorder();
          drawHowto(a.ctx, { part: s.part, t, box: BOX, side, touch });
          const b = recorder();
          const { g, beside } = howtoGeometry(BOX, HOWTO_BANDS, side, touch);
          const f = ghostAt(
            ghostTime(s.part, t, HOWTO_BANDS, sweep),
            HOWTO_BANDS,
            sweep,
          );
          drawThrowGhost(b.ctx, g, HOWTO_BANDS, f, {
            alpha: 1 / ghostTune.alpha,
            width: BOX.width,
            beside,
          });
          const what = `step ${i + 1}, ${touch ? "touch" : "mouse"}, ${side}, t ${t}`;
          assert.deepEqual(a.log.slice(BACKGROUND), b.log, what);
          assert.ok(b.log.length > 10, what);
        }
});

test("the player's own bands and Throw setting go into the picture", () => {
  const bands = { powerLo: 90, powerHi: 130, releaseLo: 40, releaseHi: 80 };
  const a = recorder();
  drawHowto(a.ctx, { part: "all", t: 2, box: BOX, bands, level: "easy" });
  const b = recorder();
  const { g } = howtoGeometry(BOX, bands, "right", false);
  const sweep = sweepFor("easy");
  const descent = descentFor("easy");
  drawThrowGhost(
    b.ctx,
    g,
    bands,
    ghostAt(ghostTime("all", 2, bands, sweep, descent), bands, sweep, {
      descent,
    }),
    {
      alpha: 1 / ghostTune.alpha,
      width: BOX.width,
      beside: 0,
    },
  );
  assert.deepEqual(a.log.slice(BACKGROUND), b.log);
});

test("the bar fills the picture: the rail from the solid mark to the stripes", () => {
  const { g } = howtoGeometry(BOX, HOWTO_BANDS, "right", true);
  const top = g.y0 - (HOWTO_BANDS.releaseHi + 50) * g.scale;
  const foot = g.y0 + (HOWTO_BANDS.powerHi + 20) * g.scale;
  assert.ok(
    Math.abs(top - 14) < 1e-9 && Math.abs(foot - (BOX.height - 14)) < 1e-9,
  );
  // the fingertip (24 px) stays inside the picture on either side
  for (const side of ["right", "left"]) {
    const { g, beside } = howtoGeometry(BOX, HOWTO_BANDS, side, true);
    const x = g.chanX + g.chanW / 2 + beside;
    assert.ok(x - 24 >= 0 && x + 24 <= BOX.width, side);
  }
});

test("reduced motion holds a distinct still for each step", () => {
  const pictures = new Set();
  for (const { part } of STEPS) {
    const picture = (t) => {
      const { ctx, log } = recorder();
      drawHowto(ctx, { part, t, box: BOX, reduced: true });
      return JSON.stringify(log);
    };
    assert.equal(picture(0), picture(1));
    pictures.add(picture(0));
  }
  assert.equal(pictures.size, STEPS.length);
});

test("each step plays its part of the gesture", () => {
  const sweep = sweepFor("standard");
  const parts = { throw: "throw", power: "power", tap: "tap" };
  for (const s of STEPS) {
    const [a, b] = ghostWindow(s.part, HOWTO_BANDS, sweep);
    const seen = new Set();
    for (let u = a; u <= b; u += 0.01)
      seen.add(ghostAt(u, HOWTO_BANDS, sweep).step);
    if (parts[s.part]) assert.ok(seen.has(parts[s.part]), s.part);
    else assert.deepEqual([...seen].sort(), ["done", "power", "tap", "throw"]);
  }
});

test("the old meter's drawing is gone: nothing draws it, the dialog included", async () => {
  const src = await fs.readFile("src/ui/howto.js", "utf8");
  assert.doesNotMatch(src, /drawLinear|render\/dial\.js/);
  assert.match(src, /drawThrowGhost/);
  const linear = await import("../../src/render/linear.js");
  assert.equal(linear.drawLinear, undefined);
});

test("the words: every input, short, in the game's own words", () => {
  for (const s of STEPS)
    for (const k of ["touch", "mouse"]) {
      const [title, text] = s[k];
      assert.ok(title && text, k);
      // the 1.x bar's words: a knob, a dial, a clock, a slot
      assert.doesNotMatch(text, /\bknob\b|\bdial\b|\bclock\b|\bslot\b/i, k);
      for (const sentence of text.split(/(?<=[.!?:])\s+/))
        assert.ok(sentence.split(/\s+/).length <= 20, `${k}: ${sentence}`);
    }
  // the prompt the bar shows over the release is the step's title, and its words name
  // the same mark in every input: "solid", the bar's own word, which holds in every
  // scene (Black & White draws it light, not yellow)
  for (const k of ["touch", "mouse"]) {
    const [title] = STEPS[1][k];
    assert.equal(title.toUpperCase(), GHOST_WORDS.power, k);
  }
  for (const k of ["touch", "mouse"]) {
    const [title, text] = STEPS[2][k];
    assert.equal(title, "Release", k);
    assert.equal(title.toUpperCase(), GHOST_WORDS.tap, k);
    assert.match(text, /\bthe solid mark\b/, k);
  }
  for (const s of STEPS)
    for (const k of ["touch", "mouse"])
      assert.doesNotMatch(s[k].join(" "), /yellow/i, k);
});
