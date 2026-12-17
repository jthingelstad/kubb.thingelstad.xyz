// Local, untagged integration fixture. The distribution and replay vendor are untouched.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { timedSamples } from "../../src/game/timed.js";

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
    try {
      assert.ok(e.geometry.kubb.outline.length > 16);
      e.newPractice({ surface: "grass" });
      for (let trial = 0; trial < 2; trial++) {
        const { plan } = e.aim().aim;
        assert.ok(Math.abs(plan.dist - 1) < 1e-8);
        const touch = timedSamples({
          back: (plan.powerLo + plan.powerHi) / 2,
          stop: plan.release,
        });
        const { action, recording } = e.frame({ touch });
        assert.equal(action.launch.tumble, 0);
        assert.equal(action.launch.tip, Math.PI / 2);
        assert.equal(recording.result.hit, "k1");
        assert.equal(recording.result.down, 5);
        e.call("reset");
      }
      e.call("setDrill", { on: true });
      e.call("setDrill", { on: false });
      assert.ok(Math.abs(e.aim().aim.plan.dist - 1) < 1e-8);
    } finally {
      e.lua.global.close();
    }
  },
);
