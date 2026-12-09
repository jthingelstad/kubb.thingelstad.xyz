// The api function (backend/api): the pitch server's signed pushes and the plain HTTPS
// calls, over the memory store and over the DynamoDB store on a fake table (the same
// conditions as AWS evaluates them), and what the pitch pages and the reel function read
// of its records.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import {
  LIMITS,
  ORIGIN_HEADER,
  asciiJson,
  capsFromEnv,
  newPitchCode,
  originAllowed,
  originKeyMatches,
  shareProblem,
} from "../../backend/api/checks.mjs";
import { ShareBusy, VERIFY_TRIES, createApi } from "../../backend/api/core.mjs";
import { dynamoStore } from "../../backend/api/dynamo-store.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  cachedSecret,
  fromEvent,
  makeHandler,
  originGate,
  pushSecrets,
} from "../../backend/api/handler.mjs";
import {
  matchInfo,
  mergeState,
  pushKey,
  readPush,
  sign,
  signatureValid,
  accountsOf,
  withSnap,
} from "../../backend/api/push.mjs";
import {
  memoryRecords,
  replayKey,
  s3Pushes,
} from "../../backend/api/records.mjs";
import {
  pitchState,
  previewOf,
  readPitch,
} from "../../backend/pages/pitch.mjs";
import { reelStore } from "../../backend/reels/aws.mjs";
import { checkShare as realCheck } from "../../backend/reels/check.mjs";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/reel/solo.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };
import { fakeDynamo } from "./fake-dynamo.mjs";
import { ERROR_LIMITS } from "../../src/net/errors.js";
import { REPLAY_MS } from "../../src/replay/window.js";

const SECRET = "a-test-secret-and-nothing-more";
const T0 = Date.UTC(2026, 10, 21, 18, 0, 0);
const MADE = T0 - 60_000;
const CODE = "abcdefgh23";
const ORIGIN = "https://throwingwood.com";
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MINOR = ENGINE.split(".").slice(0, 2).join(".");

const REPLAY = JSON.parse(
  fs.readFileSync("tests/fixtures/replay-north-south.json", "utf8"),
);
// captured with typed names (North, South); a pitch's match now carries generated ones,
// so its sides are renamed here, in memory, as the replay fixture's are
const IN_PLAY = (() => {
  const s = JSON.parse(
    fs.readFileSync("tests/fixtures/snap-in-play.json", "utf8"),
  );
  s.save.game.teams.A.name = "Mighty Maple";
  s.save.game.teams.B.name = "Lucky Larch";
  return JSON.stringify(s);
})();
// the start info a host sends with a match (the replay's own fields, as the client will)
const META = {
  v: REPLAY.v,
  setup: REPLAY.setup,
  engine: REPLAY.engine,
  players: REPLAY.players,
  cpu: REPLAY.cpu,
};
const STORES = ["memory", "dynamo"];

test("the client and signed receiver each serve their own routes", async () => {
  const web = harness("memory", { routes: "site" });
  const pushes = harness("memory", { routes: "push" });
  for (const prefix of ["", "/api"]) {
    assert.equal((await web.call("POST", prefix + "/push")).status, 404);
    assert.equal((await pushes.call("OPTIONS", prefix + "/share")).status, 404);
    assert.equal((await web.call("OPTIONS", prefix + "/replay")).status, 204);
    assert.equal((await pushes.call("GET", prefix + "/push")).status, 405);
  }
  assert.throws(
    () => harness("memory", { routes: "unknown" }),
    /Unknown API routes/,
  );
});

function harness(kind = "memory", over = {}) {
  let t = T0;
  const now = () => t;
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store = fake
    ? dynamoStore({ client: fake, table: "rooms", now })
    : memoryStore({ now });
  const records = memoryRecords();
  const logs = [];
  const started = [];
  // API.md "Verified results": the asks this function makes of itself, and the
  // renderer's verdict (the match replays, unless a test says otherwise)
  const verifies = [];
  const verdicts = [];
  const secrets = { value: SECRET, reads: 0 };
  const api = createApi({
    store,
    recordPush: records.recordPush,
    keepReport: records.keepReport,
    recordGame: records.recordGame,
    backupReplay: records.backupReplay,
    startReel: async (job) => started.push(job),
    startVerify: async (job) => verifies.push(job),
    verifyMatch: async (data) => {
      verdicts.push(data);
      return { ok: true, engine: MINOR };
    },
    reelEngines: [MINOR, "0.9"],
    secret: async (opts = {}) => {
      secrets.reads++;
      return typeof secrets.value === "function"
        ? secrets.value(opts)
        : secrets.value;
    },
    origins: [ORIGIN, "http://localhost"],
    now,
    log: (e) => logs.push(e),
    ...over,
  });
  const call = async (
    method,
    path,
    { body = "", headers = {}, query = "" } = {},
  ) => {
    const res = await api.handle({
      method,
      path,
      query: new URLSearchParams(query),
      headers,
      body: Buffer.isBuffer(body)
        ? body
        : Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  };
  const push = (env, headers = env.headers) =>
    call("POST", "/push", { body: env.raw, headers });
  const post = (path, body, headers = {}) =>
    call("POST", path, { body, headers });
  const replay = async (code = CODE) =>
    (await call("GET", "/replay", { query: `pitch=${code}` })).json;
  // what the pitch pages read: GetItem with the fields named, as backend/pages/main.mjs
  const item = async (pk, sk, fields) => {
    if (!fake) throw new Error("the pages read DynamoDB");
    const { Item } = await fake.send(
      new GetCommand({
        TableName: "rooms",
        Key: { pk, sk },
        ProjectionExpression: fields.map((_, i) => `#f${i}`).join(", "),
        ExpressionAttributeNames: Object.fromEntries(
          fields.map((f, i) => [`#f${i}`, f]),
        ),
      }),
    );
    return Item && Item.exp > t / 1000 ? Item : null;
  };
  // runs each ask made so far, as Lambda would (one at a time)
  const verifyAll = async () => {
    const out = [];
    while (verifies.length) out.push(await api.verify(verifies.shift()));
    return out;
  };
  return {
    api,
    store,
    fake,
    records,
    logs,
    started,
    verifies,
    verdicts,
    verifyAll,
    secrets,
    call,
    push,
    post,
    replay,
    item,
    tick: (ms) => (t += ms),
    now,
  };
}

// ---------- what a pitch sends ----------

function envelope(
  topic,
  body,
  { pitch = CODE, made = MADE, secret = SECRET, dev } = {},
) {
  const k =
    topic === "start"
      ? `start:${body.n}`
      : topic === "act"
        ? `act:${body.n}:${body.seq}`
        : topic === "open"
          ? "open"
          : `keep:${body.n}`;
  const raw = Buffer.from(
    JSON.stringify({
      v: 1,
      pitch,
      made,
      k,
      topic,
      sent: T0,
      ...(dev !== undefined ? { dev } : {}),
      body: { pitch, ...body },
    }),
  );
  return {
    raw,
    k,
    headers: {
      "content-type": "application/json",
      "x-pitch-scope": "production",
      "x-pitch-signature": sign(raw, secret),
      "idempotency-key": `${pitch}:${made}:${k}`,
    },
  };
}

const start = (n = 1, opts = {}, meta = META) =>
  envelope(
    "start",
    { n, m: 1, ts: T0, v: 1, doc: {}, meta, h0: REPLAY.h0, snap: IN_PLAY },
    opts,
  );
const act = (
  n,
  seq,
  { over = false, snap = IN_PLAY, h = `h${seq}`, ...opts } = {},
) =>
  envelope(
    "act",
    {
      n,
      id: "m-x",
      seq,
      m: 1,
      a: { type: "throw" },
      h,
      s: 1,
      ts: T0,
      over,
      snap,
    },
    opts,
  );
const keep = (n, log = REPLAY.log, opts = {}, meta = META) =>
  envelope(
    "keep",
    {
      n,
      at: opts.at ?? T0,
      started: T0 - 1000,
      meta,
      h0: REPLAY.h0,
      log: log.map((e, i) => ({ a: e.a, h: e.h, ts: i })),
    },
    opts,
  );

// The whole fixture match as a pitch pushes it: its start, each action (the last one
// over, with the final snapshot), and its kept replay.
function matchPushes({ n = 1, ...opts } = {}) {
  const last = REPLAY.log.length;
  return {
    start: start(n, opts),
    acts: REPLAY.log.map((e, i) =>
      act(n, i + 1, {
        h: e.h,
        over: i + 1 === last,
        snap: i + 1 === last ? REPLAY.snap : IN_PLAY,
        ...opts,
      }),
    ),
    keep: keep(n, REPLAY.log, opts),
  };
}

// the fixture as served: the start info, the log with each action's ts, the final snapshot
const served = (r) => ({
  ...r,
  log: r.log.map(({ a, h }) => ({ a, h })),
});

// ---------- the signature ----------

test("the signature: HMAC-SHA256 of the raw bytes, compared in constant time, before parsing", async () => {
  const raw = Buffer.from('{"v":1}');
  const good = sign(raw, SECRET);
  assert.match(good, /^sha256=[0-9a-f]{64}$/);
  assert.equal(signatureValid(raw, good, SECRET), true);
  assert.equal(signatureValid(Buffer.from('{"v":2}'), good, SECRET), false);
  assert.equal(signatureValid(raw, good, "another secret"), false);
  assert.equal(signatureValid(raw, good.toUpperCase(), SECRET), false);
  assert.equal(signatureValid(raw, good.slice(0, -2), SECRET), false);
  assert.equal(
    signatureValid(raw, good.replace("sha256=", "sha1="), SECRET),
    false,
  );
  assert.equal(signatureValid(raw, undefined, SECRET), false);
  assert.equal(signatureValid(raw, good, ""), false);
  assert.equal(signatureValid(raw, good, null), false);
});

for (const kind of STORES)
  test(`${kind}: a push is taken only signed with the secret; a tampered body is refused and nothing is kept`, async () => {
    const h = harness(kind);
    const ok = start();
    // the same bytes with one changed, under the original signature
    const tampered = Buffer.from(ok.raw);
    const at = tampered.indexOf("Mighty");
    tampered[at] = "S".charCodeAt(0);
    const bad = await h.push({ ...ok, raw: tampered });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, "bad-signature");
    // no header, a header from another secret, a header of another shape
    for (const headers of [
      { "idempotency-key": ok.headers["idempotency-key"] },
      {
        ...ok.headers,
        "x-pitch-signature": start(1, { secret: "wrong" }).headers[
          "x-pitch-signature"
        ],
      },
      { ...ok.headers, "x-pitch-signature": "sha256=zz" },
    ])
      assert.equal((await h.push(ok, headers)).status, 401);
    // unsigned text that is not even JSON is refused for its signature, not parsed
    const junk = await h.push({ raw: Buffer.from("{not json"), headers: {} });
    assert.equal(junk.status, 401);
    assert.equal(h.records.kept.size, 0);
    assert.equal(await h.store.getState(CODE), null);
    // signed, it is taken
    const good = await h.push(ok);
    assert.equal(good.status, 200);
    assert.deepEqual(good.json, { ok: true });
    assert.equal(h.records.kept.size, 1);
  });

test("no secret configured: pushes are unavailable (503), so the pitch keeps them", async () => {
  const h = harness();
  h.secrets.value = null;
  const res = await h.push(start());
  assert.equal(res.status, 503);
  assert.equal(h.records.kept.size, 0);
});

test("a warm cache rotates on ordinary traffic, coalesces reads and fails closed with backoff", async () => {
  let t = 0,
    reads = 0;
  let release;
  const secret = cachedSecret({
    now: () => t,
    refreshMs: 50,
    retryMs: 10,
    read: () => {
      reads++;
      return new Promise((resolve, reject) => {
        release = { resolve, reject };
      });
    },
  });
  async function batch(settle, expected, count) {
    const callers = [secret(), secret({ fresh: true }), secret()];
    assert.equal(reads, count);
    settle();
    assert.deepEqual(await Promise.all(callers), [
      expected,
      expected,
      expected,
    ]);
  }
  await batch(() => release.reject(new Error("initial outage")), null, 1);
  t = 9;
  await batch(() => {}, null, 1);
  t = 10;
  await batch(() => release.resolve("first"), "first", 2);
  t = 59;
  await batch(() => {}, "first", 2);
  t = 60;
  await batch(() => release.resolve("second"), "second", 3);
  t = 110;
  await batch(() => release.reject(new Error("outage")), null, 4);
  t = 119;
  await batch(() => {}, null, 4);
  t = 120;
  await batch(() => release.resolve(""), null, 5);
  t = 130;
  await batch(() => release.resolve("restored"), "restored", 6);
});

test("rotation stops an old signer on its next push after expiry", async () => {
  let t = 0;
  let current = "first";
  const h = harness("memory", {
    secret: cachedSecret({
      now: () => t,
      refreshMs: 50,
      read: async () => current,
    }),
  });
  const signed = (n, key) => start(n, { secret: key });
  assert.equal((await h.push(signed(1, "first"))).status, 200);
  current = "second";
  t = 50;
  assert.equal((await h.push(signed(2, "first"))).status, 401);
  assert.equal((await h.store.getState(CODE)).n, 1);
  assert.equal((await h.push(signed(2, "second"))).status, 200);
  current = null;
  t = 100;
  assert.equal((await h.push(signed(3, "second"))).status, 503);
  assert.equal((await h.store.getState(CODE)).n, 2);
});

// 2026-12-02: the dev Worker and the shared legacy key are retired. Only the
// production Worker's scoped key is taken; any other scope, or none, is refused before
// a key is read, and the old keys authorize nothing even where they are configured.
test("only the production Worker's scoped key authorizes a push", async () => {
  const read = (id) => async () => "test-key-" + id;
  const config = {
    PUSH_PROD_SECRET_ARN: "prod",
    // what the stack held before the removal: no longer read by the function
    PUSH_DEV_SECRET_ARN: "dev",
    PUSH_SECRET_ARN: "old",
  };
  const send = (h, scope, key, dev) => {
    const env = start(1, { secret: "test-key-" + key, dev });
    if (scope === undefined) delete env.headers["x-pitch-scope"];
    else env.headers["x-pitch-scope"] = scope;
    return h.push(env);
  };
  const h = harness("memory", { secret: pushSecrets(config, read) });
  for (const [scope, key, dev] of [
    [undefined, "old", undefined],
    [undefined, "old", true],
    [undefined, "prod", undefined],
    ["dev", "dev", true],
    ["dev", "dev", undefined],
    ["dev", "prod", undefined],
    ["production", "dev", undefined],
    ["production", "old", undefined],
    ["legacy", "old", undefined],
    ["unexpected", "prod", undefined],
  ])
    assert.equal(
      (await send(h, scope, key, dev)).status,
      401,
      `${scope} ${key}`,
    );
  // a production signature over the retired dev mark is a message this function
  // cannot read, and is not taken
  assert.equal((await send(h, "production", "prod", true)).status, 400);
  assert.equal(h.records.kept.size, 0);
  assert.equal(await h.store.getState(CODE), null);
  assert.equal((await send(h, "production", "prod")).status, 200);
  assert.ok(await h.store.getState(CODE));
  assert.deepEqual(
    h.logs.filter((l) => l.event === "push").map((l) => l.scope),
    ["production"],
  );
  // without the production key configured, nothing is taken
  const none = harness("memory", { secret: pushSecrets({}, read) });
  assert.equal((await send(none, "production", "prod")).status, 503);
});

// ---------- what a push must be ----------

test("a signed push this function cannot read is a 400, so the pitch keeps it until fixed", async () => {
  const h = harness();
  const ok = start();
  const env = JSON.parse(ok.raw);
  const resign = (value, key = ok.headers["idempotency-key"]) => {
    const raw = Buffer.from(JSON.stringify(value));
    return {
      raw,
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": key,
      },
    };
  };
  const cases = [
    resign(env, `${CODE}:${MADE}:start:2`), // the header names another push
    resign({ ...env, k: "start:9" }, `${CODE}:${MADE}:start:9`), // the key is not the body's
    resign({ ...env, body: { ...env.body, pitch: "zzzzzzzz" } }), // another pitch's body
    resign({ ...env, v: 2 }),
    resign({ ...env, topic: "lobby" }),
    resign({ ...env, made: 0 }, `${CODE}:0:start:1`),
    resign({
      ...env,
      body: { ...env.body, snap: "x".repeat(LIMITS.snapBytes + 1) },
    }),
    resign({
      ...env,
      body: { ...env.body, meta: { big: "x".repeat(LIMITS.metaBytes) } },
    }),
  ];
  for (const c of cases) {
    const res = await h.push(c);
    assert.equal(res.status, 400, c.raw.toString().slice(0, 80));
    assert.equal(res.json.error, "bad-message");
  }
  const noCode = resign(
    { ...env, pitch: "NOT-A-CODE" },
    `NOT-A-CODE:${MADE}:start:1`,
  );
  assert.equal((await h.push(noCode)).status, 400);
  assert.equal(h.records.kept.size, 0);
  // a kept replay over the limit is never keepable: taken (200), so it stops coming
  const long = await h.push(keep(1, Array(LIMITS.logMax).fill(REPLAY.log[0])));
  assert.equal(long.status, 200);
  assert.deepEqual(long.json, { ok: true, kept: false, why: "too-long" });
});

test("a recorded push lands on one key per (pitch, made, n, seq), gzipped as it came", async () => {
  const h = harness();
  const s = start();
  const a = act(1, 7);
  await h.push(s);
  await h.push(a);
  const key = `games/pitch/${CODE}/${String(MADE).padStart(13, "0")}/0001-000007.json.gz`;
  assert.deepEqual(
    [...h.records.kept.keys()],
    [
      `games/pitch/${CODE}/${String(MADE).padStart(13, "0")}/0001-000000.json.gz`,
      key,
    ],
  );
  assert.deepEqual(h.records.kept.get(key), a.raw);
  assert.equal(
    pushKey({ pitch: CODE, made: MADE, topic: "act", body: { n: 1, seq: 7 } }),
    key,
  );
  // on S3: a conditional put, a 412 is "had", and only under games/pitch/
  const sent = [];
  const record = s3Pushes({
    bucket: "games",
    client: {
      async send(cmd) {
        sent.push(cmd.input);
        if (sent.length > 1) {
          const e = new Error("PreconditionFailed");
          e.$metadata = { httpStatusCode: 412 };
          throw e;
        }
        return {};
      },
    },
  });
  assert.equal(await record({ key, raw: a.raw }), "kept");
  assert.equal(await record({ key, raw: a.raw }), "had");
  assert.equal(sent[0].IfNoneMatch, "*");
  assert.equal(sent[0].Bucket, "games");
  assert.deepEqual(gunzipSync(sent[0].Body), a.raw);
  await assert.rejects(record({ key: "reports/x", raw: a.raw }));
});

// ---------- duplicates ----------

for (const kind of STORES)
  test(`${kind}: a push sent again is answered 200 and kept once`, async () => {
    const h = harness(kind);
    const { start: s, acts, keep: k } = matchPushes();
    assert.deepEqual((await h.push(s)).json, { ok: true });
    assert.deepEqual((await h.push(s)).json, { ok: true, duplicate: true });
    await h.push(acts[0]);
    const before = await h.store.getState(CODE);
    const again = await h.push(acts[0]);
    assert.equal(again.status, 200);
    assert.equal(again.json.duplicate, true);
    assert.equal(h.records.kept.size, 2);
    assert.deepEqual(
      await h.store.getState(CODE),
      before,
      "the state is not written again",
    );
    for (const a of acts.slice(1)) await h.push(a);
    assert.deepEqual((await h.push(k)).json, { ok: true });
    const kept = await h.replay();
    assert.deepEqual((await h.push(k)).json, { ok: true, duplicate: true });
    assert.deepEqual((await h.push(acts.at(-1))).json, {
      ok: true,
      duplicate: true,
    });
    assert.deepEqual(await h.replay(), kept);
    // the start, each action and the replay's backup, once each
    assert.equal(h.records.kept.size, 2 + acts.length);
    if (kind === "memory") {
      assert.equal(h.store.writes.state, 1 + acts.length);
      assert.equal(h.store.writes.replay, 2);
    }
  });

// ---------- replay backups ----------

for (const kind of STORES)
  test(`${kind}: a kept replay is backed up to the games bucket once, the replay the engine plays`, async () => {
    const h = harness(kind);
    const { start: s, acts, keep: k } = matchPushes();
    await h.push(s);
    for (const a of acts) await h.push(a);
    await h.push(k);
    await h.push(k);
    const { made } = JSON.parse(k.raw);
    const key = replayKey({ code: CODE, made, n: 1 });
    assert.equal(
      key,
      `replays/${CODE}/${String(made).padStart(13, "0")}/0001.json.gz`,
    );
    const backups = [...h.records.kept.keys()].filter((x) =>
      x.startsWith("replays/"),
    );
    assert.deepEqual(backups, [key]);
    const b = JSON.parse(h.records.kept.get(key));
    assert.equal(b.code, CODE);
    assert.equal(b.made, made);
    assert.equal(b.n, 1);
    assert.equal(b.v, T0);
    assert.deepEqual(b.replay.h0, REPLAY.h0);
    assert.deepEqual(
      b.replay.log.map(({ a, h }) => ({ a, h })),
      REPLAY.log.map(({ a, h }) => ({ a, h })),
    );
    assert.equal(b.hash, (await h.replay()).replay.hash ?? null);
  });

for (const kind of STORES)
  test(`${kind}: a replay that cannot be backed up is not kept, and the pitch sends it again`, async () => {
    let fail = true;
    const records = memoryRecords();
    const h = harness(kind, {
      backupReplay: async (entry) => {
        if (fail) throw new Error("S3 is away");
        return records.backupReplay(entry);
      },
    });
    const { start: s, acts, keep: k } = matchPushes();
    await h.push(s);
    for (const a of acts) await h.push(a);
    const refused = await h.push(k);
    assert.equal(refused.status, 500);
    assert.equal(
      (await h.replay()).replay,
      null,
      "no replay without its backup",
    );
    fail = false;
    assert.deepEqual((await h.push(k)).json, { ok: true });
    assert.ok((await h.replay()).replay);
    assert.equal(records.kept.size, 1);
  });

for (const kind of STORES)
  test(`${kind}: a shared match is backed up under its code; a backup that fails still answers the share`, async () => {
    const h = harness(kind, { checkShare: async () => checkedShare() });
    const { code } = (await h.post("/share", { g: SHARE })).json;
    const backups = [...h.records.kept.keys()].filter((x) =>
      x.startsWith("replays/"),
    );
    assert.equal(backups.length, 1);
    assert.match(
      backups[0],
      new RegExp(`^replays/${code}/\\d{13}/0001\\.json\\.gz$`),
    );
    assert.equal(JSON.parse(h.records.kept.get(backups[0])).code, code);

    const away = harness(kind, {
      checkShare: async () => checkedShare(),
      backupReplay: async () => {
        throw new Error("S3 is away");
      },
    });
    const got = await away.post("/share", { g: SHARE });
    assert.equal(got.status, 200);
    assert.ok(got.json.code);
    assert.ok(
      away.logs.some((l) => l.event === "error" && l.error === "share backup"),
    );
  });

// ---------- out of order ----------

for (const kind of STORES)
  test(`${kind}: a whole match pushed in order is served as the engine's replay, final snapshot and all`, async () => {
    const h = harness(kind);
    const { start: s, acts, keep: k } = matchPushes();
    await h.push(s);
    for (const a of acts) assert.equal((await h.push(a)).status, 200);
    // over, not yet kept: no replay to serve
    assert.deepEqual(await h.replay(), {
      pitch: CODE,
      v: 0,
      at: null,
      sealed: false,
      games: [],
      replay: null,
    });
    await h.push(k);
    const got = await h.replay();
    assert.equal(got.v, T0);
    assert.equal(got.at, T0);
    assert.equal(got.sealed, false);
    assert.deepEqual(served(got.replay), served(REPLAY));
    assert.equal(got.replay.hash, REPLAY.log.at(-1).h);
    const state = await h.store.getState(CODE);
    assert.equal(state.over, true);
    assert.equal(state.seq, acts.length);
    assert.equal(state.snap, REPLAY.snap);
    assert.equal(
      state.exp,
      Math.floor(T0 / 1000) + LIMITS.keepTtl,
      "a finished pitch lives a year",
    );
  });

for (const kind of STORES)
  test(`${kind}: pushes in any order: the start after the first actions, the keep before the end`, async () => {
    const h = harness(kind);
    const { start: s, acts, keep: k } = matchPushes();
    // the keep first, then the actions backwards, then the start
    await h.push(k);
    assert.equal((await h.replay()).replay, null, "half a replay is none");
    for (const a of [...acts].reverse())
      assert.equal((await h.push(a)).status, 200);
    let state = await h.store.getState(CODE);
    assert.equal(
      state.seq,
      acts.length,
      "an earlier action never moves the state back",
    );
    assert.equal(state.over, true);
    assert.equal(state.names, null);
    await h.push(s);
    state = await h.store.getState(CODE);
    assert.deepEqual(
      state.names,
      { A: "Mighty Maple", B: "Lucky Larch" },
      "the late start adds the names",
    );
    assert.equal(state.seq, acts.length);
    assert.equal(state.snap, REPLAY.snap, "and moves nothing back");
    assert.deepEqual(served((await h.replay()).replay), served(REPLAY));
  });

for (const kind of STORES)
  test(`${kind}: a rematch moves the state on and keeps the last replay until its own is in`, async () => {
    const h = harness(kind);
    const one = matchPushes({ n: 1 });
    for (const p of [one.start, ...one.acts, one.keep]) await h.push(p);
    const first = await h.replay();
    // match 2 starts and is played a little
    await h.push(start(2));
    await h.push(act(2, 1));
    const state = await h.store.getState(CODE);
    assert.equal(state.n, 2);
    assert.equal(state.over, false);
    assert.equal(
      state.exp,
      Math.floor(T0 / 1000) + LIMITS.pitchTtl,
      "48 hours while in play",
    );
    assert.deepEqual(await h.replay(), first);
    // a late action of match 1 changes nothing
    assert.deepEqual((await h.push(act(1, 999))).json, { ok: true });
    assert.equal((await h.store.getState(CODE)).n, 2);
    // match 2 ends: its keep, then its last action
    h.tick(60_000);
    await h.push(keep(2, REPLAY.log.slice(0, 2), { at: T0 + 60_000 }));
    assert.deepEqual(
      await h.replay(),
      first,
      "its own replay is not whole yet",
    );
    await h.push(act(2, 2, { over: true, snap: REPLAY.snap }));
    const second = await h.replay();
    assert.equal(second.v, T0 + 60_000);
    assert.equal(second.replay.n, 2);
    assert.equal(second.replay.log.length, 2);
    // match 1's keep again, late: never over a later match's
    assert.deepEqual((await h.push(one.keep)).json, {
      ok: true,
      duplicate: true,
    });
    assert.deepEqual(await h.replay(), second);
  });

// API.md "Verified results": once both halves of a finished match are in, the push
// function asks itself to play the match again on its own engine (the renderer does it);
// the verdict goes on the match's records, and only a verified result is shown.
for (const kind of STORES)
  test(`${kind}: a finished match is verified once, and its result shown only then`, async () => {
    const h = harness(kind);
    const m = matchPushes();
    await h.push(m.start);
    for (const p of m.acts) await h.push(p);
    assert.equal(h.verifies.length, 0, "not whole until its replay is kept");
    await h.push(m.keep);
    assert.deepEqual(h.verifies, [{ pitch: CODE, made: MADE, n: 1 }]);
    // the push sent again asks again while there is no verdict
    await h.push(m.keep);
    assert.equal(h.verifies.length, 2);
    const [first] = await h.verifyAll();
    assert.deepEqual(first, { verify: "ok" });
    assert.equal(h.verdicts.length, 1, "the renderer asked once");
    // the renderer got the kept replay with its final snapshot
    assert.equal(JSON.parse(h.verdicts[0]).snap, REPLAY.snap);
    const game = await h.store.getGame(CODE, 1);
    assert.deepEqual(game.checked, { v: game.v, ok: true });
    assert.equal(
      h.logs
        .filter((l) => l.event === "verify")
        .map((l) => l.verify)
        .join(),
      "ok,had",
    );
    const line = h.logs.find((l) => l.event === "verify");
    assert.deepEqual(Object.keys(line).sort(), [
      "engine",
      "event",
      "made",
      "ms",
      "n",
      "pitch",
      "verify",
    ]);
    assert.ok(
      !JSON.stringify(h.logs.filter((l) => l.event === "verify")).includes(
        "Maple",
      ),
      "a verdict's log names no one",
    );
    // verified: no more asks; the list shows the winner
    await h.push(m.keep);
    assert.equal(h.verifies.length, 0);
    assert.equal((await h.replay()).games[0].winner, "B");
    if (kind === "dynamo") {
      // what the pitch pages read
      const s = pitchState(await readPitch(h.item, CODE));
      assert.equal(s.verified, true);
      assert.equal(s.winner, "B");
    }
  });

for (const kind of STORES)
  test(`${kind}: a match that does not replay, or on an engine not carried, shows no winner`, async () => {
    for (const [over, step, asked] of [
      [
        {
          verifyMatch: async () => ({
            ok: false,
            why: "does-not-replay",
            step: "snap",
          }),
        },
        "snap",
        true,
      ],
      [{ reelEngines: ["0.9"] }, "engine", false],
    ]) {
      let renderer = 0;
      const h = harness(kind, {
        ...over,
        ...(over.verifyMatch
          ? {
              verifyMatch: async (d) => {
                renderer++;
                return over.verifyMatch(d);
              },
            }
          : {}),
      });
      const m = matchPushes();
      for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
      const [out] = await h.verifyAll();
      assert.equal(
        out.verify,
        step === "engine" ? "engine" : "does-not-replay",
      );
      assert.equal(renderer > 0, asked);
      const log = h.logs.find((l) => l.event === "verify");
      assert.equal(log.step, step);
      const game = await h.store.getGame(CODE, 1);
      assert.deepEqual(game.checked, { v: game.v, ok: false });
      // the verdict is kept: the push sent again does not ask again
      await h.push(m.keep);
      assert.equal(h.verifies.length, 0);
      const listed = (await h.replay()).games[0];
      assert.equal(listed.winner, null);
      assert.equal(listed.turn, null);
      // past the replay window, the result has no winner
      h.tick(REPLAY_MS + 1);
      const past = await h.replay();
      assert.equal(past.expired, true);
      assert.equal(past.result.winner, null);
      assert.equal(past.result.turn, null);
      assert.deepEqual(past.result.teams, {
        A: "Mighty Maple",
        B: "Lucky Larch",
      });
      if (kind === "dynamo") {
        const s = pitchState(await readPitch(h.item, CODE));
        assert.equal(s.verified, false);
        assert.equal(s.winner, null);
        assert.match(previewOf(s).description, /^The match is over\./);
      }
    }
  });

test("verify: what may pass on a second try throws (Lambda tries again); the rest is said and done", async () => {
  // the renderer busy
  const busy = harness("memory", {
    verifyMatch: async () => {
      throw new ShareBusy("no time left");
    },
  });
  const m = matchPushes();
  for (const p of [m.start, ...m.acts, m.keep]) await busy.push(p);
  // asked again later, a fresh invocation, up to VERIFY_TRIES; the last one throws
  const job = busy.verifies.shift();
  assert.deepEqual(await busy.api.verify(job), { verify: "busy" });
  assert.deepEqual(busy.verifies, [
    { pitch: CODE, made: MADE, n: 1, tries: 2 },
  ]);
  await assert.rejects(
    busy.api.verify({ ...job, tries: VERIFY_TRIES }),
    ShareBusy,
  );
  assert.equal((await busy.store.getGame(CODE, 1)).checked ?? null, null);
  // anything else the renderer throws: Lambda's own retry
  const failing = harness("memory", {
    verifyMatch: async () => {
      throw new Error("the renderer failed");
    },
  });
  for (const p of [m.start, ...m.acts, m.keep]) await failing.push(p);
  await assert.rejects(failing.api.verify(failing.verifies[0]), /failed/);
  assert.equal(failing.verifies.length, 1, "not asked again by itself");
  // the list of games without the match's line yet
  const { store } = harness("memory");
  const unlisted = harness("memory", {
    store: { ...store, putChecked: async () => "unlisted" },
  });
  const h = harness("memory");
  for (const p of [m.start, ...m.acts, m.keep]) await unlisted.push(p);
  await assert.rejects(unlisted.api.verify(unlisted.verifies[0]), /not on/);
  // a bad job, a match not whole, a later pitch's match: said, nothing written
  assert.deepEqual(await h.api.verify(null), { verify: "bad-job" });
  assert.deepEqual(await h.api.verify({ pitch: "NOPE", made: 1, n: 1 }), {
    verify: "bad-job",
  });
  assert.deepEqual(await h.api.verify({ pitch: CODE, made: MADE, n: 1 }), {
    verify: "not-whole",
  });
  for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
  assert.deepEqual(await h.api.verify({ pitch: CODE, made: MADE + 1, n: 1 }), {
    verify: "not-whole",
  });
  // no renderer: no verdicts at all
  const none = harness("memory", { startVerify: null, verifyMatch: null });
  for (const p of [m.start, ...m.acts, m.keep]) await none.push(p);
  assert.deepEqual(await none.api.verify({ pitch: CODE, made: MADE, n: 1 }), {
    verify: "unavailable",
  });
});

for (const kind of STORES)
  test(`${kind}: each match keeps its own replay, served by its number`, async () => {
    const h = harness(kind);
    const game = async (n) =>
      (
        await h.call("GET", "/replay", {
          query: `pitch=${CODE}&n=${n}`,
        })
      ).json;
    const one = matchPushes({ n: 1 });
    for (const p of [one.start, ...one.acts, one.keep]) await h.push(p);
    // its result not verified yet: no winner on its line
    assert.deepEqual(
      (await h.replay()).games.map((l) => [l.winner, l.turn]),
      [[null, null]],
    );
    await h.verifyAll();
    const first = await h.replay();
    assert.deepEqual(await game(1), first);
    const line1 = {
      n: 1,
      v: first.v,
      winner: "B",
      turn: 18,
      names: { A: "Mighty Maple", B: "Lucky Larch" },
    };
    assert.deepEqual(first.games, [line1]);
    assert.deepEqual(await game(2), {
      pitch: CODE,
      v: 0,
      at: null,
      sealed: false,
      games: [line1],
      replay: null,
    });
    h.tick(60_000);
    await h.push(start(2));
    await h.push(keep(2, REPLAY.log.slice(0, 2), { at: T0 + 60_000 }));
    await h.push(act(2, 2, { over: true, snap: REPLAY.snap }));
    const second = await h.replay();
    assert.equal(second.replay.n, 2);
    // the last is game 2; game 1 is still there under its number, and both listed
    assert.deepEqual(
      second.games.map((g) => [g.n, g.v]),
      [
        [1, first.v],
        [2, T0 + 60_000],
      ],
    );
    assert.deepEqual(await game(2), second);
    assert.deepEqual((await game(1)).replay, first.replay);
    assert.deepEqual((await game(1)).games, second.games);
    for (const bad of ["0", "x", "10000", "1.5"])
      assert.equal(
        (await h.call("GET", "/replay", { query: `pitch=${CODE}&n=${bad}` }))
          .status,
        400,
        bad,
      );
  });

// Codex on PR #97: pushes of matches in a row cross. Match 1's last action, then match
// 2's, then match 1's late keep: match 1's replay is whole, and stays when match 2's keep
// is too long to keep. Then match 2 is never whole, and nothing of match 1 is left over.
for (const kind of STORES)
  test(`${kind}: halves of matches in a row may cross; each match's replay is made whole`, async () => {
    const h = harness(kind);
    const one = matchPushes({ n: 1 });
    await h.push(one.start);
    for (const p of one.acts) await h.push(p);
    await h.push(start(2));
    await h.push(act(2, 1, { over: true, snap: REPLAY.snap }));
    assert.equal((await h.replay()).replay, null, "neither match whole yet");
    assert.deepEqual((await h.push(one.keep)).json, { ok: true });
    const first = await h.replay();
    assert.equal(first.replay.n, 1);
    assert.deepEqual(served(first.replay), served({ ...REPLAY, n: 1 }));
    // match 2's keep is over the limit: taken, not kept, and match 1's replay stays
    const big = REPLAY.log[0];
    const long = keep(2, Array(LIMITS.logMax).fill(big), { at: T0 + 60_000 });
    assert.equal((await h.push(long)).json.kept, false);
    assert.deepEqual(await h.replay(), first);
    // match 1's half is gone once its replay was made; its pushes again change nothing
    const halves = [...(h.fake ?? h.store).items.keys()].filter((k) =>
      k.includes("|half#"),
    );
    assert.deepEqual(halves, [
      `pitch#${CODE}|half#${String(MADE).padStart(13, "0")}#0002`,
    ]);
    assert.deepEqual((await h.push(one.keep)).json, {
      ok: true,
      duplicate: true,
    });
    assert.deepEqual(await h.replay(), first);
  });

// Codex on PR 269: match 2 made whole before match 1's keep arrives; match 1 still
// gets its own replay and its line, and the pitch's last stays match 2.
for (const kind of STORES)
  test(`${kind}: an earlier game made whole after a later one keeps its own replay`, async () => {
    const h = harness(kind);
    const one = matchPushes({ n: 1 });
    await h.push(one.start);
    for (const p of one.acts) await h.push(p);
    await h.push(start(2));
    await h.push(act(2, 1, { over: true, snap: REPLAY.snap }));
    await h.push(keep(2, REPLAY.log.slice(0, 1), { at: T0 + 60_000 }));
    assert.equal((await h.replay()).replay.n, 2);
    assert.deepEqual((await h.push(one.keep)).json, { ok: true });
    const last = await h.replay();
    assert.equal(last.replay.n, 2, "the last stays the later match");
    assert.deepEqual(
      last.games.map((g) => g.n),
      [1, 2],
    );
    const game1 = (
      await h.call("GET", "/replay", { query: `pitch=${CODE}&n=1` })
    ).json;
    assert.equal(game1.replay.n, 1);
    // match 1's keep again: whole already
    assert.deepEqual((await h.push(one.keep)).json, {
      ok: true,
      duplicate: true,
    });
  });

for (const kind of STORES)
  test(`${kind}: the code wiped and used again starts over; the old pitch's late pushes are ignored`, async () => {
    const h = harness(kind);
    const one = matchPushes();
    for (const p of [one.start, ...one.acts, one.keep]) await h.push(p);
    const made = MADE + 3_600_000;
    await h.push(start(1, { made }));
    let state = await h.store.getState(CODE);
    assert.equal(state.made, made);
    assert.equal(state.seq, 0);
    assert.equal(state.over, false);
    // the old pitch's push, retried late
    await h.push(act(1, 5));
    state = await h.store.getState(CODE);
    assert.equal(state.made, made);
    assert.equal(state.seq, 0);
    // the new pitch's first match ends and replaces the old replay
    await h.push(act(1, 1, { made, over: true, snap: REPLAY.snap }));
    await h.push(keep(1, REPLAY.log.slice(0, 1), { made, at: T0 + 5 }));
    const got = await h.replay();
    assert.equal(got.v, T0 + 5);
    assert.equal(got.replay.log.length, 1);
  });

// The dev Worker's pushes (`dev: true`) were kept apart under games/dev/ until it was
// retired on 2026-12-02. A marked push is refused now, and S3 takes live play's
// prefix only.
for (const kind of STORES)
  test(`${kind}: a push marked dev is refused, and nothing is kept`, async () => {
    const h = harness(kind);
    for (const dev of [true, "yes"]) {
      const opts = { dev };
      for (const p of [
        envelope("open", { host: "Calm Cedar" }, opts),
        start(1, opts),
        act(1, 1, { over: true, snap: IN_PLAY, ...opts }),
        keep(1, REPLAY.log, opts),
      ])
        assert.equal((await h.push(p)).status, 400);
    }
    assert.equal(h.records.kept.size, 0);
    assert.equal(await h.store.getState(CODE), null, "no state");
    assert.ok(!h.logs.some((l) => l.event === "push"));
    const sent = [];
    const record = s3Pushes({
      bucket: "games",
      client: { send: async (cmd) => sent.push(cmd.input) },
    });
    const made = String(MADE).padStart(13, "0");
    const key = `games/pitch/${CODE}/${made}/0001-000000.json.gz`;
    assert.equal(await record({ key, raw: start(1).raw }), "kept");
    await assert.rejects(
      record({
        key: `games/dev/pitch/${CODE}/${made}/0001-000000.json.gz`,
        raw: "{}",
      }),
    );
    await assert.rejects(record({ key: "games/browser/x.json.gz", raw: "{}" }));
  });

test("mergeState: ordered by (made, n, seq), the start being seq 0", () => {
  const p = (topic, made, n, seq, extra = {}) => ({
    topic,
    made,
    n,
    seq,
    snap: `s${made}-${n}-${seq}`,
    hash: `h${seq}`,
    ...extra,
  });
  const s1 = mergeState(null, p("act", 2, 1, 4));
  assert.equal(s1.seq, 4);
  assert.equal(mergeState({ ...s1, rev: 1 }, p("act", 2, 1, 3)), null);
  assert.equal(mergeState({ ...s1, rev: 1 }, p("act", 1, 9, 9)), null);
  assert.equal(mergeState({ ...s1, rev: 1 }, p("act", 2, 0, 9)), null);
  assert.equal(mergeState({ ...s1, rev: 1 }, p("act", 2, 2, 1)).n, 2);
  assert.equal(mergeState({ ...s1, rev: 1 }, p("act", 3, 1, 1)).made, 3);
  const named = mergeState(
    { ...s1, rev: 1, exp: 9 },
    p("start", 2, 1, 0, { meta: META }),
  );
  assert.deepEqual(named.names, { A: "Mighty Maple", B: "Lucky Larch" });
  assert.equal(named.seq, 4);
  assert.equal("rev" in named || "exp" in named, false);
  // nothing new from a start already known
  assert.equal(
    mergeState({ ...named, rev: 2 }, p("start", 2, 1, 0, { meta: META })),
    null,
  );
  // a shared (sealed) state is never replaced
  assert.equal(mergeState({ ...s1, sealed: true }, p("act", 9, 9, 9)), null);
  // the computer's side and level come from the start info
  assert.deepEqual(
    matchInfo({
      cpu: ["B"],
      setup: {
        teams: {
          A: { name: "Oak" },
          B: { name: "Elm", players: [{ level: "pro" }] },
        },
      },
    }),
    { names: { A: "Oak", B: "Elm" }, cpu: "B", level: "pro" },
  );
  // a pitch's empty computer side: the match's `computer` setting, else Club
  const side = (computer) =>
    matchInfo({
      cpu: ["B"],
      setup: {
        ...(computer ? { computer } : {}),
        teams: { A: { name: "Oak" }, B: { name: "Computer", players: [{}] } },
      },
    }).level;
  assert.equal(side("beginner"), "beginner");
  assert.equal(side("pro"), "pro");
  assert.equal(side(undefined), "club");
  assert.equal(side("kid"), null, "a level the engine no longer makes");
  assert.deepEqual(matchInfo({ cpu: "both" }), {
    names: null,
    cpu: null,
    level: null,
  });
  assert.equal(withSnap('{"a":1}', "x"), '{"a":1,"snap":"x"}');
  assert.equal(withSnap("{}", "x"), '{"snap":"x"}');
});

// ---------- the HTTPS calls: routes, CORS, limits ----------

test("routes: the /api prefix, 404, 405, and JSON with no-store", async () => {
  const h = harness();
  assert.equal((await h.call("GET", "/elsewhere")).status, 404);
  assert.equal((await h.call("GET", "/report")).status, 405);
  assert.equal((await h.call("POST", "/replay")).status, 405);
  assert.equal((await h.call("GET", "/push")).status, 405);
  const res = await h.call("GET", "/api/replay", { query: `pitch=${CODE}` });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "application/json");
  assert.equal(res.headers["cache-control"], "no-store");
  assert.deepEqual(res.json, {
    pitch: CODE,
    v: 0,
    at: null,
    sealed: false,
    games: [],
    replay: null,
  });
  assert.equal(
    (await h.call("GET", "/replay", { query: "pitch=NOT-A-CODE" })).status,
    400,
  );
  assert.equal(
    (await h.call("POST", "/report", { body: "{not json" })).status,
    400,
  );
  assert.equal((await h.call("POST", "/report", { body: "[1]" })).status, 400);
});

test("CORS: the site's origins, any port for an origin listed without one, none for the iPhone", async () => {
  const h = harness();
  const ask = (origin, method = "GET") =>
    h.call(method, "/replay", {
      query: `pitch=${CODE}`,
      headers: origin ? { origin } : {},
    });
  const site = await ask(ORIGIN);
  assert.equal(site.status, 200);
  assert.equal(site.headers["access-control-allow-origin"], ORIGIN);
  assert.equal(site.headers.vary, "origin");
  const dev = await ask("http://localhost:4322");
  assert.equal(
    dev.headers["access-control-allow-origin"],
    "http://localhost:4322",
  );
  const app = await ask(null);
  assert.equal(app.status, 200);
  assert.equal(app.headers["access-control-allow-origin"], undefined);
  for (const origin of [
    "https://evil.example",
    "http://throwingwood.com",
    "null",
  ]) {
    const res = await ask(origin);
    assert.equal(res.status, 403, origin);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  }
  const pre = await h.call("OPTIONS", "/report", {
    headers: { origin: ORIGIN },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers["access-control-allow-origin"], ORIGIN);
  assert.equal(pre.headers["access-control-allow-methods"], "POST, OPTIONS");
  assert.equal(pre.headers["access-control-allow-headers"], "content-type");
  assert.equal(
    (
      await h.call("OPTIONS", "/report", {
        headers: { origin: "https://evil.example" },
      })
    ).status,
    403,
  );
  // a refusal still carries the header, so the page can read why
  const refused = await h.post(
    "/report",
    { r: { mode: "nope" } },
    { origin: ORIGIN },
  );
  assert.equal(refused.status, 400);
  assert.equal(refused.headers["access-control-allow-origin"], ORIGIN);
  // the push is no browser's: an Origin header is not looked at
  assert.equal(
    (
      await h.push(start(), {
        ...start().headers,
        origin: "https://evil.example",
      })
    ).status,
    200,
  );
  assert.equal(originAllowed("not a url", [ORIGIN]), false);
});

test("report: kept under reports/<day>/, with the old limits", async () => {
  const h = harness();
  const throwReport = {
    mode: "solo",
    happened: "It flew.",
    should: "It should not.",
    pitch: CODE,
  };
  const ok = await h.post("/report", { r: throwReport });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { ok: true });
  const [key] = [...h.records.kept.keys()];
  assert.match(key, /^reports\/2026-11-21\/\d{13}-[a-z0-9]+\.json\.gz$/);
  assert.equal(JSON.parse(h.records.kept.get(key)).report.kind, "throw");
  assert.equal(
    (
      await h.post("/report", {
        r: { mode: "pitch", kind: "feedback", text: "Fun!" },
      })
    ).status,
    200,
  );
  const refuse = async (r, status, body) => {
    const res = await h.post("/report", body ?? { r });
    assert.equal(res.status, status, JSON.stringify(r)?.slice(0, 80));
  };
  await refuse(
    { ...throwReport, happened: "x".repeat(LIMITS.reportChars + 1) },
    413,
  );
  await refuse(
    {
      mode: "solo",
      kind: "feedback",
      text: "x".repeat(LIMITS.feedbackChars + 1),
    },
    413,
  );
  await refuse({ ...throwReport, mode: "online" }, 400);
  await refuse({ ...throwReport, kind: "rant" }, 400);
  await refuse({ ...throwReport, happened: " ", should: "" }, 400);
  await refuse({ ...throwReport, pitch: "NOT-A-CODE" }, 400);
  await refuse(null, 413, {
    r: { ...throwReport, history: "x".repeat(LIMITS.reportBytes) },
  });
  assert.equal(h.records.kept.size, 2);
});

test("game: a one-device match kept under games/browser/<day>/, with the old limits", async () => {
  const h = harness();
  const g = {
    mode: "solo",
    start: IN_PLAY,
    actions: [{ type: "throw" }],
    hashes: [1],
    client: "web",
  };
  assert.equal((await h.post("/game", { g })).status, 200);
  const [key] = [...h.records.kept.keys()];
  assert.match(key, /^games\/browser\/2026-11-21\/\d{13}-[a-z0-9]+\.json\.gz$/);
  const refuse = async (g, status) =>
    assert.equal((await h.post("/game", { g })).status, status);
  await refuse({ ...g, mode: "pitch" }, 400);
  await refuse(
    {
      ...g,
      actions: Array(LIMITS.gameActions + 1).fill({}),
      hashes: undefined,
    },
    413,
  );
  await refuse({ ...g, hashes: [1, 2] }, 400);
  await refuse({ ...g, client: "Not A Tag" }, 400);
  await refuse({ ...g, start: "x".repeat(LIMITS.gameBytes) }, 413);
  assert.equal(h.records.kept.size, 1);
  // any player request over the body limit is refused before it is read
  const big = await h.call("POST", "/share", {
    body: Buffer.alloc(LIMITS.bodyBytes + 1, 32),
  });
  assert.equal(big.status, 413);
});

for (const kind of STORES)
  test(`${kind}: reel: one render a kept replay, the day's cap, and its answers`, async () => {
    const h = harness(kind, { limits: { ...LIMITS, reelsPerDay: 1 } });
    assert.equal((await h.post("/reel", { pitch: "NOT-A-CODE" })).status, 400);
    assert.equal((await h.post("/reel", { pitch: CODE, v: 0 })).status, 400);
    assert.deepEqual((await h.post("/reel", { pitch: CODE })).json, {
      pitch: CODE,
      v: 0,
      reel: null,
      why: "replay",
    });
    const m = matchPushes();
    for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
    const asked = await h.post("/reel", { pitch: CODE });
    assert.equal(asked.json.v, T0);
    assert.equal(asked.json.reel.state, "rendering");
    assert.deepEqual(h.started, [
      { room: CODE, v: T0, tag: asked.json.reel.tag },
    ]);
    // asked again: the same render, none more
    assert.equal(
      (await h.post("/reel", { pitch: CODE })).json.reel.state,
      "rendering",
    );
    assert.equal(h.started.length, 1);
    assert.equal(
      (await h.post("/reel", { pitch: CODE, v: T0 - 1 })).json.why,
      "moved",
    );
    // another pitch the same day: over the cap
    const other = "bcdefgh234";
    const o = matchPushes({ pitch: other });
    for (const p of [o.start, ...o.acts, o.keep]) await h.push(p);
    assert.deepEqual((await h.post("/reel", { pitch: other })).json, {
      pitch: other,
      v: T0,
      reel: null,
      why: "busy",
    });
    assert.equal(h.started.length, 1);
    // no renderer: unavailable
    const none = harness(kind, { startReel: null });
    assert.equal(
      (await none.post("/reel", { pitch: CODE })).json.why,
      "unavailable",
    );
  });

// A reel per game (the owner, 2026-12-04: reels and stats are per game, never across a
// pitch): the newest game's reel is the pitch's `reel` item, as before; an earlier
// game's is its own `reel#<n>`, started with `n` so the reel function reads `game#<n>`.
for (const kind of STORES)
  test(`${kind}: reel: each game of a pitch has its own`, async () => {
    const h = harness(kind);
    const one = matchPushes({ n: 1 });
    for (const p of [one.start, ...one.acts, one.keep]) await h.push(p);
    // game 1 is the newest: asking with n=1 is asking for the pitch's reel
    const first = await h.post("/reel", { pitch: CODE, n: 1 });
    assert.equal(first.json.v, T0);
    assert.equal(first.json.reel.state, "rendering");
    const tag = first.json.reel.tag;
    assert.deepEqual(h.started, [{ room: CODE, v: T0, tag }]);
    assert.equal(
      (await h.post("/reel", { pitch: CODE })).json.reel.state,
      "rendering",
    );
    assert.equal(h.started.length, 1);
    h.tick(60_000);
    await h.push(start(2));
    await h.push(keep(2, REPLAY.log.slice(0, 2), { at: T0 + 60_000 }));
    await h.push(act(2, 2, { over: true, snap: REPLAY.snap }));
    // game 2 is the newest now: the pitch's reel is its
    const second = await h.post("/reel", { pitch: CODE });
    assert.equal(second.json.v, T0 + 60_000);
    assert.deepEqual(h.started[1], { room: CODE, v: T0 + 60_000, tag });
    assert.equal(
      (await h.post("/reel", { pitch: CODE, n: 2 })).json.v,
      T0 + 60_000,
    );
    assert.equal(h.started.length, 2, "n=2 is the same reel");
    // game 1 is asked for by its number: its own item and render
    const again = await h.post("/reel", { pitch: CODE, n: 1, v: T0 });
    assert.equal(again.json.v, T0);
    assert.equal(again.json.reel.state, "rendering");
    assert.deepEqual(h.started[2], { room: CODE, v: T0, tag, n: 1 });
    assert.equal(
      (await h.post("/reel", { pitch: CODE, n: 1 })).json.reel.state,
      "rendering",
    );
    assert.equal(h.started.length, 3, "asked again: none more");
    assert.equal(
      (await h.post("/reel", { pitch: CODE, n: 1, v: T0 + 60_000 })).json.why,
      "moved",
    );
    assert.deepEqual((await h.post("/reel", { pitch: CODE, n: 3 })).json, {
      pitch: CODE,
      v: 0,
      reel: null,
      why: "replay",
    });
    for (const bad of [0, "x", 10000, 1.5])
      assert.equal(
        (await h.post("/reel", { pitch: CODE, n: bad })).status,
        400,
        String(bad),
      );
  });

test("the reel function renders an earlier game from its own replay and reel item", async () => {
  const h = harness("dynamo");
  const one = matchPushes({ n: 1 });
  for (const p of [one.start, ...one.acts, one.keep]) await h.push(p);
  const firstReplay = (await h.replay()).replay;
  h.tick(60_000);
  await h.push(start(2));
  await h.push(keep(2, REPLAY.log.slice(0, 2), { at: T0 + 60_000 }));
  await h.push(act(2, 2, { over: true, snap: REPLAY.snap }));
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  assert.equal((await reels.getReplay(CODE)).v, T0 + 60_000);
  const kept = await reels.getReplay(CODE, 1);
  assert.equal(kept.v, T0);
  assert.equal(kept.data, JSON.stringify(firstReplay));
  const { reel } = (await h.post("/reel", { pitch: CODE, n: 1 })).json;
  const job = `${T0}-${reel.tag}`;
  // the pitch's own reel item is not this render's
  assert.equal(await reels.attemptReel(CODE, job), null);
  assert.deepEqual(await reels.attemptReel(CODE, job, 1), { tries: 1 });
  const paths = {
    wide: `/reels/${CODE}/${job}/wide.mp4`,
    tall: `/reels/${CODE}/${job}/tall.mp4`,
    edit: `/reels/${CODE}/${job}/edit.json`,
  };
  assert.equal(
    await reels.finishReel(CODE, job, { state: "done", ...paths }, 1),
    true,
  );
  const done = (await h.post("/reel", { pitch: CODE, n: 1 })).json.reel;
  assert.equal(done.state, "done");
  assert.equal(done.wide, paths.wide);
  // game 2's reel is not made by it
  assert.equal(
    (await h.post("/reel", { pitch: CODE })).json.reel.state,
    "rendering",
  );
});

// A checked share as the renderer answers it: the fixture played against the computer.
function checkedShare() {
  const r = structuredClone(REPLAY);
  r.cpu = "B";
  r.setup.cpu = "B";
  r.setup.teams.B.players[0].level = "club";
  return { ok: true, engine: r.engine, document: "{}", replay: asciiJson(r) };
}
const SHARE = {
  client: "ios-1.0.90",
  engine: "0.9.0",
  start: IN_PLAY,
  log: REPLAY.log.slice(0, 3).map(({ a }) => ({ a })),
  end: { winner: "A", throws: 3 },
};

for (const kind of STORES)
  test(`${kind}: share: kept once under a fresh code, sealed, the day's cap and the old refusals`, async () => {
    const checked = [];
    const h = harness(kind, {
      limits: { ...LIMITS, sharesPerDay: 2 },
      checkShare: async (g) => {
        checked.push(g);
        return checkedShare();
      },
      pick: (() => {
        let i = 0;
        return (n) => i++ % n;
      })(),
    });
    const first = await h.post("/share", { g: SHARE });
    assert.equal(first.status, 200);
    assert.match(first.json.code, /^[2-9a-hjkmnp-z]{10}$/);
    assert.equal(first.json.v, 1);
    assert.equal(checked[0].client, undefined, "the client tag is not sent on");
    // the same match again: the same code, not checked or counted again
    assert.deepEqual((await h.post("/share", { g: SHARE })).json, first.json);
    assert.equal(checked.length, 1);
    const kept = await h.replay(first.json.code);
    assert.equal(kept.sealed, true);
    assert.equal(kept.replay.cpu, "B");
    // a push to a shared pitch's code changes nothing
    await h.push(start(1, { pitch: first.json.code }));
    assert.equal((await h.store.getState(first.json.code)).sealed, true);
    assert.deepEqual(await h.replay(first.json.code), kept);
    // the refusals
    const why = async (g) => (await h.post("/share", { g })).json;
    assert.deepEqual(
      await why({
        ...SHARE,
        log: Array(LIMITS.shareActions + 1).fill({ a: {} }),
      }),
      {
        code: null,
        v: 0,
        why: "too-long",
      },
    );
    assert.equal((await why({ ...SHARE, engine: "0.5.0" })).why, "engine");
    assert.equal(
      (await h.post("/share", { g: { ...SHARE, end: { winner: "C" } } }))
        .status,
      400,
    );
    // a second match is counted; a third is over the day's cap
    assert.ok(
      (
        await why({
          ...SHARE,
          end: { winner: "B", throws: 2 },
          log: SHARE.log.slice(1),
        })
      ).code,
    );
    assert.equal(
      (
        await why({
          ...SHARE,
          end: { winner: "A", throws: 1 },
          log: SHARE.log.slice(2),
        })
      ).why,
      "busy",
    );
    // the renderer could not take it in time, or said no
    const busy = harness(kind, {
      checkShare: async () => {
        throw new ShareBusy("slow");
      },
    });
    assert.equal((await busy.post("/share", { g: SHARE })).json.why, "busy");
    const no = harness(kind, {
      checkShare: async () => ({ ok: false, why: "weird" }),
    });
    assert.equal(
      (await no.post("/share", { g: SHARE })).json.why,
      "does-not-replay",
    );
    const off = harness(kind, { checkShare: null });
    assert.equal(
      (await off.post("/share", { g: SHARE })).json.why,
      "unavailable",
    );
  });

// ---------- what the pitch pages and the reel function read ----------

test("a failed replay read gives no classification for pitch admission", async () => {
  const h = harness("memory", {
    store: {
      getReplay: async () => {
        throw new Error("read failed");
      },
    },
  });
  const res = await h.call("GET", "/replay", { query: `pitch=${CODE}` });
  assert.equal(res.status, 503);
  assert.equal(res.json.error, "unavailable");
  assert.equal(res.json.sealed, undefined);
  assert.ok(
    !h.logs.some((line) => line.action === "replay" && line.outcome === "none"),
  );
});

test("the pitch pages read the api's records: in play, over with its replay and reel, a share against the computer", async () => {
  const h = harness("dynamo", {
    checkShare: async () => checkedShare(),
  });
  const page = async (code = CODE) => pitchState(await readPitch(h.item, code));
  assert.equal((await page()).state, "none");
  const m = matchPushes();
  await h.push(m.acts[0]); // before its start
  let s = await page();
  assert.equal(s.state, "playing");
  assert.deepEqual(s.teams, { A: "Mighty Maple", B: "Lucky Larch" });
  await h.push(m.start);
  for (const a of m.acts.slice(1, 5)) await h.push(a);
  s = await page();
  assert.equal(s.state, "playing");
  const rev = s.v;
  await h.push(m.acts[5]);
  assert.ok((await page()).v > rev, "every push is a new image version");
  for (const a of m.acts.slice(6)) await h.push(a);
  s = await page();
  assert.equal(s.state, "over");
  assert.equal(s.replay, false, "over, not yet kept");
  await h.push(m.keep);
  s = await page();
  assert.equal(s.replay, true);
  assert.deepEqual(s.match, { n: 1, hash: REPLAY.hash });
  assert.match(previewOf(s).description, /Watch the replay\.$/);

  // the reel: asked through the api, rendered by the reel function's adapters
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  const kept = await reels.getReplay(CODE);
  assert.equal(kept.v, T0);
  assert.equal(kept.data, JSON.stringify((await h.replay()).replay));
  const { reel } = (await h.post("/reel", { pitch: CODE })).json;
  const job = `${T0}-${reel.tag}`;
  assert.deepEqual(await reels.attemptReel(CODE, job), { tries: 1 });
  const wide = `/reels/${CODE}/${job}/wide.mp4`;
  assert.equal(
    await reels.finishReel(CODE, job, {
      state: "done",
      wide,
      tall: "/t",
      edit: "/e",
    }),
    true,
  );
  s = await page();
  assert.deepEqual(s.reel, { wide });
  assert.match(previewOf(s).description, /Watch the highlights\.$/);
  // the api says so too
  assert.equal(
    (await h.post("/reel", { pitch: CODE })).json.reel.state,
    "done",
  );

  // a rematch in play shows the rematch
  await h.push(start(2));
  await h.push(act(2, 1));
  assert.equal((await page()).state, "playing");

  // a shared match against the computer: its own title form
  const { code } = (await h.post("/share", { g: SHARE })).json;
  s = await page(code);
  assert.equal(s.state, "over");
  assert.equal(s.replay, true);
  assert.deepEqual(s.computer, { side: "B", level: "club" });
  // the fixture's Lucky Larch won: the computer
  assert.match(
    previewOf(s).description,
    /^Final: Lucky Larch \(Club Bot\) won, against Mighty Maple,/,
  );
});

// The replay window (src/replay/window.js; the owner, 2026-12-04): a kept replay plays
// for 28 days after its match ended; then the api answers the result alone, no new reel
// is started, a reel already made is still answered, and the pitch's link shows the
// result. The records themselves stay a year.
for (const kind of ["memory", "dynamo"])
  test(`a replay past its 28 days: the result alone, no new reel, a made reel kept (${kind})`, async () => {
    const h = harness(kind);
    const m = matchPushes();
    for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
    await h.verifyAll();
    const open = await h.replay();
    assert.ok(open.replay);
    assert.equal(open.expired, undefined);

    // the last moment of the window still plays
    h.tick(REPLAY_MS);
    assert.ok((await h.replay()).replay);
    h.tick(1);
    const past = await h.replay();
    assert.equal(past.replay, null);
    assert.equal(past.expired, true);
    assert.equal(past.at, T0);
    assert.equal(past.n, 1);
    assert.equal(past.sealed, false);
    assert.deepEqual(past.result.teams, {
      A: "Mighty Maple",
      B: "Lucky Larch",
    });
    assert.ok(["A", "B"].includes(past.result.winner));
    assert.ok(Number.isInteger(past.result.turn));
    assert.ok(
      h.logs.some(
        (l) =>
          l.event === "product" &&
          l.action === "replay" &&
          l.outcome === "expired",
      ),
    );
    // no render is started for it
    const before = h.started.length;
    const r = (await h.post("/reel", { pitch: CODE })).json;
    assert.equal(r.reel, null);
    assert.equal(r.why, "expired");
    assert.equal(h.started.length, before);

    // the pitch's link: the result, no replay; still there within the year
    if (kind === "dynamo") {
      const s = pitchState({
        ...(await readPitch(h.item, CODE)),
        now: h.now(),
      });
      assert.equal(s.state, "over");
      assert.equal(s.replay, false);
      assert.equal(s.expired, true);
      assert.doesNotMatch(previewOf(s).description, /Watch the replay/);
    }
  });

test("a reel made inside the window is still answered after it", async () => {
  const h = harness("dynamo");
  const m = matchPushes();
  for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  const { reel } = (await h.post("/reel", { pitch: CODE })).json;
  const job = `${T0}-${reel.tag}`;
  await reels.attemptReel(CODE, job);
  const wide = `/reels/${CODE}/${job}/wide.mp4`;
  await reels.finishReel(CODE, job, {
    state: "done",
    wide,
    tall: "/t",
    edit: "/e",
  });
  h.tick(REPLAY_MS + 1);
  const done = (await h.post("/reel", { pitch: CODE })).json;
  assert.equal(done.reel.state, "done");
  assert.equal(done.reel.wide, wide);
  const s = pitchState({ ...(await readPitch(h.item, CODE)), now: h.now() });
  assert.equal(s.replay, false);
  assert.deepEqual(s.reel, { wide });
  assert.match(previewOf(s).description, /Watch the highlights\.$/);
});

// The renderer's side over the api's records (backend/reels/aws.mjs on pitch# keys): a
// render that dies is taken over once stale, keeping its tries, and is failed after two;
// a takeover the day's cap refuses gives the item back as it was.
test("reels on the api's records: stale takeovers keep the tries, two at most, then failed", async () => {
  const h = harness("dynamo");
  const m = matchPushes();
  for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  const first = (await h.post("/reel", { pitch: CODE })).json.reel;
  const job = `${T0}-${first.tag}`;
  assert.deepEqual(await reels.attemptReel(CODE, job), { tries: 1 });
  h.tick(LIMITS.reelStaleMs + 1000);
  assert.equal(
    (await h.post("/reel", { pitch: CODE })).json.reel.state,
    "rendering",
  );
  assert.equal(h.started.length, 2);
  assert.deepEqual(await reels.attemptReel(CODE, job), { tries: 2 });
  h.tick(LIMITS.reelStaleMs + 1000);
  assert.equal(
    (await h.post("/reel", { pitch: CODE })).json.reel.state,
    "failed",
  );
  assert.equal(h.started.length, 2);
  assert.equal(h.fake.items.get(`pitch#${CODE}|reel`).tries, 2);
});

test("reels on the api's records: a takeover the day's cap refuses keeps the item and its tries", async () => {
  const h = harness("dynamo", { limits: { ...LIMITS, reelsPerDay: 1 } });
  const m = matchPushes();
  for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  const first = (await h.post("/reel", { pitch: CODE })).json.reel;
  await reels.attemptReel(CODE, `${T0}-${first.tag}`);
  const before = h.fake.items.get(`pitch#${CODE}|reel`);
  h.tick(LIMITS.reelStaleMs + 1000);
  assert.equal((await h.post("/reel", { pitch: CODE })).json.why, "busy");
  const after = h.fake.items.get(`pitch#${CODE}|reel`);
  assert.equal(after.tries, 1);
  assert.equal(after.at, before.at);
  assert.equal(h.started.length, 1);
});

for (const kind of STORES)
  test(`${kind}: open: the pitch made, by its host, for the link's preview; a later pitch on the code wins`, async () => {
    const h = harness(kind);
    const open = (host, made = MADE) => envelope("open", { host }, { made });
    assert.deepEqual((await h.push(open("Cheerful Cedar"))).json, { ok: true });
    assert.deepEqual((await h.push(open("Cheerful Cedar"))).json, {
      ok: true,
      duplicate: true,
    });
    // not a match: nothing recorded in the games bucket, no state
    assert.equal(h.records.kept.size, 0);
    assert.equal(await h.store.getState(CODE), null);
    if (kind === "dynamo") {
      const s = pitchState(await readPitch(h.item, CODE));
      assert.deepEqual(s, {
        state: "waiting",
        v: MADE,
        host: "Cheerful Cedar",
      });
      assert.equal(
        previewOf(s).title,
        "Cheerful Cedar is waiting for players · Kubb: Throwing Wood",
      );
      // an older pitch's late open changes nothing; the code made again does
      await h.push(open("Plucky Plum", MADE - 1));
      assert.equal(
        pitchState(await readPitch(h.item, CODE)).host,
        "Cheerful Cedar",
      );
      await h.push(open("Plucky Plum", MADE + 1));
      assert.equal(
        pitchState(await readPitch(h.item, CODE)).host,
        "Plucky Plum",
      );
      // once a match is pushed, the match is what the link shows
      const m = matchPushes({ made: MADE + 1 });
      await h.push(m.start);
      assert.equal(pitchState(await readPitch(h.item, CODE)).state, "playing");
    }
    // a host that is no name: null; anything else is a bad message
    assert.equal((await h.push(open(null, MADE + 2))).status, 200);
    assert.equal((await h.push(open(42, MADE + 3))).status, 400);
  });

test("the pages and reels are refused nothing the roles do not allow: they read only the fields they name", async () => {
  const h = harness("dynamo");
  const m = matchPushes();
  for (const p of [m.start, ...m.acts, m.keep]) await h.push(p);
  h.fake.calls.length = 0;
  await readPitch(h.item, CODE);
  const reels = reelStore({ client: h.fake, table: "rooms", now: h.now });
  await reels.getReplay(CODE);
  for (const { op, input } of h.fake.calls) {
    assert.equal(op, "GetCommand");
    assert.match(input.Key.pk, /^pitch#/);
    assert.ok(input.ProjectionExpression, "every read names its fields");
  }
  // what the reel function may read of the replay item (infra/site.json ReelsRole)
  const reelRead = h.fake.calls.at(-1).input;
  assert.deepEqual(Object.values(reelRead.ExpressionAttributeNames).sort(), [
    "exp",
    "s",
    "v",
    "z",
  ]);
});

test("share end to end: a real match through the real check, kept by the api, read by the pages", async () => {
  const sources = bundleLua();
  // seed 6: Mighty Maple (the person) wins on engine 1.4 (seed 3 did from 0.13 to 1.0)
  const played = await playSolo(soloSetup(6), sources);
  const h = harness("dynamo", {
    reelEngines: [MINOR],
    checkShare: (g) =>
      realCheck({ g, sources, engine: ENGINE, engines: [MINOR] }),
  });
  const g = {
    client: "ios-1.0.90",
    engine: ENGINE,
    start: played.start,
    log: played.log,
    end: { winner: played.end.winner, throws: played.end.throws },
  };
  const got = await h.post("/share", { g });
  assert.equal(got.status, 200);
  assert.ok(got.json.code, JSON.stringify(got.json));
  const s = pitchState(await readPitch(h.item, got.json.code));
  assert.equal(s.state, "over");
  assert.equal(s.replay, true);
  assert.deepEqual(s.computer, { side: "B", level: "club" });
  const p = previewOf(s);
  assert.equal(p.title, "Mighty Maple vs Club Bot · Kubb: Throwing Wood");
  assert.equal(
    p.description,
    `Final: Mighty Maple won, against Club Bot, in ${s.turn} turns. Watch the replay.`,
  );
  // the replay served is the checked one
  const kept = await h.replay(got.json.code);
  assert.equal(kept.sealed, true);
  assert.equal(kept.replay.log.length, played.log.length);
  // and the shared code asks for a reel
  const reel = (await h.post("/reel", { pitch: got.json.code })).json;
  assert.equal(reel.reel?.state, "rendering", JSON.stringify(reel));
  assert.equal(h.started[0].room, got.json.code);
});

// ---------- the Lambda entry ----------

test("the function URL's event: a base64 body, lower-case headers, the answer as the URL wants it", async () => {
  const h = harness();
  const handler = makeHandler(h.api);
  const env = start();
  const event = (body, isBase64Encoded, headers) => ({
    rawPath: "/push",
    rawQueryString: "",
    headers,
    isBase64Encoded,
    body,
    requestContext: { http: { method: "POST" } },
  });
  const upper = Object.fromEntries(
    Object.entries(env.headers).map(([k, v]) => [k.toUpperCase(), v]),
  );
  const res = await handler(event(env.raw.toString("base64"), true, upper));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true });
  assert.equal(res.headers["content-type"], "application/json");
  const req = fromEvent({
    ...event("x", false, {}),
    rawQueryString: "pitch=abc",
  });
  assert.equal(req.query.get("pitch"), "abc");
  assert.deepEqual(req.body, Buffer.from("x"));
  assert.equal(fromEvent({}).body.length, 0);
});

test("readPush: the envelope against its own key and the header", () => {
  const env = act(1, 3);
  const p = readPush(env.raw.toString(), env.headers["idempotency-key"]);
  assert.equal(p.topic, "act");
  assert.equal(p.body.seq, 3);
  assert.throws(() => readPush(env.raw.toString(), "x"), /idempotency-key/);
});

// ---------- the log (backend/api/API.md "Logs") ----------

const of = (logs, event) => logs.filter((l) => l.event === event);
const products = (logs) =>
  of(logs, "product").map(({ event, ...rest }) => rest);

test("the log: one request line a call, with the refusal's code and no more", async () => {
  const h = harness();
  await h.call("GET", "/replay", { query: `pitch=${CODE}` });
  await h.call("GET", "/api/replay", { query: "pitch=NOT-A-CODE" });
  await h.call("GET", "/nowhere/abcdefgh23");
  await h.call("PATCH", "/report");
  await h.call("OPTIONS", "/report", { headers: { origin: ORIGIN } });
  const bad = start();
  await h.push(bad, { ...bad.headers, "x-pitch-signature": "0".repeat(64) });
  assert.deepEqual(
    of(h.logs, "request").map(({ ms, ...rest }) => rest),
    [
      {
        event: "request",
        route: "replay",
        method: "GET",
        status: 200,
        edge: false,
      },
      {
        event: "request",
        route: "replay",
        method: "GET",
        status: 400,
        code: "bad-pitch",
        edge: false,
      },
      // an unknown path is "other": what was asked for is never written
      {
        event: "request",
        route: "other",
        method: "GET",
        status: 404,
        code: "not-found",
      },
      {
        event: "request",
        route: "report",
        method: "other",
        status: 405,
        code: "method",
        edge: false,
      },
      {
        event: "request",
        route: "report",
        method: "OPTIONS",
        status: 204,
        edge: false,
      },
      {
        event: "request",
        route: "push",
        method: "POST",
        status: 401,
        code: "bad-signature",
      },
    ],
  );
  for (const l of of(h.logs, "request"))
    assert.ok(Number.isSafeInteger(l.ms) && l.ms >= 0);
  // a refused push is no push line and no product line
  assert.equal(of(h.logs, "push").length, 0);
  assert.equal(of(h.logs, "product").length, 1, "the replay asked for");
});

test("the log: a push line says how late it came; a match is counted once, never by name", async () => {
  const h = harness();
  const { start: s, acts, keep: k } = matchPushes();
  const open = envelope("open", { host: "Mighty Maple" });
  h.tick(250);
  await h.push(open);
  await h.push(open);
  await h.push(s);
  await h.push(s);
  for (const a of acts) await h.push(a);
  await h.push(k);
  await h.push(k);
  const pushes = of(h.logs, "push");
  assert.equal(pushes.length, 6 + acts.length);
  assert.deepEqual(pushes[0], {
    event: "push",
    scope: "production",
    push: "open",
    topic: "open",
    pitch: CODE,
    made: MADE,
    lag: 250, // from the pitch server's send to here
    wait: 60_000, // from the thing itself (here the pitch's making) to that send
    recorded: "kept",
  });
  assert.equal(pushes[1].recorded, "had", "sent again");
  assert.deepEqual(
    products(h.logs).map((p) => p.action),
    ["pitch-open", "match-start", "match-over"],
    "a push sent again counts nothing twice",
  );
  const [, began, over] = products(h.logs);
  assert.equal(began.engine, MINOR);
  assert.equal(began.rematch, false);
  assert.match(began.sides, /^[1-6]v[1-6]$/);
  assert.deepEqual(over, {
    action: "match-over",
    engine: MINOR,
    actions: REPLAY.log.length,
    minutes: 0,
  });
  // the product lines name no team, player, member or pitch
  const text = JSON.stringify(of(h.logs, "product"));
  const names = [
    CODE,
    ...Object.values(REPLAY.setup.teams).flatMap((t) => [
      t.name,
      ...t.players.map((p) => p.name),
    ]),
    ...Object.values(REPLAY.players).flat(),
  ].filter((n) => typeof n === "string" && n.length > 2);
  assert.ok(names.length >= 3);
  for (const n of names) assert.ok(!text.includes(n), n);
  // no line of any kind carries what a player typed or a snapshot
  assert.ok(!JSON.stringify(h.logs).includes("snap"));
});

test("the log: a start whose state could not be folded is still counted, once", async () => {
  const h = harness();
  const getState = h.store.getState;
  let failing = true;
  h.store.getState = async (...args) => {
    if (failing) {
      failing = false;
      throw new Error("the table did not answer");
    }
    return getState(...args);
  };
  const s = start();
  // recorded, then the fold fails: the pitch is told to try again
  assert.equal((await h.push(s)).status, 500);
  // the try after finds the start recorded, and folds it
  const again = await h.push(s);
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.deepEqual(
    products(h.logs).map((p) => p.action),
    ["match-start"],
  );
});

test("the log: reports and games are counted", async () => {
  const h = harness();
  await h.post("/report", {
    r: { mode: "solo", kind: "feedback", text: "Fun!", client: "ios" },
  });
  await h.post("/game", {
    g: {
      mode: "solo",
      start: IN_PLAY,
      actions: [{ type: "throw" }],
      hashes: [1],
      client: "web",
      engine: ENGINE,
    },
  });
  await h.post("/reel", { pitch: CODE });
  const got = products(h.logs);
  assert.deepEqual(
    got.map((p) => p.action),
    ["report", "game", "reel"],
  );
  assert.equal(got[0].kind, "feedback");
  assert.equal(got[0].mode, "solo");
  assert.equal(got[1].front, "web");
  assert.equal(got[1].outcome, "left");
  assert.equal(got[2].outcome, "none");
  assert.ok(!JSON.stringify(h.logs).includes("Fun!"));
});

// ---------- the origin gate, the day's caps on stored records, cheap share refusals ----------

const EDGE_KEY = "an-edge-key-for-the-tests";

test("the origin gate: off unless configured, then only CloudFront's key passes, and push is exempt", async () => {
  // off (the default, and the function without ORIGIN_GATE=on): as before, no key read
  const off = harness();
  const plain = await off.call("GET", "/replay", { query: `pitch=${CODE}` });
  assert.equal(plain.status, 200);
  assert.equal(plain.headers["x-content-type-options"], "nosniff");
  assert.equal(originGate({}), null);
  assert.equal(originGate({ ORIGIN_GATE: "off", ORIGIN_KEY_ARN: "x" }), null);
  assert.equal(
    typeof originGate({ ORIGIN_GATE: "on" }, () => async () => EDGE_KEY).key,
    "function",
  );
  // while off the request line says whether the header came, never its value
  await off.call("GET", "/replay", {
    query: `pitch=${CODE}`,
    headers: { [ORIGIN_HEADER]: "whatever" },
  });
  const lines = of(off.logs, "request");
  assert.deepEqual(
    lines.map((l) => l.edge),
    [false, true],
  );
  assert.ok(!JSON.stringify(off.logs).includes("whatever"));

  // on
  const keys = { value: EDGE_KEY, reads: 0 };
  const on = harness("memory", {
    originKey: {
      key: async () => {
        keys.reads++;
        return keys.value;
      },
    },
  });
  const ask = (headers = {}) =>
    on.call("GET", "/replay", { query: `pitch=${CODE}`, headers });
  assert.equal((await ask({ [ORIGIN_HEADER]: EDGE_KEY })).status, 200);
  const none = await ask();
  assert.equal(none.status, 403);
  assert.equal(none.json.error, "forbidden");
  assert.equal(none.headers["x-content-type-options"], "nosniff");
  assert.equal((await ask({ [ORIGIN_HEADER]: "wrong" })).status, 403);
  assert.equal((await ask({ [ORIGIN_HEADER]: "" })).status, 403);
  // every app route, and the preflight
  for (const path of ["/report", "/game", "/reel", "/share"])
    assert.equal((await on.post(path, {})).status, 403, path);
  assert.equal(
    (await on.call("OPTIONS", "/report", { headers: { origin: ORIGIN } }))
      .status,
    403,
  );
  // nothing refused by the gate was kept
  assert.equal(on.records.kept.size, 0);
  // push is signed and needs no key: the pitch server calls the URL itself
  assert.equal((await on.push(start())).status, 200);
  // a key changed since it was read is read afresh once
  keys.value = "a-new-edge-key";
  assert.equal((await ask({ [ORIGIN_HEADER]: "a-new-edge-key" })).status, 200);
  // a key that cannot be read refuses: the gate is on
  keys.value = null;
  assert.equal((await ask({ [ORIGIN_HEADER]: EDGE_KEY })).status, 403);
  assert.equal(originKeyMatches(EDGE_KEY, EDGE_KEY), true);
  assert.equal(originKeyMatches(EDGE_KEY, null), false);
  assert.equal(originKeyMatches(undefined, EDGE_KEY), false);
  assert.equal(originKeyMatches("", ""), false);
});

// a feedback report as it is stored (checkReport keeps its fields, `kind` set)
const SMALL_REPORT = { mode: "solo", kind: "feedback", text: "Fun!" };
const REPORT_SIZE = asciiJson(SMALL_REPORT).length;

for (const kind of STORES)
  test(`${kind}: the day's caps on stored matches and reports: count and bytes, 429 too-many`, async () => {
    const g = {
      mode: "solo",
      start: IN_PLAY,
      actions: [{ type: "throw" }],
      hashes: [1],
      client: "web",
    };
    const size = asciiJson(g).length;
    const h = harness(kind, {
      limits: {
        ...LIMITS,
        gamesPerDay: 2,
        gameBytesPerDay: size * 10,
        reportsPerDay: 10,
        reportBytesPerDay: REPORT_SIZE * 2 + 1,
      },
    });
    assert.equal((await h.post("/game", { g })).status, 200);
    assert.equal((await h.post("/game", { g })).status, 200);
    const over = await h.post("/game", { g });
    assert.equal(over.status, 429);
    assert.equal(over.json.error, "too-many");
    assert.equal(h.records.kept.size, 2);
    // a refused shape counts nothing
    assert.equal(
      (await h.post("/game", { g: { ...g, mode: "x" } })).status,
      400,
    );
    // the next UTC day is a new count
    h.tick(24 * 3600 * 1000);
    assert.equal((await h.post("/game", { g })).status, 200);
    // the bytes: two small reports fit, a third would pass them
    const r = SMALL_REPORT;
    assert.equal((await h.post("/report", { r })).status, 200);
    assert.equal((await h.post("/report", { r })).status, 200);
    assert.equal((await h.post("/report", { r })).status, 429);
    // one larger than the day's bytes alone
    const big = { ...r, text: "x".repeat(400) };
    assert.equal((await h.post("/report", { r: big })).status, 429);
    assert.equal(h.records.kept.size, 5);
  });

for (const kind of STORES)
  test(`${kind}: the day's pushes: past the cap taken and not kept, a match's end has room more and then waits (429)`, async () => {
    const m = matchPushes();
    const h = harness(kind, {
      limits: {
        ...LIMITS,
        pushesPerDay: 3,
        pushBytesPerDay: 10 * 1024 * 1024,
        pushFinalReserve: 1, // a match's end: 6 in all
      },
    });
    assert.equal((await h.push(m.start)).status, 200);
    assert.equal((await h.push(m.acts[0])).status, 200);
    assert.equal((await h.push(m.acts[1])).status, 200);
    assert.equal(h.records.kept.size, 3);
    // past the cap: taken (2xx, so the pitch stops sending it) and not kept
    const capped = await h.push(m.acts[2]);
    assert.equal(capped.status, 200);
    assert.deepEqual(capped.json, { ok: true, kept: false, why: "cap" });
    assert.equal(h.records.kept.size, 3, "nothing written to the games bucket");
    assert.equal((await h.store.getState(CODE)).seq, 2, "nor folded");
    assert.equal(of(h.logs, "push").at(-1).why, "cap");
    // a match's end has the reserve: its last act and its keep are kept
    const last = m.acts.at(-1);
    assert.deepEqual((await h.push(last)).json, { ok: true });
    assert.deepEqual((await h.push(m.keep)).json, { ok: true });
    const r = await h.replay();
    assert.equal(r.replay.snap, REPLAY.snap, "the kept replay is whole");
    assert.equal((await h.push(keep(2, REPLAY.log))).status, 200);
    // past the reserve too: 429, which the pitch tries again later
    const late = await h.push(keep(3, REPLAY.log));
    assert.equal(late.status, 429);
    assert.equal(late.json.error, "too-many");
    // told to come back when the day's count starts again (T0 is 18:00 UTC), spread
    // over ten minutes
    const wait = Number(late.headers["retry-after"]);
    assert.ok(wait >= 6 * 3600 && wait < 6 * 3600 + 600, String(wait));
    // the next UTC day is a new count
    h.tick(24 * 3600 * 1000);
    assert.deepEqual((await h.push(m.acts[2])).json, { ok: true });
    if (h.fake) {
      const day = new Date(h.now()).toISOString().slice(0, 10);
      const c = await h.item(`games#${day}`, "pushes", ["n", "b", "exp"]);
      assert.equal(c.n, 1);
      assert.equal(c.b, m.acts[2].raw.length);
    }
  });

for (const kind of STORES)
  test(`${kind}: the day's push bytes: one push past them is not kept`, async () => {
    const m = matchPushes();
    const h = harness(kind, {
      limits: {
        ...LIMITS,
        pushesPerDay: 1000,
        pushBytesPerDay: m.start.raw.length + m.acts[0].raw.length,
      },
    });
    assert.deepEqual((await h.push(m.start)).json, { ok: true });
    assert.deepEqual((await h.push(m.acts[0])).json, { ok: true });
    assert.equal((await h.push(m.acts[1])).json.why, "cap");
  });

test("the day's pushes: a counter that fails lets the push in, logged", async () => {
  const h = harness("memory");
  h.store.countPushes = async () => {
    throw new Error("throttled");
  };
  assert.deepEqual((await h.push(start())).json, { ok: true });
  assert.equal(h.records.kept.size, 1);
  assert.equal(of(h.logs, "error")[0].error, "push count");
});

test("the day's caps: off by default and when the environment sets none; a counter that fails lets the record in", async () => {
  assert.deepEqual(capsFromEnv({}), {
    gamesPerDay: null,
    gameBytesPerDay: null,
    reportsPerDay: null,
    reportBytesPerDay: null,
  });
  assert.deepEqual(
    capsFromEnv({
      GAMES_PER_DAY: "5000",
      GAME_BYTES_PER_DAY: "0",
      REPORTS_PER_DAY: "x",
      REPORT_BYTES_PER_DAY: "33554432",
    }),
    {
      gamesPerDay: 5000,
      gameBytesPerDay: null,
      reportsPerDay: null,
      reportBytesPerDay: 33554432,
    },
  );
  const g = { mode: "solo", start: IN_PLAY, actions: [], client: "web" };
  // no caps: the counter is never touched
  const free = harness("memory");
  free.store.countRecord = async () => {
    throw new Error("not to be called");
  };
  assert.equal((await free.post("/game", { g })).status, 200);
  // capped, and the counter's write fails: kept, and the error logged
  const h = harness("memory", { limits: { ...LIMITS, gamesPerDay: 1 } });
  h.store.countRecord = async () => {
    throw new Error("throttled");
  };
  assert.equal((await h.post("/game", { g })).status, 200);
  assert.equal(h.records.kept.size, 1);
  assert.equal(of(h.logs, "error")[0].error, "game count");
});

for (const kind of STORES)
  test(`${kind}: share: junk is refused before the day's count or the renderer, an honest share as before`, async () => {
    const checked = [];
    const h = harness(kind, {
      limits: { ...LIMITS, sharesPerDay: 1 },
      checkShare: async (g) => {
        checked.push(g);
        return checkedShare();
      },
    });
    const why = async (g) => (await h.post("/share", { g })).json;
    for (const g of [
      { ...SHARE, log: [], end: { winner: "A", throws: 0 } },
      { ...SHARE, end: { winner: "A", throws: 0 } },
      { ...SHARE, end: { winner: "A", throws: 4 } },
      { ...SHARE, log: [{ a: {} }], end: { winner: "A", throws: 0 } },
      { ...SHARE, start: "not a snapshot" },
      { ...SHARE, start: "[1]" },
      { ...SHARE, start: JSON.stringify({ v: 1 }) },
    ])
      assert.deepEqual(await why(g), {
        code: null,
        v: 0,
        why: "does-not-replay",
      });
    assert.equal(checked.length, 0, "the renderer was not asked");
    // the day's one check is still there for an honest share
    const ok = await why(SHARE);
    assert.match(ok.code, /^[2-9a-hjkmnp-z]{10}$/);
    assert.equal(checked.length, 1);
    // a resignation before any throw is a match the renderer takes: it is asked
    const resigned = {
      ...SHARE,
      log: [{ a: { type: "resign", side: "A" } }],
      end: { winner: "B", throws: 0 },
    };
    assert.equal(shareProblem(resigned), null);
    assert.equal(
      (await why(resigned)).why,
      "busy",
      "counted, not refused as junk",
    );
  });

test("share codes come from crypto.randomInt", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const code = newPitchCode();
    assert.match(code, /^[2-9a-hjkmnp-z]{10}$/);
    seen.add(code);
  }
  assert.equal(seen.size, 200);
  assert.equal(
    newPitchCode((n) => n - 1),
    "zzzzzzzzzz",
  );
});

// ---------- the web game's error reports (kind "error") ----------

const ERROR_REPORT = {
  kind: "error",
  source: "error",
  message: "TypeError: x is undefined",
  stack:
    "TypeError: x is undefined\n    at f (https://play.throwingwood.com/assets/main-AB12.js:12:34)",
  version: "1.30.0",
  commit: "16c1be7",
  engine: "1.13.0",
  client: "web",
  mode: "solo",
  os: "ios",
  browser: "safari",
  installed: false,
};
const clientErrors = (logs) => logs.filter((l) => l.event === "client-error");

for (const kind of STORES)
  test(`${kind}: an error report is logged, never stored, and capped a day`, async () => {
    const h = harness(kind, {
      limits: { ...LIMITS, errorsPerDay: 2, errorBytesPerDay: 1 << 20 },
    });
    const ok = await h.post("/report", { r: ERROR_REPORT });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { ok: true });
    assert.equal(h.records.kept.size, 0, "nothing stored");
    const [line] = clientErrors(h.logs);
    assert.equal(line.source, "error");
    assert.equal(line.message, ERROR_REPORT.message);
    assert.equal(line.front, "web");
    assert.equal(line.engine, "1.13.0");
    assert.equal(line.mode, "solo");
    assert.match(line.sig, /^[0-9a-f]{12}$/);
    assert.equal("kind" in line || "client" in line, false);
    // no product line: an error is not something a player did
    assert.equal(products(h.logs).length, 0);
    assert.equal((await h.post("/report", { r: ERROR_REPORT })).status, 200);
    const over = await h.post("/report", { r: ERROR_REPORT });
    assert.equal(over.status, 429);
    assert.equal(over.json.error, "too-many");
    // a separate count from the typed reports
    assert.equal(
      (
        await h.post("/report", {
          r: { mode: "solo", kind: "feedback", text: "Fun!" },
        })
      ).status,
      200,
    );
    h.tick(24 * 3600 * 1000);
    assert.equal((await h.post("/report", { r: ERROR_REPORT })).status, 200);
  });

test("an error report: only its own fields, in their shapes, and scrubbed again", async () => {
  const h = harness();
  const bad = async (r, status = 400) =>
    assert.equal(
      (await h.post("/report", { r })).status,
      status,
      JSON.stringify(r),
    );
  await bad({ ...ERROR_REPORT, name: "Mighty Maple" });
  await bad({ ...ERROR_REPORT, pitch: CODE });
  await bad({ ...ERROR_REPORT, ua: "Mozilla/5.0" });
  await bad({ ...ERROR_REPORT, source: "console" });
  await bad({ ...ERROR_REPORT, message: "  " });
  await bad({ ...ERROR_REPORT, message: 7 });
  await bad({ ...ERROR_REPORT, stack: ["a"] });
  await bad({ ...ERROR_REPORT, os: "iOS 18.1" });
  await bad({ ...ERROR_REPORT, browser: "Safari 18" });
  await bad({ ...ERROR_REPORT, mode: "lobby" });
  await bad({ ...ERROR_REPORT, version: "1.30.0 (1.13.0)" });
  await bad({ ...ERROR_REPORT, commit: "nothex!" });
  await bad({ ...ERROR_REPORT, installed: "yes" });
  await bad({ ...ERROR_REPORT, client: "Web Browser" });
  await bad(
    { ...ERROR_REPORT, message: "x".repeat(LIMITS.errorMessageChars + 1) },
    413,
  );
  await bad(
    { ...ERROR_REPORT, stack: "x".repeat(LIMITS.errorStackChars + 1) },
    413,
  );
  await bad({ ...ERROR_REPORT, stack: "x".repeat(LIMITS.errorBytes) }, 413);
  assert.equal(clientErrors(h.logs).length, 0, "nothing refused is logged");
  // the least it takes
  assert.equal(
    (
      await h.post("/report", {
        r: { kind: "error", source: "rejection", message: "no" },
      })
    ).status,
    200,
  );
  // a query, a fragment and a pitch's code that got past an older client are cut here
  await h.post("/report", {
    r: {
      ...ERROR_REPORT,
      message: `Pitch ${CODE} at https://play.throwingwood.com/p/${CODE}?solo=1`,
      stack: `Error: no pitch ${CODE}\nat g (https://play.throwingwood.com/p/${CODE}?watch=1#x:3:4)`,
    },
  });
  const line = clientErrors(h.logs).at(-1);
  assert.ok(!JSON.stringify(line).includes(CODE), JSON.stringify(line));
  assert.ok(!JSON.stringify(line).includes("solo=1"));
  assert.equal(
    line.stack,
    "Error: no pitch -\nat g (https://play.throwingwood.com/p/-:3:4)",
  );
});

// ---------- the Apple apps' error reports (the same call, client ios/tvos/visionos) ----------

// What an app sends (API.md "An error report from an app"): no browser, installed or
// commit; its build number may come.
const APP_ERROR = {
  kind: "error",
  source: "error",
  message: "PitchError: the pitch closed before the match began",
  stack:
    "KubbPitch/PitchController.swift:412\nKubbRenderer/OnlinePitch.swift:88\nThrowingWood/GameModel.swift:240",
  version: "2.0.0",
  build: "565",
  engine: "1.13.10",
  client: "ios",
  mode: "pitch",
  os: "ios",
};

for (const kind of STORES)
  test(`${kind}: an app's error report is logged like the web's, its front its platform`, async () => {
    const h = harness(kind, {
      limits: { ...LIMITS, errorsPerDay: 3, errorBytesPerDay: 1 << 20 },
    });
    const sent = [
      APP_ERROR,
      { ...APP_ERROR, client: "tvos", os: "tvos", mode: "solo" },
      { ...APP_ERROR, client: "visionos", os: "visionos", mode: "practice" },
    ];
    for (const r of sent) {
      const ok = await h.post("/report", { r });
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      assert.deepEqual(ok.json, { ok: true });
    }
    assert.equal(h.records.kept.size, 0, "nothing stored");
    const lines = clientErrors(h.logs);
    assert.deepEqual(
      lines.map((l) => l.front),
      ["ios", "tvos", "visionos"],
    );
    assert.deepEqual(
      lines.map((l) => l.os),
      ["ios", "tvos", "visionos"],
    );
    const [line] = lines;
    assert.equal(line.build, "565");
    assert.equal(line.version, "2.0.0");
    assert.equal(line.engine, "1.13.10");
    assert.equal(line.message, APP_ERROR.message);
    assert.equal(line.stack, APP_ERROR.stack);
    assert.match(line.sig, /^[0-9a-f]{12}$/);
    assert.equal("kind" in line || "client" in line, false);
    assert.equal(products(h.logs).length, 0);
    // the same day's cap as the web's, all clients together
    const over = await h.post("/report", {
      r: { ...APP_ERROR, client: "web", os: "mac" },
    });
    assert.equal(over.status, 429);
    assert.equal(over.json.error, "too-many");
  });

test("an app's error report: the web's privacy rules, and nothing only a browser has", async () => {
  const h = harness();
  const bad = async (r, status = 400) =>
    assert.equal(
      (await h.post("/report", { r })).status,
      status,
      JSON.stringify(r),
    );
  for (const client of ["ios", "tvos", "visionos"]) {
    await bad({ ...APP_ERROR, client, browser: "safari" });
    await bad({ ...APP_ERROR, client, installed: true });
    await bad({ ...APP_ERROR, client, commit: "16c1be7" });
  }
  await bad({ ...APP_ERROR, client: "ipados" });
  await bad({ ...APP_ERROR, client: "android" });
  await bad({ ...APP_ERROR, build: 565 });
  await bad({ ...APP_ERROR, build: "565 (2.0.0)" });
  await bad({ ...APP_ERROR, build: "1234567" });
  await bad({ ...APP_ERROR, version: "2.0" });
  await bad({ ...APP_ERROR, os: "iPadOS 26.1" });
  await bad({ ...APP_ERROR, device: "iPhone17,1" });
  await bad({ ...APP_ERROR, member: "m-123" });
  await bad({ ...APP_ERROR, name: "Mighty Maple" });
  await bad({ ...APP_ERROR, pitch: CODE });
  await bad({ ...APP_ERROR, source: "crash" });
  await bad({ ...APP_ERROR, mode: "lobby" });
  await bad(
    { ...APP_ERROR, message: "x".repeat(LIMITS.errorMessageChars + 1) },
    413,
  );
  await bad(
    { ...APP_ERROR, stack: "x".repeat(LIMITS.errorStackChars + 1) },
    413,
  );
  assert.equal(clientErrors(h.logs).length, 0, "nothing refused is logged");
  // the web's report is as before; the least an app sends
  assert.equal((await h.post("/report", { r: ERROR_REPORT })).status, 200);
  assert.equal(
    (
      await h.post("/report", {
        r: { kind: "error", source: "error", message: "no", client: "tvos" },
      })
    ).status,
    200,
  );
  assert.equal(clientErrors(h.logs).at(-1).front, "tvos");
  // a client named as null is no client
  assert.equal(
    (
      await h.post("/report", {
        r: { kind: "error", source: "error", message: "no", client: null },
      })
    ).status,
    200,
  );
  assert.equal(clientErrors(h.logs).at(-1).front, "unknown");
  // a container's or a device's UUID, a home directory's name and a pitch's code that
  // got past an app are cut here
  const uuid = "3F2504E0-4F89-11D3-9A0C-0305E82C3301";
  await h.post("/report", {
    r: {
      ...APP_ERROR,
      message: `No file at /var/mobile/Containers/Data/Application/${uuid}/Library/kept.json for ${CODE}`,
      stack: `/Users/someone/Projects/x/ThrowingWood/GameModel.swift:240\nhttps://play.throwingwood.com/p/${CODE}?watch=1`,
    },
  });
  const line = clientErrors(h.logs).at(-1);
  const text = JSON.stringify(line);
  for (const gone of [uuid, CODE, "someone", "watch=1"])
    assert.ok(!text.includes(gone), `${gone} in ${text}`);
  assert.equal(
    line.message,
    "No file at /var/mobile/Containers/Data/Application/-/Library/kept.json for -",
  );
  assert.equal(
    line.stack,
    "/Users/-/Projects/x/ThrowingWood/GameModel.swift:240\nhttps://play.throwingwood.com/p/-",
  );
});

test("the function's error limits are the client's", () => {
  assert.equal(LIMITS.errorBytes, ERROR_LIMITS.bytes);
  assert.equal(LIMITS.errorMessageChars, ERROR_LIMITS.messageChars);
  assert.equal(LIMITS.errorStackChars, ERROR_LIMITS.stackChars);
});

test("a pitch's link preview before any match lives as long as the pitch server keeps the pitch (30 days)", async () => {
  const h = harness();
  await h.push(envelope("open", { host: "Mighty Maple" }));
  const open = await h.store.getOpen(CODE);
  assert.equal(LIMITS.openTtl, 30 * 24 * 3600);
  assert.equal(open.exp, Math.floor(T0 / 1000) + LIMITS.openTtl);
});

// ---------- seat accounts (PROTOCOL.md section 3b) ----------

for (const kind of STORES)
  test(`${kind}: a keep's seat accounts are kept with the match, and never served`, async () => {
    const h = harness(kind);
    const accounts = { A: ["AbCdEfGhIjKlMnOp"], B: [null, "Zz0_-Zz0_-Zz0_-Z"] };
    const { acts } = matchPushes();
    // the start carries them too: taken, recorded byte for byte, nothing else from them
    const st = envelope("start", {
      n: 1,
      m: 1,
      ts: T0,
      v: 1,
      doc: {},
      meta: META,
      h0: REPLAY.h0,
      snap: IN_PLAY,
      accounts,
    });
    assert.deepEqual((await h.push(st)).json, { ok: true });
    for (const a of acts) await h.push(a);
    const k = envelope("keep", {
      n: 1,
      at: T0,
      started: T0 - 1000,
      meta: META,
      h0: REPLAY.h0,
      log: REPLAY.log.map((e, i) => ({ a: e.a, h: e.h, ts: i })),
      accounts,
    });
    assert.deepEqual((await h.push(k)).json, { ok: true });
    const kept =
      kind === "memory"
        ? h.store.items.get(`pitch#${CODE}|game#0001`)
        : await h.item(`pitch#${CODE}`, "game#0001", ["accounts", "exp"]);
    assert.deepEqual(kept.accounts, accounts);
    const replay = await h.replay();
    assert.doesNotMatch(JSON.stringify(replay), /AbCdEfGhIjKlMnOp/);
    const res = await h.call("GET", "/replay", { query: `pitch=${CODE}` });
    assert.doesNotMatch(res.body, /AbCdEfGhIjKlMnOp/);
  });

test("seat accounts that are not the pitch's shape are dropped, the push still taken", () => {
  for (const bad of [
    "x",
    { A: ["short"] },
    { C: [] },
    { A: Array(13).fill(null) },
    { A: [null], B: [null] },
  ])
    assert.equal(accountsOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(accountsOf({ A: ["AbCdEfGhIjKlMnOp"] }), {
    A: ["AbCdEfGhIjKlMnOp"],
    B: [],
  });
});
