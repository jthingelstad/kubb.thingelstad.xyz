// Your other device (PROTOCOL.md section 3b): a player whose account already has an away
// member here takes its place. On a full pitch the place is found before the count, so
// the device is never refused and nobody else gives up a place for it; a host that
// passes this way is in the running match's host list, as any other host is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, id, start } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000;
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const card = (acct = "AbCdEfGhIjKlMnOp") =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "snow",
      country: "Sweden",
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
    },
    KEY,
    nodeMac,
  );
const pitch = (limits = {}) =>
  new Harness({ options: { cardKey: KEY, limits } });
const signed = (extra = {}) => ({ rev: 3, card: card(), ...extra });

test("a full pitch takes the device whose away host is its own", () => {
  const h = pitch({ players: 3 });
  h.join("web", "web", signed());
  h.join("b", "bert", { rev: 3 });
  h.join("c", "cara", { rev: 3 });
  h.close("web");
  const j = h.join("phone", "phone", signed());
  assert.equal(j.t, "joined");
  assert.equal(j.host, id("phone"));
  assert.deepEqual(
    [...h.state.members.keys()].sort(),
    [id("bert"), id("cara"), id("phone")].sort(),
  );
});

test("a full pitch gives up nobody else's place for the device that has one", () => {
  const h = pitch({ players: 3 });
  h.join("a", "anna", { rev: 3 });
  h.join("web", "web", signed());
  h.join("b", "bert", { rev: 3 });
  h.close("b"); // away longest of the others: the one a newcomer would take
  h.close("web");
  assert.equal(h.join("phone", "phone", signed()).t, "joined");
  assert.ok(h.state.members.has(id("bert")), "bert keeps his place");
  assert.ok(!h.state.members.has(id("web")));
});

test("a host that passes to the other device is in the running match's hosts", () => {
  const h = pitch();
  h.join("web", "web", signed());
  h.join("a", "anna", { rev: 3 });
  h.join("b", "bert", { rev: 3 });
  // the web hosts a match it plays no seat in (as a TV does)
  const doc = {
    teams: { A: [id("anna")], B: [id("bert")] },
    started: true,
    n: 1,
    match: {
      n: 1,
      players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
    },
  };
  h.send("web", start(h.state.doc.v, 1, { doc }));
  h.close("web");
  const j = h.join("phone", "phone", signed());
  assert.equal(j.host, id("phone"));
  assert.deepEqual(h.state.match.hosts, [id("web"), id("phone")]);
});
