// What one pitch may have the api record a day (PROTOCOL.md "Pushes", section 9): its
// `start` and `act` pushes by count and by bytes. Before this a pitch at the action
// budget pushed 172 800 actions a day, each with a snapshot of up to 64 KB, all kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, start, act } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

const DAY = 24 * 3600 * 1000;
const topics = (h) => h.pushes.map((p) => p.k);

function pitch(limits) {
  const h = new Harness({ options: { limits } });
  h.join("a", "anna");
  h.send("a", start(0, 1));
  return h;
}

test("honest play is far under the pitch's day of pushes", () => {
  assert.ok(LIMITS.pushesPerDay >= 10 * 300, "ten long matches a day");
  assert.ok(
    LIMITS.pushBytesPerDay >= LIMITS.pushesPerDay * 20 * 1024,
    "each with a 20 KB snapshot",
  );
  const h = pitch();
  for (let seq = 1; seq <= 300; seq++) h.send("a", act(seq), { dt: 600 });
  assert.equal(h.pushes.filter((p) => p.topic === "act").length, 300);
  assert.equal(h.notes.length, 0);
});

test("past the day's count a start or action is played and relayed but not pushed; a match's end always is", () => {
  const h = pitch({ pushesPerDay: 4 });
  h.join("b", "bert");
  for (let seq = 1; seq <= 6; seq++) h.send("a", act(seq), { dt: 1000 });
  assert.equal(h.state.match.seq, 6, "every action is stored");
  assert.ok(
    h.take("b").some((f) => f.t === "act" && f.seq === 6),
    "and relayed",
  );
  assert.deepEqual(topics(h), [
    "open",
    "start:1",
    "act:1:1",
    "act:1:2",
    "act:1:3",
  ]);
  assert.deepEqual(
    h.notes.map((n) => [n.what, n.k, n.capped]),
    [["push-capped", "act:1:4", 1]],
    "logged on the first, then every hundredth",
  );
  h.send("a", act(7, { over: true }), { dt: 1000 });
  assert.ok(topics(h).includes("act:1:7"), "the match's last action");
  assert.ok(topics(h).includes("keep:1"), "and its kept replay");
  // the budget fills again over the day, and is kept through a sleep
  h.wake({ dt: DAY / 4 });
  assert.equal(Math.floor(h.store.pitch.budget.pushes.tokens), 0);
  h.send("a", start(h.state.doc.v, 2), { dt: 1 });
  assert.ok(topics(h).includes("start:2"));
});

test("past the day's bytes a push is not made either", () => {
  const h = pitch({ pushBytesPerDay: 2500 });
  const big = "x".repeat(1200);
  h.send("a", act(1, { snap: big }));
  h.send("a", act(2, { snap: big }));
  assert.deepEqual(
    topics(h).filter((k) => k.startsWith("act")),
    ["act:1:1"],
  );
  assert.equal(h.notes[0].what, "push-capped");
});

test("a 429's retry-after: whole seconds up to 30 hours, else the usual backoff", async () => {
  const { retryAfterMs } =
    await import("../../backend/pitch-server/src/push.mjs");
  assert.equal(retryAfterMs(429, "21600"), 21_600_000);
  assert.equal(retryAfterMs(429, " 60 "), 60_000);
  for (const [status, h] of [
    [503, "60"],
    [429, null],
    [429, "0"],
    [429, "1.5"],
    [429, "Wed, 03 Dec 2026 00:00:00 GMT"],
    [429, String(31 * 3600)],
  ])
    assert.equal(retryAfterMs(status, h), null, `${status} ${h}`);
});
