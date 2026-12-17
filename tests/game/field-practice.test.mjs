// Local, untagged integration fixture. The distribution and replay vendor are untouched.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import {
  controlOf,
  fractionOf,
  sideLabel,
  valueAt,
} from "../../src/game/plan-sliders.js";
import {
  beginDescent,
  descentAt,
  powerTap,
  timedRelease,
  timedSamples,
} from "../../src/game/timed.js";

const directory = process.env.KUBB_DEVELOPMENT_ENGINE;
test(
  "development drill SPIN reaches the launch through the slider and timed taps",
  { skip: !directory },
  async () => {
    const sources = JSON.parse(
      await readFile(join(directory, "sources.json"), "utf8"),
    );
    const e = await Engine.create({ sources });
    try {
      // Same slider positions as Apple's TimedThrowTests.developmentDrillSpin.
      for (const [position, rate] of [
        [0, 0],
        [0.001, 0.025],
        [0.125, 3.125],
        [0.25, 6.25],
        [0.5, 12.5],
        [1, 25],
        [1.5, 36],
        [2, 47],
        [3, 69],
      ]) {
        for (const sign of position === 0 ? [1] : [-1, 1]) {
          e.newPractice({ scene: "day", surface: "grass" });
          e.setDrill(true);
          const { aim } = e.aim();
          assert.equal(aim.projectile, "kubb");
          const c = controlOf(aim.controls, "side", true);
          const taps = position * sign;
          e.setSpin(valueAt(c, fractionOf(c, taps)));
          const { dial, aim: adjusted } = e.view();
          assert.ok(Math.abs(adjusted.controls.spin.value - taps) < 1e-9);
          if (position === 0.001) {
            assert.equal(
              sideLabel(adjusted.plan, true, adjusted.controls.spin),
              sign < 0 ? "SPIN <0.01L" : "SPIN <0.01R",
            );
          }
          const stroke = beginDescent(0, "standard");
          const power = descentAt((dial.powerLo + dial.powerHi) / 2, stroke);
          powerTap(stroke, power, dial);
          const mark = (dial.releaseLo + dial.releaseHi) / 2;
          const time = power + (stroke.back + mark) / stroke.sweep;
          const shot = timedRelease(stroke, time);
          assert.equal(shot.why, undefined);
          const { action } = e.frame({ touch: timedSamples(shot, dial) });
          assert.equal(action.input, "touch");
          assert.equal(action.how, "drill");
          assert.equal(action.verdicts.powerV, 0);
          assert.equal(action.verdicts.releaseV, 0);
          assert.ok(Math.abs(action.plan.spin - taps) < 1e-9);
          assert.ok(Math.abs(action.launch.spin - sign * rate) < 1e-9);
          assert.equal(action.launch.wobble, 0);
        }
      }
    } finally {
      e.lua.global.close();
    }
  },
);

test(
  "offline field practice uses the active engine and a real timed throw",
  {
    skip: !directory || process.env.KUBB_FIELD_PRACTICE !== "1",
  },
  async () => {
    const sources = JSON.parse(
      await readFile(join(directory, "sources.json"), "utf8"),
    );
    const e = await Engine.create({ sources });
    const replay = await Engine.create({ sources });
    try {
      assert.ok(e.geometry.kubb.outline.length > 16);
      const { crownProfile, crownTip, crownGroove, w } = e.geometry.king;
      const cuts = crownProfile.filter(([, cut]) => cut === 1);
      assert.equal(cuts.length, 2);
      assert.ok(
        Math.abs((cuts[1][0] - cuts[0][0]) * w - 2 * crownGroove) < 1e-9,
      );
      const center = crownProfile.filter(([u, c]) => !c && u > 0.3 && u < 0.7);
      assert.equal(center.length, 2);
      assert.ok(Math.abs((center[1][0] - center[0][0]) * w - crownTip) < 1e-9);
      e.sliceMs = 0; // Only the first step fits in the release frame.
      e.newPractice({ surface: "grass" });
      function verifyReplay(action) {
        const { practiceBefore } = e.call("reportThrow");
        replay.call("restorePractice", { checkpoint: practiceBefore });
        replay.apply(action);
        assert.deepEqual(replay.recording(), e.recording());
      }
      function taps(plan, delay = 0) {
        const { dial } = e.view();
        const stroke = beginDescent(0, "standard");
        const back = (plan.powerLo + plan.powerHi) / 2;
        const power = descentAt(back, stroke);
        powerTap(stroke, power, dial);
        const release = power + (back + plan.release) / stroke.sweep;
        const shot = timedRelease(stroke, release + delay);
        assert.equal(shot.why, undefined);
        let frame;
        const start = e.frame({ touch: timedSamples(shot, dial) }, (done) => {
          assert.equal(frame, undefined);
          frame = done;
        });
        assert.equal(start.inFlight, true);
        for (let i = 0; i < 1200 && !frame; i++) e.advance(4);
        assert.ok(frame);
        assert.deepEqual(frame.action, start.action);
        // contacts only lists pairs. A grass skip can still list k1 first.
        const { contacts, batonLanding } = frame.recording.timeline;
        const hit = contacts.find(
          (c) => c.idA === frame.recording.projectile.id,
        );
        assert.ok(hit);
        assert.equal(hit.idB, "k1");
        assert.ok(hit.t < batonLanding.t, "baton landed before reaching wood");
        verifyReplay(start.action);
        return frame;
      }
      for (let trial = 0; trial < 2; trial++) {
        const { plan } = e.aim().aim;
        assert.ok(Math.abs(plan.dist - 1) < 1e-8);
        const { action, recording } = taps(plan);
        assert.equal(action.launch.tumble, 0);
        assert.equal(action.launch.tip, Math.PI / 2);
        assert.equal(recording.result.hit, "k1");
        // Keep the meter center distinct from the faster saved throw.
        // This exact pitch and stroke are shared with the Apple fixture.
        assert.ok(Math.abs(action.launch.speed - 7) < 0.000001);
        assert.equal(recording.result.down, 5);
        assert.deepEqual(recording.result.toppled, [
          "k1",
          "k2",
          "k3",
          "k4",
          "k5",
        ]);
        e.call("reset");
      }
      // Keep a deliberate 15 mm offset through a change of stance and ARC.
      // Compare the launch line with the marker before any wood can deflect it.
      const { x, y } = e.aim().aim.marker;
      for (const distance of [1.5, 1.8, 2]) {
        for (const arc of [null, 45, 90, 165]) {
          const offset = arc === null || arc === 90 ? 0.015 : -0.015;
          e.setTarget(x + offset, y, false);
          e.setStance(x, y - distance);
          if (arc !== null) e.setArc(arc);
          const { marker, plan } = e.aim().aim;
          assert.equal(marker.x, x + offset);
          assert.equal(plan.arcSet, arc !== null);
          if (arc !== null) assert.equal(plan.release, arc);
          const { action } = taps(plan);
          assert.equal(action.stance.x, x);
          assert.equal(action.stance.y, y - distance);
          assert.equal(action.target.x, marker.x);
          assert.equal(action.target.y, y);
          assert.equal(action.launch.loft, plan.loft);
          // Timed samples quantize the arm angles to fractions of a degree.
          assert.ok(Math.abs(action.launch.speed - plan.speed) < 0.0001);
          const dx = Math.tan(action.launch.swivel) * distance;
          assert.ok(Math.abs(dx - offset) < 0.00001);
          e.call("reset");
        }
      }
      // Hold power at the mark. Sliding ARC through 90 must not add
      // half a turn. Release timing changes the line alone.
      const lines = [];
      for (const arc of [89.99, 90, 90.01]) {
        for (const delay of [-0.01, 0, 0.01]) {
          e.setStance(1.32, 2.35);
          e.setArc(arc);
          const { plan } = e.aim().aim;
          assert.ok(Math.abs(plan.dist - 1.8) < 1e-8);
          const { action } = taps(plan, delay);
          const { launch } = action;
          assert.ok(Math.abs(launch.loft - 28.8) < 0.004);
          assert.ok(Math.abs(launch.tip - Math.PI / 2) < 0.001);
          assert.ok(launch.tumble >= 0 && launch.tumble < 0.001);
          if (arc === 90) lines.push(launch.swivel);
          e.call("reset");
        }
      }
      assert.ok(lines[0] > lines[1] && lines[1] > lines[2]);
      // An on-bar release less than half a tick from the cap used to round
      // onto a sky penalty. Exercise the same POWER and RELEASE path as a tap.
      e.setStance(1.32, 2.35);
      e.setArc(165);
      const { dial } = e.view();
      assert.ok(dial.timedStopMax < 180 && dial.releaseHi > 180);
      const stroke = beginDescent(0, "standard");
      const power = descentAt(68, stroke);
      powerTap(stroke, power, dial);
      const tap = power + (stroke.back + 179.9996) / stroke.sweep;
      const shot = timedRelease(stroke, tap);
      assert.equal(shot.why, undefined);
      const { action } = e.frame({ touch: timedSamples(shot, dial) });
      assert.equal(action.swing.stop, dial.timedStopMax);
      assert.equal(action.verdicts.releaseV, 0);
      assert.ok(Math.abs(action.launch.loft - 51.3) < 0.001);
      assert.ok(Math.abs(action.launch.swivel) < 0.03);
      verifyReplay(action);
      e.call("reset");
      e.call("setDrill", { on: true });
      e.call("setDrill", { on: false });
      assert.ok(Math.abs(e.aim().aim.plan.dist - 1) < 1e-8);
    } finally {
      replay.lua.global.close();
      e.lua.global.close();
    }
  },
);
