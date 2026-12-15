// The kept answers (src/net/read-cache.js): shown at once, asked again behind them,
// forgotten on a write, a sign out or another account. Nothing here talks to a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  READ_PREFIX,
  SCOPE_KEY,
  afterWrite,
  createReadCache,
} from "../../src/net/read-cache.js";
import { apiCall, onWrite } from "../../src/net/api.js";
import { chipsApi } from "../../src/net/chips.js";
import { accountApi } from "../../src/net/account.js";

function memoryStorage() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    map: m,
  };
}

function clock(t = 1_000_000) {
  const c = () => t;
  c.add = (ms) => (t += ms);
  return c;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("the first read waits for the api; the next shows the kept answer at once", async () => {
  const now = clock();
  const c = createReadCache({ storage: memoryStorage(), now });
  let asked = 0;
  const load = async () => ({ balance: ++asked });
  assert.deepEqual(await c.read("account/chips", load), { balance: 1 });
  // fresh: not asked again
  assert.deepEqual(await c.read("account/chips", load), { balance: 1 });
  assert.equal(asked, 1);
});

test("a stale answer is shown, asked again once, and the new one replaces it", async () => {
  const now = clock();
  const c = createReadCache({ storage: memoryStorage(), now, freshMs: 1000 });
  let balance = 5;
  let asked = 0;
  const load = async () => {
    asked++;
    return { balance };
  };
  await c.read("account/chips", load);
  now.add(2000);
  balance = 9;
  const heard = [];
  const shown = await c.read("account/chips", load, {
    onFresh: (v) => heard.push(v),
  });
  // a second read while the first is out shares its ask
  await c.read("account/chips", load);
  assert.deepEqual(shown, { balance: 5 }, "the kept answer at once");
  await tick();
  assert.equal(asked, 2, "one ask behind it");
  assert.deepEqual(heard, [{ balance: 9 }]);
  assert.deepEqual(c.peek("account/chips"), { balance: 9 });
  assert.deepEqual(c.signal("account/chips").value, { balance: 9 });
});

test("an unchanged answer tells nobody, and a failed refresh keeps what was shown", async () => {
  const now = clock();
  const c = createReadCache({ storage: memoryStorage(), now, freshMs: 1000 });
  await c.read("k", async () => [1]);
  now.add(2000);
  const heard = [];
  await c.read("k", async () => [1], { onFresh: (v) => heard.push(v) });
  await tick();
  assert.deepEqual(heard, []);
  now.add(2000);
  const shown = await c.read("k", async () => {
    throw Object.assign(new Error("x"), { code: "closed" });
  });
  await tick();
  assert.deepEqual(shown, [1]);
  assert.deepEqual(c.peek("k"), [1]);
});

test("wait: true always asks the api and keeps its answer", async () => {
  const c = createReadCache({ storage: memoryStorage(), now: clock() });
  await c.read("k", async () => 1);
  assert.equal(await c.read("k", async () => 2, { wait: true }), 2);
  assert.equal(c.peek("k"), 2);
});

test("answers are kept on the device for the same account, and not for another", async () => {
  const storage = memoryStorage();
  const now = clock();
  const a = createReadCache({ storage, now });
  a.setScope("acct-1");
  a.put("account/badges", { levels: 3 });
  // a new page on the same device
  const b = createReadCache({ storage, now });
  assert.equal(b.scope, "acct-1");
  let asked = 0;
  const shown = await b.read("account/badges", async () => {
    asked++;
    return { levels: 4 };
  });
  assert.deepEqual(shown, { levels: 3 });
  // another account: everything kept goes
  b.setScope("acct-2");
  assert.equal(b.peek("account/badges"), undefined);
  assert.equal(
    [...storage.map.keys()].filter((k) => k.startsWith(READ_PREFIX)).length,
    0,
  );
  assert.equal(storage.getItem(SCOPE_KEY), "acct-2");
});

test("an answer older than keepMs is not shown", async () => {
  const storage = memoryStorage();
  const now = clock();
  const a = createReadCache({ storage, now, keepMs: 10_000 });
  a.put("k", 1);
  now.add(20_000);
  const b = createReadCache({ storage, now, keepMs: 10_000 });
  assert.equal(b.peek("k"), undefined);
});

test("the account's answer sets whose answers are kept; signed out forgets them", async () => {
  const storage = memoryStorage();
  const c = createReadCache({ storage, now: clock(), freshMs: 0 });
  const scopeOf = (a) => a?.id ?? null;
  await c.read("account", async () => ({ id: "acct-1" }), { scopeOf });
  c.put("account/chips", { balance: 4 });
  assert.equal(c.scope, "acct-1");
  // the session ended elsewhere: the account answer is null
  const heard = [];
  await c.read("account", async () => null, {
    scopeOf,
    onFresh: (v) => heard.push(v),
  });
  await tick();
  assert.equal(c.scope, null);
  assert.equal(c.peek("account/chips"), undefined);
  assert.deepEqual(heard, [null]);
  assert.equal(storage.getItem(SCOPE_KEY), null);
});

test("a 401 while asking forgets everything", async () => {
  const c = createReadCache({ storage: memoryStorage(), now: clock() });
  c.put("a", 1);
  await assert.rejects(
    c.read("b", async () => {
      throw Object.assign(new Error("x"), { code: "signed-out", status: 401 });
    }),
  );
  assert.equal(c.peek("a"), undefined);
});

test("a write forgets the kept answers; sign out and delete forget the account too", () => {
  const c = createReadCache({ storage: memoryStorage(), now: clock() });
  c.setScope("acct-1");
  c.put("account", { id: "acct-1" });
  c.put("account/chips", { balance: 4 });
  c.put("pitches/list?", { pitches: [] });
  afterWrite(c, {
    call: "account/emotes/buy",
    method: "POST",
    answer: { bought: true },
  });
  assert.equal(c.peek("account/chips"), undefined, "chips after a purchase");
  assert.equal(c.peek("pitches/list?"), undefined);
  assert.deepEqual(c.peek("account"), { id: "acct-1" });
  // a write that answers with the account keeps that one
  afterWrite(c, {
    call: "account/card",
    method: "PUT",
    answer: { account: { id: "acct-1", card: { name: "A" } } },
  });
  assert.deepEqual(c.peek("account").card, { name: "A" });
  afterWrite(c, { call: "account/signout", method: "POST", answer: {} });
  assert.equal(c.peek("account"), undefined);
  assert.equal(c.scope, null);
  c.setScope("acct-1");
  c.put("account", { id: "acct-1" });
  afterWrite(c, { call: "account", method: "DELETE", answer: {} });
  assert.equal(c.peek("account"), undefined);
});

test("apiCall tells onWrite of a signed-in write, never of a read or a guest's call", async () => {
  const heard = [];
  const stop = onWrite((w) => heard.push(w));
  const fetch = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  try {
    await apiCall({
      base: "/api",
      call: "account/chips",
      fetch,
      credentials: "same-origin",
    });
    await apiCall({ base: "/api", call: "report", body: {}, fetch });
    await apiCall({
      base: "/api",
      call: "account/emotes/buy",
      body: { id: "x" },
      fetch,
      credentials: "same-origin",
    });
  } finally {
    stop();
  }
  assert.deepEqual(heard, [
    { call: "account/emotes/buy", method: "POST", answer: { ok: true } },
  ]);
});

test("chipsApi and accountApi: cached shows the kept answer, uncached always asks", async () => {
  const cache = createReadCache({ storage: memoryStorage(), now: clock() });
  let balance = 1;
  let calls = 0;
  const fetch = async (url) => {
    calls++;
    const body = String(url).endsWith("/account")
      ? { account: { id: "acct-1" } }
      : { balance };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const me = await accountApi({ base: "/api", fetch }).me({
    cached: true,
    cache,
  });
  assert.equal(me.id, "acct-1");
  assert.equal(cache.scope, "acct-1");
  const chips = chipsApi({ base: "/api", fetch });
  assert.equal((await chips.mine({ cached: true, cache })).balance, 1);
  balance = 2;
  assert.equal((await chips.mine({ cached: true, cache })).balance, 1);
  assert.equal((await chips.mine({ cache })).balance, 2, "uncached asks");
  assert.equal(calls, 3);
});

test("an answer kept from an earlier page shows at once and is asked for again, however young", async () => {
  const storage = memoryStorage();
  const now = clock();
  const first = createReadCache({ storage, now });
  // signed out on the first page: the account's answer is null
  await first.read("account", async () => null, {
    scopeOf: (a) => a?.id ?? null,
  });
  // the next page (another tab signed in a moment later)
  const next = createReadCache({ storage, now });
  const heard = [];
  const shown = await next.read("account", async () => ({ id: "a1" }), {
    scopeOf: (a) => a?.id ?? null,
    onFresh: (a) => heard.push(a),
  });
  assert.equal(shown, null, "the kept answer at once");
  await tick();
  assert.deepEqual(heard, [{ id: "a1" }], "and the api's behind it");
  assert.equal(next.scope, "a1");
  // asked once on this page: fresh after that
  let asked = 0;
  await next.read("account", async () => (asked++, { id: "a1" }), {
    scopeOf: (a) => a?.id ?? null,
  });
  assert.equal(asked, 0);
});

test("an ask that a write or a sign out overtakes is neither kept nor heard", async () => {
  const now = clock();
  const c = createReadCache({ storage: memoryStorage(), now, freshMs: 1000 });
  const scopeOf = (a) => a?.id ?? null;
  await c.read("account", async () => ({ id: "a1" }), { scopeOf });
  await c.read("account/chips", async () => ({ balance: 5 }));
  now.add(2000);
  // refreshes go out, slow
  let chipsBack, accountBack;
  const heard = [];
  await c.read("account/chips", () => new Promise((r) => (chipsBack = r)), {
    onFresh: (v) => heard.push(["chips", v]),
  });
  await c.read("account", () => new Promise((r) => (accountBack = r)), {
    scopeOf,
    onFresh: (v) => heard.push(["account", v]),
  });
  await tick();
  // a purchase: the chips are forgotten and asked again
  afterWrite(c, { call: "chips/buy", method: "POST", answer: { ok: true } });
  await c.read("account/chips", async () => ({ balance: 1 }));
  chipsBack({ balance: 5 });
  await tick();
  assert.deepEqual(
    c.peek("account/chips"),
    { balance: 1 },
    "the answer after the write stays",
  );
  // SIGN OUT while the account refresh is out
  afterWrite(c, { call: "account/signout", method: "POST", answer: null });
  accountBack({ id: "a1" });
  await tick();
  assert.equal(c.scope, null, "still signed out");
  assert.equal(c.peek("account"), undefined);
  assert.deepEqual(heard, []);
});

test("every caller that joins a refresh in flight hears its answer", async () => {
  const now = clock();
  const c = createReadCache({ storage: memoryStorage(), now, freshMs: 1000 });
  await c.read("account/badges", async () => ({ n: 1 }));
  now.add(2000);
  let back;
  const heard = [];
  // the home's prefetch starts the refresh; the tab opens before it answers
  await c.read("account/badges", () => new Promise((r) => (back = r)), {
    onFresh: (v) => heard.push(["prefetch", v]),
  });
  const shown = await c.read("account/badges", async () => ({ n: 9 }), {
    onFresh: (v) => heard.push(["tab", v]),
  });
  assert.deepEqual(shown, { n: 1 });
  back({ n: 2 });
  await tick();
  assert.deepEqual(heard, [
    ["prefetch", { n: 2 }],
    ["tab", { n: 2 }],
  ]);
});
