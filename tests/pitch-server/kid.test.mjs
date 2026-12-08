// The pitch's Kid match check (backend/pitch-server/core.mjs kidMatch, PROTOCOL.md "Kid
// matches"): the engine's rule (the Kid computer chosen and a computer playing), read
// from a start's document, and the start refused only while `refuseKid` is on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { kidMatch, resolveOptions } from "../../backend/pitch-server/core.mjs";
import { Harness, id, start } from "./harness.mjs";

const doc = (computer, players, cpu = null) => ({
  started: true,
  n: 1,
  ...(computer ? { settings: { computer } } : {}),
  match: { players, ...(cpu ? { cpu } : {}) },
});
const anna = { id: id("anna"), name: "Mighty Maple" };
const bert = { id: id("bert"), name: "Lucky Larch" };
const seat = { id: "cpu:1", name: "Bold Birch", cpu: true, level: "club" };

test("a Kid match is the Kid computer with a computer playing", () => {
  // an empty side, named or not
  assert.equal(kidMatch(doc("kid", { A: [anna], B: [] }, ["B"])), true);
  assert.equal(kidMatch(doc("kid", { A: [anna], B: [] })), true);
  // a computer seat beside people
  assert.equal(kidMatch(doc("kid", { A: [anna], B: [bert, seat] })), true);
  assert.equal(
    kidMatch(doc("kid", { A: [anna], B: [{ ...seat, cpu: undefined }] })),
    true,
  );
  // people on both sides and no computer: the standard rules, as the engine plays it
  assert.equal(kidMatch(doc("kid", { A: [anna], B: [bert] })), false);
  // any other level, or none
  for (const c of ["beginner", "club", "pro", null])
    assert.equal(kidMatch(doc(c, { A: [anna], B: [] }, ["B"])), false);
  // no match header, or no document
  assert.equal(kidMatch({ settings: { computer: "kid" } }), false);
  assert.equal(kidMatch(null), false);
  assert.equal(kidMatch("kid"), false);
});

test("refuseKid is off by default and must be a boolean", () => {
  assert.equal(resolveOptions().refuseKid, false);
  assert.equal(resolveOptions({ refuseKid: true }).refuseKid, true);
  assert.throws(() => resolveOptions({ refuseKid: "on" }));
});

const kidStart = () =>
  start(0, 1, { doc: doc("kid", { A: [anna], B: [] }, ["B"]) });

test("off: a Kid match starts as any match", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.send("a", kidStart());
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("on: a Kid match's start is refused `kid`; nothing changes; another level starts", () => {
  const h = new Harness({ options: { refuseKid: true } });
  h.join("a", "anna");
  h.join("b", "bert");
  h.take("b");
  const pushed = h.pushes.length;
  h.send("a", kidStart());
  const no = h.take("a").at(-1);
  assert.equal(no.t, "error");
  assert.equal(no.code, "kid");
  assert.equal(no.re, "start");
  assert.match(no.message, /one device/);
  // nobody else heard anything, and nothing was pushed
  assert.deepEqual(h.take("b"), []);
  assert.equal(h.pushes.length, pushed);
  // the lobby is as it was: the same start at another level lands
  h.send("a", start(0, 1, { doc: doc("club", { A: [anna], B: [] }, ["B"]) }));
  assert.equal(h.take("a").at(-1).t, "ok");
  // a lobby write choosing Kid is taken (a 2.0 app's kept options); only START is not
  const h2 = new Harness({ options: { refuseKid: true } });
  h2.join("a", "anna");
  h2.send("a", {
    t: "set",
    id: "w1",
    base: 0,
    doc: { teams: { A: [], B: [] }, settings: { computer: "kid" } },
  });
  assert.equal(h2.take("a").at(-1).t, "ok");
});
