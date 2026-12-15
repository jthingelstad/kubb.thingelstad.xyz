// Revision 3: player cards (PROTOCOL.md section 3b). A signed-in client's join carries
// the card the api signed; the pitch checks it as it checks a key, shows its public
// fields to revision 3 members only, keeps the account to itself, and names each seat's
// account in the `start` and `keep` pushes. A revision 2 client (the 2.0 apps) sees
// exactly what it saw before cards, frame for frame, in a pitch with revision 3 members.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, createHash } from "node:crypto";
import { Harness, id, start, act } from "./harness.mjs";
import {
  CARD,
  fromBase64url,
  hmacSha256,
  publicCard,
  readCard,
  sha256,
  signCard,
  toBase64url,
} from "../../backend/pitch-server/card.mjs";
import { CARD_REVISION, REVISION } from "../../backend/pitch-server/core.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000; // the harness's clock, ms
const ACCT = "AbCdEfGhIjKlMnOp";
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();

const card = (over = {}, key = KEY) =>
  signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "snow",
      country: "Sweden",
      city: { name: "Uppsala", region: "Uppsala" },
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
      ...over,
    },
    key,
    nodeMac,
  );

test("SHA-256, HMAC and base64url are node:crypto's", () => {
  for (let i = 0; i < 200; i++) {
    const bytes = randomBytes((i * 7) % 300);
    assert.equal(
      Buffer.from(sha256(bytes)).toString("hex"),
      createHash("sha256").update(bytes).digest("hex"),
    );
    const key = randomBytes(i % 100).toString("base64");
    const text = `${bytes.toString("base64")}é✓${i}`;
    assert.deepEqual(
      Buffer.from(hmacSha256(key, text)),
      createHmac("sha256", key).update(text).digest(),
    );
    assert.equal(toBase64url(bytes), bytes.toString("base64url"));
    assert.deepEqual(
      Buffer.from(fromBase64url(bytes.toString("base64url"))),
      bytes,
    );
  }
  // one spelling: unused low bits must be zero, no padding, no other alphabet
  assert.equal(fromBase64url("QR"), null);
  assert.equal(fromBase64url("QQ=="), null);
  assert.equal(fromBase64url("Q+"), null);
});

test("a card is read when signed and in date, and refused otherwise", () => {
  const ok = readCard(card(), KEY, NOW);
  assert.deepEqual(ok.card, {
    acct: ACCT,
    name: "Brave Birch",
    king: "snow",
    country: "Sweden",
    city: { name: "Uppsala", region: "Uppsala" },
    iat: Math.floor(NOW / 1000),
    exp: Math.floor(NOW / 1000) + CARD.ttl,
  });
  // the same token whether node:crypto or the pitch's own HMAC signed it
  assert.equal(card(), signCard(readCard(card(), KEY, NOW).card, KEY));
  assert.deepEqual(publicCard(ok.card), {
    name: "Brave Birch",
    king: "snow",
    country: "Sweden",
    signedIn: true,
  });
  assert.equal(readCard(card(), null, NOW).why, "off");
  assert.equal(readCard(card({}, "another key"), KEY, NOW).why, "invalid");
  assert.equal(readCard(card(), KEY, NOW + CARD.ttl * 1000).why, "expired");
  assert.equal(
    readCard(card({ iat: NOW / 1000 + CARD.skew + 10 }), KEY, NOW).why,
    "expired",
  );
  // Throwing Wood 3.0: a typed name the api judged, signed, in its outline
  assert.equal(
    readCard(card({ name: "Typed Name" }), KEY, NOW).card.name,
    "Typed Name",
  );
  assert.equal(
    readCard(card({ name: "Grandma's 2nd" }), KEY, NOW).card.name,
    "Grandma's 2nd",
  );
  for (const name of [
    "Player 1",
    "Computer",
    "Ab",
    "x".repeat(25),
    " Leading",
    "Trailing ",
    "Two  Spaces",
    "Line\nBreak",
    "Zero\u200bWidth",
    "",
  ])
    assert.equal(readCard(card({ name }), KEY, NOW).why, "name", name);
  for (const bad of [
    "",
    42,
    null,
    "tw1.x",
    card().replace(/^tw1/, "tw2"),
    `${card()}.x`,
    "x".repeat(CARD.maxChars + 1),
  ])
    assert.equal(readCard(bad, KEY, NOW).why, "invalid", String(bad));
  // a payload changed after signing (another account) fails its MAC
  const [p, body, mac] = card().split(".");
  const json = JSON.parse(Buffer.from(body, "base64url").toString());
  json.acct = "ZZZZZZZZZZZZZZZZ";
  const forged = `${p}.${Buffer.from(JSON.stringify(json)).toString("base64url")}.${mac}`;
  assert.equal(readCard(forged, KEY, NOW).why, "invalid");
});

const options = { cardKey: KEY };
const rev3 = (extra = {}) => ({ rev: 3, ...extra });

// Everything every connection was sent, as text.
const everything = (h) => JSON.stringify([...h.inbox.values()]);

test("revision 3: a card is taken, shown to revision 3 members, never its account", () => {
  const h = new Harness({ options });
  const a = h.join("a", "anna"); // a 2.0 app: rev 2
  assert.equal(a.rev, REVISION);
  assert.equal(a.card, undefined);
  const b = h.join("b", "bert", rev3({ card: card() }));
  assert.equal(b.rev, CARD_REVISION);
  assert.deepEqual(b.card, { taken: true });
  const own = b.members.find((m) => m.id === id("bert"));
  assert.deepEqual(own.card, {
    name: "Brave Birch",
    king: "snow",
    country: "Sweden",
    signedIn: true,
  });
  // anna (rev 2) is told of bert without his card
  const told = h.take("a").find((f) => f.t === "member");
  assert.equal(told.member.id, id("bert"));
  assert.equal("card" in told.member, false);
  // cara, rev 3 without a card, sees bert's card and has none herself
  const c = h.join("c", "cara", rev3());
  assert.equal(c.card, undefined, "no card sent, nothing said of one");
  assert.deepEqual(c.members.find((m) => m.id === id("bert")).card, own.card);
  assert.equal("card" in c.members.find((m) => m.id === id("cara")), false);
  // bert sends `me`: anna's member frame has no card, cara's has it, one stamp
  h.take("a");
  h.take("c");
  h.send("b", { t: "me", me: { level: "club" } });
  const [fa] = h.take("a");
  const [fc] = h.take("c");
  assert.equal(fa.s, fc.s);
  assert.equal("card" in fa.member, false);
  assert.deepEqual(fc.member.card, own.card);
  // a resync's `state` is per revision too
  h.send("a", { t: "resync" });
  h.send("c", { t: "resync" });
  const sa = h.take("a").find((f) => f.t === "state");
  const sc = h.take("c").find((f) => f.t === "state");
  assert.ok(sa.members.every((m) => !("card" in m)));
  assert.deepEqual(sc.members.find((m) => m.id === id("bert")).card, own.card);
  // bert goes away: the same split
  h.close("b");
  assert.equal("card" in h.take("a").at(-1).member, false);
  assert.deepEqual(h.take("c").at(-1).member.card, own.card);
  // the account is in no frame, no note
  assert.doesNotMatch(everything(h), new RegExp(ACCT));
  assert.doesNotMatch(JSON.stringify(h.notes), new RegExp(ACCT));
  // and kept with the member in the pitch's own storage, as a key is
  assert.equal(
    h.store.members.find((m) => m.id === id("bert")).card.acct,
    ACCT,
  );
});

test("revision 2 members see a pitch with cards byte for byte as one without", () => {
  // the same pitch twice: bert signed in on revision 3, then bert as a revision 2 guest
  const play = (bert) => {
    const h = new Harness({ options });
    h.join("a", "anna");
    h.join("b", "bert", bert);
    h.send("b", { t: "me", me: { name: "Brave Birch" } });
    h.send("a", { t: "resync" });
    h.close("b", { dt: 10 });
    h.join("b2", "bert", bert, { dt: 10 });
    return JSON.stringify(h.take("a"));
  };
  assert.equal(play(rev3({ card: card() })), play({}));
});

test("a card that does not pass: the join goes on as a guest, with why", () => {
  for (const [given, why, opts] of [
    [card({ exp: NOW / 1000 - 1, iat: NOW / 1000 - 3600 }), "expired", options],
    [card({}, "someone else's key"), "invalid", options],
    ["not a card", "invalid", options],
    [{ acct: ACCT }, "invalid", options],
    [card({ name: "Player 1" }), "name", options],
    [card(), "off", {}],
  ]) {
    const h = new Harness({ options: opts });
    h.join("a", "anna", rev3());
    const b = h.join("b", "bert", rev3({ card: given }));
    assert.equal(b.t, "joined", why);
    assert.equal(b.card.taken, false);
    assert.equal(b.card.why, why);
    assert.match(b.card.message, /guest/);
    assert.ok(
      b.members.every((m) => !("card" in m)),
      why,
    );
    assert.equal(h.state.members.get(id("bert")).card, undefined);
  }
});

test("a revision 2 join's card is not read; a later join without one drops it", () => {
  const h = new Harness({ options });
  const b = h.join("b", "bert", { card: card() }); // rev 2
  assert.equal(b.card, undefined);
  assert.equal(h.state.members.get(id("bert")).card, undefined);
  h.join("b2", "bert", rev3({ card: card() }));
  assert.equal(h.state.members.get(id("bert")).card.acct, ACCT);
  // signed out, or back on a 2.0 build: a guest again
  h.join("b3", "bert");
  assert.equal(h.state.members.get(id("bert")).card, undefined);
});

test("the start and keep pushes name each seat's account; guests push as before", () => {
  const h = new Harness({ options });
  h.join("a", "anna", rev3({ card: card() }));
  h.join("b", "bert");
  const players = {
    A: [{ id: id("anna") }],
    B: [{ id: id("bert") }, { id: "cpu:1", cpu: true }],
  };
  const doc = {
    teams: { A: [], B: [] },
    started: true,
    n: 1,
    match: { n: 1, players },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  const accounts = { A: [ACCT], B: [null, null] };
  const pushStart = h.pushes.find((p) => p.topic === "start");
  assert.deepEqual(pushStart.body.accounts, accounts);
  // anna's card going does not change the match's: they are the start's
  h.join("a2", "anna", rev3());
  h.send("a2", act(1));
  h.send("a2", act(2, { over: true }));
  assert.ok(
    h.pushes
      .filter((p) => p.topic === "act")
      .every((p) => !("accounts" in p.body)),
  );
  assert.deepEqual(
    h.pushes.find((p) => p.topic === "keep").body.accounts,
    accounts,
  );
  // in no frame
  assert.doesNotMatch(everything(h), new RegExp(ACCT));
  // and kept across a sleep: the match record holds them
  assert.deepEqual(h.store.match.accounts, accounts);

  // a pitch of guests: no `accounts` in either push
  const g = new Harness({ options });
  g.join("a", "anna", rev3());
  g.join("b", "bert");
  g.send("a", start(g.state.doc.v, 1, { doc }));
  g.send("a", act(1, { over: true }));
  for (const p of g.pushes) assert.equal("accounts" in p.body, false, p.topic);
});

test("the keep push names the signed-in watchers on at the end (server 33), and only it", () => {
  const WATCHER = "WaTcHeRaCcOuNt01";
  const h = new Harness({ options });
  h.join("a", "anna", rev3());
  h.join(
    "o",
    "olga",
    rev3({ role: "observer", card: card({ acct: WATCHER }) }),
  );
  h.join("p", "pete", rev3({ role: "observer" }));
  const doc = {
    teams: { A: [], B: [] },
    started: true,
    n: 1,
    match: { n: 1, players: { A: [{ id: id("anna") }], B: [] } },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  h.send("a", act(1, { over: true }));
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(keep.body.watched, [WATCHER]);
  for (const p of h.pushes.filter((p) => p.topic !== "keep"))
    assert.equal("watched" in p.body, false, p.topic);
  assert.doesNotMatch(everything(h), new RegExp(WATCHER));
  // nobody signed in watching: no `watched`
  const g = new Harness({ options });
  g.join("a", "anna", rev3());
  g.send("a", start(g.state.doc.v, 1, { doc }));
  g.send("a", act(1, { over: true }));
  assert.equal(
    "watched" in g.pushes.find((p) => p.topic === "keep").body,
    false,
  );
});

test("after a sleep, each socket keeps its revision and each member its card", () => {
  const h = new Harness({ options });
  h.join("a", "anna");
  h.join("b", "bert", rev3({ card: card() }));
  h.join("c", "cara", rev3());
  assert.equal(h.attached.get("b").rev, CARD_REVISION);
  assert.equal(h.attached.get("a").rev, REVISION);
  h.wake({ dt: 1000 });
  h.take("a");
  h.take("c");
  h.send("b", { t: "me", me: { level: "pro" } });
  assert.equal("card" in h.take("a")[0].member, false);
  assert.equal(h.take("c")[0].member.card.name, "Brave Birch");
});

test("the keep push carries what badges need: the starter's account, the series, each seat's key's commitment", async () => {
  const { sealPush, seatCommitment } =
    await import("../../backend/pitch-server/src/push.mjs");
  const { memberKey } = await import("../../backend/pitch-server/core.mjs");
  const { seatCommitment: apiCommitment, seatProof } =
    await import("../../backend/api/badges.mjs");
  const h = new Harness({ options });
  h.join("a", "anna", rev3({ card: card() }));
  h.join("b", "bert");
  const players = {
    A: [{ id: id("anna") }],
    B: [{ id: id("bert") }, { id: "cpu:1", cpu: true }],
  };
  const doc = {
    teams: { A: [], B: [] },
    started: true,
    n: 1,
    series: { of: 5, games: [{ n: 0, win: "B" }] },
    match: { n: 1, players },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  h.send("a", act(1, { over: true }));
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.equal(keep.body.host, ACCT);
  assert.deepEqual(keep.body.series, { of: 5, games: [{ n: 0, win: "B" }] });
  // the outbox names the seats' members, for the object alone
  assert.deepEqual(keep.body.seatIds, {
    A: [id("anna")],
    B: [id("bert"), null],
  });
  assert.deepEqual(h.store.match.badge.seatIds, keep.body.seatIds);
  const sealed = await sealPush("keep", keep.body, h.code, (m) =>
    memberKey(h.state, m),
  );
  assert.equal("seatIds" in sealed, false);
  const bert = h.keys.get(id("bert"));
  assert.equal(sealed.seats.B[1], null);
  assert.equal(sealed.seats.B[0], await seatCommitment(h.code, 1, bert));
  // the commitment the api checks a guest's proof against
  assert.equal(sealed.seats.B[0], apiCommitment(seatProof(h.code, 1, bert)));
  assert.ok(!JSON.stringify(sealed).includes(bert));
  assert.ok(!JSON.stringify(sealed).includes(id("bert")));
  // no key known: no seats at all
  assert.equal(
    "seats" in (await sealPush("keep", keep.body, h.code, () => null)),
    false,
  );
});

test("a card's king: a scene id alone or an avatar id; never anything else", () => {
  // the api holds a card to the 28 avatars (backend/api/accounts.mjs AVATARS); the pitch
  // reads the shape, and the mac proves the api signed it
  for (const king of ["snow", "mars-king", "neon-kubb-b", "tournament-baton"])
    assert.equal(readCard(card({ king }), KEY, NOW).card?.king, king, king);
  for (const king of [
    "Snow",
    "day--king",
    "day-king-b-c",
    "-day",
    "day-",
    "https://x",
    "a".repeat(25),
    "",
  ])
    assert.equal(readCard(card({ king }), KEY, NOW).why, "invalid", king);
});

test("a card's pitches (3.0): given names, tags or made names, at most three, each once; shown as `pitches`", () => {
  const read = (p) => readCard(card({ p }), KEY, NOW).card;
  assert.deepEqual(read(["Acorn Field", "Brave Kings"]).p, [
    "Acorn Field",
    "Brave Kings",
  ]);
  // a typed name the api judged, and a tag (Jamie, 2026-12-10: a pitch goes by its
  // given name or its tag)
  assert.deepEqual(read(["Back Yard Kubb", "#K7QM3RXT"]).p, [
    "Back Yard Kubb",
    "#K7QM3RXT",
  ]);
  // a code, a non-string, a name outside the outline: left off; the card stands
  assert.deepEqual(
    read(["Acorn Field", "k7mpq2rstwab", " padded", 7, "Acorn Field"]).p,
    ["Acorn Field"],
  );
  assert.equal("p" in read(["no"]), false);
  assert.equal("p" in read("Acorn Field"), false);
  assert.deepEqual(
    read(["Acorn Field", "Acorn Green", "Acorn Grove", "Acorn Commons"]).p,
    ["Acorn Field", "Acorn Green", "Acorn Grove"],
  );
  // the others on the pitch see them as `pitches`; a card without any, as before
  const c = read(["Acorn Green", "Acorn Field"]);
  assert.deepEqual(publicCard(c).pitches, ["Acorn Green", "Acorn Field"]);
  assert.equal("pitches" in publicCard(read(undefined)), false);
  const h = new Harness({ options });
  h.join("a", "anna", rev3());
  const b = h.join("b", "bert", rev3({ card: card({ p: ["Acorn Green"] }) }));
  assert.deepEqual(b.members.find((m) => m.id === id("bert")).card.pitches, [
    "Acorn Green",
  ]);
  // with three, badges and a city, a card is well inside the token's size
  const big = card({
    p: ["Acorn Commons", "Acorn Field", "Acorn Green"],
    adorn: 3,
    b: Object.fromEntries(
      Array.from({ length: CARD.badgesMax }, (_, i) => [
        "badge" + "abcdefghijklmnopqrstuvwxyz"[i % 26].repeat(1 + (i >> 4)),
        [999, 3],
      ]),
    ),
  });
  assert.ok(big.length < CARD.maxChars, String(big.length));
});

test("a card's tag (3.0, engine 3.0.2): the one form alone; shown as `tag`", () => {
  const read = (t) => readCard(card({ t }), KEY, NOW).card;
  assert.equal(read("#K7QM3RXT").t, "#K7QM3RXT");
  for (const bad of ["K7QM3RXT", "#k7qm3rxt", "#K7QM3RX", "#K7QM3RXO", 7])
    assert.equal("t" in read(bad), false, String(bad));
  assert.equal(publicCard(read("#K7QM3RXT")).tag, "#K7QM3RXT");
  assert.equal("tag" in publicCard(read(undefined)), false);
  const h = new Harness({ options });
  h.join("a", "anna", rev3());
  const b = h.join("b", "bert", rev3({ card: card({ t: "#K7QM3RXT" }) }));
  assert.equal(
    b.members.find((m) => m.id === id("bert")).card.tag,
    "#K7QM3RXT",
  );
});

test("a card's build (`ch`, server 37): read and signed when known, never shown", () => {
  const beta = readCard(card({ ch: "testflight" }), KEY, NOW).card;
  assert.equal(beta.ch, "testflight");
  assert.equal(
    card({ ch: "testflight" }),
    signCard(beta, KEY),
    "the pitch's own signer keeps it",
  );
  // a build the pitch does not know is left off, as is none
  assert.equal("ch" in readCard(card({ ch: "beta" }), KEY, NOW).card, false);
  assert.equal("ch" in readCard(card(), KEY, NOW).card, false);
  // the others on the pitch never see it
  assert.equal("ch" in publicCard(beta, { city: true }), false);
  assert.doesNotMatch(JSON.stringify(publicCard(beta)), /testflight/);
});

test("the keep push says which seats played from a TestFlight build (server 37)", () => {
  const h = new Harness({ options });
  h.join("a", "anna", rev3({ card: card({ ch: "testflight" }) }));
  h.join(
    "b",
    "bert",
    rev3({ card: card({ acct: "BeRtAcCoUnT00001", name: "Calm Cedar" }) }),
  );
  h.join("c", "cara");
  const players = {
    A: [{ id: id("anna") }, { id: id("cara") }],
    B: [{ id: id("bert") }, { id: "cpu:1", cpu: true }],
  };
  const doc = {
    teams: { A: [], B: [] },
    started: true,
    n: 1,
    match: { n: 1, players },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  // anna's card going mid-match does not change the start's
  h.join("a2", "anna", rev3());
  h.send("a2", act(1, { over: true }));
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(keep.body.beta, { A: [true, false], B: [false, false] });
  assert.deepEqual(h.store.match.badge.beta, keep.body.beta);
  // only the keep carries it, and no frame says it
  for (const p of h.pushes.filter((p) => p.topic !== "keep"))
    assert.equal("beta" in p.body, false, p.topic);
  assert.doesNotMatch(everything(h), /testflight/);

  // nobody on a TestFlight build: no `beta`, the keep as before
  const g = new Harness({ options });
  g.join("a", "anna", rev3({ card: card() }));
  g.join("b", "bert");
  g.send("a", start(g.state.doc.v, 1, { doc }));
  g.send("a", act(1, { over: true }));
  assert.equal("beta" in g.pushes.find((p) => p.topic === "keep").body, false);
});
