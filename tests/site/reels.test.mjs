// The reel function's hosting (docs/CHECKS.md): named for the highlight reels it once
// rendered, it now only checks (a shared match, a pitch's result, badges, score
// sheets), so the templates give it no layer, no bucket and no table, and its package
// carries the engines and wasmoon alone.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { bundleReels } from "../../tools/reels-bundle.mjs";
import { majorMinor, parseEngines } from "../../backend/reels/tag.mjs";

const json = async (file) => JSON.parse(await fs.readFile(file, "utf8"));

test("engines", () => {
  assert.equal(majorMinor("0.7.1"), "0.7");
  assert.equal(majorMinor("10.12"), "10.12");
  assert.equal(majorMinor("x"), null);
  assert.deepEqual(parseEngines("0.7, 0.8.2,junk"), ["0.7", "0.8"]);
  assert.deepEqual(parseEngines(undefined), []);
});

test("the reel function: arm64 Node 24, 3008 MB, 5 minutes, two at a time, nothing that renders", async () => {
  const t = await json("infra/site.json");
  const R = t.Resources;
  const fn = R.ReelsFunction.Properties;
  assert.equal(fn.Runtime, "nodejs24.x");
  assert.deepEqual(fn.Architectures, ["arm64"]);
  assert.equal(fn.MemorySize, 3008);
  assert.equal(fn.Timeout, 300);
  assert.equal(fn.ReservedConcurrentExecutions, 2);
  assert.equal(fn.Layers, undefined);
  assert.deepEqual(Object.keys(fn.Environment.Variables), ["REEL_ENGINES"]);
  assert.equal(R.ReelsLogs.Properties.RetentionInDays, 30);
  for (const name of ["ReelsLogs", "ReelsRole", "ReelsFunction"])
    assert.equal(R[name].Condition, "HasReels", name);
  // the renderer's pieces are gone: its layer, its async retries, its videos' expiry
  for (const name of ["ReelsLayer", "ReelsInvokeConfig"])
    assert.equal(R[name], undefined, name);
  assert.equal(t.Parameters.ReelsLayerKey, undefined);
  const rules = R.SiteBucket.Properties.LifecycleConfiguration.Rules;
  assert.ok(!rules.some((r) => r.Prefix === "reels/"));
  assert.ok(!JSON.stringify(t).includes("ffmpeg"));
});

test("the reel role: its own logs, nothing else", async () => {
  const R = (await json("infra/site.json")).Resources;
  const st = R.ReelsRole.Properties.Policies[0].PolicyDocument.Statement;
  assert.deepEqual(
    st.map((s) => s.Sid),
    ["OwnLogs"],
  );
  assert.deepEqual(st[0].Action, ["logs:CreateLogStream", "logs:PutLogEvents"]);
  assert.deepEqual(st[0].Resource, { "Fn::GetAtt": ["ReelsLogs", "Arn"] });
});

test("the api's roles no longer write the reels' day counters", async () => {
  const text = await fs.readFile("infra/pitches.json", "utf8");
  assert.ok(!text.includes("reels#"));
});

test("the reel package is the same every time, named by its contents, with what the function needs", async () => {
  const a = await bundleReels();
  const b = await bundleReels();
  assert.ok(a.zip.equals(b.zip));
  assert.equal(a.key, b.key);
  assert.match(a.key, /^reels\/[0-9a-f]{64}\.zip$/);
  const text = a.zip.toString("latin1");
  for (const name of [
    "index.mjs",
    "package.json",
    "engines/1.13.json",
    "node_modules/wasmoon/dist/glue.wasm",
  ])
    assert.ok(text.includes(name), name);
  for (const name of ["fonts/", "sounds/", "@napi-rs/canvas", "ffmpeg"])
    assert.ok(!text.includes(name), name);
});
