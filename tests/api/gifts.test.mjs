// Gifts in the api (backend/api/gifts.mjs, API.md "Gifts"): chips.json's gifts checked;
// a gift paid once, the next time the account's chips settle, however many calls race;
// who receives it (`existing`, `all`) and its window's edges; an emote owned already;
// an account's own gift (tools/chips-gift.mjs); the news, seen on one device and gone on
// the other; account/chips carrying it; the export; leaving. On the accounts table in
// memory and over DynamoDB on a fake. Nothing talks to the cloud.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { createBadges } from "../../backend/api/badges.mjs";
import { CHIPS_RULES } from "../../backend/api/chips.mjs";
import { FREE_EMOTES } from "../../backend/api/emotes.mjs";
import {
  createGifts,
  giftLive,
  giftProblems,
  giftsProblems,
} from "../../backend/api/gifts.mjs";
import { createTags, playerTarget } from "../../backend/api/tags.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import {
  argsOf,
  giftOf,
  planGift,
  reportOf,
  writeGift,
} from "../../tools/chips-gift.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 20, 18, 0, 0);
const FROM = Date.UTC(2026, 11, 25, 6, 0, 0);
const UNTIL = Date.UTC(2026, 11, 26, 6, 0, 0);
const ID = "AbCdEfGhIjKlMnOp";
const ORIGIN = "https://play.throwingwood.com";
const CARD_KEY = "test-card-key-not-a-secret";
const CLUB = "popcorn-kubb";

const XMAS = Object.freeze({
  id: "christmas-2026",
  chips: 1000,
  title: "A gift for you",
  message: "Some chips to spend on an emote.",
  from: new Date(FROM).toISOString(),
  until: new Date(UNTIL).toISOString(),
  who: "existing",
});

const products = (lines) =>
  lines.filter((l) => l.event === "product" && l.action === "chips-gift");

// The engine's jobs, faked: every match a win against a Club Bot, no badges.
const runBadges = async (job) => {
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
      engine: "3.2.0",
      match: { winner: "A", how: "king", people: { A: 1, B: 0 } },
      seats: [
        seat("A", { vsBot: "club" }),
        seat("B", { bot: true, level: "club" }),
      ],
    };
  }
  return {
    ok: true,
    engine: "3.2.0",
    adornments: [10, 30, 60],
    counts: job.count.players.map(() => ({ badges: [] })),
  };
};

// createBadges on a table, an account made at `created`, the gifts `list`
function setup({ kind = "memory", list = [XMAS], created = T0 } = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fakeDynamo(), table: "accounts", now })
      : memoryAccountsStore({ now });
  const gifts = { list };
  const badges = createBadges({
    store,
    pitches: null,
    runBadges,
    now,
    log: (l) => lines.push(l),
    chipsRules: { ...CHIPS_RULES, start: new Date(T0 - 864e5).toISOString() },
    gifts: () => gifts.list,
  });
  const made = Promise.all([
    store.put({ pk: `acct#${ID}`, sk: "email", created }),
    store.put({ pk: `acct#${ID}`, sk: "tag", tag: "#S896RT4C" }),
  ]);
  let n = 0;
  const play = async () => {
    await made;
    t += 60_000;
    return badges.deviceGame({
      acct: ID,
      g: { mode: "solo", engine: "3.2.0", start: `s-${++n}`, actions: [] },
    });
  };
  const balance = async () =>
    (await store.get(`acct#${ID}`, "chips"))?.balance ?? 0;
  return {
    store,
    badges,
    gifts,
    lines,
    play,
    made,
    balance,
    setTime: (ms) => (t = ms),
  };
}

test("chips.json's gifts pass: a list, ids once, known emotes, sane windows", () => {
  assert.ok(Array.isArray(CHIPS_RULES.gifts));
  assert.deepEqual(giftsProblems(CHIPS_RULES.gifts), []);
});

test("a gift that does not pass is said, each problem", () => {
  assert.deepEqual(giftProblems(XMAS), []);
  assert.deepEqual(giftProblems({ ...XMAS, emote: CLUB }), []);
  const bad = (g) => giftProblems({ ...XMAS, ...g });
  assert.equal(bad({ id: "Christmas 2026" }).length, 1);
  assert.equal(bad({ id: "a".repeat(25) }).length, 1);
  assert.equal(bad({ chips: -1 }).length, 1);
  assert.equal(bad({ chips: 1.5 }).length, 1);
  assert.equal(bad({ chips: 0 }).length, 1); // nothing given
  assert.deepEqual(bad({ chips: 0, emote: CLUB }), []);
  assert.equal(bad({ emote: "no-such-emote" }).length, 1);
  assert.equal(bad({ title: "" }).length, 1);
  assert.equal(bad({ message: " padded " }).length, 1);
  assert.equal(bad({ from: "Christmas" }).length, 1);
  assert.equal(bad({ from: "2026-12-25" }).length, 1); // no time, no zone
  assert.equal(bad({ until: XMAS.from }).length, 1);
  // Christmas to the end of January (Jamie, 2026-12-18) fits; over 62 days does not
  assert.deepEqual(bad({ until: "2027-02-01T06:00:00Z" }), []);
  assert.equal(bad({ until: "2027-02-26T00:00:00Z" }).length, 1);
  assert.equal(bad({ who: "everyone" }).length, 1);
  assert.equal(bad({ extra: 1 }).length, 1);
  assert.equal(giftsProblems([XMAS, XMAS]).length, 1);
  assert.deepEqual(giftsProblems("no"), ["`gifts` is a list"]);
  // an account's own: no `who`, the window optional
  const { from: _f, until: _u, who: _w, ...own } = XMAS;
  assert.deepEqual(giftProblems(own, { own: true }), []);
  assert.equal(giftProblems(XMAS, { own: true }).length, 1); // `who`
});

test("a gift's window: from its `from`, up to and not at its `until`", () => {
  assert.equal(giftLive(XMAS, FROM - 1), false);
  assert.equal(giftLive(XMAS, FROM), true);
  assert.equal(giftLive(XMAS, UNTIL - 1), true);
  assert.equal(giftLive(XMAS, UNTIL), false);
  assert.equal(giftLive({ id: "x" }, 0), true); // an account's gift without one
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a gift pays once: balance, ledger, receipt, outside the day's five`, async () => {
    const s = setup({ kind });
    await s.made;
    await s.play(); // before Christmas: the match pays, no gift
    const before = await s.balance();
    const day = (await s.store.get(`acct#${ID}`, "chips")).n;
    assert.deepEqual(await s.badges.gifts.pay(ID), { paid: [], chips: 0 });
    s.setTime(FROM + 3600e3);
    assert.deepEqual(await s.badges.gifts.pay(ID), {
      paid: ["christmas-2026"],
      chips: 1000,
    });
    assert.equal(await s.balance(), before + 1000);
    const chips = await s.store.get(`acct#${ID}`, "chips");
    assert.equal(chips.n, day); // not one of the day's matches
    assert.ok(chips.rev > 1);
    const ledger = (await s.store.query(`acct#${ID}`, "chips#")).filter(
      (r) => r.kind === "gift",
    );
    assert.equal(ledger.length, 1);
    assert.match(ledger[0].sk, /^chips#\d{13}#g#christmas-2026$/);
    assert.deepEqual(
      { kind: ledger[0].kind, amount: ledger[0].amount, gift: ledger[0].gift },
      { kind: "gift", amount: 1000, gift: "christmas-2026" },
    );
    // again, and through a settle: nothing more
    assert.deepEqual(await s.badges.gifts.pay(ID), { paid: [], chips: 0 });
    await s.badges.settle(ID);
    assert.equal(await s.balance(), before + 1000);
    assert.deepEqual(
      products(s.lines).map((l) => [l.gift, l.outcome, l.chips]),
      [["christmas-2026", "paid", 1000]],
    );
    // the line never says who
    for (const l of products(s.lines))
      assert.deepEqual(Object.keys(l).sort(), [
        "action",
        "chips",
        "event",
        "gift",
        "outcome",
      ]);
    // the chips answer shows it among the payments
    const recent = (await s.badges.chips.mine(ID)).recent;
    assert.deepEqual(
      recent.find((r) => r.kind === "gift"),
      {
        at: ledger[0].at,
        kind: "gift",
        amount: 1000,
        gift: "christmas-2026",
        emote: null,
      },
    );
  });

  test(`${kind}: calls at once pay a gift once`, async () => {
    const s = setup({ kind });
    await s.made;
    s.setTime(FROM);
    const out = await Promise.all([
      s.badges.gifts.pay(ID),
      s.badges.gifts.pay(ID),
      s.badges.gifts.pay(ID),
      s.badges.settle(ID),
    ]);
    assert.equal(out.filter((o) => o?.paid?.length).length <= 1, true);
    // the settle may pay a badge level beside it (the first accounts' line)
    const badges = (await s.store.query(`acct#${ID}`, "chips#"))
      .filter((r) => r.kind === "badge")
      .reduce((sum, r) => sum + r.amount, 0);
    assert.equal(await s.balance(), 1000 + badges);
    assert.equal(
      products(s.lines).filter((l) => l.outcome === "paid").length,
      1,
    );
    assert.equal(
      (await s.store.query(`acct#${ID}`, "chips#")).filter(
        (r) => r.kind === "gift",
      ).length,
      1,
    );
  });

  test(`${kind}: a match kept during the window pays the gift too`, async () => {
    const s = setup({ kind });
    s.setTime(FROM);
    await s.play();
    const row = await s.store.get(`acct#${ID}`, "gifted#christmas-2026");
    assert.equal(row?.chips, 1000);
  });
}

test("who: `existing` is accounts made before `from`; `all` takes new ones too", async () => {
  // made during the window
  const late = setup({ created: FROM + 1 });
  await late.made;
  late.setTime(FROM + 10);
  assert.deepEqual(await late.badges.gifts.pay(ID), { paid: [], chips: 0 });
  await late.badges.gifts.pay(ID);
  // ineligible is said once an instance, not every settle
  assert.deepEqual(
    products(late.lines).map((l) => l.outcome),
    ["ineligible"],
  );
  // made exactly at `from`: not before it
  const edge = setup({ created: FROM });
  await edge.made;
  edge.setTime(FROM + 10);
  assert.deepEqual((await edge.badges.gifts.pay(ID)).paid, []);
  // `all`: the same late account receives it
  const all = setup({ created: FROM + 1, list: [{ ...XMAS, who: "all" }] });
  await all.made;
  all.setTime(FROM + 10);
  assert.deepEqual((await all.badges.gifts.pay(ID)).paid, ["christmas-2026"]);
  // an account with no email row is no existing account
  const none = setup();
  await none.store.del(`acct#${ID}`, "email");
  none.setTime(FROM);
  assert.deepEqual((await none.badges.gifts.pay(ID)).paid, []);
});

test("the window's edges: a millisecond early or at `until` pays nothing", async () => {
  const s = setup();
  await s.made;
  s.setTime(FROM - 1);
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, []);
  s.setTime(UNTIL);
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, []);
  s.setTime(UNTIL - 1);
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, ["christmas-2026"]);
  // a gift taken out of the config after it was received: its news stays
  s.gifts.list = [];
  assert.equal((await s.badges.gifts.news(ID)).length, 1);
});

test("an emote: owned once given; owned already gives nothing more", async () => {
  const s = setup({
    list: [
      { ...XMAS, emote: CLUB },
      { ...XMAS, id: "free-one", chips: 0, emote: FREE_EMOTES[0] },
    ],
  });
  await s.made;
  s.setTime(FROM);
  await s.badges.gifts.pay(ID);
  const row = await s.store.get(`acct#${ID}`, "emotes");
  assert.deepEqual(row.owned, [CLUB]);
  const news = await s.badges.gifts.news(ID);
  // a free emote alone gives nothing: no news, no ledger row
  assert.deepEqual(
    news.map((n) => [n.id, n.chips, n.emote]),
    [["christmas-2026", 1000, CLUB]],
  );
  const gifted = (await s.store.query(`acct#${ID}`, "chips#")).filter(
    (r) => r.kind === "gift",
  );
  assert.deepEqual(
    gifted.map((r) => r.gift),
    ["christmas-2026"],
  );
  assert.equal(gifted[0].emote, CLUB);

  // bought before the gift came: the chips come, the emote is not given again
  const b = setup({ list: [{ ...XMAS, emote: CLUB }] });
  await b.made;
  await b.store.put({ pk: `acct#${ID}`, sk: "emotes", owned: [CLUB], rev: 3 });
  b.setTime(FROM);
  await b.badges.gifts.pay(ID);
  assert.deepEqual((await b.store.get(`acct#${ID}`, "emotes")).owned, [CLUB]);
  const [n] = await b.badges.gifts.news(ID);
  assert.deepEqual([n.chips, n.emote], [1000, null]);
});

test("a deleted account receives nothing", async () => {
  const { closeGate } = await import("../../backend/api/social-writes.mjs");
  const s = setup();
  await s.made;
  await closeGate(s.store, ID);
  s.setTime(FROM);
  assert.deepEqual(await s.badges.gifts.pay(ID), { paid: [], chips: 0 });
  assert.equal(await s.store.get(`acct#${ID}`, "chips"), null);
});

test("a store that fails: logged as failed, nothing thrown", async () => {
  const store = memoryAccountsStore({ now: () => FROM });
  await store.put({ pk: `acct#${ID}`, sk: "email", created: T0 });
  const lines = [];
  const g = createGifts({
    store: {
      ...store,
      get: store.get.bind(store),
      query: store.query.bind(store),
      atomic: async () => {
        throw new Error("DynamoDB is having a day");
      },
    },
    now: () => FROM,
    list: () => [XMAS],
    log: (l) => lines.push(l),
  });
  assert.deepEqual(await g.pay(ID), { paid: [], chips: 0 });
  assert.deepEqual(
    products(lines).map((l) => l.outcome),
    ["failed"],
  );
  assert.ok(lines.some((l) => l.event === "error" && l.error === "chips gift"));
});

// ---------- an account's own gift, and the tool ----------

test("the tool: a dry run plans and writes nothing; --apply's write pays once", async () => {
  const s = setup({ list: [] });
  await s.made;
  const store = s.store;
  const tags = createTags({ store });
  // the tag the account was given
  await store.del(`acct#${ID}`, "tag");
  const tag = await tags.assign(playerTarget(ID));
  const args = argsOf([
    "--tag",
    tag.slice(1).toLowerCase(),
    "--id",
    "sorry-1",
    "--chips",
    "250",
    "--title",
    "Sorry about that",
    "--message",
    "Your chips from the lost match.",
  ]);
  assert.equal(args.apply, false);
  const gift = giftOf(args);
  const plan = await planGift({
    store,
    tags,
    tag: args.tag,
    gift,
    config: [XMAS],
    now: () => T0,
  });
  assert.equal(plan.ok, true, plan.why);
  assert.equal(plan.tag, tag);
  assert.equal(await store.get(`acct#${ID}`, "gift#sorry-1"), null); // dry run
  // what it prints never holds the account id
  const { pk: _pk, ...shown } = plan.row;
  assert.ok(!JSON.stringify(shown).includes(ID));

  // refused: an unknown tag, a config gift's id, a gift that does not pass
  const no = (extra) =>
    planGift({ store, tags, tag, gift: { ...gift, ...extra }, config: [XMAS] });
  assert.equal(
    (await planGift({ store, tags, tag: "#ZZZZZZZZ", gift, config: [] })).ok,
    false,
  );
  assert.equal((await planGift({ store, tags, tag: "nope", gift })).ok, false);
  assert.equal((await no({ id: "christmas-2026" })).ok, false);
  assert.equal((await no({ chips: -5 })).ok, false);

  assert.equal(await writeGift(store, plan), true);
  assert.equal(await writeGift(store, plan), false); // there already
  assert.equal((await planGift({ store, tags, tag, gift })).ok, false);

  assert.deepEqual(await s.badges.gifts.pay(ID), {
    paid: ["sorry-1"],
    chips: 250,
  });
  assert.equal(await s.balance(), 250);
  assert.ok(
    Number.isFinite((await store.get(`acct#${ID}`, "gift#sorry-1")).paid),
  );
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, []);
  const [n] = await s.badges.gifts.news(ID);
  assert.deepEqual(
    [n.id, n.kind, n.chips, n.title],
    ["sorry-1", "gift", 250, "Sorry about that"],
  );
  // received now, so the tool refuses the same id again
  await store.del(`acct#${ID}`, "gift#sorry-1");
  assert.equal((await planGift({ store, tags, tag, gift })).ok, false);
});

test("an account's gift with a window waits for it", async () => {
  const s = setup({ list: [] });
  await s.made;
  await s.store.put({
    pk: `acct#${ID}`,
    sk: "gift#later",
    id: "later",
    chips: 5,
    title: "Later",
    message: "Not yet.",
    from: new Date(FROM).toISOString(),
  });
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, []);
  assert.equal((await s.badges.gifts.exportOf(ID)).waiting.length, 1);
  s.setTime(FROM);
  assert.deepEqual((await s.badges.gifts.pay(ID)).paid, ["later"]);
  assert.equal((await s.badges.gifts.exportOf(ID)).waiting.length, 0);
});

test("--report counts who received a gift and who saw it, never who", async () => {
  async function* rows() {
    yield { pk: "acct#a", sk: "email" };
    yield { pk: "acct#b", sk: "email" };
    yield { pk: "acct#c", sk: "email" };
    yield { pk: "acct#a", sk: "gifted#christmas-2026", chips: 1000, seen: 5 };
    yield { pk: "acct#b", sk: "gifted#christmas-2026", chips: 1000 };
    yield { pk: "acct#b", sk: "gifted#other", chips: 7 };
  }
  assert.deepEqual(await reportOf(rows(), "christmas-2026"), {
    accounts: 3,
    received: 2,
    seen: 1,
    chips: 2000,
  });
});

// ---------- the calls ----------

// `config`: the gifts are chips.json's, as on AWS and on the stand-in without
// KUBB_DEV_GIFTS (no list passed in)
function api({ list = [XMAS], badges = true, config = false } = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const store = memoryAccountsStore({ now });
  const gifts = { list };
  const a = createApi({
    store: memoryStore({ now }),
    origins: [ORIGIN],
    now,
    secret: async () => "push-key",
    log: (line) => lines.push(line),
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
    ...(badges
      ? {
          badges: {
            store,
            runBadges,
            ...(config
              ? {}
              : {
                  gifts: () =>
                    typeof gifts.list === "function"
                      ? gifts.list()
                      : gifts.list,
                }),
          },
        }
      : {}),
  });
  let ip = 0;
  async function call(method, path, { body, cookie } = {}) {
    const res = await a.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: `10.4.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email) {
    await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return {
      cookie: res.headers["set-cookie"].split(";")[0],
      id: res.json.account.id,
    };
  }
  return { call, signIn, store, lines, gifts, setTime: (ms) => (t = ms) };
}

test("account/news: signed out 401; the gift, seen on one device, gone on the other", async () => {
  const s = api();
  assert.equal((await s.call("GET", "/account/news")).status, 401);
  assert.equal(
    (await s.call("POST", "/account/news/seen", { body: { ids: [] } })).status,
    401,
  );
  const phone = await s.signIn("player@example.com");
  // before Christmas: nothing
  let res = await s.call("GET", "/account/news", { cookie: phone.cookie });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.news, []);
  const before = res.json.balance;
  s.setTime(FROM + 60_000);
  res = await s.call("GET", "/account/news", { cookie: phone.cookie });
  assert.equal(res.json.balance, before + 1000);
  assert.equal(res.json.news.length, 1);
  const [n] = res.json.news;
  assert.deepEqual(Object.keys(n).sort(), [
    "at",
    "chips",
    "emote",
    "id",
    "kind",
    "message",
    "title",
  ]);
  assert.deepEqual(
    [n.id, n.kind, n.chips, n.emote, n.title, n.message],
    ["christmas-2026", "gift", 1000, null, XMAS.title, XMAS.message],
  );
  // account/chips carries the same news
  const chips = await s.call("GET", "/account/chips", { cookie: phone.cookie });
  assert.equal(chips.status, 200);
  assert.equal(chips.json.balance, before + 1000);
  assert.deepEqual(chips.json.news, res.json.news);
  // seen on the phone: the tablet, signed in after, has no news
  res = await s.call("POST", "/account/news/seen", {
    cookie: phone.cookie,
    body: { ids: ["christmas-2026", "never-sent"] },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { news: [], balance: before + 1000 });
  const tablet = await s.signIn("player@example.com");
  assert.equal(tablet.id, phone.id);
  res = await s.call("GET", "/account/news", { cookie: tablet.cookie });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.news, []);
  // a seen that is not a list of ids
  for (const body of [{}, { ids: "christmas-2026" }, { ids: ["Bad Id"] }])
    assert.equal(
      (
        await s.call("POST", "/account/news/seen", {
          cookie: tablet.cookie,
          body,
        })
      ).status,
      400,
    );
  // the export carries it; leaving deletes its rows
  const exp = await s.call("GET", "/account/export", { cookie: tablet.cookie });
  assert.equal(exp.json.gifts.received.length, 1);
  assert.equal(exp.json.gifts.received[0].id, "christmas-2026");
  assert.ok(Number.isFinite(exp.json.gifts.received[0].seen));
  assert.deepEqual(exp.json.gifts.waiting, []);
  assert.ok(exp.json.chips.payments.some((p) => p.kind === "gift"));
  assert.equal(
    (await s.call("DELETE", "/account", { cookie: tablet.cookie })).status,
    204,
  );
  assert.deepEqual(await s.store.query(`acct#${phone.id}`), []);
});

test("account/news is limited like the other account reads", async () => {
  const s = api({ list: [] });
  const a = await s.signIn("busy@example.com");
  let last;
  for (let i = 0; i < 121; i++)
    last = await s.call("GET", "/account/news", { cookie: a.cookie });
  assert.equal(last.status, 429);
});

test("badges off: account/news answers badges-off", async () => {
  const s = api({ badges: false });
  const a = await s.signIn("nobadges@example.com");
  const res = await s.call("GET", "/account/news", { cookie: a.cookie });
  assert.equal(res.status, 503);
  assert.equal(res.json.error, "badges-off");
});

test("a gift list that cannot be read never breaks account/chips", async () => {
  const s = api();
  const a = await s.signIn("unlucky@example.com");
  s.setTime(FROM);
  s.gifts.list = () => {
    throw new Error("unreadable");
  };
  const res = await s.call("GET", "/account/chips", { cookie: a.cookie });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.news, []);
  assert.ok(
    s.lines.some((l) => l.event === "error" && l.error === "gifts list"),
  );
});

test("the local stand-in's gifts file: read on each call, a bad one is none", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { giftsFile } = await import("../../tools/pitch-dev.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-gifts-"));
  const file = path.join(dir, "gifts.json");
  const said = [];
  const read = giftsFile(file, (l) => said.push(l));
  assert.deepEqual(read(), []); // no file yet
  fs.writeFileSync(file, JSON.stringify([XMAS]));
  assert.deepEqual(read(), [XMAS]);
  fs.writeFileSync(file, JSON.stringify({ gifts: [{ ...XMAS, id: "two" }] }));
  assert.equal(read()[0].id, "two");
  fs.writeFileSync(file, "{ not json");
  assert.deepEqual(read(), []);
  fs.writeFileSync(file, JSON.stringify([{ ...XMAS, who: "nobody" }]));
  read();
  assert.ok(said.some((l) => /who/.test(l)));
  fs.rmSync(dir, { recursive: true });
});

// Christmas 2026 (Jamie, 2026-12-18: every account, new ones too, December 25 to
// January 31, "Use the placeholder words")
test("the Christmas gift: chips.json's entry passes, buys a Club emote, and pays 1,000 once on Christmas Day", async () => {
  const xmas = CHIPS_RULES.gifts.find((g) => g.id === "christmas-2026");
  assert.ok(xmas, "chips.json has christmas-2026");
  assert.deepEqual(giftProblems(xmas), []);
  assert.equal(xmas.who, "all");
  assert.equal(xmas.chips, 1000);
  assert.equal(xmas.emote, undefined);
  // midnight Central at both ends
  assert.equal(xmas.from, "2026-12-25T06:00:00Z");
  assert.equal(xmas.until, "2027-02-01T06:00:00Z");
  // the curly apostrophe, as in the design; and the message's promise holds
  assert.match(xmas.message, /That\u2019s/);
  assert.ok(xmas.chips >= CHIPS_RULES.emotes.club);

  const s = api({ config: true });
  const before = await s.signIn("holly@example.com");
  // Christmas Eve: nothing yet
  s.setTime(Date.parse(xmas.from) - 1);
  let res = await s.call("GET", "/account/news", { cookie: before.cookie });
  assert.deepEqual(res.json.news, []);
  const balance = res.json.balance;
  // Christmas morning in Minnesota
  s.setTime(Date.UTC(2026, 11, 25, 15, 0, 0));
  res = await s.call("GET", "/account/news", { cookie: before.cookie });
  assert.equal(res.json.balance, balance + 1000);
  assert.deepEqual(
    res.json.news.map((n) => [n.id, n.chips, n.emote, n.title, n.message]),
    [["christmas-2026", 1000, null, xmas.title, xmas.message]],
  );
  // asked again, and through the chips: paid once
  await s.call("GET", "/account/news", { cookie: before.cookie });
  res = await s.call("GET", "/account/chips", { cookie: before.cookie });
  assert.equal(res.json.balance, balance + 1000);
  assert.equal(res.json.recent.filter((r) => r.kind === "gift").length, 1);
  // an account made on Christmas Day gets it too (`all`)
  const fresh = await s.signIn("ivy@example.com");
  res = await s.call("GET", "/account/news", { cookie: fresh.cookie });
  assert.equal(res.json.news[0]?.chips, 1000);
  // after January 31: no longer
  s.setTime(Date.parse(xmas.until));
  const late = await s.signIn("late@example.com");
  res = await s.call("GET", "/account/news", { cookie: late.cookie });
  assert.deepEqual(res.json.news, []);
});
