// Watch a pitch on the pitch's side (PROTOCOL.md "Watch a pitch"): the `lobby` effect,
// made only while `watchPush` is on, for a player coming to the lobby and never during a
// match or for a dropped connection; and the `open` push's maker, named by member id in
// the outbox and sent as its key's commitment, the one the api checks a device's proof
// against (backend/api/social.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WATCH,
  memberKey,
  resolveOptions,
} from "../../backend/pitch-server/core.mjs";
import {
  makerCommitment,
  sealPush,
} from "../../backend/pitch-server/src/push.mjs";
import {
  makerCommitment as apiCommitment,
  makerProof,
} from "../../backend/api/social.mjs";
import { Harness, id, start } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";

const on = () => new Harness({ options: { watchPush: true } });

test("watchPush is off by default and must be a boolean", () => {
  assert.equal(resolveOptions().watchPush, false);
  assert.equal(resolveOptions({ watchPush: true }).watchPush, true);
  assert.throws(() => resolveOptions({ watchPush: "on" }));
});

test("off: no join says anything", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  assert.deepEqual(h.lobbies, []);
});

test("on: each player coming to the lobby, with how many players are on", () => {
  const h = on();
  h.join("a", "anna");
  assert.deepEqual(h.lobbies, [{ kind: "lobby", people: 1, accounts: [] }]);
  // the effect comes last, after the persist and the pushes
  assert.equal(h.effects.at(-1).kind, "lobby");
  h.join("b", "bert");
  assert.deepEqual(
    h.lobbies.map((e) => e.people),
    [1, 2],
  );
  // an observer is nobody coming to play
  h.join("o", "otto", { role: "observer" });
  assert.equal(h.lobbies.length, 2);
  // a dropped connection back at once is not news
  h.close("b", { dt: 1000 });
  h.join("b2", "bert", {}, { dt: 1000 });
  assert.equal(h.lobbies.length, 2);
  // back after a while away is
  h.close("b2", { dt: 1000 });
  h.join("b3", "bert", {}, { dt: WATCH.awayMs });
  assert.deepEqual(
    h.lobbies.map((e) => e.people),
    [1, 2, 2],
  );
});

test("on: nobody joining a running match is a lobby", () => {
  const h = on();
  h.join("a", "anna");
  h.send("a", start(0));
  h.join("b", "bert");
  assert.equal(h.lobbies.length, 1);
});

test("the open push names its maker for the object alone, sealed as the key's commitment", async () => {
  const h = new Harness();
  h.deliver = false;
  h.join("a", "anna");
  const open = h.pushes.find((p) => p.topic === "open");
  assert.equal(open.body.by, id("anna"));
  const key = h.keys.get(id("anna"));
  assert.equal(memberKey(h.state, id("anna")), key);
  assert.equal(memberKey(h.state, id("nobody")), null);
  const sealed = await sealPush("open", open.body, h.code, (m) =>
    memberKey(h.state, m),
  );
  // the member id never leaves; the commitment is the one the api checks
  assert.deepEqual(Object.keys(sealed).sort(), ["host", "maker", "pitch"]);
  assert.equal(sealed.maker, apiCommitment(makerProof(h.code, key)));
  assert.equal(sealed.maker, await makerCommitment(h.code, key));
  assert.ok(!JSON.stringify(sealed).includes(key));
  // a key it cannot find: no maker, and still no id
  assert.deepEqual(await sealPush("open", open.body, h.code, () => null), {
    pitch: h.code,
    host: null,
  });
  // a member who left keeps its key in `retired`
  h.send("a", { t: "leave" });
  assert.equal(memberKey(h.state, id("anna")), key);
  // other pushes go as they are
  const body = { pitch: h.code, n: 1 };
  assert.equal(await sealPush("start", body, h.code, () => "k"), body);
});

test("on, with cards: the lobby names the signed-in players on, each once, never a member", () => {
  const KEY = "test-card-key-not-a-secret";
  const card = (acct, name) =>
    signCard(
      {
        acct,
        name,
        king: "snow",
        country: "Sweden",
        city: null,
        iat: 1000,
        exp: 1000 + CARD.ttl,
      },
      KEY,
    );
  const h = new Harness({ options: { watchPush: true, cardKey: KEY } });
  h.join("a", "anna"); // a 2.0 app: no card
  h.join("b", "bert", {
    rev: 3,
    card: card("AAAAAAAAAAAAAAAA", "Brave Birch"),
  });
  h.join("c", "cara", { rev: 3 }); // signed out
  h.join("d", "dora", { rev: 3, card: card("BBBBBBBBBBBBBBBB", "Calm Cedar") });
  assert.deepEqual(
    h.lobbies.map((e) => [e.people, e.accounts]),
    [
      [1, []],
      [2, ["AAAAAAAAAAAAAAAA"]],
      [3, ["AAAAAAAAAAAAAAAA"]],
      [4, ["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB"]],
    ],
  );
  // a player who went is no longer on
  h.close("b", { dt: 1000 });
  h.join("e", "edda", {}, { dt: 1000 });
  assert.deepEqual(h.lobbies.at(-1).accounts, ["BBBBBBBBBBBBBBBB"]);
  assert.ok(!JSON.stringify(h.lobbies).includes(id("bert")));
});
