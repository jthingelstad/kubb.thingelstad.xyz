// The pitch core's budgets and bounds (PROTOCOL.md section 9): actions a minute and
// matches an hour for the whole pitch, actions a match, the kept replay's size, the
// outbox, and a push the object gives up. Honest play passes untouched; past them the
// pitch answers the way every client already handles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, act, start } from "./harness.mjs";
import { LIMITS, replayBytes, step } from "../../backend/pitch-server/core.mjs";

// Two players on a pitch with match 1 started by A (the host).
function playing(options) {
  const h = new Harness({ options });
  h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", start(0));
  h.take("a");
  h.take("b");
  return h;
}

// The host acts `count` times from seq `from`, `dt` ms apart; the frames A got back.
function acts(h, from, count, dt, extra = {}) {
  const got = [];
  for (let seq = from; seq < from + count; seq++) {
    h.send("a", act(seq, extra), { dt });
    got.push(...h.take("a"));
  }
  return got;
}

test("the budgets are well above honest play", () => {
  // a throw is 1 to 4 s of flight and 0.8 s of rest: under 40 actions a minute even with
  // the computer on both sides; a match is under 100 actions, a few an hour
  assert.equal(LIMITS.actsPerMinute, 120);
  assert.equal(LIMITS.actsBurst, 240);
  assert.equal(LIMITS.actsMax, 3000);
  assert.equal(LIMITS.startsPerHour, 30);
  assert.equal(LIMITS.startsBurst, 10);
  assert.equal(LIMITS.keepBytes, 256 * 1024);
});

test("a long honest match at a throw every 2 s is never refused", () => {
  const h = playing();
  // 600 actions (several times a real match) at 30 a minute
  const got = acts(h, 1, 600, 2000);
  assert.equal(got.filter((f) => f.t === "refused").length, 0);
  assert.equal(got.filter((f) => f.t === "ok").length, 600);
  // a reconnect's backlog: 50 at once after a quiet minute (the connection's own burst
  // is 60 messages)
  h.now += 60_000;
  const burst = acts(h, 601, 50, 0);
  assert.equal(burst.filter((f) => f.t === "ok").length, 50);
});

test("over the pitch's action budget: refused `full` with the head, nothing pushed", () => {
  const h = playing();
  h.deliver = true;
  // 29 a second, just under one connection's message rate (30), for 300 actions
  const got = acts(h, 1, 300, 34);
  const firstRefusal = got.findIndex((f) => f.t === "refused");
  assert.ok(firstRefusal >= 240 && firstRefusal <= 270, `at ${firstRefusal}`);
  const r = got[firstRefusal];
  assert.equal(r.why, "full");
  assert.ok(r.head && r.head.n === 1, "with the head, as a full match");
  const stored = h.state.match.seq;
  const pushed = h.pushes.filter((p) => p.topic === "act").length;
  assert.equal(pushed, stored, "only stored actions are pushed");
  assert.ok(stored < 270);
  // a refused act is not stored: the other player got only what was stored
  assert.equal(h.take("b").filter((f) => f.t === "act").length, stored);
  // the budget fills again at 2 a second: the next in sequence goes in once it has
  h.now += 1000;
  h.send("a", act(stored + 1));
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("a resent action already stored is answered again and costs nothing", () => {
  const h = playing({ limits: { actsBurst: 3, actsPerMinute: 1 } });
  acts(h, 1, 3, 0);
  for (let i = 0; i < 20; i++) {
    h.send("a", act(2));
    assert.equal(h.take("a").at(-1).dup, true);
  }
  h.send("a", act(4));
  assert.equal(h.take("a").at(-1).why, "full");
});

test("the budget survives the pitch sleeping and waking", () => {
  const h = playing({ limits: { actsBurst: 5, actsPerMinute: 1 } });
  acts(h, 1, 5, 0);
  h.wake();
  h.send("a", act(6));
  assert.equal(h.take("a").at(-1).why, "full", "not refilled by a wake");
});

test("matches an hour: an honest rematch passes; past the budget a start is `error rate`", () => {
  const h = playing({ limits: { startsBurst: 3, startsPerHour: 30 } });
  let n = 1;
  const startNext = () => {
    n++;
    h.send("a", start(h.state.doc.v, n), { dt: 1000 });
    return h.take("a").at(-1);
  };
  assert.equal(startNext().t, "ok");
  assert.equal(startNext().t, "ok");
  const e = startNext();
  assert.equal(e.t, "error");
  assert.equal(e.code, "rate");
  assert.equal(e.re, "start");
  assert.equal(e.id, `start-${n}`);
  assert.equal(h.state.match.n, n - 1, "the match did not start");
  assert.equal(h.take("b").filter((f) => f.t === "start").length, 2);
  // a stale `base` is answered `no` and costs nothing
  h.send("a", start(0, n), { dt: 10 });
  assert.equal(h.take("a").at(-1).t, "no");
  // two minutes later there is one again
  h.now += 120_000;
  h.send("a", start(h.state.doc.v, n));
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("a match stops at actsMax: every action after is refused `full`", () => {
  const h = playing({ limits: { actsMax: 50 } });
  const got = acts(h, 1, 52, 1000);
  assert.equal(got.filter((f) => f.t === "ok").length, 50);
  // the 51st is refused `full`; the 52nd follows a seq that was never stored
  assert.deepEqual(
    got.filter((f) => f.t === "refused").map((f) => f.why),
    ["full", "seq"],
  );
});

test("the reviewer's poison keep: 3000 actions of 4 KB end with no keep pushed", () => {
  const h = playing({ limits: { actsPerMinute: 1e6, actsBurst: 1e6 } });
  const big = "x".repeat(4000);
  for (let seq = 1; seq <= 3001; seq++) {
    h.send(
      "a",
      act(seq, { a: { p: big }, ...(seq >= 3000 ? { over: true } : {}) }),
      {
        dt: 40,
      },
    );
  }
  const last = h.take("a");
  // 3000 stored, the one after refused `full` (the match logged actsMax)
  assert.equal(h.state.match.seq, 3000);
  assert.equal(last.at(-1).t, "refused");
  // an `over` at 3000 makes a replay of ~12 MB: the receiver keeps 256 KB at most
  assert.equal(h.pushes.filter((p) => p.topic === "keep").length, 0);
  const note = h.notes.find((n) => n.what === "keep-too-long");
  assert.ok(note && note.bytes > 12_000_000 && note.n === 1);
});

test("an honest match's keep is pushed, and measured as the receiver measures it", () => {
  const h = playing();
  acts(h, 1, 80, 2000, { a: { kind: "throw", p: "é".repeat(200) } });
  h.send("a", act(81, { over: true }), { dt: 2000 });
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.ok(keep);
  // what backend/api/push.mjs keptReplay measures: ASCII JSON of the replay
  const log = keep.body.log.map((e) => ({
    a: e.a,
    h: e.h ?? null,
    ts: e.ts ?? null,
  }));
  const text = JSON.stringify({
    ...keep.body.meta,
    n: keep.body.n,
    h0: keep.body.h0,
    log,
    hash: log.at(-1).h,
  }).replace(
    /[^\x00-\x7e]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  assert.equal(replayBytes(keep.body), text.length);
});

test("the outbox is bounded: the oldest act pushes go first, and the newest stays", () => {
  const h = new Harness({
    options: { limits: { outboxMax: 20, outboxBytes: 1e9 } },
  });
  h.deliver = false; // AWS is down from the start
  h.join("a", "anna");
  h.send("a", start(0));
  h.take("a");
  acts(h, 1, 50, 2000);
  assert.equal(h.state.outbox.size, 20);
  const keys = [...h.state.outbox.keys()];
  assert.ok(
    keys.includes("open") && keys.includes("start:1"),
    "not acts: kept",
  );
  assert.ok(keys.includes("act:1:50"), "the newest is kept");
  assert.ok(!keys.includes("act:1:1"), "the oldest act went");
  assert.equal(h.store.outbox.length, 20, "and out of storage too");
  assert.ok(h.notes.some((n) => n.what === "outbox-full"));
  // in bytes too
  const b = playing({ limits: { outboxMax: 1e6, outboxBytes: 64 * 1024 } });
  b.deliver = false;
  acts(b, 1, 50, 2000, { snap: "s".repeat(10_000) });
  assert.ok(b.state.outboxBytes <= 64 * 1024);
  assert.equal(b.store.outbox.length, b.state.outbox.size);
  // what a wake reads back counts the same
  b.wake();
  assert.ok(b.state.outboxBytes <= 64 * 1024 && b.state.outboxBytes > 0);
});

test("a push given up (`dropped`) leaves the outbox and no longer holds off the idle wipe", () => {
  const h = new Harness();
  h.deliver = false;
  h.join("a", "anna");
  h.send("a", start(h.state.doc.v));
  h.close("a");
  h.tick(LIMITS.idleMs + 1000);
  assert.equal(h.wiped, 0, "pending pushes hold it");
  // the object gives each up (refused for good, or tried for hours)
  for (const k of [...h.state.outbox.keys()])
    h.apply(step(h.state, { type: "dropped", k, now: h.now }).effects);
  assert.equal(h.store.outbox?.length ?? 0, 0);
  // idle since its last change: the match nobody was on, ended on that long tick (a
  // pitch that lasts); the wipe is due idleMs after it
  assert.equal(h.state.match.over, true);
  assert.equal(h.alarm, h.state.touched + LIMITS.idleMs);
  h.tick(h.alarm - h.now);
  assert.equal(h.wiped, 1);
});

test("a full outbox keeps a finished match's last action with its keep", () => {
  // the reviewer's case: match 1 ends, match 2 plays on while AWS is down
  const h = new Harness({ options: { limits: { outboxMax: 30 } } });
  h.deliver = false;
  h.join("a", "anna");
  h.send("a", start(0));
  h.send("a", act(1, { over: true }), { dt: 1000 });
  h.send("a", start(h.state.doc.v, 2), { dt: 1000 });
  for (let seq = 1; seq <= 60; seq++)
    h.send("a", act(seq, { n: 2, id: `act2-${seq}` }), { dt: 2000 });
  const keys = [...h.state.outbox.keys()];
  assert.equal(keys.length, 30);
  assert.ok(keys.includes("keep:1") && keys.includes("act:1:1"));
  assert.ok(h.store.outbox.some((e) => e.k === "act:1:1"));
});
