// The list of pitches (the 3.0 polish; backend/api/pitch-list.mjs and social.mjs, API.md
// "The list of pitches"): the pure parts (folding, the live signature and read, the
// ranking), then `GET pitches/list` over the memory table and over the DynamoDB table on
// a fake, with a stand-in for the pitch server's live read. Nothing here calls out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { SOCIAL_LIMITS, fadedAt } from "../../backend/api/social.mjs";
import {
  LIST_LIMITS,
  foldName,
  indexRow,
  liveReader,
  liveSignature,
  rankRows,
  rankedPage,
} from "../../backend/api/pitch-list.mjs";
import { sign } from "../../backend/api/push.mjs";
import { sign as workerSign } from "../../backend/pitch-server/src/push.mjs";
import { HOUSE_CODES } from "../../backend/pitch-server/src/house.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 11, 18, 0, 0);
const DAY = 24 * 3600 * 1000;
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-card-key";
const POINT = { lat: 45, lon: -93.3 };

test("indexRow: a place from before 3.0 with no game fades from its last change", () => {
  const shownName = (n) => n ?? "A pitch";
  const old = { name: "Old", changed: T0, games: 0 };
  const row = indexRow("acrnacrn", old, { shownName, mode: "open" });
  assert.equal(row.changed, T0);
  assert.equal(fadedAt(row, T0 + 89 * DAY), null);
  assert.equal(fadedAt(row, T0 + 91 * DAY), fadedAt(old, T0 + 91 * DAY));
  assert.ok(fadedAt(row, T0 + 91 * DAY) !== null);
  // a made pitch carries no `changed`: its making counts
  const made = indexRow(
    "acrnacrn",
    { ...old, made: T0 },
    { shownName, mode: "open" },
  );
  assert.equal(made.changed, undefined);
});

test("foldName: lower case, accents off", () => {
  assert.equal(foldName("Café Ängen"), "cafe angen");
  assert.equal(foldName("GRANDMA'S"), "grandma's");
  assert.equal(foldName(null), "");
});

test("the live signature is the one the pitch server checks", async () => {
  const at = "1795280938959";
  assert.equal(
    liveSignature(SECRET, at),
    `sha256=${await workerSign(SECRET, `throwing-wood live ${at}`)}`,
  );
});

test("the live read: signed, kept 5 seconds, none (and a warning) when it fails", async () => {
  let t = T0;
  const seen = [];
  const logs = [];
  let answer = () => ({
    status: 200,
    json: async () => ({
      now: t,
      pitches: [{ pitch: "abc", players: 2, watchers: 1 }],
    }),
  });
  const live = liveReader({
    key: async () => SECRET,
    now: () => t,
    log: (l) => logs.push(l),
    fetch: async (url, opts) => {
      seen.push(opts.headers);
      return answer();
    },
  });
  const map = await live();
  assert.equal(map.get("abc").players, 2);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]["x-live-at"], String(T0));
  assert.equal(seen[0]["x-live-signature"], liveSignature(SECRET, String(T0)));
  // kept
  t += LIST_LIMITS.liveMs - 1;
  await live();
  assert.equal(seen.length, 1);
  // a 404 (an unsigned read, or a pitch server before 33): none, and a warning
  t += 2;
  answer = () => ({ status: 404, json: async () => ({}) });
  assert.equal(await live(), null);
  assert.equal(logs.at(-1).event, "warn");
  assert.equal(logs.at(-1).warn, "live");
  // a throw: none
  t += LIST_LIMITS.liveMs;
  answer = () => {
    throw new TypeError("fetch failed");
  };
  assert.equal(await live(), null);
  assert.equal(logs.length, 2);
  // no key: no read at all
  const none = liveReader({
    key: async () => null,
    fetch: async () => assert.fail("no read without a key"),
  });
  assert.equal(await none(), null);
});

test("rankRows: a session's tiers, a guest's, ties to the newest game", () => {
  const row = (code, x = {}) => ({
    code,
    friends: [],
    mine: false,
    followed: false,
    played: false,
    house: false,
    open: true,
    free: null,
    players: 0,
    watchers: 0,
    state: "waiting",
    level: null,
    isNew: false,
    last: 0,
    ...x,
  });
  const rows = [
    row("rest-old", { last: 1 }),
    row("rest-new", { last: 5 }),
    row("house-pro", { house: true, level: "pro" }),
    row("played", { played: true, last: 2 }),
    row("busy", { players: 2, state: "playing", free: 0 }),
    row("house-club", { house: true, level: "club" }),
    row("need", { players: 1, free: 3 }),
    row("mine-on", { mine: true, players: 1, state: "playing", free: 0 }),
    row("friends", { friends: [{ name: "A", tag: "#A" }], players: 2 }),
  ];
  const s = rankRows(rows, { signedIn: true, level: "club" });
  assert.deepEqual(
    s.map((r) => r.code),
    [
      "friends",
      "mine-on",
      "need",
      "house-club",
      "busy",
      "played",
      "house-pro",
      "rest-new",
      "rest-old",
    ],
  );
  assert.deepEqual(
    s.map((r) => r.why),
    [
      "friends",
      "yours",
      "need",
      "house",
      "busy",
      "played",
      "house",
      "open",
      "open",
    ],
  );
  const g = rankRows(rows, { signedIn: false, level: "pro" });
  assert.deepEqual(
    g.map((r) => r.code),
    // a guest has no friends, nothing of their own: a row whose free seats are not
    // known is busy, not needing a player; the rest by who is on, then the newest game
    [
      "need",
      "house-pro",
      "busy",
      "friends",
      "mine-on",
      "house-club",
      "rest-new",
      "played",
      "rest-old",
    ],
  );
});

function setup({ kind = "memory" } = {}) {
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
  // the pitch server's live read, as the test sets it
  let liveRows = null;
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
      socialLimits: { ...SOCIAL_LIMITS, pitchesPerAccountDay: 100 },
      cardKey: async () => null,
      // every typed name is fine here
      typedNames: {
        judge: async (kind, list) => ({
          verdicts: list.map(() => ({ ok: true, reason: "fine" })),
          suggestions: [],
        }),
        on: () => true,
      },
      live: async () =>
        liveRows ? new Map(liveRows.map((p) => [p.pitch, p])) : null,
    },
    watch: { store, apns: null, limits: SOCIAL_LIMITS },
  });
  let ip = 0;
  async function call(method, path, { body, cookie, query = "" } = {}) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: `10.2.${++ip % 250}.9`,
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
    };
  }
  async function keep(pitch, n, accounts, expected = 200) {
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch,
        made: t,
        k: `keep:${n}`,
        topic: "keep",
        sent: t,
        body: {
          pitch,
          n,
          at: t,
          started: t,
          meta: {},
          h0: "h",
          log: [{ a: { t: "x" }, h: "h1", ts: t }],
          accounts,
        },
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${pitch}:${t}:keep:${n}`,
      },
      body: raw,
    });
    assert.equal(res.status, expected, res.body);
  }
  const make = async (who, body) => {
    const res = await call("POST", "/pitches", {
      cookie: who.cookie,
      body: { scene: "beach", mode: "open", ...body },
    });
    assert.equal(res.status, 201, res.body);
    return res.json.pitch.code;
  };
  const list = (query = "", cookie) =>
    call("GET", "/pitches/list", { query, cookie });
  return {
    call,
    signIn,
    keep,
    make,
    list,
    store,
    lines,
    setLive: (rows) => (liveRows = rows),
    advance: (ms) => (t += ms),
  };
}

const codes = (res) => res.json.pitches.map((p) => p.code);
const houses = Object.values(HOUSE_CODES);

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: the list: open pitches and the houses for anyone, a viewer's own, never a Quick Pitch`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("other@example.com");
    const open = await s.make(a, { name: "Café Ängen" });
    const nearby = await s.make(a, {
      mode: "nearby",
      point: POINT,
      scene: "night",
    });
    const invite = await s.make(a, { mode: "invite" });
    const quick = (
      await s.call("POST", "/pitches", {
        body: { scene: "beach", quick: true },
      })
    ).json.pitch.code;
    // the index rows: the two listed pitches only
    const idx = (await s.store.query("list#open")).map((r) =>
      r.sk.slice("pitch#".length),
    );
    assert.deepEqual(idx.sort(), [open, nearby].sort());
    const row = await s.store.get("list#open", `pitch#${open}`);
    assert.equal(row.name, "Café Ängen");
    assert.equal(row.fold, "cafe angen");
    assert.equal(row.mode, "open");

    // a guest: the houses, then the rest; no live read is 0 on and waiting
    const guest = await s.list();
    assert.equal(guest.status, 200, guest.body);
    assert.equal(guest.json.total, 5);
    assert.equal(guest.json.next, null);
    assert.equal(guest.json.fallback, null);
    assert.ok(!codes(guest).includes(invite));
    assert.ok(!codes(guest).includes(quick));
    assert.deepEqual(codes(guest).slice(0, 3), [
      HOUSE_CODES.club,
      HOUSE_CODES.beginner,
      HOUSE_CODES.pro,
    ]);
    const club = guest.json.pitches[0];
    assert.equal(club.name, "Clubhouse Green");
    assert.equal(club.house, true);
    assert.equal(club.level, "club");
    assert.equal(club.why, "house");
    const mine = guest.json.pitches.find((p) => p.code === open);
    assert.equal(mine.players, 0);
    assert.equal(mine.state, "waiting");
    assert.equal(mine.seats, null);
    assert.equal(mine.free, null);
    assert.equal(mine.mine, false);
    assert.equal(mine.quick, false);
    assert.equal(mine.faded, false);
    assert.ok(Number.isSafeInteger(mine.fadesAt));
    assert.ok(mine.tag?.startsWith("#"));
    assert.equal("km" in mine, false);
    assert.equal("open" in mine, false);
    // level puts its house first
    assert.equal(codes(await s.list("level=pro"))[0], HOUSE_CODES.pro);

    // the maker: their Invite only pitch too, as theirs
    const own = await s.list("", a.cookie);
    assert.equal(own.json.total, 6);
    const inv = own.json.pitches.find((p) => p.code === invite);
    assert.equal(inv.mine, true);
    assert.equal(inv.mode, "invite");
    const yours = await s.list("filter=yours", a.cookie);
    assert.deepEqual(codes(yours).sort(), [open, nearby, invite].sort());
    // someone else: not theirs, and not the Invite only one
    assert.equal((await s.list("filter=yours", b.cookie)).json.total, 0);
    assert.ok(!codes(await s.list("", b.cookie)).includes(invite));
    // signed out: the personal filters say so
    for (const f of ["yours", "following", "played"]) {
      const res = await s.list(`filter=${f}`);
      assert.equal(res.status, 401, f);
      assert.equal(res.json.error, "signed-out");
    }
    // the shapes refused
    assert.equal((await s.list("filter=hot")).json.error, "bad-filter");
    assert.equal((await s.list("level=god")).json.error, "bad-level");
    assert.equal((await s.list(`q=${"x".repeat(41)}`)).json.error, "bad-query");
    assert.equal((await s.list("cursor=zzz")).json.error, "bad-cursor");
    // q folds accents and case; scene narrows; house and new
    assert.deepEqual(codes(await s.list("q=CAFE")), [open]);
    assert.deepEqual(codes(await s.list("q=angen")), [open]);
    assert.deepEqual(codes(await s.list("scene=night")), [nearby]);
    assert.equal((await s.list("filter=house")).json.total, 3);
    assert.deepEqual(
      codes(await s.list("filter=new")).sort(),
      [open, nearby].sort(),
    );
    // one product line a call: the filter and the rows, never who or a code
    const lines = s.lines.filter(
      (l) => l.event === "product" && l.action === "pitches-list",
    );
    assert.ok(lines.length > 5);
    assert.deepEqual(Object.keys(lines.at(-1)).sort(), [
      "action",
      "event",
      "filter",
      "n",
    ]);
  });

  test(`${kind}: the list: follows by a tap, played, friends on now, who needs a player, the fallback`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const b = await s.signIn("friend@example.com");
    const c = await s.signIn("viewer@example.com");
    const p1 = await s.make(a, {});
    const p2 = await s.make(a, {});
    const p3 = await s.make(a, {});
    // b and c play a game on p1: friends, and p1 is played
    await s.keep(p1, 1, { A: [b.id], B: [c.id] });
    assert.deepEqual(codes(await s.list("filter=played", c.cookie)), [p1]);
    // c follows p2 by a tap
    assert.equal(
      (await s.call("PUT", `/account/watch/${p2}`, { cookie: c.cookie }))
        .status,
      200,
    );
    assert.deepEqual(codes(await s.list("filter=following", c.cookie)), [p2]);
    // need: none yet; the house at the level instead
    const none = await s.list("filter=need&level=beginner");
    assert.equal(none.json.total, 0);
    assert.equal(none.json.fallback.code, HOUSE_CODES.beginner);
    assert.equal(none.json.fallback.why, "house");
    // live: b is on p3 waiting with seats free; someone plays on p2; the club house's
    // copy 1 is busy, so a newcomer opens copy 2
    s.setLive([
      {
        pitch: p3,
        players: 1,
        watchers: 0,
        seats: 4,
        free: 3,
        state: "waiting",
        accts: [b.id],
      },
      {
        pitch: p2,
        players: 2,
        watchers: 3,
        seats: 2,
        free: 0,
        state: "playing",
        score: { A: 2, B: 1 },
        accts: [],
      },
      {
        pitch: HOUSE_CODES.club,
        players: 2,
        watchers: 1,
        seats: 2,
        free: 0,
        state: "playing",
        house: "club",
        accts: [],
      },
    ]);
    const seen = await s.list("", c.cookie);
    assert.equal(seen.json.pitches[0].code, p3);
    assert.equal(seen.json.pitches[0].why, "friends");
    assert.equal(seen.json.pitches[0].friends.length, 1);
    assert.equal(
      seen.json.pitches[0].friends[0].tag,
      (await s.store.get(`acct#${b.id}`, "tag"))?.tag ?? null,
    );
    assert.equal(seen.json.pitches[1].code, p2);
    assert.equal(seen.json.pitches[1].why, "following");
    assert.equal(seen.json.pitches[1].watchers, 3);
    assert.deepEqual(seen.json.pitches[1].score, { A: 2, B: 1 });
    const house = seen.json.pitches.find((p) => p.level === "club" && p.house);
    assert.notEqual(house.code, HOUSE_CODES.club);
    assert.ok(house.code.startsWith(HOUSE_CODES.club));
    assert.equal(house.players, 2);
    assert.equal(house.watchers, 1);
    // a guest sees no friends; need lists p3 now
    const need = await s.list("filter=need");
    assert.deepEqual(codes(need), [p3]);
    assert.equal(need.json.fallback, null);
    assert.deepEqual(need.json.pitches[0].friends, []);
    assert.deepEqual(codes(await s.list("filter=playing")).includes(p2), true);
    // the pitch card says how many are on it now
    const card = await s.call("GET", `/pitch/${p2}`);
    assert.equal(card.json.pitch.on, 5);
    const quiet = await s.call("GET", `/pitch/${p1}`);
    assert.equal(quiet.json.pitch.on, 0);
  });

  test(`${kind}: the index: deleting the maker's account takes their pitches off it`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const p = await s.make(a, { mode: "open" });
    assert.ok(await s.store.get("list#open", `pitch#${p}`));
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    assert.equal(await s.store.get("list#open", `pitch#${p}`), null);
  });

  test(`${kind}: the index: a scene change, pulling up stakes, fading, opening again, near, pages`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("maker@example.com");
    const p = await s.make(a, { mode: "nearby", point: POINT });
    // the scene changes on the index row
    assert.equal(
      (
        await s.call("PUT", `/pitch/${p}/scene`, {
          cookie: a.cookie,
          body: { scene: "night" },
        })
      ).status,
      200,
    );
    assert.equal((await s.store.get("list#open", `pitch#${p}`)).scene, "night");
    // a game refreshes it
    await s.keep(p, 1, { A: [a.id], B: [] });
    assert.equal((await s.store.get("list#open", `pitch#${p}`)).games, 1);
    // near: by a point, with whole kilometres; far away, none
    const near = await s.list(`filter=near&lat=45.05&lon=-93.3`);
    assert.deepEqual(codes(near), [p]);
    assert.equal(near.json.pitches[0].km, 6);
    assert.equal((await s.list(`filter=near&lat=10&lon=10`)).json.total, 0);
    assert.equal((await s.list("filter=near")).json.error, "bad-place");
    // 90 days with no game: faded, off the list (the row stays until it is opened again)
    s.advance(91 * DAY);
    assert.equal((await s.list()).json.total, 3);
    assert.equal(
      (await s.call("POST", `/pitch/${p}/open-again`, { cookie: a.cookie }))
        .status,
      401, // the session ended in 91 days
    );
    const a2 = await s.signIn("maker@example.com");
    assert.equal(
      (await s.call("POST", `/pitch/${p}/open-again`, { cookie: a2.cookie }))
        .status,
      200,
    );
    s.advance(LIST_LIMITS.indexMs);
    assert.ok(codes(await s.list()).includes(p));
    // pulled up: its row goes
    assert.equal(
      (await s.call("DELETE", `/pitch/${p}`, { cookie: a2.cookie })).status,
      204,
    );
    assert.equal(await s.store.get("list#open", `pitch#${p}`), null);
    // pages of 20, the cursor opaque
    for (let i = 0; i < 22; i++) await s.make(a2, {});
    s.advance(LIST_LIMITS.indexMs);
    const one = await s.list();
    assert.equal(one.json.total, 25);
    assert.equal(one.json.pitches.length, 20);
    const two = await s.list(`cursor=${one.json.next}`);
    assert.equal(two.json.pitches.length, 5);
    assert.equal(two.json.next, null);
    const all = new Set([...codes(one), ...codes(two)]);
    assert.equal(all.size, 25);
  });
}

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: redelivery completes a failed pair exactly once, even after deletion`, async () => {
    const s = setup({ kind }),
      a = await s.signIn("anna@example.com"),
      b = await s.signIn("ben@example.com");
    const code = await s.make(a, {}),
      pk = "pitch#" + code,
      accounts = { A: [a.id], B: [b.id] };
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (!failed && ops.some((op) => op.sk?.startsWith("with#"))) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    await s.keep(code, 1, accounts, 500);
    assert.ok(failed);
    assert.equal(await s.store.get("acct#" + a.id, "with#" + b.id), null);
    await s.keep(code, 1, accounts);
    await s.keep(code, 1, accounts);
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      assert.equal(
        (await s.store.get("acct#" + x.id, "with#" + y.id)).games,
        1,
      );
      assert.equal((await s.store.get(pk, "player#" + x.id)).games, 1);
    }
    assert.equal((await s.store.get(pk, "place")).games, 1);
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    await s.keep(code, 2, accounts);
    assert.deepEqual(await s.store.query("acct#" + a.id), []);
    assert.equal(await s.store.get(pk, "player#" + a.id), null);
    assert.equal((await s.store.get(pk, "place")).regulars, 1);
    assert.equal(await s.store.get("list#open", pk), null);
  });
  test(`${kind}: discovery reads no match, log or badge history`, async () => {
    const s = setup({ kind }),
      a = await s.signIn("anna@example.com"),
      pk = "acct#" + a.id;
    for (let i = 0; i < 1000; i++)
      for (const prefix of ["match#", "log#", "badge#"])
        await s.store.put({ pk, sk: prefix + i });
    const query = s.store.query.bind(s.store);
    assert.ok((await query(pk)).length >= 3000);
    let read = 0;
    s.store.query = async (...args) => {
      const out = await query(...args);
      if (args[0] === pk) read += out.length;
      return out;
    };
    assert.equal((await s.list("", a.cookie)).status, 200);
    assert.equal(read, 0);
  });
  test(`${kind}: pagination survives reordering, including the stored continuation`, async () => {
    const { store } = setup({ kind });
    const ranked = Array.from({ length: 132 }, (_, i) => ({
      code: "pitch" + i,
    }));
    let cursor;
    const all = [];
    do {
      const page = await rankedPage({
        ranked,
        cursor,
        store,
        now: T0,
        size: 20,
      });
      all.push(...page.rows.map((r) => r.code));
      ranked.reverse();
      cursor = page.next;
      if (all.length === 100) assert.ok(cursor.page);
    } while (cursor);
    assert.equal(new Set(all).size, 132);
    assert.equal(all.length, 132);
  });
}
