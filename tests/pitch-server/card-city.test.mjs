// City on the card (Throwing Wood 2.1.2; PROTOCOL.md section 3b; Jamie, 2026-12-09:
// showing a player's city is fine). With the Worker's CARD_CITY on (the core's
// `cardCity`), a revision 3 member view's `card` carries the card's `city` beside
// `country`. Off, nothing changes. A revision 2 connection (the App Store's 2.0 apps)
// never sees it: its frames are byte for byte what they were before cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, id } from "./harness.mjs";
import {
  CARD,
  publicCard,
  signCard,
} from "../../backend/pitch-server/card.mjs";
import { OPTIONS } from "../../backend/pitch-server/core.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000;
const ACCT = "AbCdEfGhIjKlMnOp";
const UPPSALA = { name: "Uppsala", region: "Uppsala län" };
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const card = (over = {}) =>
  signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "snow",
      country: "Sweden",
      city: UPPSALA,
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
      ...over,
    },
    KEY,
    nodeMac,
  );

test("the switch is off by default, and publicCard shows a city only when asked", () => {
  assert.equal(OPTIONS.cardCity, false);
  const c = {
    acct: ACCT,
    name: "Brave Birch",
    king: "snow",
    country: "Sweden",
    city: UPPSALA,
  };
  assert.equal("city" in publicCard(c), false);
  assert.deepEqual(publicCard(c, { city: true }).city, UPPSALA);
  assert.equal(
    "city" in publicCard({ ...c, city: null }, { city: true }),
    false,
  );
  assert.deepEqual(
    publicCard({ ...c, city: { name: "Lund" } }, { city: true }).city,
    { name: "Lund", region: "" },
  );
});

test("on: revision 3 sees the city in joined, member and state; never the account", () => {
  const h = new Harness({ options: { cardKey: KEY, cardCity: true } });
  const a = h.join("a", "anna", { rev: 3 });
  assert.equal(a.rev, 3);
  const b = h.join("b", "bert", { rev: 3, card: card() });
  const own = b.members.find((m) => m.id === id("bert")).card;
  assert.deepEqual(own, {
    name: "Brave Birch",
    king: "snow",
    country: "Sweden",
    city: UPPSALA,
    signedIn: true,
  });
  assert.deepEqual(
    h.take("a").find((f) => f.t === "member").member.card.city,
    UPPSALA,
  );
  h.send("a", { t: "resync" });
  const st = h.take("a").find((f) => f.t === "state");
  assert.deepEqual(
    st.members.find((m) => m.id === id("bert")).card.city,
    UPPSALA,
  );
  // after a sleep the member keeps it
  h.wake({ dt: 1000 });
  h.send("a", { t: "resync" }, { dt: 2000 });
  const st2 = h.take("a").find((f) => f.t === "state");
  assert.deepEqual(
    st2.members.find((m) => m.id === id("bert")).card.city,
    UPPSALA,
  );
  // a card with no city shows none
  const c = h.join("c", "cara", { rev: 3, card: card({ city: null }) });
  assert.equal(
    "city" in c.members.find((m) => m.id === id("cara")).card,
    false,
  );
  assert.doesNotMatch(JSON.stringify([...h.inbox.values()]), new RegExp(ACCT));
});

test("off: a revision 3 member view's card is as before, without the city", () => {
  const h = new Harness({ options: { cardKey: KEY } });
  const b = h.join("b", "bert", { rev: 3, card: card() });
  assert.equal(
    "city" in b.members.find((m) => m.id === id("bert")).card,
    false,
  );
  assert.doesNotMatch(JSON.stringify(b), /Uppsala/);
});

test("revision 2 frames are byte for byte the same with the city on or off, with or without a card", () => {
  const play = (options, bert) => {
    const h = new Harness({ options });
    h.join("a", "anna");
    h.join("b", "bert", bert);
    h.send("b", { t: "me", me: { name: "Brave Birch" } });
    h.send("a", { t: "resync" });
    h.close("b", { dt: 10 });
    h.join("b2", "bert", bert, { dt: 10 });
    return JSON.stringify(h.take("a"));
  };
  const plain = play({ cardKey: KEY }, {});
  assert.equal(
    play({ cardKey: KEY, cardCity: true }, { rev: 3, card: card() }),
    plain,
  );
  assert.equal(
    play({ cardKey: KEY, cardCity: false }, { rev: 3, card: card() }),
    plain,
  );
  assert.doesNotMatch(plain, /Uppsala|city/);
});
