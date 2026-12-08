// The pitch core after the object sleeps or restarts: rebuilt from what was persisted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, act, id, start } from "./harness.mjs";
import {
  LIMITS,
  rebuildPitch,
  step,
} from "../../backend/pitch-server/core.mjs";

// A match under way: two players, an observer, some actions, the pitch open.
const before = [
  ["join", "a", "anna", { me: { name: "Mighty Maple" } }],
  ["join", "b", "bert", { me: { name: "Lucky Larch" } }],
  ["join", "o", "olga", { role: "observer" }],
  [
    "send",
    "a",
    { t: "set", id: "s1", base: 0, doc: { teams: { A: ["x"], B: ["y"] } } },
  ],
  ["send", "a", { t: "open", open: { seats: 12, state: "waiting" } }],
  ["send", "a", start(1)],
  ["send", "a", act(1)],
  ["send", "b", act(2)],
  ["send", "a", { t: "cast", d: "aim" }],
  ["send", "b", act(3)],
];

// What happens after: resends, refusals, a resume, a host change, the end, a rematch.
const after = [
  ["send", "b", act(4)],
  ["send", "a", act(2, { seq: 9 })], // a duplicate
  ["send", "a", act(4)], // a stale one
  ["send", "a", { t: "cast", d: "aim" }],
  ["send", "o", { t: "cast", d: "aim" }],
  ["close", "b"],
  ["join", "b2", "bert", { v: 1, n: 1, seq: 2 }],
  ["send", "b2", { t: "resync" }],
  ["close", "a"],
  ["tick", LIMITS.hostGraceMs],
  ["send", "b2", act(5, { over: true })],
  ["send", "b2", { t: "set", base: 2, doc: { started: false } }],
  ["send", "b2", start(3, 2)],
  ["join", "a", "anna", { n: 1, seq: 5 }],
  ["send", "b2", { t: "open", open: null }],
  ["send", "o", { t: "leave" }],
];

function run(h, steps, dt = 0) {
  const out = [];
  for (const [kind, ...args] of steps) {
    if (kind === "join") h.join(args[0], args[1], args[2], { dt });
    else if (kind === "send") h.send(args[0], args[1], { dt });
    else if (kind === "close") h.close(args[0], { dt });
    else if (kind === "tick") h.tick(args[0] + dt);
    out.push(JSON.parse(JSON.stringify(h.effects)));
  }
  return out;
}

// Member keys are random: each harness's are named by their member before comparing.
function named(h, x) {
  const names = new Map([...h.keys].map(([m, k]) => [k, `key of ${m}`]));
  return JSON.parse(
    JSON.stringify(x, (_, v) => (names.has(v) ? names.get(v) : v)),
  );
}

test("rebuilt after a sleep, the pitch behaves exactly as if it had stayed awake", () => {
  const awake = new Harness();
  const slept = new Harness();
  run(awake, before, 10);
  run(slept, before, 10);
  // an idle gap long enough for the object to sleep; then only one of them is rebuilt
  awake.now += 30_000;
  const wake = slept.wake({ dt: 30_000 });
  assert.deepEqual(wake, [], "a clean sleep needs nothing on waking");
  assert.equal(slept.state.s, awake.state.s);
  assert.deepEqual(
    named(slept, run(slept, after, 10)),
    named(awake, run(awake, after, 10)),
  );
  assert.deepEqual(named(slept, slept.store), named(awake, awake.store));
  assert.deepEqual(slept.pushes, awake.pushes);
  assert.deepEqual(slept.listings, awake.listings);
});

test("a stored match from before snap0 and hosts keeps its head and ordered actions", () => {
  const h = new Harness();
  run(h, before);
  delete h.store.match.snap0;
  delete h.store.match.hosts;
  const original = h.store.acts.map((a) => a.id);
  h.store.acts.reverse();
  h.store.acts.push({ ...h.store.acts[0], n: 0 });
  h.wake();
  assert.equal(h.state.match.snap0, null);
  assert.deepEqual(h.state.match.hosts, [h.store.pitch.host]);
  assert.deepEqual(
    h.state.match.acts.map((a) => a.id),
    original,
  );
  assert.deepEqual([...h.state.match.ids.keys()], original);
  assert.equal(h.state.match.snap, h.store.head.snap);
});

test("waking keeps the head, the log, duplicates and the sequence", () => {
  const h = new Harness();
  run(h, before, 10);
  h.take("b");
  h.wake({ dt: 30_000 });
  assert.equal(h.state.match.seq, 3);
  assert.equal(h.state.match.snap, "snap-1-3");
  assert.deepEqual(
    h.state.match.acts.map((r) => r.id),
    ["act-1", "act-2", "act-3"],
  );
  h.send("a", act(1));
  const dup = h.take("a").at(-1);
  assert.deepEqual([dup.dup, dup.seq], [true, 1]);
  const s = h.state.s;
  h.send("a", act(4));
  assert.equal(h.take("b").at(-1).s, s + 1, "s goes on from where it was");
});

test("a member whose socket went while the object was down is marked away, the host's grace starts", () => {
  const h = new Harness();
  run(h, before, 10);
  for (const c of ["a", "b", "o"]) h.take(c);
  // a deploy restarted the object: only bert's socket is back so far
  h.open.delete("a");
  h.open.delete("o");
  const effects = h.wake({ dt: 1000 });
  const toB = h.take("b");
  assert.deepEqual(
    toB.map((f) => [f.t, f.member.id, f.member.connected]),
    [
      ["member", id("anna"), false],
      ["member", id("olga"), false],
    ],
  );
  assert.equal(toB[1].s, toB[0].s + 1);
  assert.equal(h.state.hostAway, h.now);
  assert.ok(effects.some((e) => e.kind === "persist" && e.members));
  assert.equal(h.alarm, h.now + LIMITS.hostGraceMs);
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("bert"));
});

test("a socket whose member is gone is detached on waking", () => {
  const h = new Harness();
  run(h, before, 10);
  const effects = h.wake({
    conns: [
      { conn: "a", member: id("anna"), role: "player" },
      { conn: "z", member: id("nobody-here"), role: "player" },
    ],
  });
  assert.ok(
    effects.some(
      (e) => e.kind === "attach" && e.conn === "z" && e.member === null,
    ),
  );
  h.connect("z");
  h.send("z", { t: "ping" });
  h.send("z", { t: "resync" });
  assert.deepEqual(
    h.take("z").map((f) => f.code ?? f.t),
    ["pong", "not-joined"],
  );
});

test("relay-first: an action shown and then lost when the object dies is caught", () => {
  const h = new Harness(); // relay-first, the default
  run(h, before.slice(0, 7), 10); // up to act 1
  for (const c of ["a", "b", "o"]) h.take(c);
  // act 2 is relayed, then the object dies before the write
  h.send("b", act(2), { stopAt: "persist" });
  assert.equal(h.take("a").at(-1).seq, 2, "A saw it");
  assert.equal(h.store.head.seq, 1, "but it was never written");
  h.wake({ dt: 500 });
  // A acts on top of what it saw: refused with the real head, so A resyncs
  h.send("a", act(3));
  const r = h.take("a").at(-1);
  assert.deepEqual([r.why, r.head.seq, r.head.h], ["seq", 1, "h1"]);
  // B resends act 2 (it never got its ok): stored now, and A is told
  h.send("b", act(2));
  assert.equal(h.take("b").at(-1).t, "ok");
  assert.equal(h.state.match.seq, 2);
  // a client back with the lost act is ahead of the pitch: it gets the state
  h.close("a");
  const j = h.join("a", "anna", { n: 1, seq: 3 });
  assert.equal(j.match.full, true);
});

test("write-first: an action written and then not relayed is acked on the resend", () => {
  const h = new Harness({ options: { commitOrder: "write-first" } });
  run(h, before.slice(0, 7), 10);
  for (const c of ["a", "b", "o"]) h.take(c);
  h.send("b", act(2), { stopAt: "send" });
  assert.deepEqual(h.take("a"), [], "nobody heard of it");
  assert.equal(h.store.head.seq, 2, "but it is written");
  h.wake({ dt: 500 });
  h.send("b", act(2));
  const ok = h.take("b").at(-1);
  assert.deepEqual([ok.t, ok.dup, ok.seq], ["ok", true, 2]);
  h.close("a");
  const j = h.join("a", "anna", { n: 1, seq: 1 });
  assert.deepEqual(
    j.match.acts.map((f) => f.id),
    ["act-2"],
  );
});

test("persisted records carry no snapshot copies beyond the head and stay small", () => {
  const h = new Harness();
  run(h, before, 10);
  assert.deepEqual(Object.keys(h.store).sort(), [
    "acts",
    "doc",
    "head",
    "match",
    "members",
    "outbox",
    "pitch",
  ]);
  assert.deepEqual(h.store.outbox, [], "every push confirmed");
  for (const a of h.store.acts) assert.equal("snap" in a, false);
  assert.ok(JSON.stringify(h.store.pitch).length < 600);
});

test("a push not confirmed before a restart is sent again on waking", () => {
  const h = new Harness({ options: { commitOrder: "write-first" } });
  run(h, before.slice(0, 7), 10);
  assert.deepEqual(h.store.outbox, [], "delivered pushes leave the outbox");
  const sent = h.pushes.length;
  // the ending action is written, then the object dies before anything else
  h.send("b", act(2, { over: true }), { stopAt: "send" });
  assert.equal(h.pushes.length, sent, "nothing pushed");
  assert.deepEqual(
    h.store.outbox.map((e) => e.k),
    ["act:1:2", "keep:1"],
  );
  const effects = h.wake({ dt: 500 });
  const again = effects.filter((e) => e.kind === "push");
  assert.deepEqual(
    again.map((e) => [e.k, e.topic]),
    [
      ["act:1:2", "act"],
      ["keep:1", "keep"],
    ],
  );
  assert.equal(again[1].body.log.length, 2);
  assert.equal(again[0].made, h.state.made);
  assert.deepEqual(h.store.outbox, [], "confirmed this time");
  // the resent action is only acked: no second record
  h.send("b", act(2, { over: true }));
  assert.equal(h.pushes.length, sent + 2);
});

test("pushes AWS has not confirmed stay pending and hold off the idle wipe", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.send("a", start(0));
  h.deliver = false;
  h.send("a", act(1));
  const gone = h.now;
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  // the match nobody of it is on ends after abandonMs (a pitch that lasts) ...
  assert.equal(h.alarm, gone + LIMITS.abandonMs);
  h.tick(LIMITS.abandonMs - LIMITS.hostGraceMs);
  assert.equal(h.state.match.over, true);
  assert.equal(h.alarm, null, "no wipe is due while a push is pending");
  h.tick(LIMITS.idleMs);
  assert.equal(h.wiped, 0);
  assert.deepEqual(
    h.store.outbox.map((e) => e.k),
    ["act:1:1"],
  );
  // confirmed late: the wipe is due again
  h.deliver = true;
  h.apply(step(h.state, { type: "pushed", k: "act:1:1", now: h.now }).effects);
  assert.deepEqual(h.store.outbox, []);
  assert.ok(h.alarm !== null);
  h.tick(LIMITS.idleMs);
  assert.equal(h.wiped, 1);
});

test("an alarm saved but never set before a restart is set on waking", () => {
  const h = new Harness();
  run(h, before, 10);
  for (const c of ["a", "b", "o"]) h.take(c);
  // the host leaves; the grace deadline is written, then the object dies
  h.open.delete("a");
  const r = step(h.state, { type: "close", conn: "a", now: h.now });
  h.apply(r.effects, { stopAt: "alarm" });
  const due = h.now + LIMITS.hostGraceMs;
  assert.equal(h.store.pitch.alarmAt, due, "the deadline was saved");
  assert.ok(h.alarm > due, "but the alarm still waits for the listing refresh");
  const effects = h.wake({ dt: 1000 });
  assert.deepEqual(
    effects.filter((e) => e.kind === "alarm"),
    [{ kind: "alarm", at: due }],
  );
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("bert"), "the host passes on as it would have");
});

test("waking without the real alarm always sets it again", () => {
  const h = new Harness();
  run(h, before, 10);
  const want = h.alarm;
  const r = rebuildPitch({
    code: h.code,
    stored: JSON.parse(JSON.stringify(h.store)),
    conns: [...h.open].map((conn) => ({ conn, ...h.attached.get(conn) })),
    now: h.now,
  });
  assert.deepEqual(
    r.effects.filter((e) => e.kind === "alarm"),
    [{ kind: "alarm", at: want }],
  );
});

test("a host back on a socket whose rejoin was never written keeps hosting after a restart", () => {
  const h = new Harness(); // relay-first: the rejoin is relayed and attached before the write
  run(h, before, 10);
  h.close("a", { dt: 10 });
  assert.equal(h.store.pitch.hostAway, h.now);
  h.send(
    "a",
    {
      t: "join",
      member: id("anna"),
      rev: 2,
      key: h.keys.get(id("anna")),
      n: 1,
      seq: 3,
    },
    {
      dt: 10,
      stopAt: "persist",
    },
  );
  assert.deepEqual(h.attached.get("a"), {
    member: id("anna"),
    role: "player",
    rev: 2,
  });
  assert.notEqual(h.store.pitch.hostAway, null, "the return was never written");
  for (const c of ["a", "b", "o"]) h.take(c);
  // the object restarts after the old grace deadline would have run out
  h.wake({ dt: LIMITS.hostGraceMs + 1000 });
  assert.equal(h.state.host, id("anna"));
  assert.equal(h.state.hostAway, null);
  assert.equal(h.store.pitch.hostAway, null, "written now");
  assert.equal(
    h.store.members.find((m) => m.id === id("anna")).on,
    true,
    "the members record follows the socket",
  );
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("anna"), "no late hand-over");
  assert.deepEqual(
    h.take("b").filter((f) => f.t === "host"),
    [],
  );
});
