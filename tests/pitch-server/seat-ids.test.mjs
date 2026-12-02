// A member id with a place in the pitch's records is never handed to a join without its
// key (PROTOCOL.md section 3a). The `retired` list that keeps a gone member's key is
// bounded (kickedMax) and anyone on the pitch can fill it by joining and leaving under
// new ids, so before this a member pushed out of a full pitch while away could have its
// id, and with it its seat and its actions in the running match, taken by the next join
// that named it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

const NOKEY = { key: null };

// anna hosts, bert plays the match; bert's phone sleeps; strangers fill the pitch, which
// pushes bert out (away longest), then join and leave until his key is forgotten.
function bertPushedOut({ doc }) {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", start(h.state.doc.v, 1, { doc }));
  h.close("b", { dt: 1000 });
  for (let i = 0; h.state.members.size < LIMITS.players; i++) {
    h.join(`f${i}`, `filler-${i}`, {}, { dt: 10 });
    h.close(`f${i}`);
  }
  const x = h.join("x", "stranger-0", {}, { dt: 10 });
  assert.equal(x.t, "joined");
  assert.ok(!h.state.members.has(id("bert")), "bert gave up his place");
  h.send("x", { t: "leave" });
  for (let i = 1; i <= LIMITS.kickedMax + 2; i++) {
    // a socket each: one socket takes a few joins only (joinBurst, section 9)
    h.join(`x${i}`, `stranger-${i}`, {}, { dt: 100 });
    h.send(`x${i}`, { t: "leave" }, { dt: 100 });
  }
  assert.equal(h.state.retired.length, LIMITS.kickedMax);
  return h;
}

test("a match player's id cannot be taken once its key is forgotten", () => {
  const players = { A: [{ id: id("anna") }], B: [{ id: id("bert") }] };
  const h = bertPushedOut({
    doc: {
      teams: { A: [], B: [] },
      started: true,
      n: 1,
      match: { n: 1, players },
    },
  });
  const t = h.join("t", "bert", NOKEY);
  assert.equal(t.code, "bad-key");
  assert.ok(!h.state.members.has(id("bert")));
  // nothing acts as bert: the thief has no member
  h.send("t", act(1));
  assert.equal(h.take("t").find((f) => f.t === "error")?.code, "not-joined");
  assert.equal(h.state.match.seq, 0);
  // and bert, back with his own key, has his id and his place in the match again
  const b = h.join("b2", "bert");
  assert.equal(b.t, "joined");
  h.send("b2", act(1));
  assert.equal(h.take("b2").find((f) => f.t === "ok")?.seq, 1);
});

test("a seated id in the lobby's teams cannot be taken either", () => {
  const h = bertPushedOut({
    doc: { teams: { A: [id("anna")], B: [id("bert")] } },
  });
  assert.equal(h.join("t", "bert", NOKEY).code, "bad-key");
});

test("an id with no place is forgotten first, and is then free to a new member", () => {
  const h = bertPushedOut({ doc: { teams: { A: [], B: [] } } });
  assert.ok(!h.state.retired.some(([r]) => r === id("bert")));
  // bert is named nowhere: his old id joins as a new member, as before
  assert.equal(h.join("t", "bert", NOKEY).t, "joined");
});
