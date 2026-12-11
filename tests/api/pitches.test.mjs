// The pitch record (Throwing Wood 3.0; backend/api/social.mjs, API.md "The pitch
// record"): making a lasting pitch and a Quick Pitch, reading it back, the owner's PIN,
// pulling up stakes, account/pitches, the 90-day fade, and the signed `record` read the
// pitch server makes when a pitch opens. Every route over the memory table and over the
// DynamoDB table on a fake; nothing here calls out.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import {
  SOCIAL_LIMITS,
  fadedAt,
  makerCommitment,
  makerProof,
  pinHashOf,
} from "../../backend/api/social.mjs";
import { sign } from "../../backend/api/push.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { publicCard, readCard } from "../../backend/pitch-server/card.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 10, 18, 0, 0);
const DAY = 24 * 3600 * 1000;
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
// a name the game makes: an app before 2026-12-10 still sends one, kept as none
const NAME = "Brave Kings";
const POINT = { lat: 45, lon: -93.3 };
const CARD_KEY = "test-card-key-not-a-secret";

function setup({
  kind = "memory",
  socialLimits = SOCIAL_LIMITS,
  // typed names (backend/api/typed-names.mjs) with a stand-in judge, or null: off
  typedNames = null,
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const api = createApi({
    store: pitches,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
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
      cardKey: async () => CARD_KEY,
      typedNames,
    },
    watch: { store, apns: null, limits: socialLimits },
  });
  let ip = 0;
  async function call(method, path, { body, cookie, from, query = "" } = {}) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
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
    const s = await call("POST", "/account/start", {
      body: { email, turnstile: "ok", over13: true, newsletter: false },
    });
    assert.equal(s.status, 202);
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    assert.equal(res.status, 200);
    return {
      cookie: res.headers["set-cookie"].split(";")[0],
      id: res.json.account.id,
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
    return { ...res, json: JSON.parse(res.body) };
  }
  const make = (cookie, body) =>
    call("POST", "/pitches", {
      cookie,
      // a pitch made by 3.0 has no name unless its maker typed one
      body: { scene: "beach", mode: "invite", ...body },
    });
  const record = (pitch) =>
    push("record", pitch, {}, { k: `record:${t}`, made: t });
  const keep = (pitch, n, accounts) =>
    push(
      "keep",
      pitch,
      {
        n,
        at: t,
        started: T0,
        meta: {},
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        ...(accounts ? { accounts } : {}),
      },
      { k: `keep:${n}` },
    );
  return {
    call,
    signIn,
    push,
    make,
    record,
    keep,
    store,
    pitches,
    lines,
    advance: (ms) => (t += ms),
    now,
  };
}

const product = (lines, action) =>
  lines.filter((l) => l.event === "product" && l.action === action);

test("fadedAt: pulled up, 90 days from the last game or the making, never a Quick Pitch", () => {
  const f = SOCIAL_LIMITS.fadeMs;
  assert.equal(fadedAt({ made: T0 }, T0 + f - 1), null);
  assert.equal(fadedAt({ made: T0 }, T0 + f), T0 + f);
  assert.equal(fadedAt({ made: T0, last: T0 + DAY }, T0 + f), null);
  assert.equal(fadedAt({ made: T0, faded: T0 + 5 }, T0 + 6), T0 + 5);
  assert.equal(fadedAt({ made: T0, quick: true }, T0 + 10 * f), null);
  // a place from before 3.0 fades from its last change
  assert.equal(fadedAt({ changed: T0 }, T0 + f), T0 + f);
});

test("pinHashOf is the pitch server's hash", () => {
  const want = createHash("sha256")
    .update("throwing-wood pin k7mpq2rstwab salt 1234")
    .digest("hex");
  assert.equal(pinHashOf("k7mpq2rstwab", "salt", "1234"), want);
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: making a lasting pitch: the checks, the code, the owner's answer`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    // signed out: only a Quick Pitch
    assert.equal((await s.make(null)).status, 401);
    const bad = async (body, error) =>
      assert.equal((await s.make(a.cookie, body)).json.error, error);
    await bad({ name: "Not A Name" }, "bad-name");
    await bad({ scene: "moon" }, "bad-scene");
    await bad({ mode: "secret" }, "bad-mode");
    await bad({ mode: "nearby" }, "bad-point");
    await bad({ mode: "open", point: POINT }, "bad-point");
    await bad({ pin: "12345" }, "bad-pin");
    await bad({ pin: 1234 }, "bad-pin");
    await bad({ quick: "yes" }, "bad-message");

    const made = await s.make(a.cookie, {
      mode: "nearby",
      point: POINT,
      pin: "0427",
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const p = made.json.pitch;
    assert.match(p.code, /^[2-9a-hjkmnp-z]{12}$/);
    assert.match(p.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
    assert.deepEqual(
      { ...p, code: null, tag: null },
      {
        code: null,
        tag: null,
        name: null, // no name: it goes by its tag
        scene: "beach",
        mode: "nearby",
        open: true,
        quick: false,
        listed: true,
        pin: true,
        pinCode: "0427",
        point: POINT,
        made: T0,
        last: null,
        games: 0,
        regulars: 0,
        faded: null,
        mine: true,
      },
    );
    assert.equal(product(s.lines, "pitch-make").at(-1).kind, "nearby");
    assert.equal(product(s.lines, "pitch-make").at(-1).pin, true);
    // the log never names the pitch or the PIN
    assert.ok(!JSON.stringify(s.lines).includes(p.code));
    assert.ok(!JSON.stringify(s.lines).includes("0427"));

    // the owner reads its PIN and place; anyone else, neither
    const mine = (await s.call("GET", `/pitch/${p.code}`, { cookie: a.cookie }))
      .json.pitch;
    assert.equal(mine.pinCode, "0427");
    assert.deepEqual(mine.players, []);
    for (const cookie of [b.cookie, null]) {
      const theirs = (await s.call("GET", `/pitch/${p.code}`, { cookie })).json
        .pitch;
      assert.equal(theirs.mine, false);
      assert.equal(theirs.pin, true);
      assert.equal("pinCode" in theirs, false);
      assert.equal(theirs.point, null);
    }
    // a spun name (an app before 2026-12-10) is kept as none: never shown
    const spun = await s.make(a.cookie, { name: NAME, mode: "open" });
    assert.equal(spun.status, 201, JSON.stringify(spun.json));
    assert.equal(spun.json.pitch.name, null);
    assert.equal((await s.make(a.cookie, { name: null })).status, 201);
    // invite only, no PIN
    const inv = (await s.make(a.cookie, { mode: "invite" })).json.pitch;
    assert.equal(inv.open, false);
    assert.equal(inv.listed, false);
    assert.equal(inv.pin, false);
    assert.notEqual(inv.code, p.code);

    // a 3.0 pitch's place is fixed when it is made
    const put = await s.call("PUT", `/pitch/${p.code}/place`, {
      cookie: a.cookie,
      body: {
        name: NAME,
        scene: "day",
        point: POINT,
        listed: false,
        proof: makerProof(p.code, "AbCdEfGhIjKlMnOpQrStUvWxYz012345"),
      },
    });
    assert.equal(put.json.error, "fixed");

    // unknown codes have no record
    assert.equal(
      (await s.call("GET", "/pitch/zz9mpq2rstzz")).json.error,
      "no-pitch",
    );
  });

  test(`${kind}: the making limit: 20 a day an account`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, pitchesPerAccountDay: 2 },
    });
    const a = await s.signIn("maker@example.com");
    assert.equal((await s.make(a.cookie)).status, 201);
    assert.equal((await s.make(a.cookie)).status, 201);
    assert.equal((await s.make(a.cookie)).status, 429);
  });

  test(`${kind}: a Quick Pitch: no sign-in, invite only, no owner, never listed`, async () => {
    const s = setup({ kind });
    const bad = async (body, error) =>
      assert.equal(
        (await s.make(null, { quick: true, ...body })).json.error,
        error,
      );
    await bad({ mode: "open" }, "bad-mode");
    await bad({ point: POINT }, "bad-point");
    await bad({ pin: "1234" }, "bad-pin");
    const made = await s.make(null, { quick: true });
    assert.equal(made.status, 201);
    const p = made.json.pitch;
    // a Quick Pitch has a tag too, kept on its record, and no name
    assert.match(p.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(p.name, null);
    assert.equal((await s.make(null, { quick: true, name: NAME })).status, 201);
    assert.equal(p.quick, true);
    assert.equal(p.mode, "invite");
    assert.equal(p.open, false);
    assert.equal(p.mine, false);
    assert.equal(p.pin, false);
    assert.equal(product(s.lines, "pitch-make").at(-1).kind, "quick");
    // the record the pitch server reads
    const r = await s.record(p.code);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.pitch, {
      name: null,
      tag: p.tag, // a Quick Pitch's tag: it goes by it
      scene: "beach",
      open: false,
      fixed: true,
      quick: true,
      opened: null,
      faded: false,
      pin: null,
    });
    // its first opening is remembered, and only the first
    assert.equal(
      (
        await s.push(
          "open",
          p.code,
          { host: null, maker: makerCommitment("x".repeat(43)) },
          { k: "open", made: T0 + 5 },
        )
      ).status,
      200,
    );
    assert.equal((await s.record(p.code)).json.pitch.opened, T0 + 5);
    // a Quick Pitch's games count, nobody's
    const a = await s.signIn("player@example.com");
    await s.keep(p.code, 1, { A: [a.id], B: [null] });
    const row = await s.store.get(`pitch#${p.code}`, "place");
    assert.equal(row.games, 1);
    assert.equal(row.regulars, 0);
    assert.equal(
      (await s.call("GET", "/account/pitches", { cookie: a.cookie })).json
        .pitches.length,
      0,
    );
    // a Quick Pitch does not fade at 90 days: the pitch server ends it
    s.advance(200 * DAY);
    assert.equal((await s.record(p.code)).json.pitch.faded, false);
    // nobody can pull it up
    const c = await s.signIn("player@example.com");
    assert.equal(
      (await s.call("DELETE", `/pitch/${p.code}`, { cookie: c.cookie })).json
        .error,
      "not-owner",
    );
  });

  test(`${kind}: the record read: a PIN's hash, no record, a faded pitch`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const p = (await s.make(a.cookie, { mode: "open", pin: "9001" })).json
      .pitch;
    const r = (await s.record(p.code)).json.pitch;
    assert.equal(r.open, true);
    assert.equal(r.fixed, true);
    assert.equal(r.pin.salt.length, 32);
    assert.equal(r.pin.hash, pinHashOf(p.code, r.pin.salt, "9001"));
    assert.ok(!JSON.stringify(r).includes("9001"));
    // a code with no record: null, and it opens as a pitch from before 3.0
    assert.equal((await s.record("zz9mpq2rstzz")).json.pitch, null);
    // a bad key
    assert.equal(
      (await s.push("record", p.code, {}, { k: "nope", made: T0 })).status,
      400,
    );
    // 90 days with no game
    s.advance(SOCIAL_LIMITS.fadeMs);
    assert.equal((await s.record(p.code)).json.pitch.faded, true);
  });

  test(`${kind}: pull up stakes: only the owner, at once, history kept`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const p = (await s.make(a.cookie, { mode: "nearby", point: POINT })).json
      .pitch;
    await s.keep(p.code, 1, { A: [a.id], B: [b.id] });
    assert.equal(
      (await s.call("GET", "/account/pitches", { cookie: b.cookie })).json
        .pitches.length,
      1,
    );
    await s.call("PUT", `/account/watch/${p.code}`, { cookie: b.cookie });
    const followed = async () =>
      (
        await s.call("GET", "/account/watch", { cookie: b.cookie })
      ).json.watching.map((w) => w.code);
    assert.deepEqual(await followed(), [p.code]);
    assert.equal((await s.call("DELETE", `/pitch/${p.code}`)).status, 401);
    assert.equal(
      (await s.call("DELETE", `/pitch/${p.code}`, { cookie: b.cookie })).json
        .error,
      "not-owner",
    );
    const del = await s.call("DELETE", `/pitch/${p.code}`, {
      cookie: a.cookie,
    });
    assert.equal(del.status, 204);
    assert.equal(product(s.lines, "pitch-stakes").length, 1);
    // again: nothing more is logged
    await s.call("DELETE", `/pitch/${p.code}`, { cookie: a.cookie });
    assert.equal(product(s.lines, "pitch-stakes").length, 1);
    const got = (await s.call("GET", `/pitch/${p.code}`)).json.pitch;
    assert.equal(got.faded, T0);
    assert.equal(got.listed, false);
    assert.equal(got.games, 1);
    assert.equal((await s.record(p.code)).json.pitch.faded, true);
    // off every list and the map, but its owner's: it stays there, faded, to open
    // again (the 3.0 polish)
    assert.equal(
      (await s.call("GET", "/account/pitches", { cookie: b.cookie })).json
        .pitches.length,
      0,
    );
    const own = (await s.call("GET", "/account/pitches", { cookie: a.cookie }))
      .json.pitches;
    assert.deepEqual(
      own.map((x) => [x.code, x.faded, x.fadesAt]),
      [[p.code, T0, null]],
    );
    assert.deepEqual(await followed(), []);
    // the follow itself stays (history), and is not counted against the cap
    assert.ok(await s.store.get(`acct#${b.id}`, `watch#${p.code}`));
    const area = (await s.store.get(`pitch#${p.code}`, "place")).area;
    assert.equal(await s.store.get(`near#${area}`, `pitch#${p.code}`), null);
    // the players' history stays
    assert.ok(await s.store.get(`pitch#${p.code}`, `player#${b.id}`));
    assert.ok(await s.store.get(`acct#${b.id}`, `played#${p.code}`));
  });

  test(`${kind}: the owner changes the scene; mode and PIN stay; the record follows`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const p = (await s.make(a.cookie, { mode: "open", pin: "4321" })).json
      .pitch;
    const put = (code, body, cookie) =>
      s.call("PUT", `/pitch/${code}/scene`, { body, cookie });
    assert.equal((await put(p.code, { scene: "snow" })).status, 401);
    const notOwner = await put(p.code, { scene: "snow" }, b.cookie);
    assert.equal(notOwner.status, 403);
    assert.equal(notOwner.json.error, "not-owner");
    assert.equal(
      (await put(p.code, { scene: "moon" }, a.cookie)).json.error,
      "bad-scene",
    );
    assert.equal(
      (await put(p.code, "snow", a.cookie)).json.error,
      "bad-message",
    );
    assert.equal(
      (await put("k7mpq2rstwab", { scene: "snow" }, a.cookie)).status,
      404,
    );
    s.advance(1000);
    const ok = await put(p.code, { scene: "snow" }, a.cookie);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.pitch.scene, "snow");
    assert.equal(ok.json.pitch.mode, "open");
    assert.equal(ok.json.pitch.mine, true);
    assert.equal(ok.json.pitch.pinCode, "4321");
    assert.equal(ok.json.pitch.tag, p.tag);
    // the same scene again changes nothing
    assert.equal((await put(p.code, { scene: "snow" }, a.cookie)).status, 200);
    const row = await s.store.get(`pitch#${p.code}`, "place");
    assert.equal(row.scene, "snow");
    assert.equal(row.mode, "open");
    assert.equal(row.pin, "4321");
    // everyone reads it, and so does the pitch server, still fixed
    assert.equal(
      (await s.call("GET", `/pitch/${p.code}`)).json.pitch.scene,
      "snow",
    );
    const r = (await s.record(p.code)).json.pitch;
    assert.equal(r.scene, "snow");
    assert.equal(r.fixed, true);
    assert.equal(r.open, true);
    // a Quick Pitch has no owner
    const q = (await s.make(null, { quick: true })).json.pitch;
    assert.equal(
      (await put(q.code, { scene: "snow" }, a.cookie)).json.error,
      "not-owner",
    );
    // a pitch that has faded keeps its scene
    await s.call("DELETE", `/pitch/${p.code}`, { cookie: a.cookie });
    const faded = await put(p.code, { scene: "mars" }, a.cookie);
    assert.equal(faded.status, 409);
    assert.equal(faded.json.error, "faded");
    assert.ok(
      s.lines.some(
        (l) =>
          l.event === "request" &&
          l.route === "pitch/scene" &&
          l.method === "PUT",
      ),
    );
  });

  test(`${kind}: account/pitches: made, played and followed; newest game first; the cap; the fade`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, pitchesMax: 3 },
    });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    assert.equal((await s.call("GET", "/account/pitches")).status, 401);
    const one = (await s.make(a.cookie)).json.pitch;
    s.advance(1000);
    const two = (await s.make(b.cookie)).json.pitch;
    s.advance(1000);
    const three = (await s.make(b.cookie)).json.pitch;
    s.advance(1000);
    // a plays on two, follows three
    await s.keep(two.code, 1, { A: [a.id], B: [b.id] });
    // three is followed by hand
    assert.equal(
      (
        await s.call("PUT", `/account/watch/${three.code}`, {
          cookie: a.cookie,
        })
      ).status < 300,
      true,
    );
    const list = (await s.call("GET", "/account/pitches", { cookie: a.cookie }))
      .json.pitches;
    assert.deepEqual(
      list.map((p) => [p.code, p.mine, p.played, p.followed]),
      [
        // played on is not followed: a follow is a tap (the 3.0 polish)
        [two.code, false, true, false],
        [three.code, false, false, true],
        [one.code, true, false, false],
      ],
    );
    assert.equal("pinCode" in list[0], false);
    // the cap
    s.advance(1000);
    const four = (await s.make(a.cookie)).json.pitch;
    assert.equal(
      (await s.call("GET", "/account/pitches", { cookie: a.cookie })).json
        .pitches.length,
      3,
    );
    // 90 days on, only the pitch with a game since is left, and the account's own
    // that faded (to open again)
    s.advance(SOCIAL_LIMITS.fadeMs - 5000);
    await s.keep(one.code, 2, { A: [a.id], B: [null] });
    s.advance(10_000);
    const again = await s.signIn("maker@example.com"); // the session has ended
    const left = (
      await s.call("GET", "/account/pitches", { cookie: again.cookie })
    ).json.pitches;
    assert.deepEqual(
      left.map((p) => [p.code, Boolean(p.faded), p.fadesAt === null]),
      [
        [one.code, false, false],
        [four.code, true, true],
      ],
    );
    // a faded pitch's link says so
    assert.ok((await s.call("GET", `/pitch/${two.code}`)).json.pitch.faded);
  });

  test(`${kind}: each pitch's own games; the card names the Open pitches played on most`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const card = await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: "Brave Birch", king: "day" },
    });
    assert.equal(card.status, 200, JSON.stringify(card.json));
    // no names: each goes by its tag
    const named = (mode, extra = {}) =>
      s.make(b.cookie, { mode, ...extra }).then((r) => r.json.pitch);
    const open = await named("open");
    const nearby = await named("nearby", { point: POINT });
    const invite = await named("invite");
    const other = await named("open");
    const quiet = await named("open");
    const quick = (
      await s.call("POST", "/pitches", {
        cookie: b.cookie,
        body: { scene: "beach", quick: true },
      })
    ).json.pitch;
    let n = 0;
    const play = async (pitch, times) => {
      for (let i = 0; i < times; i++) {
        s.advance(1000);
        await s.keep(pitch.code, ++n, { A: [a.id], B: [b.id] });
      }
    };
    await play(invite, 9); // the most, and Invite only: never on the card
    await play(open, 3);
    await play(nearby, 5);
    await play(other, 1);
    await play(quiet, 2);
    await play(quick, 4); // a Quick Pitch counts nobody's games
    // pulled up: faded, off the card
    assert.equal(
      (await s.call("DELETE", `/pitch/${quiet.code}`, { cookie: b.cookie }))
        .status,
      204,
    );
    const list = (await s.call("GET", "/account/pitches", { cookie: a.cookie }))
      .json.pitches;
    assert.deepEqual(Object.fromEntries(list.map((p) => [p.tag, p.plays])), {
      [open.tag]: 3,
      [nearby.tag]: 5,
      [invite.tag]: 9,
      [other.tag]: 1,
    });
    // b made them and played each as often: a's plays, b's too
    const mine = (await s.call("GET", "/account/pitches", { cookie: b.cookie }))
      .json.pitches;
    assert.equal(mine.find((p) => p.code === open.code).plays, 3);
    const token = (
      await s.call("POST", "/account/card-token", { cookie: a.cookie })
    ).json.card;
    const read = readCard(token, CARD_KEY, s.now());
    // a pitch with no name goes by its tag, in the order played most (the card takes
    // a tag, a typed name or an old made one: backend/pitch-server/card.mjs pitchesOf)
    const tags = [nearby.tag, open.tag, other.tag];
    assert.deepEqual(read.card.p, tags);
    assert.deepEqual(publicCard(read.card).pitches, tags);
    assert.ok(!token.includes(open.code));
  });

  test(`${kind}: a card with no pitch played carries no p`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: "Brave Birch", king: "day" },
    });
    const token = (
      await s.call("POST", "/account/card-token", { cookie: a.cookie })
    ).json.card;
    const read = readCard(token, CARD_KEY, s.now());
    assert.equal("p" in read.card, false);
    assert.equal("pitches" in publicCard(read.card), false);
  });

  test(`${kind}: Quick Pitches: 30 an hour from one network`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, quickPerNetworkHour: 1 },
    });
    const from = "10.9.9.9";
    const go = () =>
      s.call("POST", "/pitches", {
        from,
        body: { name: NAME, scene: "beach", quick: true },
      });
    assert.equal((await go()).status, 201);
    assert.equal((await go()).status, 429);
  });

  test(`${kind}: a pitch's maker, your games there, who played here, open again`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, playersPage: 2 },
    });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const c = await s.signIn("third@example.com");
    for (const [w, name] of [
      [a, "Brave Birch"],
      [b, "Mighty Maple"],
    ])
      await s.call("PUT", "/account/card", {
        cookie: w.cookie,
        body: { name, king: "day" },
      });
    const tagOf = async (w) => (await s.store.get(`acct#${w.id}`, "tag")).tag;
    const p = (await s.make(a.cookie, { mode: "nearby", point: POINT })).json
      .pitch;
    s.advance(1000);
    await s.keep(p.code, 1, { A: [b.id], B: [c.id] });
    s.advance(1000);
    await s.keep(p.code, 2, { A: [b.id], B: [c.id] });
    s.advance(1000);
    await s.keep(p.code, 3, { A: [c.id], B: [null] });
    // the maker shows to anyone; `you` only signed in; `on` waits for the live read
    const maker = {
      name: "Brave Birch",
      king: "day",
      tag: await tagOf(a),
    };
    const out = (await s.call("GET", `/pitch/${p.code}`)).json.pitch;
    assert.deepEqual(out.maker, maker);
    assert.equal("you" in out, false);
    assert.equal(out.on, null);
    const theirs = (
      await s.call("GET", `/pitch/${p.code}`, { cookie: b.cookie })
    ).json.pitch;
    assert.deepEqual(theirs.you, { games: 2 });
    assert.equal(theirs.maker.tag, maker.tag);
    assert.ok(!JSON.stringify(theirs).includes(a.id));
    // who played here: accounts only, the maker first (with no games there), a page at
    // a time, by games or by the last game
    const players = (query, cookie) =>
      s.call("GET", `/pitch/${p.code}/players`, { query, cookie });
    const one = (await players("sort=games", c.cookie)).json;
    assert.equal(one.total, 3);
    assert.deepEqual(
      one.players.map((x) => [x.name, x.games, x.maker, x.you]),
      [
        ["Brave Birch", 0, true, false],
        [null, 3, false, true],
      ],
    );
    const two = (await players(`sort=games&cursor=${one.next}`)).json;
    assert.deepEqual(
      two.players.map((x) => [x.name, x.games, x.tag]),
      [["Mighty Maple", 2, await tagOf(b)]],
    );
    assert.equal(two.next, null);
    assert.equal(
      (await players("sort=last")).json.players[1].tag,
      await tagOf(c),
    );
    assert.equal((await players("sort=name")).json.error, "bad-message");
    assert.equal(
      (await s.call("GET", "/pitch/k7mpq2rstwab/players")).status,
      404,
    );
    const quick = (
      await s.call("POST", "/pitches", {
        body: { scene: "beach", quick: true },
      })
    ).json.pitch;
    await s.keep(quick.code, 1, { A: [b.id], B: [null] });
    assert.deepEqual(
      (await s.call("GET", `/pitch/${quick.code}/players`)).json,
      { players: [], total: 0, next: null },
    );
    assert.equal(
      (await s.call("GET", `/pitch/${quick.code}`)).json.pitch.maker,
      null,
    );
    // open again: the owner's, once it has faded; the 90 days start again
    const again = (cookie, code = p.code) =>
      s.call("POST", `/pitch/${code}/open-again`, { cookie, body: {} });
    assert.equal((await again(null)).status, 401);
    assert.equal((await again(b.cookie)).json.error, "not-owner");
    assert.equal((await again(a.cookie)).json.error, "not-faded");
    assert.equal(
      (await again(a.cookie, "k7mpq2rstwab")).json.error,
      "no-pitch",
    );
    await s.call("DELETE", `/pitch/${p.code}`, { cookie: a.cookie });
    const area = (await s.store.get(`pitch#${p.code}`, "place")).area;
    assert.equal(await s.store.get(`near#${area}`, `pitch#${p.code}`), null);
    s.advance(DAY);
    const res = await again(a.cookie);
    assert.equal(res.status, 200, res.body);
    assert.equal(res.json.pitch.faded, null);
    assert.equal(res.json.pitch.mine, true);
    assert.equal(res.json.pitch.listed, true);
    assert.equal(res.json.pitch.games, 3);
    assert.deepEqual(res.json.pitch.maker, maker);
    assert.ok(await s.store.get(`near#${area}`, `pitch#${p.code}`));
    assert.equal(product(s.lines, "pitch-reopen").length, 1);
    const mine = (await s.call("GET", "/account/pitches", { cookie: a.cookie }))
      .json.pitches;
    assert.equal(mine[0].fadesAt, s.now() + SOCIAL_LIMITS.fadeMs);
    // 90 days with no game: it fades again, and opens again
    s.advance(SOCIAL_LIMITS.fadeMs);
    assert.ok((await s.call("GET", `/pitch/${p.code}`)).json.pitch.faded);
    const back = await s.signIn("maker@example.com"); // the session has ended
    assert.equal((await again(back.cookie)).status, 200);
    // the owner of an account deleted: no maker
    await s.call("DELETE", "/account", { cookie: back.cookie });
    assert.equal(
      (await s.call("GET", `/pitch/${p.code}`)).json.pitch.maker,
      null,
    );
  });

  test(`${kind}: the tag answer: a profile's city, badges' times, pitches, games with you`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: "Brave Birch", king: "day" },
    });
    const tagOf = async (w) => (await s.store.get(`acct#${w.id}`, "tag")).tag;
    const bare = (t) => t.slice(1);
    const open = (await s.make(a.cookie, { mode: "open" })).json.pitch;
    const invite = (await s.make(a.cookie, { mode: "invite" })).json.pitch;
    const theirs = (await s.make(b.cookie, { mode: "open" })).json.pitch;
    let n = 0;
    for (const [pitch, times] of [
      [open, 1],
      [invite, 4],
      [theirs, 2],
    ])
      for (let i = 0; i < times; i++) {
        s.advance(1000);
        await s.keep(pitch.code, ++n, { A: [a.id], B: [b.id] });
      }
    // a badge row, as badges.mjs keeps it (times in seconds; a level earned before
    // that change kept milliseconds, the larger number)
    await s.store.put({
      pk: `acct#${a.id}`,
      sk: "badge#streak",
      id: "streak",
      count: 3,
      level: "silver",
      earned: { bronze: 1_699_999_000_000, silver: 1_700_000_500 },
    });
    await s.store.put({
      pk: `acct#${a.id}`,
      sk: "badges",
      b: { streak: [3, "silver"] },
      adornment: 1,
    });
    const look = (cookie) =>
      s.call("GET", `/tag/${bare(a.tag ?? "")}`, { cookie });
    a.tag = await tagOf(a);
    const out = (await look(null)).json.player;
    assert.equal("city" in out, false);
    assert.equal("withYou" in out, false);
    assert.deepEqual(out.badges, { streak: [3, "silver"] });
    assert.deepEqual(out.earned, { streak: 1_700_000_500_000 });
    assert.deepEqual(
      out.pitchList.map((x) => [x.code, x.games, x.made]),
      [
        [theirs.code, 2, false],
        [open.code, 1, true],
      ],
    );
    assert.equal(out.pitchesTotal, 2);
    // signed in: the games the viewer shared with them
    assert.equal((await look(b.cookie)).json.player.withYou, 7);
    assert.equal("withYou" in (await look(a.cookie)).json.player, false);
    // the city, only once it is set
    await s.store.edit(
      `acct#${a.id}`,
      "card",
      {
        set: {
          city: {
            name: "Minneapolis",
            region: "Minnesota",
            country: "United States",
            lat: 45,
            lon: -93.3,
          },
        },
      },
      { equals: { sk: "card" } },
    );
    assert.deepEqual((await look(null)).json.player.city, {
      name: "Minneapolis",
      region: "Minnesota",
    });
  });

  test(`${kind}: faded follows count against no cap`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, watchesMax: 1 },
    });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const one = (await s.make(a.cookie)).json.pitch;
    await s.call("PUT", `/account/watch/${one.code}`, { cookie: b.cookie });
    await s.call("DELETE", `/pitch/${one.code}`, { cookie: a.cookie });
    // playing on a new pitch follows nothing (a follow is a tap: the 3.0 polish), and
    // a follow by hand takes the one place the faded follow does not count against
    const two = (await s.make(a.cookie)).json.pitch;
    await s.keep(two.code, 1, { A: [a.id], B: [b.id] });
    assert.deepEqual(
      (await s.call("GET", "/account/watch", { cookie: b.cookie })).json
        .watching,
      [],
    );
    await s.call("PUT", `/account/watch/${two.code}`, { cookie: b.cookie });
    const list = (await s.call("GET", "/account/watch", { cookie: b.cookie }))
      .json.watching;
    assert.deepEqual(
      list.map((w) => [w.code, w.auto]),
      [[two.code, false]],
    );
    const three = (await s.make(a.cookie)).json.pitch;
    assert.equal(
      (
        await s.call("PUT", `/account/watch/${three.code}`, {
          cookie: b.cookie,
        })
      ).json.error,
      "too-many",
    );
  });
}

// Typed names (API.md "Typed names"): a player's card name and a lasting pitch's name,
// judged with a stand-in for Claude Haiku (no test calls the real model).
test("typed names: the card and a lasting pitch take a judged name, a Quick Pitch never", async () => {
  const asked = [];
  const judge = async (kind, list, suggest) => {
    asked.push(list);
    const ok = (n) => !/Grumpy/.test(n);
    return {
      verdicts: list.map((n) => ({
        ok: ok(n),
        reason: ok(n) ? "fine" : "unkind",
      })),
      suggestions: suggest ? ["Sunny Sam", "Happy Sam", "Grumpy Two"] : [],
    };
  };
  let on = true;
  const PLAYER = "Brave Birch"; // a name the game makes
  const s = setup({ typedNames: { judge, on: () => on } });
  const a = await s.signIn("typed@example.com");
  const card = (name) =>
    s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name, king: "mars" },
    });
  // a typed name, kept in its clean form
  const ok = await card("  Sam   the Thrower ");
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.account.card.name, "Sam the Thrower");
  // refused, with suggestions checked again, and the picker not needed
  const no = await card("Grumpy Gus");
  assert.equal(no.status, 400);
  assert.equal(no.json.error, "bad-name");
  assert.equal(no.json.why, "judged");
  assert.deepEqual(no.json.suggestions, ["Sunny Sam", "Happy Sam"]);
  assert.equal(no.json.picker, false);
  // a made name still passes as before, without an ask
  const before = asked.length;
  assert.equal((await card(PLAYER)).status, 200);
  assert.equal(asked.length, before);
  // five typed renames a day (the first was one; a refused name is none), then slow down
  for (const n of ["Sunny Sam", "Happy Sam", "Sam One", "Sam Two"])
    assert.equal((await card(n)).status, 200, n);
  assert.equal((await card("Sam Four")).json.error, "slow-down");
  s.advance(24 * 3600 * 1000);
  assert.equal((await card("Sam Four")).status, 200);

  // a lasting pitch takes a typed name; a Quick Pitch only a made one
  const made = await s.make(a.cookie, { name: "Grandma's Garden" });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.pitch.name, "Grandma's Garden");
  const quick = await s.call("POST", "/pitches", {
    cookie: a.cookie,
    body: { name: "Grandma's Garden", scene: "beach", quick: true },
  });
  assert.equal(quick.json.error, "bad-name");
  const rude = await s.make(a.cookie, { name: "Grumpy Grove" });
  assert.equal(rude.json.why, "judged");

  // switched off: only made names, and the picker
  on = false;
  const off = await card("Sam Five");
  assert.equal(off.json.error, "bad-name");
  assert.equal(off.json.picker, true);
  assert.equal((await card(PLAYER)).status, 200);
  // the private log says the name and the verdict, never the account
  const checks = s.lines.filter((l) => l.event === "name-check");
  assert.ok(checks.length > 0);
  for (const l of checks) {
    assert.deepEqual(Object.keys(l).sort(), [
      "event",
      "kind",
      "name",
      "reason",
      "verdict",
    ]);
    assert.ok(!JSON.stringify(l).includes(a.id));
  }
});
