// Toppling the king (web 3.1.29, src/game/king-moment.js): the pitch shakes, KING!
// shows for a second, a phone buzzes while Haptics is on; under Reduce Motion nothing
// moves and KING! simply shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

fakeDom();
const { KING_MOMENT, kingMoment, hapticsOn, canVibrate } =
  await import("../../src/game/king-moment.js");

const store = (v) => ({ get: (_k, f) => v ?? f, set() {} });

function canvas() {
  const runs = [];
  return {
    runs,
    animate: (frames, opts) => runs.push({ frames, opts }),
  };
}

test("the king topples: a shake, KING! for a second, a buzz", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const host = document.createElement("div");
  const c = canvas();
  const buzzes = [];
  const el = kingMoment({
    canvas: c,
    host,
    reduced: false,
    haptics: () => true,
    nav: { vibrate: (p) => buzzes.push(p) },
  });
  assert.equal(c.runs.length, 1);
  assert.equal(c.runs[0].opts.duration, KING_MOMENT.shakeMs);
  assert.equal(c.runs[0].frames[0].transform, "none");
  assert.equal(c.runs[0].frames.at(-1).transform, "none");
  assert.deepEqual(buzzes, [[35, 50, 25]]);
  assert.equal(byTest(host, "king-word").textContent, "KING!");
  assert.equal(el.classList.contains("still"), false);
  t.mock.timers.tick(KING_MOMENT.wordMs - 1);
  assert.ok(byTest(host, "king-word"), "still there before a second");
  t.mock.timers.tick(1);
  assert.equal(byTest(host, "king-word"), null, "gone after a second");
});

test("Reduce Motion: no shake, KING! simply shows; Haptics off: no buzz", () => {
  const host = document.createElement("div");
  const c = canvas();
  const buzzes = [];
  const el = kingMoment({
    canvas: c,
    host,
    reduced: true,
    haptics: () => false,
    nav: { vibrate: (p) => buzzes.push(p) },
  });
  assert.equal(c.runs.length, 0);
  assert.deepEqual(buzzes, []);
  assert.ok(el.classList.contains("still"));
});

test("a second king replaces the first word; no vibrate, no buzz", () => {
  const host = document.createElement("div");
  kingMoment({ host, nav: {} });
  kingMoment({ host, nav: {} });
  assert.equal(host.querySelectorAll(".king-word").length, 1);
});

test("Haptics is on unless turned off; only where the device vibrates", () => {
  assert.equal(hapticsOn(store(null)), true);
  assert.equal(hapticsOn(store("on")), true);
  assert.equal(hapticsOn(store("off")), false);
  assert.equal(canVibrate({ vibrate() {} }), true);
  assert.equal(canVibrate({}), false);
  assert.equal(canVibrate(undefined), false);
});
