// Local, untagged integration fixture. The distribution and replay vendor are untouched.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import {
  beginDescent,
  descentAt,
  powerTap,
  timedRelease,
  timedSamples,
} from "../../src/game/timed.js";

const directory = process.env.KUBB_DEVELOPMENT_ENGINE;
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
      e.sliceMs = 0; // Only the first step fits in the release frame.
      e.newPractice({ surface: "grass" });
      function taps(plan, delay = 0) {
        const stroke = beginDescent(0, "standard");
        const back = (plan.powerLo + plan.powerHi) / 2;
        const power = descentAt(back, stroke);
        powerTap(stroke, power);
        const release = power + (back + plan.release) / stroke.sweep;
        const shot = timedRelease(stroke, release + delay);
        assert.equal(shot.why, undefined);
        let frame;
        const start = e.frame({ touch: timedSamples(shot) }, (done) => {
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
        const { practiceBefore } = e.call("reportThrow");
        replay.call("restorePractice", { checkpoint: practiceBefore });
        replay.apply(start.action);
        assert.deepEqual(replay.recording(), e.recording());
        return frame;
      }
      for (let trial = 0; trial < 2; trial++) {
        const { plan } = e.aim().aim;
        assert.ok(Math.abs(plan.dist - 1) < 1e-8);
        const { action, recording } = taps(plan);
        assert.equal(action.launch.tumble, 0);
        assert.equal(action.launch.tip, Math.PI / 2);
        assert.equal(recording.result.hit, "k1");
        assert.equal(recording.result.down, 5);
        e.call("reset");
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
      e.call("setDrill", { on: true });
      e.call("setDrill", { on: false });
      assert.ok(Math.abs(e.aim().aim.plan.dist - 1) < 1e-8);
    } finally {
      replay.lua.global.close();
      e.lua.global.close();
    }
  },
);
