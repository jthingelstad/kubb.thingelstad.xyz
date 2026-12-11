// Typed names (Throwing Wood 3.0; PROTOCOL.md "Typed names"): a signed-in player's typed
// name comes only from their signed card, on any pitch (3.0.x: before, a 3.0 record's alone). A
// member keeps that one typed name and no other; a revision 2 connection never sees it; a
// write or a start may name it only on a match whose engine takes typed names (3.0 and
// later); team and computer names are never typed; the link's preview shows the host's card name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { CODE, Harness, id } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";
import { step } from "../../backend/pitch-server/core.mjs";
import { typedOutline } from "../../backend/pitch-server/names.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000; // the harness's clock, ms
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const TYPED = "Grandma Jo";
const card = (name, acct = "AbCdEfGhIjKlMnOp") =>
  signCard(
    {
      acct,
      name,
      king: "snow",
      country: "Sweden",
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
    },
    KEY,
    nodeMac,
  );
const options = { cardKey: KEY };
const r3 = (extra = {}) => ({ rev: 3, ...extra });
const PITCH = "Grandma's Garden"; // a typed pitch name the api judged

const record = (extra = {}) => ({
  name: PITCH,
  scene: "day",
  open: false,
  fixed: true,
  quick: false,
  opened: null,
  faded: false,
  pin: null,
  ...extra,
});

function pitch({ fixed = true } = {}) {
  const h = new Harness({ options });
  const r = step(h.state, {
    type: "record",
    record: record({ fixed }),
    now: h.now,
  });
  h.apply(r.effects);
  return h;
}

const nameOf = (members, who) =>
  members.find((m) => m.id === id(who))?.me?.name;
const lastOf = (h, conn) => h.take(conn).at(-1);

test("typedOutline: 3 to 24, trimmed, one space, no control or format character", () => {
  for (const ok of ["Kim", TYPED, "Grandma's 2nd", "Zoë", "x".repeat(24)])
    assert.equal(typedOutline(ok), true, ok);
  for (const bad of [
    "",
    "Al",
    "x".repeat(25),
    " Kim",
    "Kim ",
    "Big  Jo",
    "Tab\tJo",
    "Soft­Jo",
    "Zero​Jo",
    null,
    7,
  ])
    assert.equal(typedOutline(bad), false, String(bad));
});

test("a member keeps their card's typed name on a 3.0 pitch, and no other typed name", () => {
  const h = pitch();
  const a = h.join("a", "anna", r3({ card: card(TYPED), me: { name: TYPED } }));
  assert.deepEqual(a.card, { taken: true });
  assert.equal(nameOf(a.members, "anna"), TYPED);
  assert.equal(a.members.find((m) => m.id === id("anna")).card.name, TYPED);
  // another typed name in `me`: dropped, "Player n"
  h.send("a", { t: "me", me: { name: "Someone Else" } });
  assert.equal(h.state.members.get(id("anna")).me.name, undefined);
  // back to the card's
  h.send("a", { t: "me", me: { name: TYPED } });
  assert.equal(h.state.members.get(id("anna")).me.name, TYPED);
  // a generated name is still anyone's
  h.send("a", { t: "me", me: { name: "Brave Birch" } });
  assert.equal(h.state.members.get(id("anna")).me.name, "Brave Birch");
  // a guest (no card) cannot take that typed name
  const b = h.join("b", "bert", r3({ me: { name: TYPED } }));
  assert.equal(nameOf(b.members, "bert"), undefined);
  // and a join again without the card drops it
  h.send("a", { t: "me", me: { name: TYPED } });
  h.close("a");
  const again = h.join("a", "anna", r3({ me: { name: TYPED } }));
  assert.equal(nameOf(again.members, "anna"), undefined);
});

test("a pitch from before 3.0, or with no record, takes the card's typed name too", () => {
  const h = pitch({ fixed: false });
  const a = h.join("a", "anna", r3({ card: card(TYPED), me: { name: TYPED } }));
  assert.deepEqual(a.card, { taken: true });
  assert.equal(nameOf(a.members, "anna"), TYPED);
  // and with no record at all (a Quick Pitch)
  const h2 = new Harness({ options });
  const a2 = h2.join(
    "a",
    "anna",
    r3({ card: card(TYPED), me: { name: TYPED } }),
  );
  assert.equal(nameOf(a2.members, "anna"), TYPED);
  // a typed name with no card behind it is still dropped there
  const b2 = h2.join("b", "bert", r3({ me: { name: "Typed Bert" } }));
  assert.equal(nameOf(b2.members, "bert"), undefined);
});

test("a revision 2 connection never sees a typed name: the member is Player n to it", () => {
  const h = pitch();
  h.join("a", "anna", r3({ card: card(TYPED), me: { name: TYPED } }));
  const old = h.join("o", "otto"); // a 2.0 app, rev 2
  assert.equal(nameOf(old.members, "anna"), undefined);
  // anna's `me` frame: the 2.0 app gets her without the name, revision 3 with it
  const c = h.join("c", "cara", r3());
  assert.equal(nameOf(c.members, "anna"), TYPED);
  h.take("o");
  h.take("c");
  h.send("a", { t: "me", me: { level: "club" } });
  assert.equal(lastOf(h, "o").member.me.name, undefined);
  assert.equal(lastOf(h, "c").member.me.name, TYPED);
});

test("a start names a typed player on a 3.0 match, never on a 2.1 or 1.13 one", () => {
  const h = pitch();
  const base = h.join(
    "a",
    "anna",
    r3({ card: card(TYPED), me: { name: TYPED } }),
  ).doc;
  const players = (name) => ({ A: [{ id: id("anna"), name }], B: [] });
  const go = (engine, name, n = 1) =>
    h.send("a", {
      t: "start",
      id: `start-${String(engine).replace(/\W/g, "")}`,
      base: h.state.doc.v,
      n,
      doc: { ...base, started: true, n },
      h: "h0",
      snap: "snap",
      meta: { engine, setup: { seed: 1 }, players: players(name) },
    });
  for (const engine of ["2.1", "1.13", "0.9.0", undefined]) {
    go(engine, TYPED);
    const f = lastOf(h, "a");
    assert.equal(f.code, "bad-name", `${engine}: ${JSON.stringify(f)}`);
  }
  // someone else's typed name, or one no member's card carries: refused on 3.0 too
  go("3.0", "Someone Else");
  assert.equal(lastOf(h, "a").code, "bad-name");
  // the member's own typed name on 3.0: taken
  go("3.0", TYPED);
  const ok = lastOf(h, "a");
  assert.equal(ok.t, "ok", JSON.stringify(ok));
});

test("before any match, a write may name a member's typed name on a 3.0 pitch", () => {
  const h = pitch();
  const base = h.join(
    "a",
    "anna",
    r3({ card: card(TYPED), me: { name: TYPED } }),
  ).doc;
  const doc = (name) => ({
    ...base,
    match: { players: { A: [{ id: id("anna"), name }], B: [] } },
  });
  h.send("a", { t: "set", id: "w1", base: h.state.doc.v, doc: doc(TYPED) });
  const ok = lastOf(h, "a");
  assert.equal(ok.t, "ok", JSON.stringify(ok));
  h.send("a", {
    t: "set",
    id: "w2",
    base: h.state.doc.v,
    doc: doc("Someone Else"),
  });
  assert.equal(lastOf(h, "a").code, "bad-name");
});

test("team names and computer seats are never typed", () => {
  const h = pitch();
  const base = h.join(
    "a",
    "anna",
    r3({ card: card(TYPED), me: { name: TYPED } }),
  ).doc;
  for (const doc of [
    { ...base, teamNames: { A: TYPED, B: "Team B" } },
    { ...base, computers: { "cpu:1": { level: "club", name: TYPED } } },
  ]) {
    h.send("a", { t: "set", id: "w", base: h.state.doc.v, doc });
    assert.equal(lastOf(h, "a").code, "bad-name", JSON.stringify(doc));
  }
});

test("the PIN screen shows a 3.0 pitch's typed name and host; the link's preview gets the host's card name", () => {
  const h = new Harness({ options: { ...options, pin: true } });
  const salt = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  // as the api makes it (backend/api/social.mjs pinHashOf)
  const hash = createHash("sha256")
    .update(`throwing-wood pin ${CODE} ${salt} 1234`)
    .digest("hex");
  const pin = { salt, hash };
  h.apply(
    step(h.state, { type: "record", record: record({ pin }), now: h.now })
      .effects,
  );
  const a = h.join(
    "a",
    "anna",
    r3({ card: card(TYPED), me: { name: TYPED }, pin: "1234" }),
  );
  assert.equal(a.t, "joined", JSON.stringify(a));
  const asked = h.join("b", "bert", r3());
  assert.equal(asked.t, "error", JSON.stringify(asked));
  assert.deepEqual(
    { name: asked.pitch?.name, host: asked.pitch?.host },
    { name: PITCH, host: TYPED },
  );
  const open = h.pushes.find((p) => p.topic === "open" || p.k === "open");
  assert.ok(open, "the pitch's open push");
  // pitch server 30: account holders go by their own names, previews too
  assert.equal(open.body.host, TYPED);
  assert.equal(h.state.doc.value.pitchName, PITCH);
});

test("on waking, a member keeps their card's typed name", () => {
  const h = pitch();
  h.join("a", "anna", r3({ card: card(TYPED), me: { name: TYPED } }));
  h.wake();
  assert.equal(h.state.members.get(id("anna")).me.name, TYPED);
});
