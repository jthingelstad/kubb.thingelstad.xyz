// Emotes in the api (backend/api/emotes.mjs, API.md "Emotes", docs/EMOTES.md): the
// catalog copy, buying with chips in one write, the favorites, the card's `e`, counting a
// pitch's emotes once a push key, the replay's `emotes` without who sent them, the three
// most used, the export and leaving. On the accounts table in memory and over DynamoDB on
// a fake. The engine's jobs are a fake here; nothing talks to the cloud.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { sign, readPush } from "../../backend/api/push.mjs";
import { CHIPS_RULES } from "../../backend/api/chips.mjs";
import {
  EMOTE_CATALOG,
  FREE_EMOTES,
  bitsOwned,
  createEmotes,
  keptEmotesOf,
  ownedBits,
  priceOf,
  tallyOf,
  topUsed,
} from "../../backend/api/emotes.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import * as pitchCard from "../../backend/pitch-server/card.mjs";
import { API_EMOTES_FILE, wanted } from "../../tools/emotes-catalog.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 14, 18, 0, 0);
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
const CARD_KEY = "test-card-key-not-a-secret";
const CODE = "k7mpq2rstw";
const MADE = T0 - 60_000;
const SNAP = JSON.stringify({ save: { game: { winner: "A", turn: 9 } } });
const ID = "AbCdEfGhIjKlMnOp";

// emotes by tier, none of them free
const BEGINNER = "side-eye-king"; // n 2
const CLUB = "popcorn-kubb"; // n 9
const CLUB2 = "on-fire"; // n 10
const PRO = "timber"; // n 30
const FLAG = "flag-se"; // n 67
const FREE = "crying-baton"; // n 1, one of the free eight

// The engine's jobs, faked: every match is a person on A1 against a bot.
function fakeEngine() {
  return async (job) => {
    if (job.facts) {
      const seat = (side, extra) => ({
        date: job.facts.date,
        season: "2026-12",
        where: job.facts.where,
        side,
        seat: 1,
        name: "Someone",
        key: `member-${side}1`,
        bot: false,
        result: side === "A" ? "won" : "lost",
        how: "king",
        doubles: 0,
        ...extra,
      });
      return {
        ok: true,
        engine: "3.0.5",
        match: { winner: "A", how: "king", people: { A: 1, B: 0 } },
        seats: [seat("A"), seat("B", { bot: true, level: "club" })],
      };
    }
    return {
      ok: true,
      engine: "3.0.5",
      adornments: [10, 30, 60],
      counts: job.count.players.map(() => ({ badges: [] })),
    };
  };
}

function setup({ kind = "memory", chipsOn = true, rules = CHIPS_RULES } = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fakeDynamo(), table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const switches = { chips: chipsOn };
  const api = createApi({
    store: pitches,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
    log: (line) => lines.push(line),
    recordPush: async () => "kept",
    recordGame: async () => {},
    verifyMatch: async () => ({ ok: true }),
    reelEngines: ["3.0"],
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
      cardKey: async () => CARD_KEY,
      emotes: { chipsOn: () => switches.chips, rules },
    },
    badges: { store, runBadges: fakeEngine() },
    watch: { store, apns: null },
  });
  let ip = 0;
  async function call(
    method,
    path,
    { body, cookie, headers = {}, origin = ORIGIN } = {},
  ) {
    const [p, q = ""] = path.split("?");
    const res = await api.handle({
      method,
      path: `/api${p}`,
      query: new URLSearchParams(q),
      headers: {
        ...(origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: `10.3.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email) {
    await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    const cookie = res.headers["set-cookie"].split(";")[0];
    const saved = await call("PUT", "/account/card", {
      cookie,
      body: { name: "Brave Birch", king: "day" },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    return { cookie, id: res.json.account.id, tag: res.json.account.tag };
  }
  // chips to spend, as matches and badges would have paid them
  const giveChips = (id, balance) =>
    store.put({ pk: `acct#${id}`, sk: "chips", balance, rev: 7 });
  // a push signed as the pitch server signs it; answers its status and body
  async function push(topic, k, body, { code = CODE } = {}) {
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch: code,
        made: MADE,
        k,
        topic,
        sent: t,
        body,
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${code}:${MADE}:${k}`,
      },
      body: raw,
    });
    return { status: res.status, json: JSON.parse(res.body) };
  }
  // match n kept on the pitch with its emotes (and a tally), then its final snapshot
  async function keepMatch({ n = 1, code = CODE, emotes, tally, accounts }) {
    const res = await push(
      "keep",
      `keep:${n}`,
      {
        pitch: code,
        n,
        at: t,
        meta: { v: 1, engine: "3.0", setup: {} },
        h0: "0",
        log: [{ a: { type: "throw" }, h: "1", ts: t }],
        ...(accounts ? { accounts } : {}),
        ...(emotes ? { emotes } : {}),
        ...(tally ? { tally } : {}),
      },
      { code },
    );
    assert.equal(res.status, 200, JSON.stringify(res.json));
    await pitches.putFinal(code, { made: MADE, n, snap: SNAP, exp: 9e9 });
    return res;
  }
  const tallyPush = (at, tally, { code = CODE } = {}) =>
    push("tally", `tally:${at}`, { pitch: code, tally }, { code });
  return {
    api,
    call,
    signIn,
    giveChips,
    push,
    keepMatch,
    tallyPush,
    store,
    pitches,
    lines,
    switches,
    advance: (ms) => (t += ms),
  };
}

// the ledger's spends (signing up may have paid a badge's chips beside them)
const ledger = async (store, id) =>
  (await store.query(`acct#${id}`)).filter(
    (r) => r.sk.startsWith("chips#") && r.kind === "emote",
  );
// a card token's payload, as signed
const payloadOf = (token) =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
const products = (lines, action) =>
  lines.filter((l) => l.event === "product" && l.action === action);

test("the api's catalog is the catalog's (node tools/emotes-catalog.mjs write)", () => {
  assert.equal(readFileSync(API_EMOTES_FILE, "utf8"), wanted());
  const art = JSON.parse(
    readFileSync(
      new URL("../../public/art/emotes/catalog.json", import.meta.url),
    ),
  );
  assert.equal(EMOTE_CATALOG.catalogRevision, art.catalogRevision);
  assert.equal(EMOTE_CATALOG.emotes.length, art.emotes.length);
  // the free eight are the catalog's defaultAvailable
  assert.deepEqual(
    FREE_EMOTES,
    art.emotes
      .filter((e) => e.defaultAvailable)
      .sort((a, b) => a.n - b.n)
      .map((e) => e.id),
  );
  assert.equal(FREE_EMOTES.length, 8);
});

test("prices by tier, a flag at the flags price", () => {
  const of = (id) => EMOTE_CATALOG.emotes.find((e) => e.id === id);
  assert.deepEqual(CHIPS_RULES.emotes, {
    beginner: 250,
    club: 1000,
    pro: 2500,
    flags: 250,
  });
  assert.equal(priceOf(of(BEGINNER)), 250);
  assert.equal(priceOf(of(CLUB)), 1000);
  assert.equal(priceOf(of(PRO)), 2500);
  assert.equal(priceOf(of(FLAG)), 250);
  // every emote has a price
  for (const e of EMOTE_CATALOG.emotes)
    assert.ok(Number.isSafeInteger(priceOf(e)) && priceOf(e) > 0, e.id);
});

// The pitch server's card.mjs emoteBits and ownsEmote (PROTOCOL.md section 5 "emote"),
// copied here as the reference the api's bytes must equal
const pitchBits = (ns) => {
  const bytes = new Uint8Array(Math.ceil(Math.max(0, ...ns) / 8));
  for (const n of ns) bytes[(n - 1) >> 3] |= 1 << ((n - 1) & 7);
  return Buffer.from(bytes).toString("base64url");
};
const pitchOwns = (e, n) => {
  const bytes = Buffer.from(e, "base64url");
  const i = n - 1;
  return Boolean(i >> 3 < bytes.length && (bytes[i >> 3] >> (i & 7)) & 1);
};
const idOf = (n) => EMOTE_CATALOG.emotes.find((e) => e.n === n).id;

test("the card's `e` is the pitch server's bytes: n = 1, 8, 9 and 72", async () => {
  const ns = [1, 8, 9, 72];
  const e = ownedBits(ns.map(idOf));
  // emote n is bit (n - 1) & 7, least significant first, of byte (n - 1) >> 3
  assert.deepEqual(
    [...Buffer.from(e, "base64url")],
    [0x81, 0x01, 0, 0, 0, 0, 0, 0, 0x80],
  );
  assert.equal(e, "gQEAAAAAAACA");
  assert.equal(e, pitchBits(ns));
  for (let n = 1; n <= 80; n++) assert.equal(pitchOwns(e, n), ns.includes(n));
  // every emote alone, and the free eight, the same bytes as the pitch's
  for (const x of EMOTE_CATALOG.emotes)
    assert.equal(ownedBits([x.id]), pitchBits([x.n]), x.id);
  const free = EMOTE_CATALOG.emotes.filter((x) => x.defaultAvailable);
  assert.equal(ownedBits(FREE_EMOTES), pitchBits(free.map((x) => x.n)));
  // the pitch server's own functions, once it carries them (PR #453)
  if (pitchCard.emoteBits) {
    assert.equal(e, pitchCard.emoteBits(ns));
    for (let n = 1; n <= 80; n++)
      assert.equal(pitchCard.ownsEmote(e, n), ns.includes(n));
  }
});

test("the card's `e`: bit n - 1, least significant first, trailing zero bytes left off", () => {
  assert.equal(ownedBits([]), "");
  // emote 1 is byte 0's 0x01
  assert.equal(ownedBits([FREE]), Buffer.from([0x01]).toString("base64url"));
  // emote 9 is byte 1's 0x01
  assert.equal(ownedBits([CLUB]), Buffer.from([0, 0x01]).toString("base64url"));
  // the free eight: 1, 3, 4, 5, 6, 7, 8 and 35
  const free = ownedBits(FREE_EMOTES);
  assert.deepEqual(bitsOwned(free), [1, 3, 4, 5, 6, 7, 8, 35]);
  assert.deepEqual(
    [...Buffer.from(free, "base64url")],
    [0b11111101, 0, 0, 0, 0b00000100],
  );
  // every emote: as many bytes as the highest n needs, so a new emote (n 73 and up)
  // needs only the catalog (docs/EMOTES.md "Where the art lives")
  const all = ownedBits(EMOTE_CATALOG.emotes.map((e) => e.id));
  const top = Math.max(...EMOTE_CATALOG.emotes.map((e) => e.n));
  assert.equal(Buffer.from(all, "base64url").length, ((top - 1) >> 3) + 1);
  assert.equal(bitsOwned(all).length, EMOTE_CATALOG.emotes.length);
  assert.ok(!/[=+/]/.test(all));
});

test("a keep's emotes and a tally are checked; what does not pass is left out", () => {
  const acct = "AbCdEfGhIjKlMnOp";
  const good = { s: 3, d: 1200, by: "A", seat: 1, id: CLUB, acct };
  assert.deepEqual(keptEmotesOf([good]), [good]);
  assert.deepEqual(
    keptEmotesOf([
      good,
      { ...good, id: "no-such-emote" },
      { ...good, by: "C" },
      { ...good, s: -1 },
      { ...good, d: 1.5 },
      { ...good, seat: "1" },
      { ...good, acct: "not an id" },
      { s: 0, d: 0, by: "w", id: FREE },
      { s: 0, d: 0, by: "w", seat: 2, id: FREE },
      "not an object",
    ]),
    [
      good,
      { s: 3, d: 1200, by: "A", seat: 1, id: CLUB }, // a bad acct: counted for no one
      { s: 0, d: 0, by: "w", id: FREE },
      { s: 0, d: 0, by: "w", id: FREE }, // a watcher has no seat
    ],
  );
  // at most 300 a game; anything but a list is none
  assert.equal(keptEmotesOf(Array(400).fill(good)).length, 300);
  assert.deepEqual(keptEmotesOf({ a: 1 }), []);
  assert.deepEqual(keptEmotesOf(Array(5000).fill(good)), []);
  assert.deepEqual(
    tallyOf({
      [acct]: { [CLUB]: 2, "no-such-emote": 4, [FREE]: 0, [PRO]: 1.5 },
      "bad id": { [CLUB]: 1 },
      AAAAAAAAAAAAAAAA: { [FLAG]: 100_001 },
    }),
    { [acct]: { [CLUB]: 2 } },
  );
  // a match the pitch kept no replay of folds up to 300 into one count
  assert.deepEqual(tallyOf({ [acct]: { [FLAG]: 300 } }), {
    [acct]: { [FLAG]: 300 },
  });
  // at most 256 (account, emote) counts
  const many = {};
  for (let i = 0; i < 100; i++)
    many[`Acct${String(i).padStart(12, "0")}`] = {
      [FREE]: 1,
      [CLUB]: 1,
      [PRO]: 1,
    };
  const cells = Object.values(tallyOf(many)).flatMap((x) => Object.keys(x));
  assert.equal(cells.length, 256);
  assert.equal(tallyOf(null), null);
  assert.equal(tallyOf([1]), null);
  assert.equal(tallyOf({ [acct]: {} }), null);
});

test("readPush carries a keep's emotes and tally, and a tally push's", () => {
  const acct = "AbCdEfGhIjKlMnOp";
  const msg = (topic, k, body) =>
    readPush(
      Buffer.from(
        JSON.stringify({
          v: 1,
          pitch: CODE,
          made: MADE,
          k,
          topic,
          sent: T0,
          body,
        }),
      ),
      `${CODE}:${MADE}:${k}`,
    );
  const keep = msg("keep", "keep:1", {
    pitch: CODE,
    n: 1,
    at: T0,
    log: [],
    emotes: [
      { s: 0, d: 5, by: "B", seat: 0, id: PRO, acct },
      { s: 0, d: 5, by: "B", seat: 0, id: "nope", acct },
    ],
    tally: { [acct]: { [FREE]: 3 } },
  });
  assert.deepEqual(keep.body.emotes, [
    { s: 0, d: 5, by: "B", seat: 0, id: PRO, acct },
  ]);
  assert.deepEqual(keep.body.tally, { [acct]: { [FREE]: 3 } });
  const tally = msg("tally", `tally:${T0}`, {
    pitch: CODE,
    tally: { [acct]: { [FREE]: 1, nope: 2 } },
  });
  assert.deepEqual(tally.body, {
    pitch: CODE,
    tally: { [acct]: { [FREE]: 1 } },
  });
  assert.throws(() => msg("tally", "tally:soon", { pitch: CODE, tally: {} }), {
    code: "bad-message",
  });
  // a lobby carries no tally: the pitch never puts one on it (it is not retried)
  const lob = msg("lobby", `lobby:${T0}`, {
    pitch: CODE,
    people: 1,
    tally: { [acct]: { [FREE]: 1 } },
  });
  assert.equal(lob.body.tally, undefined);
  // without them, nothing
  const bare = msg("keep", "keep:1", { pitch: CODE, n: 1, at: T0, log: [] });
  assert.deepEqual(bare.body.emotes, []);
  assert.equal(bare.body.tally, null);
});

test("the most used: count first, then the catalog's order, three at most", () => {
  assert.deepEqual(
    topUsed({ [PRO]: 5, [CLUB2]: 3, [CLUB]: 3, [FREE]: 1, junk: 9, [FLAG]: 0 }),
    [
      { id: PRO, count: 5 },
      { id: CLUB, count: 3 },
      { id: CLUB2, count: 3 },
    ],
  );
  assert.deepEqual(topUsed(null), []);
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: buying: enough chips, too few, already owned, unknown, free`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    // nothing bought yet: the free eight, no favorites (the balance is what signing
    // up paid: the badges' chips)
    const first = await s.call("GET", "/account/emotes", { cookie: a.cookie });
    assert.equal(first.status, 200);
    assert.deepEqual(first.json, {
      catalogRevision: EMOTE_CATALOG.catalogRevision,
      owned: FREE_EMOTES,
      fav: [],
      prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
      balance: (await s.store.get(`acct#${a.id}`, "chips"))?.balance ?? 0,
      used: {},
    });
    await s.giveChips(a.id, 1500);

    const buy = (id) =>
      s.call("POST", "/account/emotes/buy", { cookie: a.cookie, body: { id } });
    const bought = await buy(CLUB);
    assert.equal(bought.status, 200, JSON.stringify(bought.json));
    assert.equal(bought.json.bought, true);
    assert.equal(bought.json.balance, 500);
    assert.ok(bought.json.owned.includes(CLUB));
    assert.equal(bought.json.owned.length, 9);
    // the chips row, the emotes row and the ledger row, together
    assert.equal((await s.store.get(`acct#${a.id}`, "chips")).balance, 500);
    assert.deepEqual((await s.store.get(`acct#${a.id}`, "emotes")).owned, [
      CLUB,
    ]);
    const rows = await ledger(s.store, a.id);
    assert.equal(rows.length, 1);
    assert.match(rows[0].sk, /^chips#\d{13}#e#popcorn-kubb$/);
    assert.equal(rows[0].amount, -1000);
    assert.equal(rows[0].kind, "emote");
    // GET account/chips shows the spend
    const chips = await s.call("GET", "/account/chips", { cookie: a.cookie });
    assert.deepEqual(
      chips.json.recent.find((r) => r.kind === "emote"),
      {
        at: T0,
        kind: "emote",
        amount: -1000,
        emote: CLUB,
      },
    );
    assert.equal(chips.json.balance, 500);

    // already owned: a success, nothing charged
    const again = await buy(CLUB);
    assert.equal(again.status, 200);
    assert.equal(again.json.bought, false);
    assert.equal(again.json.balance, 500);
    assert.equal((await ledger(s.store, a.id)).length, 1);
    // a free one: never bought, never charged
    const free = await buy(FREE);
    assert.equal(free.status, 200);
    assert.equal(free.json.bought, false);
    assert.equal(free.json.balance, 500);
    // too few chips
    const poor = await buy(PRO);
    assert.equal(poor.status, 409);
    assert.equal(poor.json.error, "chips");
    assert.equal((await s.store.get(`acct#${a.id}`, "chips")).balance, 500);
    // unknown
    for (const id of ["no-such-emote", 7, null, undefined]) {
      const bad = await buy(id);
      assert.equal(bad.status, 400, String(id));
      assert.equal(bad.json.error, "bad-emote");
    }
    // a flag and a Beginner emote: 250 each
    assert.equal((await buy(FLAG)).json.balance, 250);
    assert.equal((await buy(BEGINNER)).json.balance, 0);
    assert.equal((await ledger(s.store, a.id)).length, 3);

    // the product lines say which emote and how it went, never who
    const said = products(s.lines, "emote-buy");
    assert.deepEqual(
      said.map((l) => [l.tier, l.emote, l.outcome]),
      [
        ["club", CLUB, "bought"],
        ["club", CLUB, "owned"],
        ["beginner", FREE, "owned"],
        ["pro", PRO, "chips"],
        ["flags", FLAG, "bought"],
        ["beginner", BEGINNER, "bought"],
      ],
    );
    assert.ok(!JSON.stringify(s.lines).includes(a.id));
  });

  test(`${kind}: buying needs a session, badges and the chips switch (or a preview tag)`, async () => {
    const s = setup({ kind, chipsOn: false });
    const a = await s.signIn("anna@example.com");
    await s.giveChips(a.id, 5000);
    const off = await s.call("POST", "/account/emotes/buy", {
      cookie: a.cookie,
      body: { id: CLUB },
    });
    assert.equal(off.status, 403);
    assert.equal(off.json.error, "chips-off");
    assert.equal((await s.store.get(`acct#${a.id}`, "chips")).balance, 5000);
    // reading and favorites are not behind the switch
    assert.equal(
      (await s.call("GET", "/account/emotes", { cookie: a.cookie })).status,
      200,
    );
    // signed out
    for (const [method, path, body] of [
      ["GET", "/account/emotes"],
      ["POST", "/account/emotes/buy", { id: CLUB }],
      ["PUT", "/account/emotes/fav", { fav: [] }],
    ]) {
      const res = await s.call(method, path, { body });
      assert.equal(res.status, 401, path);
      assert.equal(res.json.error, "signed-out");
    }
    // the switch on: open
    s.switches.chips = true;
    const on = await s.call("POST", "/account/emotes/buy", {
      cookie: a.cookie,
      body: { id: CLUB },
    });
    assert.equal(on.status, 200);
    assert.equal(on.json.balance, 4000);

    // a preview tag opens it with the switch off: the account's tag row decides
    const q = setup({
      kind,
      chipsOn: false,
      rules: { ...CHIPS_RULES, preview: ["S896RT4C"] },
    });
    const c = await q.signIn("bea@example.com");
    await q.store.put({ pk: `acct#${c.id}`, sk: "tag", tag: "#S896RT4C" });
    await q.giveChips(c.id, 300);
    const seen = await q.call("POST", "/account/emotes/buy", {
      cookie: c.cookie,
      body: { id: BEGINNER },
    });
    assert.equal(seen.status, 200, JSON.stringify(seen.json));
    assert.equal(seen.json.balance, 50);
  });

  test(`${kind}: two buys against one balance: one is paid, the other is refused`, async () => {
    const store =
      kind === "dynamo"
        ? dynamoAccountsStore({
            client: fakeDynamo(),
            table: "accounts",
            now: () => T0,
          })
        : memoryAccountsStore({ now: () => T0 });
    // every write waits until both buys have read: they race for real
    const atomic = store.atomic.bind(store);
    let lost = 0;
    let waiting = [];
    store.atomic = async (ops) => {
      if (ops.some((op) => op.put?.sk === "emotes")) {
        await new Promise((resolve) => {
          waiting.push(resolve);
          if (waiting.length === 2) {
            for (const r of waiting) r();
            waiting = [];
          }
          setTimeout(resolve, 50);
        });
      }
      const ok = await atomic(ops);
      if (!ok) lost++;
      return ok;
    };
    await store.put({ pk: `acct#${ID}`, sk: "chips", balance: 1500, rev: 3 });
    const e = createEmotes({ store, now: () => T0, chipsOn: () => true });
    const out = await Promise.allSettled([e.buy(ID, CLUB), e.buy(ID, CLUB2)]);
    const won = out.filter((r) => r.status === "fulfilled");
    const refused = out.filter((r) => r.status === "rejected");
    assert.equal(won.length, 1);
    assert.equal(refused.length, 1);
    assert.equal(refused[0].reason.code, "chips");
    assert.ok(lost >= 1, "the second write lost the race");
    assert.equal((await store.get(`acct#${ID}`, "chips")).balance, 500);
    assert.equal((await store.get(`acct#${ID}`, "emotes")).owned.length, 1);
    assert.equal((await ledger(store, ID)).length, 1);
  });

  test(`${kind}: favorites: at most eight, each owned, each once`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const fav = (list) =>
      s.call("PUT", "/account/emotes/fav", {
        cookie: a.cookie,
        body: { fav: list },
      });
    const ok = await fav([FREE, "ready"]);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.fav, [FREE, "ready"]);
    for (const bad of [
      [...FREE_EMOTES, FREE], // nine
      [FREE, FREE], // twice
      [CLUB], // not owned
      ["no-such-emote"],
      "crying-baton",
      [7],
    ]) {
      const res = await fav(bad);
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.equal(res.json.error, "bad-fav");
    }
    // bought, it may be a favorite; eight is fine
    await s.giveChips(a.id, 1000);
    await s.call("POST", "/account/emotes/buy", {
      cookie: a.cookie,
      body: { id: CLUB },
    });
    const eight = [CLUB, ...FREE_EMOTES.slice(0, 7)];
    assert.deepEqual((await fav(eight)).json.fav, eight);
    const got = await s.call("GET", "/account/emotes", { cookie: a.cookie });
    assert.deepEqual(got.json.fav, eight);
    // buying keeps the favorites; an empty list goes back to the free eight
    assert.deepEqual((await fav([])).json.fav, []);
  });

  test(`${kind}: the card token carries what the player owns as \`e\``, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const card = async () =>
      (await s.call("POST", "/account/card-token", { cookie: a.cookie })).json
        .card;
    const before = await card();
    // still a good card to the pitch server, under its cap
    assert.ok(pitchCard.readCard(before, CARD_KEY, T0).card);
    assert.ok(before.length <= pitchCard.CARD.maxChars);
    assert.deepEqual(bitsOwned(payloadOf(before).e), [1, 3, 4, 5, 6, 7, 8, 35]);
    await s.giveChips(a.id, 5000);
    for (const id of [CLUB, PRO, FLAG])
      await s.call("POST", "/account/emotes/buy", {
        cookie: a.cookie,
        body: { id },
      });
    const after = await card();
    assert.ok(pitchCard.readCard(after, CARD_KEY, T0).card);
    assert.deepEqual(
      bitsOwned(payloadOf(after).e),
      [1, 3, 4, 5, 6, 7, 8, 9, 30, 35, 67],
    );
    // every emote owned stays well inside the cap
    await s.store.put({
      pk: `acct#${a.id}`,
      sk: "emotes",
      owned: EMOTE_CATALOG.emotes.map((e) => e.id),
      fav: [],
      rev: 9,
    });
    const full = await card();
    assert.ok(full.length <= pitchCard.CARD.maxChars);
    assert.equal(
      bitsOwned(payloadOf(full).e).length,
      EMOTE_CATALOG.emotes.length,
    );
  });

  test(`${kind}: a keep's emotes are counted once, even when the push comes again`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const b = await s.signIn("bo@example.com");
    const emotes = [
      { s: 0, d: 400, by: "A", seat: 0, id: CLUB, acct: a.id },
      { s: 2, d: 100, by: "A", seat: 0, id: CLUB, acct: a.id },
      { s: 3, d: 900, by: "w", id: FREE, acct: b.id },
      { s: 3, d: 950, by: "B", seat: 0, id: "no-such-emote", acct: b.id },
      // a guest's (no account): kept for the replay, counted for nobody
      { s: 4, d: 10, by: "B", seat: 1, id: PRO },
    ];
    await s.keepMatch({ emotes });
    const uses = async (id) => s.store.get(`acct#${id}`, "emote-use");
    assert.equal((await uses(a.id))[CLUB], 2);
    assert.equal((await uses(b.id))[FREE], 1);
    assert.equal((await uses(b.id))["no-such-emote"], undefined);
    // the same push again (the pitch did not hear the answer): nothing counted twice
    const again = await s.keepMatch({ emotes });
    assert.equal(again.json.duplicate, true);
    assert.equal((await uses(a.id))[CLUB], 2);
    assert.equal((await uses(b.id))[FREE], 1);
    // GET account/emotes carries the counts
    const mine = await s.call("GET", "/account/emotes", { cookie: a.cookie });
    assert.deepEqual(mine.json.used, { [CLUB]: 2 });

    // the replay carries them beside `replay`, who sent each taken out
    for (const path of [`/replay?pitch=${CODE}`, `/replay?pitch=${CODE}&n=1`]) {
      const res = await s.call("GET", path);
      assert.equal(res.status, 200, path);
      assert.deepEqual(res.json.emotes, [
        { s: 0, d: 400, by: "A", seat: 0, id: CLUB },
        { s: 2, d: 100, by: "A", seat: 0, id: CLUB },
        { s: 3, d: 900, by: "w", id: FREE },
        { s: 4, d: 10, by: "B", seat: 1, id: PRO },
      ]);
      assert.ok(res.json.replay, "the replay is there");
      assert.equal(res.json.replay.emotes, undefined, "never inside it");
      assert.ok(!res.body.includes(a.id) && !res.body.includes(b.id));
    }
    // the kept items hold no account either
    const kept = await s.pitches.getReplay(CODE);
    assert.ok(!kept.emotes.includes(a.id));
    // a match without emotes: no `emotes` at all
    await s.keepMatch({ n: 2 });
    const plain = await s.call("GET", `/replay?pitch=${CODE}&n=2`);
    assert.equal(plain.json.emotes, undefined);
    // the log never says who sent what
    assert.ok(!JSON.stringify(s.lines).includes(a.id));
  });

  test(`${kind}: at most 300 kept a game`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const one = { s: 1, d: 0, by: "A", seat: 0, id: FREE, acct: a.id };
    await s.keepMatch({ emotes: Array(350).fill(one) });
    assert.equal((await s.store.get(`acct#${a.id}`, "emote-use"))[FREE], 300);
    const res = await s.call("GET", `/replay?pitch=${CODE}`);
    assert.equal(res.json.emotes.length, 300);
  });

  test(`${kind}: a tally on a keep or a push of its own is counted once a push`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const b = await s.signIn("bo@example.com");
    await s.keepMatch({
      tally: { [a.id]: { [PRO]: 2, [FREE]: 1 }, [b.id]: { [FLAG]: 4 } },
    });
    const use = async (id) =>
      (await s.call("GET", "/account/emotes", { cookie: id.cookie })).json.used;
    assert.deepEqual(await use(a), { [FREE]: 1, [PRO]: 2 });
    assert.deepEqual(await use(b), { [FLAG]: 4 });
    // the same keep again counts nothing twice
    await s.keepMatch({
      tally: { [a.id]: { [PRO]: 2, [FREE]: 1 }, [b.id]: { [FLAG]: 4 } },
    });
    assert.deepEqual(await use(a), { [FREE]: 1, [PRO]: 2 });
    // a tally push, and the same push again
    const due = await s.tallyPush(T0 + 5, { [a.id]: { [PRO]: 1 } });
    assert.equal(due.status, 200);
    assert.deepEqual(due.json, { ok: true });
    await s.tallyPush(T0 + 5, { [a.id]: { [PRO]: 1 } });
    assert.deepEqual(await use(a), { [FREE]: 1, [PRO]: 3 });
    // another tally key is another count
    await s.tallyPush(T0 + 6, { [a.id]: { [PRO]: 1 } });
    assert.deepEqual(await use(a), { [FREE]: 1, [PRO]: 4 });
    // a tally with nothing in the catalog is taken and counts nothing
    assert.equal(
      (await s.tallyPush(T0 + 7, { [a.id]: { nope: 1 } })).status,
      200,
    );
    assert.deepEqual(await use(a), { [FREE]: 1, [PRO]: 4 });
    // the push line counts, never names
    const line = s.lines.find((l) => l.event === "push" && l.topic === "tally");
    assert.equal(line.senders, 1);
    assert.ok(!JSON.stringify(s.lines).includes(a.id));
  });

  test(`${kind}: the three most used on a profile, the pitch's on its card`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const made = await s.call("POST", "/pitches", {
      cookie: a.cookie,
      body: { name: "Brave Kings", scene: "beach", mode: "invite" },
    });
    assert.equal(made.status, 201, made.body);
    const p = made.json.pitch;
    await s.keepMatch({
      code: p.code,
      emotes: [
        ...Array(3).fill({
          s: 0,
          d: 1,
          by: "A",
          seat: 0,
          id: CLUB,
          acct: a.id,
        }),
        ...Array(3).fill({
          s: 0,
          d: 1,
          by: "A",
          seat: 0,
          id: CLUB2,
          acct: a.id,
        }),
        ...Array(5).fill({ s: 0, d: 1, by: "A", seat: 0, id: PRO, acct: a.id }),
        { s: 0, d: 1, by: "w", id: FREE },
      ],
      tally: { [a.id]: { [FLAG]: 1 } },
    });
    const top = [
      { id: PRO, count: 5 },
      { id: CLUB, count: 3 },
      { id: CLUB2, count: 3 },
    ];
    // the player's own (GET account) and their public profile (GET tag/<TAG>)
    const me = await s.call("GET", "/account", { cookie: a.cookie });
    assert.deepEqual(me.json.account.emotes, top);
    const bare = a.tag.replace("#", "");
    const them = await s.call("GET", `/tag/${bare}`);
    assert.deepEqual(them.json.player.emotes, top);
    // the pitch: its record's card, and its tag; the guest's emote counts here too
    const card = await s.call("GET", `/pitch/${p.code}`);
    assert.deepEqual(card.json.pitch.emotes, top);
    const byTag = await s.call("GET", `/tag/${p.tag.replace("#", "")}`);
    assert.deepEqual(byTag.json.pitch.emotes, top);
    const counts = await s.store.get(`pitch#${p.code}`, "emote-use");
    assert.equal(counts[FREE], 1);
    assert.equal(counts[FLAG], 1);
    // the same push again counts nothing on the pitch either
    await s.keepMatch({
      code: p.code,
      emotes: [{ s: 0, d: 1, by: "w", id: FREE }],
    });
    assert.equal((await s.store.get(`pitch#${p.code}`, "emote-use"))[FREE], 1);
    // a pitch with no record keeps no pitch count
    await s.keepMatch({
      emotes: [{ s: 0, d: 1, by: "w", id: FREE }],
    });
    assert.equal(await s.store.get(`pitch#${CODE}`, "emote-use"), null);
  });

  test(`${kind}: the export carries emotes and counts; leaving deletes both`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    await s.giveChips(a.id, 1000);
    await s.call("POST", "/account/emotes/buy", {
      cookie: a.cookie,
      body: { id: CLUB },
    });
    await s.call("PUT", "/account/emotes/fav", {
      cookie: a.cookie,
      body: { fav: [CLUB] },
    });
    await s.keepMatch({
      emotes: [{ s: 0, d: 1, by: "A", seat: 0, id: CLUB, acct: a.id }],
    });
    const ex = await s.call("GET", "/account/export", { cookie: a.cookie });
    assert.equal(ex.status, 200);
    assert.deepEqual(ex.json.emotes, {
      // the free eight and the one bought, in the catalog's order (CLUB is 9)
      owned: [...FREE_EMOTES.slice(0, 7), CLUB, "ready"],
      fav: [CLUB],
      used: { [CLUB]: 1 },
    });
    assert.ok(
      ex.json.chips.payments.some(
        (p) => p.kind === "emote" && p.emote === CLUB && p.amount === -1000,
      ),
    );
    assert.ok(await s.store.get(`acct#${a.id}`, "emotes"));
    assert.ok(await s.store.get(`acct#${a.id}`, "emote-use"));
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    assert.equal(await s.store.get(`acct#${a.id}`, "emotes"), null);
    assert.equal(await s.store.get(`acct#${a.id}`, "emote-use"), null);
    assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
    // a late push for a deleted account counts nothing and makes no row
    await s.keepMatch({
      n: 2,
      emotes: [{ s: 0, d: 1, by: "A", seat: 0, id: CLUB, acct: a.id }],
    });
    assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
  });
}

test("badges off: the emote calls answer badges-off", async () => {
  let t = T0;
  const mails = [];
  const store = memoryAccountsStore({ now: () => t });
  const api = createApi({
    store: memoryStore({ now: () => t }),
    origins: [ORIGIN],
    now: () => t,
    secret: async () => SECRET,
    recordPush: async () => "kept",
    recordGame: async () => {},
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
      cardKey: async () => CARD_KEY,
    },
  });
  const res = await api.handle({
    method: "GET",
    path: "/api/account/emotes",
    query: new URLSearchParams(),
    headers: { origin: ORIGIN },
    body: Buffer.alloc(0),
    ip: "10.4.0.1",
  });
  assert.equal(res.status, 503);
  assert.equal(JSON.parse(res.body).error, "badges-off");
});
