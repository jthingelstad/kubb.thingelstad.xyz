// Revision 2 of the pitch protocol (PROTOCOL.md section 3a, "Who may watch", "The
// log"): member keys, the host's lobby during a match, who may act, kick, the log on a
// full resync, and the observer's answer at a pitch nobody is playing. Each attack of
// the security review is played here against the core and shown refused for a member
// with a key, and shown still open (as documented) for a member made by a revision 1
// client, which is answered exactly as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";
import {
  createPitch,
  step,
  LIMITS,
  MEMBER_KEY,
  REVISION,
} from "../../backend/pitch-server/core.mjs";

const R2 = { rev: 2 };
const errorOf = (frames) => frames.find((f) => f.t === "error");

// A pitch where anna (host) and bert joined on revision 2, and olga watches on it.
function twoWithKeys() {
  const h = new Harness();
  const a = h.join("a", "anna", R2);
  const b = h.join("b", "bert", R2);
  const o = h.join("o", "olga", { role: "observer", ...R2 });
  h.take("a");
  h.take("b");
  return { h, keys: { anna: a.key, bert: b.key, olga: o.key } };
}

// Lobby document with the match header the clients write (doc.match.players).
const seated = (players) => ({
  teams: { A: [], B: [] },
  started: true,
  n: 1,
  match: { n: 1, players, cpu: null, host: id("anna"), engine: "1.4" },
});

test("revision 2: a key is minted on the first join, to that socket only", () => {
  const h = new Harness();
  const a = h.join("a", "anna", R2);
  assert.equal(a.t, "joined");
  assert.equal(a.rev, REVISION);
  assert.match(a.key, MEMBER_KEY);
  const b = h.join("b", "bert", R2);
  assert.notEqual(a.key, b.key, "every member's key is its own");
  // never in a frame anyone else gets, never in a member view, never pushed
  const seen = JSON.stringify([
    ...h.take("a"),
    b,
    h.pushes,
    h.listings,
    h.notes,
  ]);
  assert.ok(!seen.includes(a.key), "anna's key reached nobody else");
  h.send("a", { t: "resync" });
  assert.ok(!JSON.stringify(h.take("a")).includes(a.key));
  assert.ok(!JSON.stringify(b.members).includes(b.key));
  // a rejoin with it is answered with the same key
  const again = h.join("a2", "anna", { ...R2, key: a.key });
  assert.equal(again.t, "joined");
  assert.equal(again.key, a.key);
});

test("revision 1: a join that says nothing gets exactly the old joined frame", () => {
  const h = new Harness();
  const a = h.join("a", "anna");
  assert.equal(a.t, "joined");
  assert.ok(!("key" in a) && !("rev" in a), "no key, no revision");
  assert.equal(h.state.members.get(id("anna")).key, null);
  h.send("a", start(h.state.doc.v));
  h.send("a", act(1));
  const b = h.join("b", "bert", { n: null });
  assert.equal(b.match.full, true);
  assert.ok(!("log" in b.match), "no log count");
  assert.deepEqual(
    h.take("b").filter((f) => f.t === "log"),
    [],
    "and no log frames",
  );
});

test("attack 1 refused: an observer reads the host's id and joins as the host", () => {
  const { h, keys } = twoWithKeys();
  const seen = h.join("x", "xavi", { role: "observer", ...R2 });
  assert.equal(
    seen.host,
    id("anna"),
    "the id is public: it is not a credential",
  );
  // without the key, on either revision
  for (const extra of [{}, R2, { ...R2, key: "A".repeat(32) }, { key: 5 }]) {
    const e = h.join("evil", "anna", extra);
    assert.equal(e.t, "error");
    assert.equal(e.code, "bad-key");
    h.open.delete("evil");
  }
  assert.equal(h.state.host, id("anna"));
  assert.ok(h.open.has("a"), "the real host is not closed");
  assert.deepEqual(h.closed, []);
  assert.deepEqual(
    h.take("a").filter((f) => f.t !== "member"),
    [],
    "the host heard nothing of it",
  );
  // the right key is the member: a second tab replaces the first, as before
  const again = h.join("a2", "anna", { ...R2, key: keys.anna });
  assert.equal(again.t, "joined");
  assert.deepEqual(h.closed.at(-1), {
    kind: "close",
    conn: "a",
    code: 4001,
    reason: "replaced",
  });
});

test("attack 1b refused: joining as a member and sending leave", () => {
  const { h } = twoWithKeys();
  assert.equal(h.join("evil", "bert", R2).code, "bad-key");
  h.send("evil", { t: "leave" });
  assert.equal(errorOf(h.take("evil")).code, "not-joined");
  assert.ok(h.state.members.has(id("bert")));
});

test("a member with a key keeps its id after it leaves or gives up its place", () => {
  const { h, keys } = twoWithKeys();
  h.send("b", { t: "leave" });
  assert.ok(!h.state.members.has(id("bert")));
  // someone else may not take bert's id (and with it bert's seat in the document)
  assert.equal(h.join("evil", "bert", R2).code, "bad-key");
  // bert comes back with the key: a new member, the same key
  const b = h.join("b2", "bert", { ...R2, key: keys.bert });
  assert.equal(b.t, "joined");
  assert.equal(b.key, keys.bert);
  // and it survives the object sleeping
  h.send("b2", { t: "leave" });
  h.wake();
  assert.equal(h.join("evil2", "bert").code, "bad-key");
});

test("keys survive the object sleeping and waking", () => {
  const { h, keys } = twoWithKeys();
  h.close("a");
  h.wake();
  assert.equal(h.join("evil", "anna").code, "bad-key");
  assert.equal(h.join("a2", "anna", { ...R2, key: keys.anna }).t, "joined");
  assert.equal(h.join("o2", "olga", { role: "observer" }).code, "bad-key");
});

test("still open for a member made by a revision 1 client: its id is its credential", () => {
  // The owner's decision: old builds keep working, and a member they made can still be
  // replaced by anyone who reads its id, until those builds age out.
  const h = new Harness();
  h.join("a", "anna"); // an old build
  h.join("b", "bert", R2);
  const e = h.join("evil", "anna", R2);
  assert.equal(e.t, "joined");
  assert.equal(e.key, null, "no key is minted for a member made without one");
  assert.equal(h.closed.at(-1).conn, "a");
  assert.equal(h.state.host, id("anna"));
});

test("attack 2 refused: another player rewrites the lobby while a match is played", () => {
  const { h } = twoWithKeys();
  const players = { A: [{ id: id("anna") }], B: [{ id: id("bert") }] };
  h.send("a", start(h.state.doc.v, 1, { doc: seated(players) }));
  h.take("b");
  const v = h.state.doc.v;
  for (const doc of [
    { started: false },
    seated({ A: [{ id: id("bert") }], B: [{ id: id("anna") }] }),
  ]) {
    h.send("b", { t: "set", id: "w1", base: v, doc });
    const e = h.take("b").at(-1);
    assert.deepEqual(
      [e.t, e.code, e.re, e.id],
      ["error", "not-host", "set", "w1"],
    );
  }
  assert.equal(h.state.doc.v, v, "nothing written");
  assert.deepEqual(
    h.take("a").filter((f) => f.t === "doc"),
    [],
    "nobody was told of a write",
  );
  // the host may
  h.send("a", { t: "set", id: "w2", base: v, doc: seated(players) });
  assert.equal(h.take("a").at(-1).t, "ok");
  // and once the match is over, anyone may, as before
  h.send("a", act(1, { over: true }));
  h.send("b", { t: "set", id: "w3", base: h.state.doc.v, doc: { lobby: 1 } });
  assert.equal(h.take("b").at(-1).t, "ok");
});

test("revision 1 clients are held to the same lobby rule", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", start(h.state.doc.v));
  h.send("b", { t: "set", id: "w", base: h.state.doc.v, doc: {} });
  assert.equal(errorOf(h.take("b")).code, "not-host");
});

test("attack 3 refused: an action from a member who does not play the match", () => {
  const h = new Harness();
  h.join("a", "anna", R2);
  h.join("b", "bert", R2);
  h.join("c", "carl", R2); // in the lobby, on no side
  const players = {
    A: [{ id: id("anna") }],
    B: [{ id: id("bert") }, { id: "cpu:1", cpu: true }],
  };
  h.send("a", start(h.state.doc.v, 1, { doc: seated(players) }));
  h.take("b");
  h.send("c", act(1));
  const r = h.take("c").at(-1);
  assert.deepEqual([r.t, r.why, r.head.seq], ["refused", "sender", 0]);
  assert.equal(h.state.match.seq, 0);
  assert.deepEqual(h.take("b"), [], "nothing was relayed");
  // a player of the match acts, and its relayed `m` is the authenticated member
  h.send("b", act(1));
  assert.equal(h.take("b").at(-1).t, "ok");
  const relayed = h.take("a").find((f) => f.t === "act");
  assert.equal(relayed.m, id("bert"));
  // the host acts for the computer and for players who have gone
  h.send("a", act(2));
  assert.equal(h.take("a").at(-1).t, "ok");
  // a host who passes the host on and plays no side stops acting; the new host acts
  h.send("a", {
    t: "set",
    id: "w",
    base: h.state.doc.v,
    doc: seated({ A: [{ id: id("bert") }], B: [] }),
  });
  h.take("a");
  h.send("a", { t: "leave" });
  assert.equal(h.state.host, id("bert"));
  h.send("b", act(3));
  assert.equal(h.take("b").at(-1).t, "ok");
});

test("a match whose document names no players: every player may act, as before", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", start(h.state.doc.v)); // doc.match absent
  h.send("b", act(1));
  assert.equal(h.take("b").at(-1).t, "ok");
});

test("kick: the host takes a member off; it is told replaced and refused for good", () => {
  const { h, keys } = twoWithKeys();
  h.send("a", { t: "kick", member: id("bert") });
  const told = h.take("b").at(-1);
  assert.deepEqual(
    [told.t, told.code, told.why],
    ["error", "replaced", "kicked"],
  );
  assert.deepEqual(h.closed.at(-1), {
    kind: "close",
    conn: "b",
    code: 4001,
    reason: "kicked",
  });
  const left = h.take("a").at(-1);
  assert.deepEqual(
    [left.t, left.id, left.kicked, left.host],
    ["left", id("bert"), true, id("anna")],
  );
  assert.equal(h.take("o").at(-1).t, "left");
  assert.ok(!h.state.members.has(id("bert")));
  // back with the key, or without, on either revision: refused the same way
  for (const extra of [{}, R2, { ...R2, key: keys.bert }]) {
    const e = h.join("b2", "bert", extra);
    assert.deepEqual([e.code, e.why], ["replaced", "kicked"]);
    h.open.delete("b2");
  }
  // for the pitch's life: a sleep forgets nothing
  h.wake();
  assert.equal(h.join("b3", "bert", { ...R2, key: keys.bert }).why, "kicked");
});

test("kick: only the host, never the host itself, only a member", () => {
  const { h } = twoWithKeys();
  h.send("b", { t: "kick", member: id("anna") });
  assert.equal(errorOf(h.take("b")).code, "not-host");
  h.send("o", { t: "kick", member: id("anna") });
  assert.equal(errorOf(h.take("o")).code, "observer");
  h.send("a", { t: "kick", member: id("anna") });
  assert.equal(errorOf(h.take("a")).code, "bad-member");
  h.send("a", { t: "kick", member: id("nobody") });
  assert.equal(errorOf(h.take("a")).code, "bad-member");
  h.send("a", { t: "kick", member: "x" });
  assert.equal(errorOf(h.take("a")).code, "bad-member");
  assert.equal(h.state.members.size, 3);
  // an observer can be taken off too
  h.send("a", { t: "kick", member: id("olga") });
  assert.equal(h.take("o").at(-1).why, "kicked");
});

test("kick: a member made by a revision 1 client is refused by its id", () => {
  const h = new Harness();
  h.join("a", "anna", R2);
  h.join("b", "bert"); // an old build
  h.send("a", { t: "kick", member: id("bert") });
  assert.equal(h.take("b").at(-1).code, "replaced", "an old build closes");
  assert.equal(h.join("b2", "bert").code, "replaced");
});

test("the log: a revision 2 client given the whole match gets its start and log", () => {
  const h = new Harness();
  h.join("a", "anna", R2);
  h.join("b", "bert");
  h.send("a", start(h.state.doc.v));
  for (let s = 1; s <= 5; s++) h.send(s % 2 ? "a" : "b", act(s));
  const j = h.join("c", "carl", R2);
  assert.equal(j.match.full, true);
  assert.equal(j.match.snap, "snap-1-5", "the head is still sent, as before");
  assert.equal(j.match.log, 1);
  const pages = h.take("c").filter((f) => f.t === "log");
  assert.equal(pages.length, 1);
  const [p] = pages;
  assert.deepEqual([p.n, p.i, p.of], [1, 0, 1]);
  assert.deepEqual(p.start, {
    snap: "snap-1-0",
    h0: "h0",
    meta: { engine: "0.9.0", setup: { seed: 1 } },
    at: h.state.match.at,
    hosts: [id("anna")],
  });
  assert.deepEqual(
    p.acts.map((e) => [e.seq, e.m, e.h]),
    [1, 2, 3, 4, 5].map((s) => [s, s % 2 ? id("anna") : id("bert"), `h${s}`]),
  );
  // a resync is answered the same way
  h.send("c", { t: "resync" });
  const got = h.take("c");
  assert.equal(got[0].t, "state");
  assert.equal(got[0].match.log, 1);
  assert.equal(got[1].t, "log");
  // a resume that is not full sends no log: the client holds it
  h.close("c");
  const back = h.join("c2", "carl", { ...R2, key: j.key, n: 1, seq: 5 });
  assert.equal(back.match.full, false);
  assert.deepEqual(
    h.take("c2").filter((f) => f.t === "log"),
    [],
  );
});

test("the log is paged under logPageBytes; every host of the match is in its start", () => {
  const h = new Harness({ options: { limits: { actsBurst: 10_000 } } });
  const { key } = h.join("a", "anna", R2);
  h.join("b", "bert", R2);
  h.send("a", start(h.state.doc.v, 1, { snap: "s".repeat(60_000) }));
  const big = "x".repeat(3900);
  for (let s = 1; s <= 120; s++)
    h.send("a", act(s, { a: { big, s } }), { dt: 50 });
  // the host passes to bert while the match is played
  h.send("a", { t: "leave" });
  h.join("a2", "anna", { ...R2, key });
  h.take("a2");
  h.send("a2", { t: "resync" });
  const frames = h.take("a2");
  const state = frames.find((f) => f.t === "state");
  const pages = frames.filter((f) => f.t === "log");
  assert.equal(state.match.log, pages.length);
  assert.ok(pages.length >= 5, `${pages.length} pages`);
  for (const p of pages)
    assert.ok(
      Buffer.byteLength(JSON.stringify(p)) <= LIMITS.logPageBytes + 1024,
      "a page stays under its bound",
    );
  assert.deepEqual(pages[0].start.hosts, [id("anna"), id("bert")]);
  assert.deepEqual(
    pages.flatMap((p) => p.acts.map((e) => e.seq)),
    Array.from({ length: 120 }, (_, i) => i + 1),
    "every action once, in order",
  );
  assert.ok(pages.slice(1).every((p) => !("start" in p)));
});

test("the log budget: past it, `log` is null and no pages are sent", () => {
  const h = new Harness({ options: { limits: { logBytesPerMinute: 2_000 } } });
  h.join("a", "anna", R2);
  h.send("a", start(h.state.doc.v, 1, { snap: "s".repeat(1_500) }));
  h.take("a");
  h.send("a", { t: "resync" });
  assert.equal(h.take("a")[0].match.log, 1);
  h.send("a", { t: "resync" });
  const f = h.take("a");
  assert.equal(f[0].match.log, null);
  assert.equal(f.length, 1);
  // it fills again with time
  h.send("a", { t: "resync" }, { dt: 60_000 });
  assert.equal(h.take("a")[0].match.log, 1);
});

test("who may watch: an observer at a pitch nobody is playing is answered as at an unused code", () => {
  const answer = (h, conn) => {
    const f = h.take(conn).at(-1);
    return { ...f };
  };
  // a code nobody has used
  const fresh = new Harness({ code: "zz2345abcdef" });
  fresh.send("p", {
    t: "join",
    member: "probe-member-1",
    role: "observer",
    ...R2,
  });
  const unknown = answer(fresh, "p");
  // a live pitch whose players are all away
  const h = new Harness({ code: "zz2345abcdeg" });
  const { key } = h.join("a", "anna", R2);
  h.send("a", start(h.state.doc.v));
  h.close("a");
  h.send("p", {
    t: "join",
    member: "probe-member-1",
    role: "observer",
    ...R2,
  });
  const idle = answer(h, "p");
  assert.deepEqual(idle, unknown);
  assert.equal(idle.code, "no-pitch");
  assert.equal(h.state.members.size, 1, "the probe left nothing behind");
  // with a player connected it watches
  h.join("a", "anna", { ...R2, key });
  assert.equal(h.join("o", "olga", { role: "observer" }).t, "joined");
  // and an observer who is already a member comes back while the players are away
  // (after a deploy everyone reconnects at once)
  h.close("a");
  h.close("o");
  assert.equal(h.join("o2", "olga", { role: "observer" }).t, "joined");
});

test("the review's probe: none of its attacks lands on members with keys", () => {
  // The security review's probe, step by step, against members on revision 2.
  let now = 1_800_000_000_000;
  const st = createPitch({ code: "k7mpq2rs", now });
  const f = (conn, msg) => {
    now += 50;
    return step(st, {
      type: "frame",
      conn,
      text: JSON.stringify(msg),
      now,
    }).effects;
  };
  const to = (eff, conn) =>
    eff
      .filter((e) => e.kind === "send" && e.to.includes(conn))
      .map((e) => e.frame);
  // 1. the oracle: an observer on an unused code learns nothing it could not learn of
  // a live pitch nobody is playing (above); with someone playing it may watch
  const host = to(
    f("c1", { t: "join", member: "hostAAAAAAAA", rev: 2 }),
    "c1",
  )[0];
  f("c2", { t: "join", member: "playerBBBBBB", rev: 2 });
  // 2. an observer sees the member ids
  const j = to(
    f("c3", { t: "join", member: "watcherXXXXX", role: "observer", rev: 2 }),
    "c3",
  )[0];
  assert.equal(j.host, "hostAAAAAAAA");
  // 3. it takes the host's id: refused, the host stays
  let e = f("c4", { t: "join", member: j.host });
  assert.equal(to(e, "c4")[0].code, "bad-key");
  assert.ok(!e.some((x) => x.kind === "close"));
  e = f("c4", { t: "join", member: "attackerZZZZ" }); // as itself
  // 4. it cannot start a match: not host
  e = f("c4", {
    t: "start",
    id: "s1",
    base: st.doc.v,
    doc: { started: true },
    n: 1,
    h: "h0",
    snap: "S0",
    meta: {},
  });
  assert.equal(to(e, "c4")[0].code, "not-host");
  // the real host starts, seating itself and B
  f("c1", {
    t: "start",
    id: "s1",
    base: st.doc.v,
    doc: {
      started: true,
      match: {
        players: { A: [{ id: "hostAAAAAAAA" }], B: [{ id: "playerBBBBBB" }] },
      },
    },
    n: 1,
    h: "h0",
    snap: "S0",
    meta: {},
  });
  // 5. a member who does not play commits a forged action: refused
  e = f("c4", {
    t: "act",
    id: "a1",
    n: 1,
    seq: 1,
    a: { type: "anything" },
    h: "forged",
    snap: "FORGED-STATE",
  });
  assert.equal(to(e, "c4")[0].why, "sender");
  assert.equal(st.match.snap, "S0");
  // 7. B sends everyone back to the lobby mid-match: refused
  e = f("c2", { t: "set", id: "d1", base: st.doc.v, doc: { started: false } });
  assert.equal(to(e, "c2")[0].code, "not-host");
  // 8. joining as B and leaving: refused
  e = f("c5", { t: "join", member: "playerBBBBBB" });
  assert.equal(to(e, "c5")[0].code, "bad-key");
  f("c5", { t: "leave" });
  assert.ok(st.members.has("playerBBBBBB"));
  // and the host can take the attacker off for good
  e = f("c1", { t: "kick", member: "attackerZZZZ" });
  assert.equal(to(e, "c4")[0].why, "kicked");
  e = f("c6", { t: "join", member: "attackerZZZZ", rev: 2 });
  assert.equal(to(e, "c6")[0].code, "replaced");
  assert.match(host.key, MEMBER_KEY);
});

test("a revision 2 socket stays revision 2 when the object sleeps and wakes", () => {
  const h = new Harness();
  h.join("a", "anna", R2);
  h.send("a", start(h.state.doc.v));
  h.send("a", act(1));
  h.take("a");
  h.wake();
  h.send("a", { t: "resync" });
  const got = h.take("a");
  assert.equal(got[0].match.log, 1);
  assert.equal(got[1].t, "log");
});

test("a resume tells a revision 2 client every host of the match", () => {
  const h = new Harness();
  const a = h.join("a", "anna", R2);
  const b = h.join("b", "bert", R2);
  h.send("a", start(h.state.doc.v));
  h.send("a", act(1));
  h.close("b");
  // the host passes on while bert is away
  h.close("a");
  h.join("c", "carl", R2);
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("carl"));
  h.join("a2", "anna", { ...R2, key: a.key });
  const back = h.join("b2", "bert", { ...R2, key: b.key, n: 1, seq: 1 });
  assert.equal(back.match.full, false);
  assert.deepEqual(back.match.hosts, [id("anna"), id("carl")]);
  // an old client's resume is as before
  const old = new Harness();
  old.join("a", "anna");
  old.send("a", start(old.state.doc.v));
  old.close("a");
  assert.ok(!("hosts" in old.join("a2", "anna", { n: 1, seq: 0 }).match));
});
