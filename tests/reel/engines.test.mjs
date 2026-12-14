// The reel function's package and the share check on the match's own engine
// (docs/ENGINES.md, docs/CHECKS.md "Engines"). The site carries one engine today, so a
// second is made at test time: a vendor folder in a temporary directory synced from a
// stand-in kubb-engine (tests/engine/engine-fixture.mjs), 0.7.4 as the newest and
// 0.6.9 kept, the vendored sources with only the version changed. Both play alike;
// what these pin is which engine each path runs, what the package carries, and that a
// match of an engine not carried is refused as before.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { asciiJson } from "../../backend/api/checks.mjs";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { carriedLookup } from "../../backend/reels/carried.mjs";
import { checkShare } from "../../backend/reels/check.mjs";
import { packageEngines } from "../../backend/reels/handler.mjs";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  bundleReels,
  engineEntries,
  reelEngines,
} from "../../tools/reels-bundle.mjs";
import { devCarried, devReelEngines } from "../../tools/reels-dev.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { sync } from "../../tools/vendor.mjs";
import { makeEngineRepo, makeVendorRoot } from "../engine/engine-fixture.mjs";

const repo = makeEngineRepo(["0.6.9", "0.7.4"]);
const root = makeVendorRoot();
sync({ root: root.dir, repo: repo.dir, tag: "v0.6.9" });
sync({ root: root.dir, repo: repo.dir, tag: "v0.7.4", keep: true });
const vendorDir = path.join(root.dir, "vendor");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "kubb-reel-engines-"));
test.after(() => {
  repo.clean();
  root.clean();
  fs.rmSync(scratch, { recursive: true, force: true });
});

const carried = devCarried(vendorDir);
const T0 = 1_700_000_000_000;

test("the package carries one bundle per engine, newest first, the same bytes every time", async () => {
  assert.equal(reelEngines(vendorDir), "0.7,0.6");
  assert.deepEqual(devReelEngines(vendorDir), ["0.7", "0.6"]);
  // this checkout: 3.1 with 3.0, 2.1 and 1.13 live beside it (docs/ENGINES.md),
  // REEL_ENGINES "3.1,3.0,2.1,1.13"
  assert.equal(reelEngines(), "3.1,3.0,2.1,1.13");
  assert.deepEqual(
    engineEntries().map((e) => e.name),
    carriedEngines().map((e) => `engines/${e.mm}.json`),
  );

  const two = engineEntries(vendorDir);
  assert.deepEqual(
    two.map((e) => e.name),
    ["engines/0.7.json", "engines/0.6.json"],
  );
  const read = two.map((e) => JSON.parse(e.data));
  assert.deepEqual(
    read.map((x) => x.engine),
    ["0.7.4", "0.6.9"],
  );
  assert.deepEqual(read[0].sources, bundleLua(path.join(vendorDir, "engine")));
  const again = engineEntries(vendorDir);
  two.forEach((e, i) => assert.ok(e.data.equals(again[i].data), e.name));

  const a = await bundleReels({ vendorDir });
  const b = await bundleReels({ vendorDir });
  assert.ok(a.zip.equals(b.zip));
  assert.equal(a.key, b.key);
  const text = a.zip.toString("latin1");
  assert.ok(text.includes("engines/0.7.json"));
  assert.ok(text.includes("engines/0.6.json"));
  assert.ok(!text.includes("lua-sources.json"));
  // nothing that draws or encodes: no canvas, fonts, sounds or ffmpeg
  for (const gone of ["@napi-rs/canvas", "fonts/", "sounds/", "ffmpeg"])
    assert.ok(!text.includes(gone), gone);
});

test("the function reads each engine of its package once, and only one it holds", () => {
  const dir = path.join(scratch, "engines");
  fs.mkdirSync(dir, { recursive: true });
  for (const e of engineEntries(vendorDir))
    fs.writeFileSync(path.join(scratch, e.name), e.data);
  // a file that names another engine than its name is not carried
  fs.writeFileSync(
    path.join(dir, "0.5.json"),
    JSON.stringify({ engine: "0.7.4", sources: {} }),
  );
  const lookup = packageEngines(dir);
  assert.deepEqual(lookup.list().sort(), ["0.5", "0.6", "0.7"]);
  assert.equal(lookup("0.6").engine, "0.6.9");
  assert.equal(lookup("0.6"), lookup("0.6"));
  assert.equal(lookup("0.7").engine, "0.7.4");
  assert.equal(lookup("0.5"), null);
  assert.equal(lookup("0.8"), null);
});

test("carriedLookup: a set, a function, or one engine as a set of one", () => {
  const set = { 0.6: { engine: "0.6.9", sources: 1 } };
  assert.equal(carriedLookup({ carried: set })("0.6").engine, "0.6.9");
  assert.equal(carriedLookup({ carried: set })("toString"), null);
  assert.equal(carriedLookup({ carried: () => undefined })("0.6"), null);
  const one = carriedLookup({ engine: "0.7.4", sources: 2 });
  assert.deepEqual(one("0.7"), { engine: "0.7.4", sources: 2 });
  assert.equal(one("0.6"), null);
  assert.equal(carriedLookup({})("0.7"), null);
});

test("a shared match is checked on the engine it names, and one not carried is refused", async () => {
  const older = carried("0.6");
  const played = await playSolo(soloSetup(2), older.sources);
  const g = {
    engine: "0.6.9",
    start: played.start,
    log: played.log,
    end: { winner: played.end.winner, throws: played.end.throws },
  };
  const out = await checkShare({ g, carried, engines: ["0.7", "0.6"] });
  assert.equal(out.ok, true);
  assert.equal(out.engine, "0.6.9");
  assert.equal(
    JSON.parse(out.replay).engine.split(".").slice(0, 2).join("."),
    "0.6",
  );
  // REEL_ENGINES without it, or an engine the package does not hold: as today
  for (const [share, engines] of [
    [g, ["0.7"]],
    [{ ...g, engine: "0.5.2" }, ["0.7", "0.6", "0.5"]],
    [{ ...g, engine: "junk" }, ["0.7", "0.6"]],
  ])
    assert.deepEqual(await checkShare({ g: share, carried, engines }), {
      ok: false,
      why: "engine",
      step: "engine",
    });
});

// The api function with the reel function's REEL_ENGINES: what it asks.
function apiWith({ engines, store }) {
  const checked = [];
  const api = createApi({
    store,
    now: () => T0,
    reelEngines: engines,
    checkShare: async (g) => {
      checked.push(g.engine);
      return { ok: false, why: "does-not-replay" };
    },
    log: () => {},
  });
  const post = async (path, body) =>
    JSON.parse(
      (
        await api.handle({
          method: "POST",
          path,
          query: new URLSearchParams(),
          headers: {},
          body: Buffer.from(asciiJson(body)),
        })
      ).body,
    );
  return { checked, share: (g) => post("/share", { g }) };
}

test("after the site moves to 0.8: a 0.7 share is still checked, until 0.7 is dropped", async () => {
  const store = memoryStore({ now: () => T0 });
  // a 0.7 share from an iPhone build still on 0.7 goes on to the check (shaped like a
  // match, so the api's cheap refusals, backend/api/checks.mjs shareProblem, pass it)
  const share = {
    engine: "0.7.4",
    start: JSON.stringify({ opts: {} }),
    log: [{ a: { type: "throw" } }],
    end: { winner: "A", throws: 1 },
  };
  const later = apiWith({ engines: ["0.8", "0.7"], store });
  const asked = await later.share(share);
  assert.deepEqual(later.checked, ["0.7.4"]);
  assert.equal(asked.why, "does-not-replay");

  // once 0.7 is dropped: a share is refused before the check, as any engine not
  // carried is
  const dropped = apiWith({ engines: ["0.8"], store });
  assert.equal((await dropped.share(share)).why, "engine");
  assert.deepEqual(dropped.checked, []);
});
