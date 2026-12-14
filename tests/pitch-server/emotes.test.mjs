// Emotes on the pitch (Throwing Wood 3.0; docs/EMOTES.md "On the pitch", PROTOCOL.md
// section 5 "emote"). A signed-in member sends `{ t: "emote", id }`, player or watcher;
// the pitch checks the id against its copy of the catalog and the card's owned emotes
// (`e`; the free eight always pass), allows one every 2 seconds a connection, and relays
// `{ t: "emote", m, id }` to the other connections whose revision 3 join said
// `emotes: 1`, and to no other. While a match runs it keeps them for the `keep` push,
// beside the log; between games it counts them in a tally that goes to the api once. The
// account is in no frame.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHmac } from "node:crypto";
import { Harness, id, start, act } from "./harness.mjs";
import {
  CARD,
  emoteBits,
  ownsEmote,
  readCard,
  signCard,
} from "../../backend/pitch-server/card.mjs";
import {
  LIMITS,
  keptReplay,
  replayBytes,
} from "../../backend/pitch-server/core.mjs";
import {
  CATALOG_FILE,
  PITCH_EMOTES_FILE,
  pitchEmotes,
  pitchEmotesText,
} from "../../tools/pitch-emotes.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000;
const ANNA = "AnnaAccount00001";
const BERT = "BertAccount00002";
const OLGA = "OlgaAccount00003";
const ACCTS = new RegExp(`${ANNA}|${BERT}|${OLGA}`);
const options = { cardKey: KEY };
const catalog = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
const N = Object.fromEntries(catalog.emotes.map((e) => [e.id, e.n]));
const FREE = "crying-baton"; // defaultAvailable
const BOUGHT = "timber"; // not
const OTHER = "side-eye-king"; // not

const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const card = (acct, over = {}) =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "snow",
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
      ...over,
    },
    KEY,
    nodeMac,
  );
const emote = (x) => ({ t: "emote", id: x });
const emotes = (h, conn) => h.take(conn).filter((f) => f.t === "emote");

// anna (A) and bert (B) play, both signed in and on 3.0 (`emotes: 1`), anna owning
// Timber; olga watches signed in on 3.0; carl plays on 2.1.2 (revision 3, no flag);
// dora on a 2.0 app (revision 2).
function pitch() {
  const h = new Harness({ options });
  h.join("a", "anna", {
    rev: 3,
    emotes: 1,
    card: card(ANNA, { e: emoteBits([N[BOUGHT]]) }),
  });
  h.join("b", "bert", { rev: 3, emotes: 1, card: card(BERT) });
  h.join("o", "olga", {
    role: "observer",
    rev: 3,
    emotes: 1,
    card: card(OLGA),
  });
  h.join("c", "carl", { rev: 3 });
  h.join("d", "dora");
  for (const c of ["a", "b", "o", "c", "d"]) h.take(c);
  return h;
}
const players = {
  A: [{ id: id("anna") }, { id: "cpu:1", cpu: true }],
  B: [{ id: id("carl") }, { id: id("bert") }],
};
const matchDoc = (n = 1) => ({
  teams: { A: [], B: [] },
  started: true,
  n,
  match: { n, players },
});
const begin = (h, n = 1) => {
  h.send("a", start(h.state.doc.v, n, { doc: matchDoc(n) }));
  for (const c of ["a", "b", "o", "c", "d"]) h.take(c);
};
const keeps = (h) => h.pushes.filter((p) => p.topic === "keep");
const tallies = (h) => h.pushes.filter((p) => p.topic === "tally");
// every frame any connection was sent, as one text
const sentText = (h) =>
  JSON.stringify(
    h.effects
      .concat(h.allEffects ?? [])
      .filter((e) => e.kind === "send")
      .map((e) => e.frame),
  );
// keep every effect, to look for the account in every frame
function record(h) {
  h.allEffects = [];
  const apply = h.apply.bind(h);
  h.apply = (effects, o) => {
    h.allEffects.push(...effects);
    return apply(effects, o);
  };
  return h;
}

test("the pitch's copy of the catalog is the catalog's: ids, numbers, the free eight", () => {
  const kept = fs.readFileSync(PITCH_EMOTES_FILE, "utf8");
  assert.equal(kept, pitchEmotesText(pitchEmotes(catalog)));
  const { emotes: ids, free } = JSON.parse(kept);
  assert.equal(Object.keys(ids).length, catalog.emotes.length);
  assert.equal(free.length, 8);
  assert.deepEqual(
    free,
    catalog.emotes.filter((e) => e.defaultAvailable).map((e) => e.id),
  );
  assert.ok(free.includes(FREE) && !free.includes(BOUGHT));
  assert.throws(() =>
    pitchEmotes({
      emotes: [
        { id: "a", n: 1 },
        { id: "b", n: 1 },
      ],
    }),
  );
});

test("the card's `e`: a bit set over n, least significant bit first, base64url", () => {
  assert.equal(emoteBits([]), "");
  assert.equal(emoteBits([1]), "AQ"); // byte 0 = 0x01
  assert.equal(emoteBits([8, 9]), "gAE"); // 0x80, 0x01
  const e = emoteBits([2, 30, 72]);
  for (let n = 1; n <= 80; n++)
    assert.equal(ownsEmote(e, n), [2, 30, 72].includes(n), `n ${n}`);
  assert.equal(ownsEmote(undefined, 1), false);
  assert.equal(ownsEmote("!!", 1), false);
  assert.throws(() => emoteBits([0]));
  assert.throws(() => emoteBits([513]));
  // read with the card, never shown
  const r = readCard(card(ANNA, { e }), KEY, NOW);
  assert.equal(r.card.e, e);
  // a bad shape: the card is still taken, without `e`
  for (const bad of ["not base64!", 7, "QR", "A".repeat(90)]) {
    const t = signCard(
      {
        acct: ANNA,
        name: "Brave Birch",
        king: "snow",
        iat: Math.floor(NOW / 1000),
        exp: Math.floor(NOW / 1000) + CARD.ttl,
      },
      KEY,
      nodeMac,
    );
    // sign the bad `e` by hand: signCard would leave it off
    const body = JSON.parse(
      Buffer.from(t.split(".")[1], "base64url").toString(),
    );
    body.e = bad;
    const head = `tw1.${Buffer.from(JSON.stringify(body)).toString("base64url")}`;
    const token = `${head}.${nodeMac(KEY, head).toString("base64url")}`;
    const got = readCard(token, KEY, NOW);
    assert.ok(got.card, JSON.stringify(bad));
    assert.equal("e" in got.card, false, JSON.stringify(bad));
  }
});

test("relayed to the other connections that said emotes: 1, and to no other", () => {
  const h = pitch();
  h.send("a", emote(FREE));
  assert.deepEqual(emotes(h, "b"), [{ t: "emote", m: id("anna"), id: FREE }]);
  assert.deepEqual(emotes(h, "o"), [{ t: "emote", m: id("anna"), id: FREE }]);
  assert.equal(h.take("a").length, 0, "not echoed, nothing refused");
  assert.equal(h.take("c").length, 0, "carl (no flag) gets nothing");
  assert.equal(h.take("d").length, 0, "dora (2.0) gets nothing");
  assert.equal(h.attached.get("a").emotes, true);
  assert.equal(h.attached.get("c").emotes, undefined);
  // only exactly 1 opts in, and only on revision 3; a join again sets it again
  const g = new Harness({ options });
  g.join("x", "xena", { rev: 3, emotes: true, card: card(ANNA) });
  g.join("y", "yuri", { rev: 2, emotes: 1 });
  g.join("z", "zack", { rev: 3, emotes: 1, card: card(BERT) });
  for (const c of ["x", "y", "z"]) g.take(c);
  g.send("z", emote(FREE));
  assert.equal(g.take("x").length, 0);
  assert.equal(g.take("y").length, 0);
  g.join("x", "xena", { rev: 3, emotes: 1, card: card(ANNA) });
  g.take("z");
  g.send("z", emote(FREE), { dt: 2000 });
  assert.equal(emotes(g, "x").length, 1);
});

test("a signed-in watcher sends them too, and players and watchers hear it unthinned", () => {
  const h = pitch();
  h.send("o", emote(FREE));
  for (const c of ["a", "b"])
    assert.deepEqual(emotes(h, c), [{ t: "emote", m: id("olga"), id: FREE }]);
  h.send("b", emote(FREE), { dt: 1 });
  assert.equal(emotes(h, "o").length, 1);
});

test("refused: an unknown id, a guest, an emote not owned; the free eight and owned pass", () => {
  const h = pitch();
  const refused = (conn, msg, code) => {
    h.send(conn, msg, { dt: 2500 });
    const [f, ...more] = h.take(conn);
    assert.equal(more.length, 0);
    assert.equal(f.t, "error", JSON.stringify(msg));
    assert.equal(f.code, code, JSON.stringify(msg));
    assert.equal(f.re, "emote");
    assert.equal(typeof f.message, "string");
    assert.equal(emotes(h, "b").length + emotes(h, "o").length, 0);
  };
  refused("a", emote("no-such-emote"), "unknown-emote");
  refused("a", emote("Crying Baton"), "bad-message");
  refused("a", { t: "emote" }, "bad-message");
  refused("a", emote(7), "bad-message");
  // carl joined with no card: a guest
  refused("c", emote(FREE), "no-card");
  // bert's card owns nothing but the free eight
  refused("b", emote(BOUGHT), "not-owned");
  refused("a", emote(OTHER), "not-owned");
  // a 2.0 app never sends one: to it the message is unknown, as it always was
  h.send("d", emote(FREE), { dt: 2500 });
  const [f] = h.take("d");
  assert.equal(f.code, "bad-message");
  assert.match(f.message, /Unknown message/);
  // passes
  h.send("a", emote(BOUGHT), { dt: 2500 });
  h.send("b", emote(FREE), { dt: 2500 });
  for (const x of catalog.emotes.filter((e) => e.defaultAvailable))
    h.send("b", emote(x.id), { dt: 2500 });
  assert.equal(emotes(h, "o").length, 10);
  // each other's relays, nothing refused
  assert.equal(h.take("a").length + h.take("b").length, 10);
});

test("one every 2 seconds a connection: each one past it refused rate", () => {
  const h = pitch();
  h.send("a", emote(FREE));
  h.send("a", emote(FREE), { dt: 500 });
  h.send("a", emote(FREE), { dt: 1000 });
  const said = h.take("a");
  assert.deepEqual(
    said.map((f) => [f.code, f.re, f.id]),
    [
      ["rate", "emote", FREE],
      ["rate", "emote", FREE],
    ],
  );
  assert.equal(emotes(h, "b").length, 1);
  h.send("b", emote(FREE)); // another connection has its own
  assert.equal(emotes(h, "a").length, 1);
  h.send("a", emote(FREE), { dt: 500 }); // 2 s after the first
  assert.equal(emotes(h, "b").length, 1);
  assert.equal(LIMITS.emoteMs, 2000);
  // a refused emote costs no turn of the gap
  h.send("a", emote("no-such-emote"), { dt: 2000 });
  h.send("a", emote(FREE));
  assert.equal(emotes(h, "b").length, 1);
});

test("kept with the match: the keep carries them beside the log, with s, d, by and seat", () => {
  const h = pitch();
  begin(h); // at T
  const T = h.now;
  h.send("o", emote(FREE), { dt: 700 }); // before any action
  h.send("a", act(1), { dt: 300 });
  h.send("b", emote(FREE), { dt: 1200 }); // after action 1
  h.send("a", emote(BOUGHT), { dt: 2500 });
  h.send("b", act(2), { dt: 100 });
  const before = keptReplay(h.state, h.now);
  h.send("a", act(3, { over: true }), { dt: 400 });
  const [keep] = keeps(h);
  assert.deepEqual(keep.body.emotes, [
    { s: 0, d: 700, by: "w", id: FREE, acct: OLGA },
    { s: 1, d: 1200, by: "B", seat: 1, id: FREE, acct: BERT },
    { s: 1, d: 3700, by: "A", seat: 0, id: BOUGHT, acct: ANNA },
  ]);
  assert.equal(h.state.match.at, T);
  // never in the log, and the replay the api keeps is the same size with or without
  assert.equal(keep.body.log.length, 3);
  assert.doesNotMatch(JSON.stringify(keep.body.log), /emote|acct/);
  const without = { ...keep.body };
  delete without.emotes;
  assert.equal(replayBytes(keep.body), replayBytes(without));
  assert.equal("emotes" in before, true);
  // no tally rode it: nothing was sent between games
  assert.equal("tally" in keep.body, false);
  // a match with no emotes pushes no `emotes`
  const g = pitch();
  begin(g);
  g.send("a", act(1, { over: true }));
  assert.equal("emotes" in keeps(g)[0].body, false);
  // the act pushes never carry them
  for (const p of h.pushes.filter((p) => p.topic !== "keep"))
    assert.doesNotMatch(JSON.stringify(p.body), /"emotes"|acct/, p.k);
});

test("at most 300 kept a match: past it relayed, not kept", () => {
  const h = pitch();
  begin(h);
  for (let i = 0; i < 160; i++) {
    h.send("a", emote(FREE), { dt: 2000 });
    h.send("b", emote(FREE));
  }
  assert.equal(emotes(h, "o").length, 320, "every one relayed");
  h.send("a", act(1, { over: true }), { dt: 1 });
  const kept = keeps(h)[0].body.emotes;
  assert.equal(kept.length, LIMITS.emotesKept);
  assert.equal(LIMITS.emotesKept, 300);
  // about 25 KB, well inside the push and leaving the kept replay's limit untouched
  assert.ok(JSON.stringify(kept).length < 26 * 1024);
  // those past the cap were not counted anywhere else either
  assert.equal(tallies(h).length, 0);
  assert.equal(h.state.tally.at, null);
});

test("a restart loses no kept emote, no tally, and no connection's flag", () => {
  const h = pitch();
  begin(h);
  h.send("o", emote(FREE), { dt: 100 });
  h.send("a", act(1), { dt: 100 });
  h.send("b", emote(FREE), { dt: 100 });
  h.wake({ dt: 50 });
  for (const c of ["a", "b", "o", "c", "d"]) h.take(c);
  h.send("a", emote(FREE), { dt: 2000 });
  assert.equal(emotes(h, "b").length, 1, "anna's flag survived");
  assert.equal(h.take("c").length, 0, "carl still gets none");
  h.send("a", act(2, { over: true }));
  assert.deepEqual(
    keeps(h)[0].body.emotes.map((e) => [e.s, e.by, e.acct]),
    [
      [0, "w", OLGA],
      [1, "B", BERT],
      [1, "A", ANNA],
    ],
  );
  // between games: the tally is persisted and comes back
  h.send("o", emote(FREE), { dt: 2000 });
  assert.deepEqual(h.store.tally.counts, { [OLGA]: { [FREE]: 1 } });
  h.wake({ dt: 10 });
  assert.deepEqual(h.state.tally.counts, { [OLGA]: { [FREE]: 1 } });
  // the next match starts afresh: its predecessor's emotes are gone from storage
  begin(h, 2);
  assert.equal(h.store.emotes, undefined);
  assert.deepEqual(h.state.match.emotes, []);
});

test("between games: a tally that rides the next keep once, then is cleared", () => {
  const h = pitch();
  h.send("a", emote(BOUGHT));
  h.send("a", emote(BOUGHT), { dt: 2000 });
  h.send("o", emote(FREE));
  h.send("b", emote(FREE), { dt: 10 });
  assert.equal(emotes(h, "c").length, 0);
  begin(h);
  h.send("a", emote(FREE), { dt: 2000 }); // in the match: kept, not tallied
  h.send("a", act(1, { over: true }), { dt: 10 });
  const [keep] = keeps(h);
  assert.deepEqual(keep.body.tally, {
    [ANNA]: { [BOUGHT]: 2 },
    [OLGA]: { [FREE]: 1 },
    [BERT]: { [FREE]: 1 },
  });
  assert.equal(keep.body.emotes.length, 1);
  assert.equal(h.state.tally.at, null, "cleared");
  // the next keep carries none, and no tally push went
  begin(h, 2);
  h.send("a", act(1, { n: 2, id: "x1", over: true }), { dt: 10 });
  assert.equal("tally" in keeps(h)[1].body, false);
  assert.equal(tallies(h).length, 0);
});

test("between games: with no keep to ride, the tally goes as its own push after a minute", () => {
  const h = pitch();
  h.send("o", emote(FREE));
  h.send("o", emote(FREE), { dt: 2000 });
  assert.equal(
    h.alarm,
    NOW + LIMITS.tallyMs,
    "the alarm wakes the pitch for it",
  );
  h.tick(LIMITS.tallyMs - 2001);
  assert.equal(tallies(h).length, 0);
  h.tick(1);
  const [p] = tallies(h);
  assert.equal(p.k, `tally:${NOW + LIMITS.tallyMs}`);
  assert.deepEqual(p.body, { pitch: h.code, tally: { [OLGA]: { [FREE]: 2 } } });
  assert.equal(h.state.tally.at, null);
  assert.deepEqual(h.store.outbox, [], "taken");
  // nothing more to send: the next tick sends none
  h.tick(LIMITS.tallyMs);
  assert.equal(tallies(h).length, 1);
  // a push not taken stays in the outbox and goes again on waking; the tally is not
  // counted again
  h.deliver = false;
  h.send("o", emote(FREE), { dt: 1 });
  h.tick(LIMITS.tallyMs);
  assert.equal(tallies(h).length, 2);
  assert.deepEqual(
    h.store.outbox.map((e) => e.k),
    [tallies(h)[1].k],
  );
  assert.notEqual(tallies(h)[1].k, tallies(h)[0].k);
  h.deliver = true;
  h.wake({ dt: 10 });
  assert.equal(tallies(h).length, 3);
  assert.equal(tallies(h)[2].k, tallies(h)[1].k, "the same push again");
  assert.equal(h.state.tally.at, null);
});

test("a full tally goes at once; a match that keeps no replay is counted in it", () => {
  const h = new Harness({
    options: { ...options, limits: { tallyCells: 2 } },
  });
  h.join("a", "anna", { rev: 3, emotes: 1, card: card(ANNA) });
  h.join("b", "bert", { rev: 3, emotes: 1, card: card(BERT) });
  h.send("a", emote("crying-baton"));
  h.send("a", emote("laughing-kubb"), { dt: 2000 });
  h.send("a", emote("crying-baton"), { dt: 2000 }); // a count, no new cell
  assert.equal(tallies(h).length, 0);
  h.send("a", emote("my-bad"), { dt: 2000 }); // a third cell: the two go first
  assert.deepEqual(tallies(h)[0].body.tally, {
    [ANNA]: { "crying-baton": 2, "laughing-kubb": 1 },
  });
  assert.deepEqual(h.state.tally.counts, { [ANNA]: { "my-bad": 1 } });

  // abandoned: nobody of it on for 10 minutes, so it keeps no replay
  const g = pitch();
  begin(g);
  g.send("o", emote(FREE), { dt: 100 });
  g.send("b", emote(FREE), { dt: 100 });
  for (const c of ["a", "b", "c"]) g.close(c);
  g.tick(LIMITS.abandonMs + 1000);
  assert.equal(g.state.match.over, true);
  assert.equal(keeps(g).length, 0);
  assert.equal(tallies(g).length, 0);
  g.tick(LIMITS.tallyMs);
  assert.deepEqual(tallies(g)[0].body.tally, {
    [OLGA]: { [FREE]: 1 },
    [BERT]: { [FREE]: 1 },
  });
});

test("the account is in no frame, only in the pushes", () => {
  const h = record(pitch());
  h.send("a", emote(BOUGHT));
  h.send("o", emote(FREE));
  h.send("c", emote(FREE)); // refused: no card
  h.send("b", emote(BOUGHT)); // refused: not owned
  h.send("b", emote(FREE));
  h.send("b", emote(FREE)); // refused: rate
  begin(h);
  h.send("a", emote(FREE), { dt: 2000 });
  h.send("a", { t: "resync" }, { dt: 1000 });
  h.send("a", act(1, { over: true }), { dt: 10 });
  h.join("e", "emma", { role: "observer", rev: 3, emotes: 1 });
  assert.doesNotMatch(sentText(h), ACCTS);
  assert.match(JSON.stringify(keeps(h)[0].body), ACCTS);
  // nor in a log line the object writes
  assert.doesNotMatch(JSON.stringify(h.notes), ACCTS);
});

test("connections that did not opt in get byte for byte what they got before", () => {
  const play = (withEmotes) => {
    const h = new Harness({ options });
    h.join("a", "anna", { rev: 3, emotes: 1, card: card(ANNA) });
    h.join("c", "carl", { rev: 3 });
    h.join("d", "dora");
    h.send("a", start(h.state.doc.v, 1, { doc: matchDoc() }));
    if (withEmotes) {
      h.send("a", emote(FREE), { dt: 10 });
      h.send("a", emote(FREE), { dt: 2500 });
    } else h.tick(2510);
    h.send("a", act(1, { over: true }), { dt: 10 });
    h.send("c", { t: "resync" }, { dt: 10 });
    h.send("d", { t: "resync" });
    return JSON.stringify([h.take("c"), h.take("d")]);
  };
  const quiet = play(false);
  assert.equal(play(true), quiet);
  assert.doesNotMatch(quiet, /emote/);
});
