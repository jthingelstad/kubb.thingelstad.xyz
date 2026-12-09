// The crowd hollers (Throwing Wood 2.1.2; PROTOCOL.md section 5 "cast"; the plan's "The
// crowd hollers"). With the Worker's CROWD_HOLLERS on (the core's `crowdShout`), a
// revision 3 observer may cast a shout, and nothing else, at most one every 2 seconds;
// it reaches only revision 3 connections. Off, or from a revision 2 observer, an
// observer's cast is refused `observer` as before. A revision 2 connection (the App
// Store's 2.0 apps) gets byte for byte what it got before: never a watcher's holler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id } from "./harness.mjs";
import { OPTIONS, LIMITS } from "../../backend/pitch-server/core.mjs";

const SHOUT = { t: "shout", w: "NICE TOSS!" };
const cast = (d = SHOUT) => ({ t: "cast", d, all: true });
const casts = (h, conn) => h.take(conn).filter((f) => f.t === "cast");

// anna and bert play (anna a 2.0 app, bert on 2.1.2); olga watches on 2.1.2 and otto on 2.0
function pitch(options = { crowdShout: true }) {
  const h = new Harness({ options });
  h.join("a", "anna");
  h.join("b", "bert", { rev: 3 });
  h.join("o", "olga", { role: "observer", rev: 3 });
  h.join("p", "otto", { role: "observer" });
  for (const c of ["a", "b", "o", "p"]) h.take(c);
  return h;
}

test("the switch is off by default; the gap is 2 seconds", () => {
  assert.equal(OPTIONS.crowdShout, false);
  assert.equal(LIMITS.crowdShoutMs, 2000);
});

test("on: a revision 3 observer's shout reaches the revision 3 connections only", () => {
  const h = pitch();
  h.send("o", cast());
  const [toBert] = casts(h, "b");
  assert.deepEqual(
    { t: toBert.t, m: toBert.m, d: toBert.d },
    { t: "cast", m: id("olga"), d: SHOUT },
  );
  assert.equal(typeof toBert.ts, "number");
  assert.equal(h.take("a").length, 0, "anna (2.0) hears nothing");
  assert.equal(h.take("p").length, 0, "otto (2.0) hears nothing");
  assert.equal(h.take("o").length, 0, "nor is it echoed");
  // an emoji is a shout too, and a watcher on 2.1.2 hears another's
  h.join("q", "quinn", { role: "observer", rev: 3 });
  h.take("q");
  h.send("o", cast({ t: "shout", e: "👏" }), { dt: 2000 });
  assert.equal(casts(h, "b").length, 1);
  assert.equal(casts(h, "q").length, 1);
});

test("one every 2 seconds: past it dropped, and said once until it slows", () => {
  const h = pitch();
  h.send("o", cast());
  h.send("o", cast(), { dt: 500 });
  h.send("o", cast(), { dt: 500 });
  const said = h.take("o");
  assert.equal(said.length, 1);
  assert.equal(said[0].code, "rate");
  assert.equal(said[0].re, "cast");
  assert.equal(casts(h, "b").length, 1);
  h.send("o", cast(), { dt: 1000 }); // 2 s after the first
  assert.equal(casts(h, "b").length, 1);
  assert.equal(h.take("o").length, 0);
});

test("only a shout: aim or anything else from an observer is refused observer", () => {
  const h = pitch();
  for (const d of [{ t: "aim", s: {} }, null, "shout", { w: "NICE TOSS!" }]) {
    h.send("o", { t: "cast", d }, { dt: 3000 });
    const [f] = h.take("o");
    assert.equal(f.code, "observer", JSON.stringify(d));
    assert.equal(casts(h, "b").length, 0);
  }
});

test("off, or from a revision 2 observer, an observer's cast is refused as before", () => {
  const off = pitch({});
  off.send("o", cast());
  assert.equal(off.take("o")[0].code, "observer");
  assert.equal(casts(off, "b").length, 0);
  const on = pitch();
  on.send("p", cast());
  assert.equal(on.take("p")[0].code, "observer");
  assert.equal(casts(on, "b").length, 0);
});

test("revision 2 connections get byte for byte the same frames with the crowd hollering", () => {
  const play = (options, holler) => {
    const h = new Harness({ options });
    h.join("a", "anna");
    h.join("p", "otto", { role: "observer" });
    h.join("o", "olga", { role: "observer", rev: 3 });
    h.send("a", { t: "cast", d: { t: "aim", s: { x: 1 } } });
    if (holler) {
      h.send("o", cast(), { dt: 10 });
      h.send("o", cast({ t: "shout", e: "🎉" }), { dt: 2500 });
    } else h.tick(2510);
    h.send("a", { t: "resync" }, { dt: 10 });
    h.send("p", { t: "resync" });
    return JSON.stringify([h.take("a"), h.take("p")]);
  };
  const quiet = play({}, false);
  assert.equal(play({ crowdShout: true }, true), quiet);
  assert.doesNotMatch(quiet, /shout/);
});
