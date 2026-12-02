// Who the host passes to, who gets it back, and what a host who plays no side may do
// (PROTOCOL.md section 4 and section 5 `act`, `kick`). Before this a host whose socket
// had been gone 15 s (an Apple TV that sleeps) passed the host to the earliest-joined
// connected player, a stranger from the open games list among them, who could then act
// for either side, rewrite the lobby mid-match and take the old host off for good.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

const G = LIMITS.hostGraceMs;
const refusal = (frames) => frames.find((f) => f.t === "refused");
const okOf = (frames) => frames.find((f) => f.t === "ok");
const errorOf = (frames) => frames.find((f) => f.t === "error");

// The lobby document a client writes at START: teams and the match header.
const header = (A, B, extra = {}) => ({
  teams: {
    A: A.filter((p) => !p.cpu).map((p) => p.id),
    B: B.filter((p) => !p.cpu).map((p) => p.id),
  },
  started: true,
  n: 1,
  match: { n: 1, players: { A, B } },
  ...extra,
});

// The TV makes the pitch and hosts it with no team; a stranger from the open list joins
// second; two phones join and the TV seats them A v B and starts.
function tvPitch() {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.send("tv", { t: "open", open: { seats: 12, state: "waiting" } });
  h.join("s", "stranger");
  h.join("a", "phone-a");
  h.join("b", "phone-b");
  const doc = header([{ id: id("phone-a") }], [{ id: id("phone-b") }]);
  h.send("tv", start(h.state.doc.v, 1, { doc }));
  for (const c of ["tv", "s", "a", "b"]) h.take(c);
  return h;
}

test("mid-match the host passes to a player of the match, never to a stranger who joined first", () => {
  const h = tvPitch();
  h.close("tv");
  h.tick(G);
  assert.equal(h.state.host, id("phone-a"), "the earliest-joined match player");
  assert.equal(h.state.hostHome, id("apple-tv"));
  // the stranger still cannot act, set mid-match or kick
  h.send("s", act(1));
  assert.equal(refusal(h.take("s")).why, "sender");
  h.send("s", {
    t: "set",
    id: "w",
    base: h.state.doc.v,
    doc: { started: false },
  });
  assert.equal(errorOf(h.take("s")).code, "not-host");
  h.send("s", { t: "kick", member: id("apple-tv") });
  assert.equal(errorOf(h.take("s")).code, "not-host");
});

test("with no match player connected the match waits with its host away; nobody else takes it", () => {
  const h = tvPitch();
  h.close("a");
  h.close("b");
  h.close("tv");
  h.tick(G + 1);
  assert.equal(
    h.state.host,
    id("apple-tv"),
    "kept: the stranger is not promoted",
  );
  assert.equal(h.state.hostHome, null);
  // a newcomer is not promoted either
  h.join("n", "newcomer", {}, { dt: 5 });
  assert.equal(h.state.host, id("apple-tv"));
  // a match player back takes it (and the TV is the one it comes back to)
  assert.equal(h.join("b2", "phone-b").host, id("phone-b"));
  assert.equal(h.state.hostHome, id("apple-tv"));
});

test("the TV back with its key gets the host back, and everyone hears it", () => {
  const h = tvPitch();
  h.close("tv");
  h.tick(G);
  assert.equal(h.state.host, id("phone-a"));
  h.take("a");
  const j = h.join("tv2", "apple-tv", {}, { dt: 60_000 });
  assert.equal(j.t, "joined");
  assert.equal(j.host, id("apple-tv"));
  assert.equal(h.take("a").at(-1).host, id("apple-tv"));
  assert.equal(h.state.hostHome, null);
  assert.deepEqual(h.state.match.hosts, [id("apple-tv"), id("phone-a")]);
  // and it is host in full: it acts for the computer, and plays again here
  h.send("tv2", { t: "kick", member: id("stranger") });
  assert.ok(!h.state.members.has(id("stranger")));
});

test("a host who inherited it never takes the host it inherited from off", () => {
  const h = tvPitch();
  h.close("tv");
  h.tick(G);
  h.send("a", { t: "kick", member: id("apple-tv") });
  assert.equal(errorOf(h.take("a")).code, "bad-member");
  assert.ok(h.state.members.has(id("apple-tv")));
  assert.equal(h.join("tv2", "apple-tv").host, id("apple-tv"));
  // once it hosts again, the host it gave way to is an ordinary member to it
  h.send("tv2", { t: "kick", member: id("phone-b") });
  assert.ok(!h.state.members.has(id("phone-b")));
});

test("between matches the host still passes to anyone, and comes back", () => {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.join("s", "stranger");
  h.close("tv");
  h.tick(G);
  assert.equal(h.state.host, id("stranger"));
  h.send("s", { t: "kick", member: id("apple-tv") });
  assert.equal(errorOf(h.take("s")).code, "bad-member");
  assert.equal(h.join("tv2", "apple-tv").host, id("apple-tv"));
});

test("a host that leaves for good is not given the host back", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.close("a");
  h.tick(G);
  assert.equal(h.state.hostHome, id("anna"));
  h.join("a2", "anna");
  assert.equal(h.state.host, id("anna"));
  h.close("a2");
  h.tick(G);
  assert.equal(h.state.host, id("bert"));
  h.join("a3", "anna");
  h.send("a3", { t: "leave" });
  assert.equal(h.state.hostHome, null);
  assert.equal(h.state.host, id("bert"));
});

test("the host it passed from is kept through a sleep, and its id is never handed out", () => {
  const h = tvPitch();
  h.close("tv");
  h.tick(G);
  h.wake({ dt: 1000 });
  assert.equal(h.state.hostHome, id("apple-tv"));
  assert.equal(h.store.pitch.hostHome, id("apple-tv"));
  // without its key nobody joins as it
  assert.equal(h.join("x", "apple-tv", { key: null }).code, "bad-key");
  assert.equal(h.join("tv2", "apple-tv").host, id("apple-tv"));
});

test("a host who plays no side acts only while it may stand in for someone", () => {
  const h = tvPitch();
  // both sides people, both connected: the TV has nobody to stand in for
  h.send("tv", act(1));
  assert.equal(refusal(h.take("tv")).why, "sender");
  // phone B goes away: its side has nobody connected, the host stands in
  h.close("b");
  h.send("tv", act(1));
  assert.equal(okOf(h.take("tv"))?.seq, 1);
  // B is back: refused again, and B acts for itself
  h.join("b2", "phone-b");
  h.send("tv", act(2));
  assert.equal(refusal(h.take("tv")).why, "sender");
  h.send("b2", act(2));
  assert.equal(okOf(h.take("b2"))?.seq, 2);
  // a host who plays the match acts as a player does
  h.close("tv");
  h.tick(G);
  assert.equal(h.state.host, id("phone-a"));
  h.send("a", act(3));
  assert.equal(okOf(h.take("a"))?.seq, 3);
});

test("the TV as host: starts, plays the computer's side, and plays again here", () => {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.join("a", "phone-a");
  // one phone on A, the computer on B (an empty side)
  const doc = header([{ id: id("phone-a") }], []);
  h.send("tv", start(h.state.doc.v, 1, { doc }));
  assert.equal(okOf(h.take("tv"))?.re, "start");
  h.send("a", act(1));
  assert.equal(okOf(h.take("a"))?.seq, 1);
  h.send("tv", act(2)); // the computer's throw
  assert.equal(okOf(h.take("tv"))?.seq, 2);
  h.send("a", act(3, { over: true }));
  assert.equal(okOf(h.take("a"))?.seq, 3);
  // PLAY AGAIN HERE: the host's lobby write
  h.send("tv", {
    t: "set",
    id: "lobby",
    base: h.state.doc.v,
    doc: { teams: { A: [id("phone-a")], B: [] } },
  });
  assert.equal(okOf(h.take("tv"))?.re, "set");
  // computer players on a side of people (engine 0.17's seats) are the host's too
  const seats = header(
    [{ id: id("phone-a") }, { id: "cpu:1", cpu: true }],
    [{ id: id("phone-b") }],
  );
  h.join("b", "phone-b");
  h.send(
    "tv",
    start(h.state.doc.v, 2, {
      doc: { ...seats, n: 2, match: { ...seats.match, n: 2 } },
    }),
  );
  assert.equal(okOf(h.take("tv"))?.re, "start");
  h.send("tv", act(1, { n: 2 }));
  assert.equal(okOf(h.take("tv"))?.seq, 1);
});

test("the TV sleeps mid-match: a phone hosts meanwhile, the TV hosts again and plays again here", () => {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.join("a", "phone-a");
  h.send(
    "tv",
    start(h.state.doc.v, 1, { doc: header([{ id: id("phone-a") }], []) }),
  );
  h.close("tv");
  h.tick(G);
  assert.equal(
    h.state.host,
    id("phone-a"),
    "the phone throws the computer's side meanwhile",
  );
  h.send("a", act(1));
  h.send("a", act(2));
  assert.equal(h.state.match.seq, 2);
  assert.equal(
    h.join("tv2", "apple-tv", {}, { dt: 30_000 }).host,
    id("apple-tv"),
  );
  h.send("a", act(3, { over: true }));
  h.send("tv2", {
    t: "set",
    id: "lobby",
    base: h.state.doc.v,
    doc: { teams: { A: [id("phone-a")], B: [] } },
  });
  assert.equal(okOf(h.take("tv2"))?.re, "set");
});

test("the host it passed from never gives up its place to a full pitch", () => {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.join("a", "anna");
  h.close("tv", { dt: 1 });
  h.tick(G);
  assert.equal(h.state.hostHome, id("apple-tv"));
  // fill the player places: those who come and go give way, the TV never does
  for (let i = 0; i < LIMITS.players + 4; i++) {
    h.join(`f${i}`, `filler-${i}`, {}, { dt: 10 });
    if (i % 2) h.close(`f${i}`, { dt: 10 });
  }
  assert.ok(h.state.members.has(id("apple-tv")));
  assert.equal(h.join("tv2", "apple-tv").host, id("apple-tv"));
});
