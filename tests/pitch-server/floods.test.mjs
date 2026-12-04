// The frames that cost the pitch far more than they cost the sender, limited per
// connection (PROTOCOL.md section 9): `resync` (a `state` of up to about 130 KB), `me`
// (a `member` frame to every member), `join` (a `joined` and a `member`) and `set` (the
// document to everyone). Before this a member could ask for the whole pitch 30 times a
// second and every member's `me` reached everyone 30 times a second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

const states = (frames) => frames.filter((f) => f.t === "state");
const members = (frames) => frames.filter((f) => f.t === "member");

function pitch() {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.take("a");
  h.take("b");
  return h;
}

test("resync: a burst is answered at once, the rest owed and answered once when due", () => {
  const h = pitch();
  for (let i = 0; i < LIMITS.resyncBurst; i++) h.send("b", { t: "resync" });
  assert.equal(states(h.take("b")).length, LIMITS.resyncBurst);
  for (let i = 0; i < 20; i++) h.send("b", { t: "resync" }, { dt: 10 });
  assert.equal(states(h.take("b")).length, 0, "owed, not answered yet");
  assert.ok(h.alarm !== null && h.alarm <= h.now + 1000, "a tick is asked for");
  // a change meanwhile: the owed state carries it
  h.send("a", { t: "set", id: "w", base: 0, doc: { teams: { A: [], B: [] } } });
  h.tick(h.alarm - h.now);
  const got = states(h.take("b"));
  assert.equal(got.length, 1, "twenty resyncs, one state");
  assert.equal(got[0].v, 1);
  assert.equal(got[0].s, h.state.s);
  h.tick(5000);
  assert.equal(states(h.take("b")).length, 0, "nothing more is owed");
  assert.equal(h.alarm, null);
});

test("resync at an honest pace is answered at once, every time", () => {
  const h = pitch();
  for (let i = 0; i < 30; i++) {
    h.send("b", { t: "resync" }, { dt: 1000 / LIMITS.resyncRate });
    assert.equal(states(h.take("b")).length, 1);
  }
});

test("an owed state is forgotten with its connection", () => {
  const h = pitch();
  for (let i = 0; i <= LIMITS.resyncBurst; i++) h.send("b", { t: "resync" });
  h.take("b");
  assert.ok(h.alarm !== null);
  h.close("b");
  h.tick(2000);
  assert.equal(h.alarm, null);
});

test("me: kept at once; past the rate its member frame goes once, with the latest fields", () => {
  const h = pitch();
  for (let i = 0; i < LIMITS.meBurst; i++)
    h.send("b", { t: "me", me: { level: `l${i}` } });
  assert.equal(members(h.take("a")).length, LIMITS.meBurst);
  h.take("b");
  for (let i = 0; i < 30; i++)
    h.send("b", { t: "me", me: { level: `x${i}` } }, { dt: 10 });
  assert.equal(members(h.take("a")).length, 0);
  assert.equal(
    h.state.members.get(id("bert")).me.level,
    "x29",
    "merged and kept at once",
  );
  assert.equal(
    h.store.members.find((m) => m.id === id("bert")).me.level,
    "x29",
  );
  // a resync or a join meanwhile sees the fields as they are
  h.tick(h.alarm - h.now);
  const told = members(h.take("a"));
  assert.equal(told.length, 1);
  assert.equal(told[0].member.me.level, "x29");
  assert.equal(members(h.take("b")).length, 1, "the sender is told too");
  // a bad `me` is still refused at once, whatever the rate
  h.send("b", { t: "me", me: "nope" });
  assert.equal(h.take("b").at(-1).code, "bad-message");
});

test("me at an honest pace reaches everyone at once", () => {
  const h = pitch();
  for (let i = 0; i < 20; i++) {
    h.send(
      "b",
      { t: "me", me: { level: `l${i}` } },
      { dt: 1000 / LIMITS.meRate },
    );
    assert.equal(members(h.take("a")).length, 1);
  }
});

test("join: a few on one connection, then refused `rate`", () => {
  const h = pitch();
  for (let i = 1; i < LIMITS.joinBurst; i++)
    assert.equal(h.join("b", "bert").t, "joined");
  const e = h.join("b", "bert");
  assert.deepEqual([e.t, e.code, e.re], ["error", "rate", "join"]);
  // another socket joins as ever
  assert.equal(h.join("c", "carl").t, "joined");
});

test("set: a burst of lobby writes, then refused `rate` with the write's id", () => {
  const h = pitch();
  let v = 0;
  for (let i = 0; i < LIMITS.setBurst; i++) {
    h.send("b", { t: "set", id: `w${i}`, base: v, doc: { i } });
    assert.equal(h.take("b").at(-1).t, "ok");
    v++;
  }
  h.take("a");
  h.send("b", { t: "set", id: "late", base: v, doc: { late: true } });
  const e = h.take("b").at(-1);
  assert.deepEqual([e.t, e.code, e.re, e.id], ["error", "rate", "set", "late"]);
  assert.equal(h.state.doc.v, v, "nothing written");
  assert.deepEqual(h.take("a"), [], "nothing relayed");
  h.send(
    "b",
    { t: "set", id: "later", base: v, doc: { later: true } },
    { dt: 1000 },
  );
  assert.equal(h.take("b").at(-1).t, "ok");
});
