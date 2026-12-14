// Tags (Throwing Wood 3.0; backend/api/tags.mjs, API.md "Tags"): the format, one pool for
// players, pitches and games, a tag never used twice, and the lookup by tag with what it
// shows of each kind. Over the memory table and the DynamoDB table on a fake; nothing
// here calls out.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { SOCIAL_LIMITS } from "../../backend/api/social.mjs";
import { sign } from "../../backend/api/push.mjs";
import {
  TAG_ALPHABET,
  createTags,
  newTag,
  pitchGameTarget,
  playerTarget,
  tagOf,
} from "../../backend/api/tags.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 10, 18, 0, 0);
const DAY = 24 * 3600 * 1000;
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
const NAME = "Brave Kings";
const FINAL = JSON.parse(
  fs.readFileSync("tests/fixtures/replay-north-south.json", "utf8"),
).snap;

function setup({ kind = "memory", socialLimits = SOCIAL_LIMITS } = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fakeDynamo(), table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const api = createApi({
    store: pitches,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
    recordPush: async () => "kept",
    log: (line) => lines.push(line),
    accounts: {
      store,
      sendMail: async (m) => mails.push(m),
      turnstile: async () => "pass",
      turnstileMode: "enforce",
      newsletter: null,
      places: fakePlaces(),
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      socialLimits,
      now,
    },
    watch: { store, apns: null, limits: socialLimits, now },
  });
  let ip = 0;
  async function call(method, path, { body, cookie, from, query } = {}) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query ?? ""),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: from ?? `10.1.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email) {
    await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    assert.equal(res.status, 200);
    return {
      cookie: res.headers["set-cookie"].split(";")[0],
      id: res.json.account.id,
      tag: res.json.account.tag,
    };
  }
  async function push(topic, pitch, body, { k, made = T0 } = {}) {
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch,
        made,
        k,
        topic,
        sent: t,
        body: { pitch, ...body },
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${pitch}:${made}:${k}`,
      },
      body: raw,
    });
    assert.equal(res.status, 200, res.body);
    return JSON.parse(res.body);
  }
  // a whole game n on a pitch: its kept replay and the action that ended it
  async function game(pitch, n, accounts, meta = {}) {
    await push(
      "keep",
      pitch,
      {
        n,
        at: t,
        started: T0,
        meta,
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        ...(accounts ? { accounts } : {}),
      },
      { k: `keep:${n}` },
    );
    await push(
      "act",
      pitch,
      {
        n,
        id: "m-x",
        seq: 1,
        m: 1,
        a: { type: "throw" },
        h: "h1",
        s: 1,
        ts: t,
        over: true,
        snap: FINAL,
      },
      { k: `act:${n}:1` },
    );
  }
  const make = (cookie, body) =>
    call("POST", "/pitches", {
      cookie,
      body: { name: NAME, scene: "beach", mode: "invite", ...body },
    });
  const card = (cookie) =>
    call("PUT", "/account/card", {
      cookie,
      body: { name: "Mighty Maple", king: "day-king", city: null },
    });
  return {
    call,
    signIn,
    push,
    game,
    make,
    card,
    store,
    pitches,
    lines,
    advance: (ms) => (t += ms),
  };
}

const TAG = /^#[2-9A-HJKMNP-TV-Z]{8}$/;
// a tag in a link or a call's path: its 8 characters
const bare = (tag) => tag.slice(1);

test("a tag is 8 of the alphabet, with no 0, O, 1, I, L or U", () => {
  assert.equal(TAG_ALPHABET.length, 30);
  for (const c of "0O1ILU") assert.ok(!TAG_ALPHABET.includes(c));
  for (let i = 0; i < 200; i++) assert.match(newTag(), TAG);
});

test("tagOf reads a tag as typed or linked, with or without #, any case", () => {
  assert.equal(tagOf("#K7QM3RXT"), "#K7QM3RXT");
  assert.equal(tagOf("k7qm3rxt"), "#K7QM3RXT");
  assert.equal(tagOf(" #k7Qm3rXt "), "#K7QM3RXT");
  for (const bad of ["K7QM3RX", "K7QM3RXTT", "K7QM3RXO", "##K7QM3RXT", 7, null])
    assert.equal(tagOf(bad), null);
});

test("assign draws again on a collision and never answers two tags for one thing", async () => {
  const store = memoryAccountsStore({ now: () => T0 });
  // the first draw is taken: every character is 2
  let draws = 0;
  const randomInt = () => (draws++ < 8 ? 0 : 1);
  await store.put({ pk: "tag#22222222", sk: "tag", kind: "player", acct: "x" });
  const tags = createTags({ store, now: () => T0, randomInt });
  const t = await tags.assign(playerTarget("aaaaaaaaaaaaaaaa"));
  assert.equal(t, "#33333333");
  assert.equal(await tags.assign(playerTarget("aaaaaaaaaaaaaaaa")), t);
  // of two at once, one wins; the loser's tag row is taken back
  const fresh = createTags({ store, now: () => T0 });
  const both = await Promise.all([
    fresh.assign(pitchGameTarget("abcdefgh23", T0, 1)),
    fresh.assign(pitchGameTarget("abcdefgh23", T0, 1)),
  ]);
  assert.equal(both[0], both[1]);
  const rows = [...store.items.values()].filter(
    (r) => r.pk.startsWith("tag#") && r.code === "abcdefgh23",
  );
  assert.equal(rows.length, 1);
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: an account, a lasting pitch and each kept game get tags from one pool, a Quick Pitch too`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    assert.match(a.tag, TAG);
    // the account answers its tag on every read
    const got = await s.call("GET", "/account", { cookie: a.cookie });
    assert.equal(got.json.account.tag, a.tag);
    const p = (await s.make(a.cookie, { mode: "open" })).json.pitch;
    assert.match(p.tag, TAG);
    assert.notEqual(p.tag, a.tag);
    const read = await s.call("GET", `/pitch/${p.code}`);
    assert.equal(read.json.pitch.tag, p.tag);
    const mine = await s.call("GET", "/account/pitches", { cookie: a.cookie });
    assert.equal(mine.json.pitches[0].tag, p.tag);
    const quick = (
      await s.call("POST", "/pitches", {
        body: { scene: "day", quick: true },
      })
    ).json.pitch;
    // a Quick Pitch has one too (2026-12-10: a pitch with no name goes by its tag),
    // kept on its record for the link previews, but no tag page answers it
    assert.match(quick.tag, TAG);
    assert.equal(
      (await s.store.get(`pitch#${quick.code}`, "place")).tag,
      quick.tag,
    );
    assert.equal((await s.call("GET", `/tag/${bare(quick.tag)}`)).status, 404);
    // the pitch server reads the record's tag when the pitch opens
    const rec = await s.push("record", p.code, {}, { k: "record:1", made: T0 });
    assert.equal(rec.pitch.tag, p.tag);
    // every game kept on a pitch, a Quick Pitch's too
    await s.game(p.code, 1, { A: [a.id], B: [null] });
    await s.game(p.code, 2, { A: [a.id], B: [null] });
    await s.game(quick.code, 1);
    const replay = await s.call("GET", "/replay", {
      query: `pitch=${p.code}`,
    });
    const lines = replay.json.games;
    assert.equal(lines.length, 2);
    for (const l of lines) assert.match(l.tag, TAG);
    assert.notEqual(lines[0].tag, lines[1].tag);
    assert.equal(replay.json.tag, lines[1].tag);
    const quickReplay = await s.call("GET", "/replay", {
      query: `pitch=${quick.code}`,
    });
    assert.match(quickReplay.json.games[0].tag, TAG);
    const all = [a.tag, p.tag, quick.tag, ...lines.map((l) => l.tag)];
    assert.equal(new Set(all).size, all.length);
    // the export carries the account's, its pitches' and its games' tags
    const ex = await s.call("GET", "/account/export", { cookie: a.cookie });
    assert.equal(ex.json.account.tag, a.tag);
    assert.equal(ex.json.places[0].tag, p.tag);
  });

  test(`${kind}: GET tag/<TAG> answers a player, never their id or address`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    assert.equal((await s.card(a.cookie)).status, 200);
    for (const asked of [
      bare(a.tag),
      bare(a.tag).toLowerCase(),
      `%23${bare(a.tag)}`,
      `%23${bare(a.tag).toLowerCase()}`,
    ]) {
      const res = await s.call("GET", `/tag/${asked}`);
      assert.equal(res.status, 200, asked);
      assert.equal(res.json.kind, "player");
      assert.deepEqual(res.json.player, {
        tag: a.tag,
        name: "Mighty Maple",
        king: "day-king",
        country: null,
        pitches: [], // the Open pitches its card names (none played yet)
        pitchList: [], // the same, whole (the 3.0 polish)
        pitchesTotal: 0,
        emotes: [], // its three most used (none sent yet)
      });
    }
    assert.ok(
      !JSON.stringify(
        (await s.call("GET", `/tag/${bare(a.tag)}`)).json,
      ).includes(a.id),
    );
    // a deleted account's tag stays its own and answers 404
    await s.call("DELETE", "/account", { cookie: a.cookie });
    assert.equal((await s.call("GET", `/tag/${bare(a.tag)}`)).status, 404);
    assert.ok(await s.store.get(`tag#${bare(a.tag)}`, "tag"));
  });

  test(`${kind}: GET tag/<TAG> answers a pitch: JOIN and its code only when Open`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const open = (await s.make(a.cookie, { mode: "open", pin: "1234" })).json
      .pitch;
    const invite = (await s.make(a.cookie, { mode: "invite" })).json.pitch;
    const o = (await s.call("GET", `/tag/${bare(open.tag)}`)).json;
    assert.equal(o.kind, "pitch");
    assert.equal(o.pitch.join, true);
    assert.equal(o.pitch.code, open.code);
    assert.equal(o.pitch.pin, true);
    assert.equal(o.pitch.pinCode, undefined);
    assert.equal(o.pitch.point, undefined);
    const i = (await s.call("GET", `/tag/${bare(invite.tag)}`)).json;
    assert.equal(i.pitch.mode, "invite");
    assert.equal(i.pitch.name, null); // a spun name is never shown: its tag
    assert.equal(i.pitch.tag, invite.tag);
    assert.equal(i.pitch.join, false);
    assert.equal(i.pitch.code, undefined);
    assert.ok(!JSON.stringify(i).includes(invite.code));
    // a pitch pulled up keeps its tag; its card says it faded and offers no JOIN
    await s.call("DELETE", `/pitch/${open.code}`, { cookie: a.cookie });
    const f = (await s.call("GET", `/tag/${bare(open.tag)}`)).json;
    assert.ok(f.pitch.faded);
    assert.equal(f.pitch.join, false);
    assert.equal(f.pitch.code, undefined);
  });

  test(`${kind}: GET tag/<TAG> answers a game: result, players by name and tag, the replay while kept, never the code`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    await s.card(a.cookie);
    const p = (await s.make(a.cookie, { mode: "invite" })).json.pitch;
    await s.game(p.code, 1, { A: [a.id], B: [null] });
    const line = (await s.call("GET", "/replay", { query: `pitch=${p.code}` }))
      .json.games[0];
    const res = await s.call("GET", `/tag/${bare(line.tag)}`);
    assert.equal(res.status, 200);
    assert.equal(res.json.kind, "game");
    const g = res.json.game;
    assert.equal(g.tag, line.tag);
    assert.equal(g.n, 1);
    assert.deepEqual(g.pitch, { tag: p.tag, name: null });
    assert.equal(g.expired, false);
    assert.ok(res.json.replay?.snap);
    const seated = g.players.find((x) => x.tag === a.tag);
    assert.equal(seated.name, "Mighty Maple");
    assert.equal(seated.side, "A");
    assert.ok(!res.body.includes(p.code));
    assert.ok(!res.body.includes(a.id));
    // past the replay window: the result, and no replay
    s.advance(29 * DAY);
    const late = (await s.call("GET", `/tag/${bare(line.tag)}`)).json;
    assert.equal(late.game.expired, true);
    assert.equal(late.replay, null);
  });

  test(`${kind}: a game's tag names the bot by its level, a deleted player as gone, the games shared with you`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    await s.card(a.cookie);
    const p = (await s.make(a.cookie, { mode: "invite" })).json.pitch;
    await s.game(
      p.code,
      1,
      { A: [a.id], B: [null] },
      {
        cpu: "B",
        setup: { teams: { B: { players: [{ cpu: true, level: "pro" }] } } },
      },
    );
    s.advance(1000);
    await s.game(p.code, 2, { A: [a.id], B: [b.id] });
    const lines = (await s.call("GET", "/replay", { query: `pitch=${p.code}` }))
      .json.games;
    const tagOfGame = (n) => lines.find((g) => g.n === n).tag;
    const one = (await s.call("GET", `/tag/${bare(tagOfGame(1))}`)).json.game;
    assert.deepEqual(
      one.players.map((x) => [x.side, x.name, x.bot, x.level ?? null]),
      [
        ["A", "Mighty Maple", false, null],
        ["B", "Pro Bot", true, "pro"],
      ],
    );
    assert.equal(one.result.computer.side, "B");
    const two = await s.call("GET", `/tag/${bare(tagOfGame(2))}`, {
      cookie: b.cookie,
    });
    assert.equal(two.json.game.players.find((x) => x.tag === a.tag).withYou, 1);
    await s.call("DELETE", "/account", { cookie: b.cookie });
    const gone = (await s.call("GET", `/tag/${bare(tagOfGame(2))}`)).json.game
      .players[1];
    assert.deepEqual(gone, {
      side: "B",
      name: null,
      tag: null,
      bot: false,
      gone: true,
    });
  });

  test(`${kind}: an unknown or malformed tag is 404, and lookups are capped by network`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, tagPerNetworkHour: 3 },
    });
    assert.equal((await s.call("GET", "/tag/K7QM3RXT")).status, 404);
    assert.equal((await s.call("GET", "/tag/nope")).status, 404);
    const from = "10.9.9.9";
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await s.call("GET", "/tag/K7QM3RXT", { from })).status,
        404,
      );
    const capped = await s.call("GET", "/tag/K7QM3RXT", { from });
    assert.equal(capped.status, 429);
    assert.equal(capped.json.error, "slow-down");
    const counts = s.lines.filter(
      (l) => l.event === "product" && l.action === "tag-lookup",
    );
    assert.ok(counts.every((l) => l.kind === "none"));
  });
}
