// Pitch places, pitches near me and Watch a pitch (backend/api/social.mjs, API.md "Pitch
// places", "Pitches near me", "Watch a pitch"): every route over the memory table and
// over the DynamoDB table on a fake; the maker's proof; the `lobby` push and its limits,
// with Apple's side a fake transport, so nothing here calls out; `keep` counting a
// place's games and regulars; download and delete; and that no log line says who.
import assert from "node:assert/strict";
import { generateKeyPairSync, verify as verifySig } from "node:crypto";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import {
  APNS_HOSTS,
  apnsSender,
  fakePlaces,
} from "../../backend/api/accounts-services.mjs";
import {
  SOCIAL_LIMITS,
  areaOf,
  areasAround,
  createWatch,
  isHouseCode,
  km,
  makerCommitment,
  makerProof,
  pitchNameValid,
  pushText,
  seatAccounts,
} from "../../backend/api/social.mjs";
import { watchFromEnv } from "../../backend/api/handler.mjs";
import { sign } from "../../backend/api/push.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import PITCH_NAME_LIST from "../../backend/pitch-server/pitch-names.json" with { type: "json" };
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 9, 18, 0, 0);
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
const CODE = "k7mpq2rstw";
const OTHER = "zz9mpq2rst";
const MADE = T0 - 60_000;
const KEY = "AbCdEfGhIjKlMnOpQrStUvWxYz012345"; // the maker's member key
const PROOF = makerProof(CODE, KEY);
const PITCH_NAME = "Brave Kings"; // a team name, until the pitch names come
const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);
const TOKEN_C = "c".repeat(64);
// Minneapolis and Minnetonka as the city search gives them
const MPLS = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};
const TONKA = {
  name: "Minnetonka",
  region: "Minnesota",
  country: "United States",
  lat: 44.9,
  lon: -93.5,
};
const VISBY = {
  name: "Visby",
  region: "Gotland",
  country: "Sweden",
  lat: 57.6,
  lon: 18.3,
};
// a pitch's place is a point (Jamie, 2026-12-09), kept to 0.01 degree
const at = ({ lat, lon }) => ({ lat, lon });

function setup({
  kind = "memory",
  socialLimits = SOCIAL_LIMITS,
  apns = "fake",
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const sent = []; // what reached the fake Apple: { host, token, body, headers }
  const answers = new Map(); // token -> { status, body }
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const transport = async (host, req) => {
    const token = req.path.slice("/3/device/".length);
    sent.push({
      host,
      token,
      headers: req.headers,
      body: JSON.parse(req.body),
    });
    return answers.get(token) ?? { status: 200, body: "" };
  };
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const sender =
    apns === "fake"
      ? apnsSender({
          keys: async () => ({
            APNS_KEY_P8: privateKey.export({ type: "pkcs8", format: "pem" }),
            APNS_KEY_ID: "KEYID12345",
          }),
          teamId: "TEAM123456",
          topic: "com.example.app",
          transport,
          now,
        })
      : null;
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
    },
    watch:
      apns === "off-watch"
        ? null
        : { store, apns: sender, limits: socialLimits },
  });
  let ip = 0;
  async function call(method, path, { body, cookie, query = "" } = {}) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      headers: {
        origin: ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
      ip: `10.1.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email) {
    const s = await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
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
  let k = 0;
  async function push(topic, body, { key, made = MADE, pitch = CODE } = {}) {
    const kk =
      key ??
      (topic === "open"
        ? "open"
        : topic === "lobby"
          ? `lobby:${++k}`
          : `keep:${body.n}`);
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch,
        made,
        k: kk,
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
        "idempotency-key": `${pitch}:${made}:${kk}`,
      },
      body: raw,
    });
    return { ...res, json: JSON.parse(res.body) };
  }
  // the pitch was made by the member holding KEY
  const opened = (pitch = CODE, key = KEY) =>
    push(
      "open",
      { host: null, maker: makerCommitment(makerProof(pitch, key)) },
      { pitch },
    );
  const place = (cookie, extra = {}, code = CODE) =>
    call("PUT", `/pitch/${code}/place`, {
      cookie,
      body: {
        name: PITCH_NAME,
        scene: "beach",
        point: at(MPLS),
        listed: false,
        proof: PROOF,
        ...extra,
      },
    });
  return {
    api,
    call,
    signIn,
    push,
    opened,
    place,
    store,
    pitches,
    lines,
    sent,
    answers,
    privateKey,
    advance: (ms) => (t += ms),
    now,
  };
}

const product = (lines, action) =>
  lines.filter((l) => l.event === "product" && l.action === action);

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a pitch's place: the maker's proof, the checks, who may change it`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    assert.equal(
      (await s.call("GET", `/pitch/${CODE}/place`)).json.error,
      "no-place",
    );
    // signed out
    assert.equal((await s.place(null)).status, 401);
    // no open push yet: nobody can prove anything
    assert.equal((await s.place(a.cookie)).json.error, "not-maker");
    assert.equal((await s.opened()).status, 200);
    // the open item keeps the commitment, never the proof
    const open = await s.pitches.getOpen(CODE);
    assert.equal(open.maker, makerCommitment(PROOF));
    // what is checked before the proof
    for (const [extra, error] of [
      [{ name: "Driftwood Cove Typed" }, "bad-name"],
      [{ name: "Player 1" }, "bad-name"],
      [{ scene: "moon" }, "bad-scene"],
      [{ listed: "yes" }, "bad-message"],
      [{ point: { lat: 91, lon: 0 } }, "bad-point"],
      [{ point: { lat: 45, lon: 181 } }, "bad-point"],
      [{ point: { lat: "x", lon: 0 } }, "bad-point"],
      [{ point: [45, -93.3] }, "bad-point"],
      [{ point: null }, "bad-point"],
      // a page from before points sends a town: it must come from the search
      [{ point: undefined, town: { ...MPLS, name: "My Street" } }, "bad-point"],
      [{ point: undefined, town: { ...MPLS, lat: 46 } }, "bad-point"],
      [{ proof: makerProof(CODE, "x".repeat(32)) }, "not-maker"],
      [{ proof: "nope" }, "not-maker"],
      [{ proof: undefined }, "not-maker"],
    ]) {
      const res = await s.place(a.cookie, extra);
      assert.equal(res.json.error, error, JSON.stringify(extra));
    }
    const made = await s.place(a.cookie, {
      point: { lat: 44.98765, lon: -93.26543 },
    });
    assert.equal(made.status, 200);
    assert.deepEqual(made.json.place, {
      code: CODE,
      name: null, // a spun name is never shown: the pitch goes by its tag
      tag: null, // (none until the backfill reaches it)
      scene: "beach",
      point: { lat: 44.99, lon: -93.27 }, // to 0.01 degree, and only to its maker
      listed: false,
      regulars: 0,
      games: 0,
      last: null,
      mine: true,
    });
    // anyone with the code reads it; only the maker is told it is theirs
    const seen = await s.call("GET", `/pitch/${CODE}/place`);
    assert.equal(seen.status, 200);
    assert.equal(seen.json.place.mine, false);
    assert.equal(seen.json.place.point, null);
    assert.equal(
      (await s.call("GET", `/pitch/${CODE}/place`, { cookie: b.cookie })).json
        .place.mine,
      false,
    );
    assert.equal(
      (await s.call("GET", `/pitch/${CODE}/place`, { cookie: a.cookie })).json
        .place.mine,
      true,
    );
    // the proof is spent on the first claim: another account holding it changes nothing
    assert.equal((await s.place(b.cookie)).status, 403);
    // the maker changes it without the proof
    const changed = await s.place(a.cookie, {
      proof: undefined,
      scene: "snow",
      point: at(TONKA),
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.place.scene, "snow");
    // a town from the search, as a page from before points sends, is its point
    const town = await s.place(a.cookie, {
      proof: undefined,
      point: undefined,
      town: MPLS,
    });
    assert.equal(town.status, 200);
    assert.deepEqual(town.json.place.point, { lat: 45, lon: -93.3 });
    // a pitch from a pitch server with no commitment cannot be claimed
    await s.push("open", { host: null }, { pitch: OTHER });
    assert.equal(
      (await s.place(a.cookie, { proof: makerProof(OTHER, KEY) }, OTHER)).json
        .error,
      "not-maker",
    );
    assert.equal(
      (await s.call("GET", "/pitch/nope/place")).json.error,
      "bad-pitch",
    );
    assert.equal(
      (await s.call("POST", `/pitch/${CODE}/place`, { body: {} })).status,
      405,
    );
    assert.deepEqual(
      product(s.lines, "pitch-place").map((l) => [l.listed, l.first]),
      [
        [false, true],
        [false, false],
        [false, false],
      ],
    );
  });

  test(`${kind}: near me: listed pitches by distance, from a point or the card's city`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    await s.opened();
    await s.opened(OTHER);
    // two pitches: one listed in Minneapolis, one unlisted in Minnetonka
    assert.equal((await s.place(a.cookie, { listed: true })).status, 200);
    assert.equal(
      (
        await s.place(
          a.cookie,
          { proof: makerProof(OTHER, KEY), point: at(TONKA) },
          OTHER,
        )
      ).status,
      200,
    );
    const near = (query, cookie) =>
      s.call("GET", "/pitches/near", { query, cookie });
    let res = await near("lat=44.98&lon=-93.26");
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.pitches, [
      {
        code: CODE,
        name: null,
        tag: null,
        scene: "beach",
        km: 4, // from 44.98, -93.26 to 45, -93.3
        regulars: 0,
        games: 0,
        last: null,
      },
    ]);
    // the other is listed now, and is nearer to Minnetonka
    await s.place(
      a.cookie,
      { proof: undefined, point: at(TONKA), listed: true },
      OTHER,
    );
    res = await near("lat=44.9&lon=-93.5");
    assert.deepEqual(
      res.json.pitches.map((p) => [p.code, p.km]),
      [
        [OTHER, 1], // at least 1: a point is kept to about 1 km
        [CODE, 19],
      ],
    );
    // across a cell's edge (44 to 45 degrees) and not from Sweden
    assert.equal((await near("lat=44.0&lon=-93.4")).json.pitches.length, 2);
    assert.deepEqual((await near("lat=57.6&lon=18.3")).json.pitches, []);
    // unlisted, off the map; moved, from its old cell too
    await s.place(a.cookie, { proof: undefined, listed: false });
    assert.deepEqual(
      (await near("lat=44.98&lon=-93.26")).json.pitches.map((p) => p.code),
      [OTHER],
    );
    await s.place(
      a.cookie,
      { proof: undefined, point: at(VISBY), listed: true },
      OTHER,
    );
    assert.deepEqual((await near("lat=44.98&lon=-93.26")).json.pitches, []);
    assert.deepEqual(
      (await near("lat=57.6&lon=18.3")).json.pitches.map((p) => p.code),
      [OTHER],
    );
    // from the card's city
    await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: "Brave Birch", king: "day", city: VISBY },
    });
    assert.deepEqual(
      (await near("", a.cookie)).json.pitches.map((p) => p.code),
      [OTHER],
    );
    // neither a point nor a card
    assert.equal((await near("")).json.error, "bad-place");
    assert.equal((await near("lat=91&lon=0")).json.error, "bad-place");
    assert.equal((await near("lat=45")).json.error, "bad-place");
  });

  test(`${kind}: the watch list, its limit, and devices`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, watchesMax: 2, devicesMax: 2 },
    });
    const a = await s.signIn("watcher@example.com");
    const b = await s.signIn("other@example.com");
    assert.equal((await s.call("GET", "/account/watch")).status, 401);
    assert.equal(
      (await s.call("PUT", `/account/watch/${CODE}`, { cookie: a.cookie }))
        .status,
      200,
    );
    // again: the same watch, still one
    const again = await s.call("PUT", `/account/watch/${CODE}`, {
      cookie: a.cookie,
    });
    assert.deepEqual(again.json, { watch: { code: CODE, at: T0 } });
    await s.call("PUT", `/account/watch/${OTHER}`, { cookie: a.cookie });
    assert.equal(
      (await s.call("PUT", "/account/watch/3333333333", { cookie: a.cookie }))
        .json.error,
      "too-many",
    );
    assert.equal(
      (await s.call("PUT", "/account/watch/bad", { cookie: a.cookie })).json
        .error,
      "bad-pitch",
    );
    // a watched pitch with a place: a spun name is never shown
    await s.opened();
    await s.place(a.cookie);
    const list = await s.call("GET", "/account/watch", { cookie: a.cookie });
    assert.deepEqual(list.json.watching, [
      {
        code: CODE,
        name: null,
        tag: null,
        scene: "beach",
        at: T0,
        auto: false,
      },
      { code: OTHER, name: null, tag: null, scene: null, at: T0, auto: false },
    ]);
    assert.ok(await s.store.get(`pitch#${CODE}`, `watcher#${a.id}`));
    assert.equal(
      (await s.call("DELETE", `/account/watch/${OTHER}`, { cookie: a.cookie }))
        .status,
      204,
    );
    assert.equal(await s.store.get(`pitch#${OTHER}`, `watcher#${a.id}`), null);
    assert.equal(
      (await s.call("GET", "/account/watch", { cookie: a.cookie })).json
        .watching.length,
      1,
    );

    const android = {
      token: "Mixed:Case_" + "a".repeat(100),
      platform: "android",
    };
    for (const method of ["PUT", "DELETE"])
      assert.equal(
        (
          await s.call(method, "/account/device", {
            cookie: a.cookie,
            body: android,
          })
        ).status,
        204,
      );
    // devices
    const dev = (cookie, body, method = "PUT") =>
      s.call(method, "/account/device", { cookie, body });
    assert.equal(
      (await dev(a.cookie, { token: "xyz", platform: "ios" })).json.error,
      "bad-token",
    );
    assert.equal(
      (await dev(a.cookie, { token: TOKEN_A, platform: "unsupported" })).json
        .error,
      "bad-platform",
    );
    assert.equal(
      (await dev(a.cookie, { token: TOKEN_A, platform: "ios", sandbox: 1 }))
        .json.error,
      "bad-message",
    );
    assert.equal(
      (await dev(a.cookie, { token: TOKEN_A.toUpperCase(), platform: "ios" }))
        .status,
      204,
    );
    s.advance(1000);
    await dev(a.cookie, { token: TOKEN_B, platform: "ios", sandbox: true });
    s.advance(1000);
    // a third: the oldest goes
    await dev(a.cookie, { token: TOKEN_C, platform: "ios" });
    const tokens = async (id) =>
      (await s.store.query(`acct#${id}`))
        .filter((r) => r.sk.startsWith("device#"))
        .map((r) => r.token)
        .sort();
    assert.deepEqual(await tokens(a.id), [TOKEN_B, TOKEN_C]);
    // the same device signed in to another account is that account's alone
    await dev(b.cookie, { token: TOKEN_B, platform: "ios" });
    assert.deepEqual(await tokens(a.id), [TOKEN_C]);
    assert.deepEqual(await tokens(b.id), [TOKEN_B]);
    assert.equal(
      (await dev(b.cookie, { token: TOKEN_B }, "DELETE")).status,
      204,
    );
    assert.deepEqual(await tokens(b.id), []);
    assert.deepEqual(
      product(s.lines, "watch").map((l) => l.on),
      [true, true, false],
    );
  });

  test(`${kind}: a lobby push: once an hour a watcher, never to one on the pitch, gone tokens dropped`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const c = await s.signIn("c@example.com");
    await s.opened();
    await s.place(a.cookie, { scene: "beach" });
    await s.pitches.putState(
      CODE,
      { made: MADE, n: 1, seq: 0, level: "club", rev: 1, exp: 9e9 },
      0,
    );
    for (const w of [a, b, c])
      await s.call("PUT", `/account/watch/${CODE}`, { cookie: w.cookie });
    await s.call("PUT", "/account/device", {
      cookie: a.cookie,
      body: { token: TOKEN_A, platform: "ios" },
    });
    await s.call("PUT", "/account/device", {
      cookie: b.cookie,
      body: { token: TOKEN_B, platform: "ios", sandbox: true },
    });
    // c has no device, and is on the pitch's first lobby push
    let res = await s.push("lobby", { people: 2, accounts: [c.id] });
    assert.deepEqual(res.json, { ok: true });
    assert.deepEqual(
      s.sent
        .map((x) => [x.host, x.token])
        .sort((x, y) => (x[1] < y[1] ? -1 : 1)),
      [
        [APNS_HOSTS.production, TOKEN_A],
        [APNS_HOSTS.sandbox, TOKEN_B],
      ],
    );
    const first = s.sent.find((x) => x.token === TOKEN_A);
    assert.deepEqual(first.body, {
      aps: {
        alert: { body: "2 players on a pitch you watch (Club). Tap to join." },
        sound: "default",
        "thread-id": CODE,
      },
      pitch: CODE,
    });
    assert.equal(first.headers["apns-topic"], "com.example.app");
    assert.equal(first.headers["apns-push-type"], "alert");
    assert.equal(first.headers["apns-collapse-id"], CODE);
    assert.match(
      first.headers.authorization,
      /^bearer [\w-]+\.[\w-]+\.[\w-]+$/,
    );
    // within the hour: nobody again
    s.advance(30 * 60_000);
    await s.push("lobby", { people: 3 });
    assert.equal(s.sent.length, 2);
    // someone on the pitch is never pushed, the hour or not
    s.advance(31 * 60_000);
    s.answers.set(TOKEN_B, {
      status: 400,
      body: JSON.stringify({ reason: "BadDeviceToken" }),
    });
    await s.push("lobby", { people: 3, accounts: [a.id] });
    assert.deepEqual(
      s.sent.slice(2).map((x) => x.token),
      [TOKEN_B],
    );
    // B's token was no good: gone
    assert.deepEqual(
      (await s.store.query(`acct#${b.id}`)).filter((r) =>
        r.sk.startsWith("device#"),
      ),
      [],
    );
    // A's hour was not spent by the push it was skipped from
    s.advance(60_000);
    s.answers.set(TOKEN_A, { status: 410, body: '{"reason":"Unregistered"}' });
    await s.push("lobby", { people: 1 });
    assert.deepEqual(
      s.sent.at(-1).body.aps.alert.body,
      "1 player on a pitch you watch (Club). Tap to join.",
    );
    assert.equal(
      (await s.store.query(`acct#${a.id}`)).filter((r) =>
        r.sk.startsWith("device#"),
      ).length,
      0,
    );
    const counts = product(s.lines, "watch-push").map(
      ({ watchers, pushed, devices, gone }) => [
        watchers,
        pushed,
        devices,
        gone,
      ],
    );
    assert.deepEqual(counts, [
      [3, 2, 2, 0],
      // C, on the pitch the first time and with no device, is claimed now
      [3, 1, 0, 0],
      [3, 1, 0, 1],
      [3, 1, 0, 1],
    ]);
    // a pitch nobody watches sends nothing
    await s.push("lobby", { people: 2 }, { pitch: OTHER });
    assert.equal(s.sent.length, 4);
    // what a lobby push may say
    for (const body of [
      { people: 0 },
      { people: 65 },
      { people: "2" },
      { people: 2, accounts: ["no"] },
      { people: 2, accounts: "x" },
    ])
      assert.equal(
        (await s.push("lobby", body)).status,
        400,
        JSON.stringify(body),
      );
    assert.equal(
      (await s.push("lobby", { people: 2 }, { key: "lobby:x" })).status,
      400,
    );
  });

  test(`${kind}: a keep counts the place's games, and its regulars from seat accounts`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    await s.opened();
    await s.place(a.cookie, { listed: true });
    const keep = (n, accounts) =>
      s.push("keep", {
        n,
        at: T0 + n,
        started: T0,
        meta: {},
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        ...(accounts ? { accounts } : {}),
      });
    assert.equal((await keep(1)).status, 200);
    // the same keep again counts nothing
    await keep(1);
    await keep(2, { A: [a.id, null], B: [b.id] });
    await keep(3, { A: [a.id], B: [null] });
    const p = (await s.call("GET", `/pitch/${CODE}/place`)).json.place;
    assert.deepEqual([p.games, p.regulars, p.last], [3, 2, T0 + 3]);
    const near = await s.call("GET", "/pitches/near", {
      query: "lat=45&lon=-93.3",
    });
    assert.deepEqual(
      [near.json.pitches[0].games, near.json.pitches[0].regulars],
      [3, 2],
    );
    const ex = (await s.call("GET", "/account/export", { cookie: a.cookie }))
      .json;
    assert.deepEqual(ex.regular, [{ code: CODE, games: 2, last: T0 + 3 }]);
    // a pitch with no place counts nothing and makes no place
    await s.push(
      "keep",
      { n: 1, at: T0, started: T0, meta: {}, h0: "h", log: [] },
      { pitch: OTHER },
    );
    assert.equal(await s.store.get(`pitch#${OTHER}`, "place"), null);
    // b goes: one regular fewer
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: b.cookie })).status,
      204,
    );
    assert.equal(
      (await s.call("GET", `/pitch/${CODE}/place`)).json.place.regulars,
      1,
    );
  });

  test(`${kind}: a player kept before the pitch had a place counts once it has one, and leaving takes back only what was counted`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const keep = (n, accounts) =>
      s.push("keep", {
        n,
        at: T0 + n,
        started: T0,
        meta: {},
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        accounts,
      });
    await s.opened();
    // a and b play before the pitch has a place: nothing to count them on
    await keep(1, { A: [a.id], B: [b.id] });
    assert.equal(await s.store.get(`pitch#${CODE}`, "place"), null);
    await s.place(a.cookie, { listed: true });
    // a plays again: counted now, once
    await keep(2, { A: [a.id], B: [null] });
    await keep(3, { A: [a.id], B: [null] });
    const regulars = async () =>
      (await s.call("GET", `/pitch/${CODE}/place`)).json.place.regulars;
    assert.equal(await regulars(), 1);
    // b was never counted: leaving takes nothing away
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: b.cookie })).status,
      204,
    );
    assert.equal(await regulars(), 1);
    // a was: one fewer, and never below none
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    assert.equal(await regulars(), 0);
  });

  test(`${kind}: changing a place keeps a keep's counts made while it was changed`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    await s.opened();
    await s.place(a.cookie, { listed: true });
    // a match ends between the change's read of the place and its write
    const get = s.store.get;
    let armed = true;
    s.store.get = async (pk, sk) => {
      const row = await get(pk, sk);
      if (armed && sk === "place") {
        armed = false;
        await s.push("keep", {
          n: 1,
          at: T0 + 1,
          started: T0,
          meta: {},
          h0: "h",
          log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
          accounts: { A: [a.id], B: [null] },
        });
      }
      return row;
    };
    const changed = await s.place(a.cookie, {
      proof: undefined,
      scene: "snow",
      point: at(VISBY),
      listed: true,
    });
    s.store.get = get;
    assert.equal(changed.status, 200);
    const p = (await s.call("GET", `/pitch/${CODE}/place`)).json.place;
    assert.deepEqual(
      [p.scene, p.point, p.games, p.regulars, p.last],
      ["snow", null, 1, 1, T0 + 1],
    );
    // the map follows the change: off Minneapolis, on in Visby
    assert.deepEqual(
      (await s.call("GET", "/pitches/near", { query: "lat=45&lon=-93.3" })).json
        .pitches,
      [],
    );
    assert.deepEqual(
      (
        await s.call("GET", "/pitches/near", { query: "lat=57.6&lon=18.3" })
      ).json.pitches.map((x) => x.code),
      [CODE],
    );
  });

  test(`${kind}: playing follows nothing; a follow is a tap; an old auto watch is no follow`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const keep = (pitch, n, accounts) =>
      s.push(
        "keep",
        {
          n,
          at: T0 + n,
          started: T0,
          meta: {},
          h0: "h",
          log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
          accounts,
        },
        { pitch },
      );
    const list = async (cookie) =>
      (await s.call("GET", "/account/watch", { cookie })).json.watching.map(
        (w) => [w.code, w.auto],
      );
    assert.equal((await keep(CODE, 1, { A: [a.id], B: [b.id] })).status, 200);
    assert.deepEqual(await list(a.cookie), []);
    assert.equal(await s.store.get(`acct#${a.id}`, `watch#${CODE}`), null);
    assert.equal(await s.store.get(`pitch#${CODE}`, `watcher#${a.id}`), null);
    // a watch playing there added before the 3.0 polish: "Played on", not followed,
    // no lobby push, not counted, still in the export
    await s.store.put({
      pk: `acct#${b.id}`,
      sk: `watch#${CODE}`,
      at: T0,
      auto: true,
    });
    await s.store.put({ pk: `pitch#${CODE}`, sk: `watcher#${b.id}`, at: T0 });
    await s.call("PUT", "/account/device", {
      cookie: b.cookie,
      body: { token: TOKEN_B, platform: "ios" },
    });
    assert.deepEqual(await list(b.cookie), []);
    await s.push("lobby", { people: 1, accounts: [] });
    assert.equal(s.sent.length, 0);
    const ex = (await s.call("GET", "/account/export", { cookie: b.cookie }))
      .json;
    assert.deepEqual(
      ex.watching.map((w) => [w.code, w.auto]),
      [[CODE, true]],
    );
    // tapping makes it a follow, past a cap the auto row did not count against
    const one = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, watchesMax: 1 },
    });
    const c = await one.signIn("c@example.com");
    await one.store.put({
      pk: `acct#${c.id}`,
      sk: `watch#${CODE}`,
      at: T0,
      auto: true,
    });
    assert.equal(
      (await one.call("PUT", `/account/watch/${OTHER}`, { cookie: c.cookie }))
        .status,
      200,
    );
    assert.equal(
      (await one.call("PUT", `/account/watch/${CODE}`, { cookie: c.cookie }))
        .json.error,
      "too-many",
    );
    await one.call("DELETE", `/account/watch/${OTHER}`, { cookie: c.cookie });
    assert.equal(
      (await one.call("PUT", `/account/watch/${CODE}`, { cookie: c.cookie }))
        .status,
      200,
    );
    assert.deepEqual(
      (
        await one.call("GET", "/account/watch", { cookie: c.cookie })
      ).json.watching.map((w) => [w.code, w.auto]),
      [[CODE, false]],
    );
    // the new follow is pushed about
    one.advance(1000);
    await one.call("PUT", "/account/device", {
      cookie: c.cookie,
      body: { token: TOKEN_C, platform: "ios" },
    });
    await one.push("lobby", { people: 1, accounts: [] });
    assert.deepEqual(
      one.sent.map((x) => x.token),
      [TOKEN_C],
    );
    assert.equal(isHouseCode("kubbhaus2cub"), true);
    assert.equal(isHouseCode(CODE), false);
  });

  test(`${kind}: the games log: seats, watchers, friends, who won, pages, a deleted account`, async () => {
    const s = setup({
      kind,
      socialLimits: { ...SOCIAL_LIMITS, gamesPage: 1 },
    });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const c = await s.signIn("c@example.com");
    for (const [w, name] of [
      [a, "Brave Birch"],
      [b, "Mighty Maple"],
    ])
      assert.equal(
        (
          await s.call("PUT", "/account/card", {
            cookie: w.cookie,
            body: { name, king: "day" },
          })
        ).status,
        200,
      );
    const tagOfAcct = async (w) =>
      (await s.store.get(`acct#${w.id}`, "tag"))?.tag ?? null;
    const keep = (n, accounts, extra = {}) =>
      s.push("keep", {
        n,
        at: T0 + n,
        started: T0,
        meta: {
          setup: {
            teams: {
              A: { players: [{ name: "x" }] },
              B: { players: [{}, { cpu: true, level: "pro" }] },
            },
          },
        },
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        accounts,
        ...extra,
      });
    assert.equal(
      (await keep(1, { A: [a.id], B: [b.id, null] }, { watched: [c.id, a.id] }))
        .status,
      200,
    );
    // the same keep again writes nothing more
    await keep(1, { A: [a.id], B: [b.id, null] }, { watched: [c.id] });
    await keep(2, { A: [a.id], B: [b.id, null] }, { watched: "nobody" });
    await keep(3, { A: [b.id], B: [null, null] });
    // friends: a pair of seat accounts, never a watcher
    const withRow = (x, y) => s.store.get(`acct#${x.id}`, `with#${y.id}`);
    assert.equal((await withRow(a, b)).games, 2);
    assert.equal((await withRow(b, a)).games, 2);
    assert.equal((await withRow(b, a)).last, T0 + 2);
    assert.equal(await withRow(a, c), null);
    assert.equal(await withRow(c, a), null);
    // who won comes with the verify
    const watcher = createWatch({ store: s.store, now: s.now });
    await watcher.verified({
      code: CODE,
      item: {
        made: MADE,
        n: 1,
        v: T0 + 1,
        accounts: { A: [a.id], B: [b.id, null] },
        data: JSON.stringify({
          snap: JSON.stringify({ save: { game: { winner: "B", teams: {} } } }),
        }),
      },
    });
    const games = (w, query = "") =>
      s.call("GET", "/account/games", { cookie: w.cookie, query });
    assert.equal((await s.call("GET", "/account/games")).status, 401);
    const first = (await games(a)).json;
    assert.equal(first.games.length, 1);
    assert.ok(first.next);
    const second = (await games(a, `cursor=${first.next}`)).json;
    assert.equal(second.next, null);
    const all = [...first.games, ...second.games];
    assert.deepEqual(
      all.map((g) => [g.at, g.kind, g.won]),
      [
        [T0 + 2, "pitch", null],
        [T0 + 1, "pitch", false],
      ],
    );
    const g1 = all[1];
    assert.deepEqual(g1.with, []);
    assert.deepEqual(g1.vs, [
      {
        name: "Mighty Maple",
        king: "day",
        tag: await tagOfAcct(b),
        bot: null,
        gone: false,
      },
      { name: "Pro Bot", king: null, tag: null, bot: "pro", gone: false },
    ]);
    assert.deepEqual(g1.pitch, {
      tag: null,
      name: null,
      scene: null,
      code: CODE,
      faded: false,
    });
    // b won game 1
    const bg = [];
    for (let next = null, i = 0; i < 5; i++) {
      const page = (await games(b, next ? `cursor=${next}` : "")).json;
      bg.push(...page.games);
      next = page.next;
      if (!next) break;
    }
    assert.deepEqual(
      bg.map((g) => [g.at, g.won]),
      [
        [T0 + 3, null],
        [T0 + 2, null],
        [T0 + 1, true],
      ],
    );
    // the watcher's row: no side, both teams
    const cg = (await games(c)).json.games;
    assert.deepEqual(
      cg.map((g) => [g.kind, g.won, g.with.length, g.vs.map((p) => p.name)]),
      [["watched", null, 0, ["Brave Birch", "Mighty Maple", "Pro Bot"]]],
    );
    // where side A ends in `vs`: one against two
    assert.equal(cg[0].split, 1);
    assert.equal(bg[0].split, undefined);
    assert.equal((await games(a, "cursor=nope")).json.error, "bad-cursor");
    // the export carries friends by tag
    const ex = (await s.call("GET", "/account/export", { cookie: a.cookie }))
      .json;
    assert.deepEqual(ex.with, [
      { tag: await tagOfAcct(b), games: 2, last: T0 + 2 },
    ]);
    assert.ok(!JSON.stringify(ex.with).includes(b.id));
    // a deleted account shows by the tag it had
    const bTag = await tagOfAcct(b);
    await s.call("DELETE", "/account", { cookie: b.cookie });
    const after = (await games(a)).json.games;
    assert.deepEqual(after[0].vs[0], {
      name: null,
      king: null,
      tag: bTag,
      bot: null,
      gone: true,
    });
  });

  test(`${kind}: download my data and delete the account carry the new rows`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    await s.opened();
    await s.place(a.cookie, { listed: true });
    await s.call("PUT", `/account/watch/${CODE}`, { cookie: a.cookie });
    await s.call("PUT", "/account/device", {
      cookie: a.cookie,
      body: { token: TOKEN_A, platform: "ios" },
    });
    const ex = (await s.call("GET", "/account/export", { cookie: a.cookie }))
      .json;
    assert.deepEqual(
      ex.places.map((p) => [p.code, p.listed]),
      [[CODE, true]],
    );
    assert.deepEqual(ex.watching, [
      {
        code: CODE,
        name: null,
        tag: null,
        scene: "beach",
        at: T0,
        auto: false,
      },
    ]);
    assert.deepEqual(ex.unwatched, []);
    assert.deepEqual(ex.devices, [
      { token: TOKEN_A, platform: "ios", sandbox: false, at: T0 },
    ]);
    assert.deepEqual(ex.regular, []);
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    // nothing names the account any more
    const rows = kind === "memory" ? [...s.store.items.values()] : [];
    for (const r of rows)
      assert.ok(!JSON.stringify(r).includes(a.id), JSON.stringify(r));
    assert.equal(await s.store.get(`pitch#${CODE}`, `watcher#${a.id}`), null);
    // its place stays, off the map and without a maker
    const p = await s.store.get(`pitch#${CODE}`, "place");
    assert.equal(p.listed, false);
    assert.equal(p.maker, undefined);
    assert.deepEqual(
      (await s.call("GET", "/pitches/near", { query: "lat=45&lon=-93.3" })).json
        .pitches,
      [],
    );
    // so the maker's device claims it again from a new account
    assert.equal((await s.place(b.cookie)).status, 200);
  });
}

test("a lobby push with Watch off is taken and sends nothing", async () => {
  const s = setup({ apns: "off-watch" });
  const res = await s.push("lobby", { people: 2 });
  assert.deepEqual(res.json, { ok: true, kept: false, why: "off" });
  // and with no Apple key configured, watchers are not pushed
  const t = setup({ apns: null });
  const a = await t.signIn("a@example.com");
  await t.call("PUT", `/account/watch/${CODE}`, { cookie: a.cookie });
  assert.deepEqual((await t.push("lobby", { people: 2 })).json, { ok: true });
  assert.equal(t.sent.length, 0);
});

test("accounts closed: the new calls answer 503 accounts-off, push-only answers 404", async () => {
  const api = createApi({ store: memoryStore(), origins: [ORIGIN] });
  for (const [method, path] of [
    ["GET", `/pitch/${CODE}/place`],
    ["PUT", `/pitch/${CODE}/place`],
    ["GET", "/pitches/near"],
    ["GET", "/account/watch"],
    ["PUT", `/account/watch/${CODE}`],
    ["PUT", "/account/device"],
  ]) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(),
      headers: { origin: ORIGIN },
      body: Buffer.alloc(0),
    });
    assert.equal(res.status, 503, path);
    assert.equal(JSON.parse(res.body).error, "accounts-off");
  }
  const push = createApi({ store: memoryStore(), routes: "push" });
  const res = await push.handle({
    method: "GET",
    path: "/api/pitches/near",
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.alloc(0),
  });
  assert.equal(res.status, 404);
});

test("no log line says who: no account id, pitch code, token, proof or name", async () => {
  const s = setup();
  const a = await s.signIn("a@example.com");
  await s.opened();
  await s.place(a.cookie, { listed: true });
  await s.call("PUT", `/account/watch/${CODE}`, { cookie: a.cookie });
  await s.call("PUT", "/account/device", {
    cookie: a.cookie,
    body: { token: TOKEN_A, platform: "ios" },
  });
  await s.call("GET", "/pitches/near", { query: "lat=45&lon=-93.3" });
  s.answers.set(TOKEN_A, {
    status: 500,
    body: '{"reason":"InternalServerError"}',
  });
  await s.push("lobby", { people: 2 });
  const text = JSON.stringify(s.lines.filter((l) => l.event !== "push"));
  for (const never of [a.id, CODE, TOKEN_A, PROOF, PITCH_NAME, "Minneapolis"])
    assert.ok(!text.includes(never), never);
  // the request lines name the call, not the pitch
  assert.ok(
    s.lines.some((l) => l.event === "request" && l.route === "pitch/place"),
  );
  assert.ok(
    s.lines.some(
      (l) => l.event === "request" && l.route === "account/watch/pitch",
    ),
  );
});

test("the Apple sender: the JWT, kept 50 minutes, and what Apple's answers mean", async () => {
  let t = T0;
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const got = [];
  let answer = { status: 200, body: "" };
  let keyReads = 0;
  const apns = apnsSender({
    keys: async () => {
      keyReads++;
      return {
        APNS_KEY_P8: privateKey.export({ type: "pkcs8", format: "pem" }),
        APNS_KEY_ID: "KEYID12345",
      };
    },
    teamId: "TEAM123456",
    topic: "com.example.app",
    transport: async (host, req) => {
      got.push({ host, req });
      return answer;
    },
    now: () => t,
  });
  const send = () =>
    apns.send({
      token: TOKEN_A,
      text: "1 player on X. Tap to join.",
      pitch: CODE,
    });
  assert.deepEqual(await send(), {
    ok: true,
    gone: false,
    status: 200,
    reason: null,
  });
  const jwt = got[0].req.headers.authorization.slice("bearer ".length);
  const [h, c, sig] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), {
    alg: "ES256",
    kid: "KEYID12345",
  });
  assert.deepEqual(JSON.parse(Buffer.from(c, "base64url")), {
    iss: "TEAM123456",
    iat: T0 / 1000,
  });
  assert.ok(
    verifySig(
      "sha256",
      Buffer.from(`${h}.${c}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(sig, "base64url"),
    ),
  );
  assert.equal(got[0].host, APNS_HOSTS.production);
  assert.equal(got[0].req.path, `/3/device/${TOKEN_A}`);
  assert.equal(got[0].req.headers["apns-expiration"], String(T0 / 1000 + 600));
  t += 49 * 60_000;
  await send();
  assert.equal(got[1].req.headers.authorization, `bearer ${jwt}`);
  t += 2 * 60_000;
  await send();
  assert.notEqual(got[2].req.headers.authorization, `bearer ${jwt}`);
  assert.equal(keyReads, 2);
  for (const [status, reason, gone] of [
    [410, "Unregistered", true],
    [400, "BadDeviceToken", true],
    [400, "DeviceTokenNotForTopic", true],
    [400, "BadPriority", false],
    [429, "TooManyRequests", false],
    [500, "InternalServerError", false],
  ]) {
    answer = { status, body: JSON.stringify({ reason }) };
    const r = await send();
    assert.deepEqual([r.ok, r.gone, r.reason], [false, gone, reason]);
  }
  // an expired token is made again on the next send
  answer = { status: 403, body: '{"reason":"ExpiredProviderToken"}' };
  const before = keyReads;
  await send();
  answer = { status: 200, body: "" };
  await send();
  assert.equal(keyReads, before + 1);
  // no key: it throws, and the caller logs it
  const none = apnsSender({
    keys: async () => null,
    teamId: "T",
    topic: "x",
    transport: async () => answer,
  });
  await assert.rejects(none.send({ token: TOKEN_A, text: "x", pitch: CODE }));
});

test("watchFromEnv: off without the accounts table, no Apple pushes without team and topic", () => {
  assert.equal(watchFromEnv({}), null);
  const w = watchFromEnv({ ACCOUNTS_TABLE: "t" }, { client: {} });
  assert.ok(w.store);
  assert.equal(w.apns, null);
  const on = watchFromEnv(
    { ACCOUNTS_TABLE: "t", APNS_TEAM_ID: "T", APNS_TOPIC: "x" },
    { client: {}, read: () => async () => null, transport: async () => ({}) },
  );
  assert.ok(on.apns);
});

test("small helpers: areas, distance, the push's words, names, seat accounts, the proof", () => {
  assert.equal(areaOf(44.98, -93.26), "44:-94");
  assert.equal(areaOf(-0.5, 179.9), "-1:179");
  assert.equal(areaOf(90, 180), "89:-180");
  const around = areasAround(44.98, 179.5);
  assert.equal(around.length, 9);
  assert.ok(around.includes("45:-180") && around.includes("43:178"));
  assert.equal(Math.round(km([45, -93.3], [44.9, -93.5])), 19);
  assert.equal(km([10, 10], [10, 10]), 0);
  assert.equal(
    pushText({ people: 2, name: "Driftwood Cove", level: "club" }),
    "2 players on Driftwood Cove (Club). Tap to join.",
  );
  assert.equal(
    pushText({ people: 1 }),
    "1 player on a pitch you watch. Tap to join.",
  );
  assert.equal(
    pushText({ people: 3, name: "X", level: "kid" }),
    "3 players on X. Tap to join.",
  );
  // the engine's pitch names (2.1, every one pitch-names.json lists), and a team name
  // from a page before them; never anything else
  for (const n of ["Driftwood Cove", "Frostbite Flats", "Crater Nine"])
    assert.ok(pitchNameValid(NAMES, n), n);
  assert.ok(pitchNameValid(NAMES, PITCH_NAME));
  assert.ok(!pitchNameValid(NAMES, "Chalk Lane"), "a pair never made");
  assert.ok(!pitchNameValid(NAMES, "Driftwood Flats"), "words from two scenes");
  assert.ok(!pitchNameValid(NAMES, "Sapling Meadow"), "a house pitch's own");
  assert.ok(!pitchNameValid(NAMES, "Brave Kings Hill"));
  assert.ok(!pitchNameValid(NAMES, null));
  assert.equal(PITCH_NAME_LIST.engine, "3.2.0");
  assert.deepEqual(seatAccounts({}), []);
  assert.deepEqual(seatAccounts({ accounts: null }), []);
  // the cards' shape (push.mjs accountsOf): each account once, empty seats left out
  assert.deepEqual(
    seatAccounts({
      accounts: {
        A: ["AAAAAAAAAAAAAAAA", null, "x"],
        B: ["AAAAAAAAAAAAAAAA", 3, "BBBBBBBBBBBBBBBB"],
      },
    }),
    ["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB"],
  );
  // a bare list is not the pitch's shape
  assert.deepEqual(seatAccounts({ accounts: ["AAAAAAAAAAAAAAAA"] }), []);
  // the proof the device makes and the commitment the pitch server sends
  assert.match(PROOF, /^[0-9a-f]{64}$/);
  assert.notEqual(makerCommitment(PROOF), PROOF);
  assert.notEqual(makerProof(OTHER, KEY), PROOF);
});
