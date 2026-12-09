// The release label and the freshness check (src/site/release.js,
// src/net/freshness.js): the deployed release is newer only when its web
// commit differs, the check never reads a cache, waits between asks, and
// calls onStale once.
import assert from "node:assert/strict";
import test from "node:test";
import {
  alsoText,
  enginesChanged,
  isStale,
  makeRelease,
  releaseText,
} from "../../src/site/release.js";
import { watchFreshness } from "../../src/net/freshness.js";

const A = "a2659b744210e4c5baa5b69c672e11ec87f9bfab";
const B = "bc5199f0000000000000000000000000000000aa";

test("the label: the app's version and the newest engine's, one engine", () => {
  assert.equal(
    releaseText({ version: "0.2.0", web: A, engine: "0.8.1" }),
    "0.2.0 (0.8.1)",
  );
  // the same number for the app and its engine (2.1.2): one number
  assert.equal(releaseText({ version: "2.1.2", engine: "2.1.2" }), "2.1.2");
  assert.equal(releaseText({ version: "2.1.2", engine: null }), "2.1.2 (dev)");
  assert.deepEqual(makeRelease({ version: "0.2.0", web: A, engine: "0.8.1" }), {
    version: "0.2.0",
    web: A,
    engine: "0.8.1",
    also: [],
    text: "0.2.0 (0.8.1)",
    detail: null,
  });
  assert.equal(
    makeRelease({ version: "0.2.0", web: null, engine: null }).text,
    "0.2.0 (dev)",
  );
});

test("the label with two engines still names only the newest; the detail the rest", () => {
  const two = makeRelease({
    version: "0.2.0",
    web: A,
    engine: "0.8.1",
    also: ["0.7.4"],
  });
  assert.equal(two.text, "0.2.0 (0.8.1)");
  assert.equal(two.detail, "Also plays 0.7.4");
  assert.ok(!two.text.includes(A.slice(0, 7)), "never the commit");
  assert.equal(alsoText(["0.7.4", "0.6.2"]), "Also plays 0.7.4 and 0.6.2");
  assert.equal(
    alsoText(["0.7.4", "0.6.2", "0.5.0"]),
    "Also plays 0.7.4, 0.6.2 and 0.5.0",
  );
  assert.equal(alsoText([]), null);
});

test("stale only when the deployed web commit differs", () => {
  const loaded = { web: A };
  assert.equal(isStale(loaded, { web: A }), false);
  assert.equal(isStale(loaded, { web: B }), true);
  assert.equal(isStale(loaded, { web: "not a sha" }), false);
  assert.equal(isStale(loaded, null), false);
  assert.equal(isStale({ web: null }, { web: B }), false);
});

function harness(answer) {
  const listeners = {};
  const doc = {
    visibilityState: "visible",
    addEventListener: (t, fn) => (listeners[t] = fn),
    removeEventListener: (t) => delete listeners[t],
  };
  let clock = 0;
  let tick = null;
  const asks = [];
  const stale = [];
  const w = watchFreshness({
    release: { web: A },
    onStale: (d) => stale.push(d),
    doc,
    now: () => clock,
    every: (fn) => ((tick = fn), 1),
    fetchImpl: async (url, opts) => {
      asks.push({ url, opts });
      return { ok: true, json: async () => answer() };
    },
  });
  return {
    w,
    asks,
    stale,
    doc,
    advance: (ms) => (clock += ms),
    show: () => listeners.visibilitychange(),
    tick: () => tick(),
  };
}

const settle = () => new Promise((r) => setImmediate(r));

test("asks with no-store when the page shows again, at most once a minute", async () => {
  const t = harness(() => ({ web: A }));
  t.show();
  await settle();
  assert.equal(t.asks.length, 0, "not right after loading");
  t.advance(61000);
  t.show();
  await settle();
  assert.equal(t.asks.length, 1);
  assert.equal(t.asks[0].url, "/version.json");
  assert.deepEqual(t.asks[0].opts, { cache: "no-store" });
  t.advance(5000);
  t.show();
  await settle();
  assert.equal(t.asks.length, 1, "not again within the minute");
  assert.equal(t.stale.length, 0);
  t.w.stop();
});

test("the 10 minute tick asks only while visible, and onStale fires once", async () => {
  const t = harness(() => ({ web: B }));
  t.doc.visibilityState = "hidden";
  t.tick();
  await settle();
  assert.equal(t.asks.length, 0, "a hidden tab does not ask");
  t.doc.visibilityState = "visible";
  t.tick();
  await settle();
  assert.equal(t.asks.length, 1);
  assert.equal(t.stale.length, 1);
  t.advance(20 * 60000);
  t.tick();
  t.show();
  await settle();
  assert.equal(t.asks.length, 1, "nothing more once told");
  t.w.stop();
});

test("a failed ask is quiet and asks again later", async () => {
  let fail = true;
  const t = harness(() => {
    if (fail) throw new Error("offline");
    return { web: B };
  });
  t.tick();
  await settle();
  assert.equal(t.stale.length, 0);
  fail = false;
  t.tick();
  await settle();
  assert.equal(t.stale.length, 1);
  t.w.stop();
});

test("a deploy that drops or adds an engine is told apart from one that does not", () => {
  const loaded = makeRelease({
    version: "1.8.0",
    web: A,
    engine: "1.5.0",
    also: ["1.4.2", "1.0.0"],
  });
  const now = (engine, also) => ({ version: "1.8.1", web: B, engine, also });
  // the same engines, a patch of one of them: no change to who can play whom
  assert.equal(enginesChanged(loaded, now("1.5.0", ["1.4.2", "1.0.0"])), false);
  assert.equal(enginesChanged(loaded, now("1.5.1", ["1.0.0", "1.4.2"])), false);
  // 1.0 dropped, or 1.6 added: this tab may no longer share a pitch with friends
  assert.equal(enginesChanged(loaded, now("1.5.0", ["1.4.2"])), true);
  assert.equal(
    enginesChanged(loaded, now("1.6.0", ["1.5.0", "1.4.2", "1.0.0"])),
    true,
  );
  // an answer it cannot read is no change
  assert.equal(enginesChanged(loaded, null), false);
  assert.equal(enginesChanged(loaded, { web: B }), false);
});
