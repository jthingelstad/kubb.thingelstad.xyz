// Which apps a match is played and watched on (server 39; PROTOCOL.md "Pushes"): the
// `c` a join carries, kept with the member, counted on the `start` and `keep` pushes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, act, id, start } from "./harness.mjs";

// a start whose match header seats anna and bert against a computer seat
const seated = (players) =>
  start(0, 1, {
    doc: {
      teams: { A: [], B: [] },
      started: true,
      n: 1,
      match: { players },
    },
  });

test("the start and keep pushes count the seats and the watchers by app", () => {
  const h = new Harness();
  h.join("a", "anna", { c: "web" });
  h.join("b", "bert", { c: "ios" });
  h.join("t", "tele", { c: "tvos" }); // a TV joins as a player and takes no seat
  h.join("v", "vera", { role: "observer", c: "visionos" });
  h.send(
    "a",
    seated({
      A: [{ id: id("anna") }, { id: "cpu:1" }],
      B: [{ id: id("bert") }],
    }),
  );
  const s = h.pushes.find((p) => p.topic === "start");
  assert.deepEqual(
    s.body.apps,
    { web: 1, ios: 1 },
    "a computer seat is no app",
  );
  assert.deepEqual(s.body.watching, { tvos: 1, visionos: 1 });
  h.close("v");
  h.send("a", act(1, { c: "web" }));
  h.send("b", act(2, { c: "ios", over: true }));
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(keep.body.apps, { web: 1, ios: 1 });
  assert.deepEqual(
    keep.body.watching,
    { tvos: 1 },
    "watchers connected at the end",
  );
  for (const p of h.pushes)
    assert.ok(
      !JSON.stringify(p.body.apps ?? {}).includes("member"),
      "counts only, no member",
    );
});

test("a join that says no app is its actions' tag, else unknown; a bad tag is dropped", () => {
  const h = new Harness();
  h.join("a", "anna"); // an app from before server 39
  h.join("b", "bert", { c: "NOT A TAG" }); // dropped, never refused
  assert.equal(h.state.members.get(id("bert")).c, undefined);
  h.send("a", seated({ A: [{ id: id("anna") }], B: [{ id: id("bert") }] }));
  const s = h.pushes.find((p) => p.topic === "start");
  assert.deepEqual(s.body.apps, { unknown: 2 });
  assert.equal("watching" in s.body, false, "no watchers, no field");
  h.send("a", act(1, { c: "android" }));
  h.send("b", act(2, { over: true }));
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(keep.body.apps, { android: 1, unknown: 1 });
});

test("a member's app is kept through a wake", () => {
  const h = new Harness();
  h.join("a", "anna", { c: "android" });
  h.join("b", "bert", { c: "web" });
  h.wake({ dt: 1000 });
  h.send("a", seated({ A: [{ id: id("anna") }], B: [{ id: id("bert") }] }));
  const s = h.pushes.find((p) => p.topic === "start");
  assert.deepEqual(s.body.apps, { android: 1, web: 1 });
  // never on the wire to the other members
  const seen = JSON.stringify(h.join("c", "cleo"));
  assert.ok(seen.includes(id("anna")), "the joined frame lists the members");
  assert.equal(seen.includes("android"), false);
});
