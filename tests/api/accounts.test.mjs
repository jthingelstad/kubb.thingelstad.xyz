// Accounts (backend/api/accounts.mjs, API.md "Accounts"): every route over the memory
// table and over the DynamoDB table on a fake, with the mail, Turnstile, the newsletter
// and the city search as fakes, so nothing here sends or calls out. Also the abuse
// cases: limits, wrong codes, links used twice, typed cities, cookies from elsewhere, and
// that no log line says who.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  ACCOUNT_LIMITS,
  AVATARS,
  KINGS,
  cityOf,
  emailOf,
  networkOf,
  signinMail,
} from "../../backend/api/accounts.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import {
  FAKE_PLACES,
  buttondownList,
  fakePlaces,
  openMeteoPlaces,
  turnstileVerifier,
} from "../../backend/api/accounts-services.mjs";
import {
  accountsFromEnv,
  fromEvent,
  toResult,
  viewerIp,
} from "../../backend/api/handler.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { CARD, readCard } from "../../backend/pitch-server/card.mjs";
import { Harness } from "../pitch-server/harness.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);
const CARD_KEY = "test-card-key-not-a-secret";
const ORIGIN = "https://play.throwingwood.com";
const EMAIL = "player@example.com";
const NAME = "Brave Birch";
const CITY = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};

function setup({
  kind = "memory",
  turnstileMode = "enforce",
  turnstile,
  places = fakePlaces(),
  newsletterFails = false,
  mailFails = false,
  limits = ACCOUNT_LIMITS,
  // addresses already on the list (signed up on the website's own form)
  listed = [],
  cardKey = async () => CARD_KEY,
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const list = { calls: [], on: new Set(listed) };
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const api = createApi({
    store: memoryStore({ now }),
    origins: [ORIGIN],
    now,
    log: (line) => lines.push(line),
    accounts: {
      store,
      sendMail: async (m) => {
        if (mailFails) throw new Error("SES said no");
        mails.push(m);
      },
      turnstile:
        turnstile ?? (async (token) => (token === "good" ? "pass" : "fail")),
      turnstileMode,
      newsletter: {
        async subscribe(e) {
          list.calls.push(["subscribe", e]);
          if (newsletterFails) throw new Error("Buttondown said no");
          // made, or one that was there already (subscribed again)
          const created = !list.on.has(e);
          list.on.add(e);
          return { created };
        },
        async unsubscribe(e) {
          list.calls.push(["unsubscribe", e]);
          if (newsletterFails) throw new Error("Buttondown said no");
          list.on.delete(e);
        },
        async remove(e) {
          list.calls.push(["remove", e]);
          list.on.delete(e);
        },
      },
      places,
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      cardKey,
      limits,
    },
  });
  let ipSeq = 0;
  async function call(
    method,
    path,
    { body, cookie, ip, query = "", app = false } = {},
  ) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      headers: {
        // a browser sends Origin; the apps send none
        ...(app ? {} : { origin: ORIGIN }),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
      ip: ip ?? `10.0.${++ipSeq % 250}.7`,
    });
    return {
      ...res,
      json: res.body ? JSON.parse(res.body) : null,
      cookie: res.headers["set-cookie"] ?? null,
    };
  }
  const start = (body = {}, opts) =>
    call("POST", "/account/start", {
      body: {
        email: EMAIL,
        turnstile: "good",
        newsletter: false,
        ...body,
      },
      ...opts,
    });
  const lastMail = () => {
    const m = mails.at(-1);
    return {
      ...m,
      token: /#t=([A-Za-z0-9_-]+)/.exec(m.text)[1],
      code: /code: (\d{3}) (\d{3})/.exec(m.text).slice(1).join(""),
    };
  };
  const cookieOf = (res) => res.cookie.split(";")[0];
  async function signIn(email = EMAIL, extra = {}) {
    assert.equal((await start({ email, ...extra })).status, 202);
    const res = await call("POST", "/account/verify", {
      body: { token: lastMail().token },
    });
    assert.equal(res.status, 200);
    return { res, cookie: cookieOf(res) };
  }
  return {
    api,
    call,
    start,
    signIn,
    lastMail,
    cookieOf,
    mails,
    lines,
    list,
    store,
    fake,
    advance: (ms) => (t += ms),
  };
}

const product = (lines, action) =>
  lines.filter((l) => l.event === "product" && l.action === action);

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: sign up by link, the account, the cookie`, async () => {
    const s = setup({ kind });
    const res = await s.start({ newsletter: true });
    assert.equal(res.status, 202);
    assert.deepEqual(res.json, { sent: true });
    assert.equal(s.mails.length, 1);
    const m = s.lastMail();
    assert.equal(m.to, EMAIL);
    assert.match(m.text, new RegExp(`${ORIGIN}/signin/#t=`));
    assert.match(m.html, /Sign in to Throwing Wood/);
    // the newsletter waits for the link
    assert.deepEqual(s.list.calls, []);

    const shown = await s.call("GET", "/account/link", {
      query: `t=${m.token}`,
    });
    assert.equal(shown.status, 200);
    assert.deepEqual(shown.json, { email: EMAIL });

    const v = await s.call("POST", "/account/verify", {
      body: { token: m.token },
    });
    assert.equal(v.status, 200);
    assert.deepEqual(Object.keys(v.json).sort(), ["account", "made"]);
    assert.equal(v.json.made, true, "the first sign-in made the account");
    const a = v.json.account;
    assert.match(a.id, /^[A-Za-z0-9_-]{16}$/);
    assert.equal(a.email, EMAIL);
    assert.equal(a.newsletter, true);
    assert.equal(a.card, null);
    assert.equal(a.created, T0);
    assert.deepEqual(Object.keys(a).sort(), [
      "card",
      "created",
      "email",
      "id",
      "newsletter",
      "tag",
    ]);
    assert.match(a.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/, "its tag, at its making");
    assert.deepEqual(s.list.calls, [["subscribe", EMAIL]]);
    const parts = v.cookie.split("; ");
    assert.match(
      parts[0],
      /^__Host-tw_session=[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/,
    );
    for (const p of ["Path=/", "HttpOnly", "SameSite=Lax", "Secure"])
      assert.ok(parts.includes(p), p);
    assert.ok(parts.includes(`Max-Age=${ACCOUNT_LIMITS.sessionMax}`));

    const me = await s.call("GET", "/account", { cookie: s.cookieOf(v) });
    assert.equal(me.status, 200);
    assert.deepEqual(me.json, { account: v.json.account });

    // the link is good once
    const again = await s.call("POST", "/account/verify", {
      body: { token: m.token },
    });
    assert.equal(again.status, 404);
    assert.equal(again.json.error, "expired");
    assert.equal(
      (await s.call("GET", "/account/link", { query: `t=${m.token}` })).status,
      404,
    );
    assert.deepEqual(
      product(s.lines, "account-verify").map(({ event, ...l }) => l),
      [
        { action: "account-verify", via: "link", outcome: "ok", created: true },
        { action: "account-verify", via: "link", outcome: "expired" },
      ],
    );
  });

  test(`${kind}: signing in again finds the same account`, async () => {
    const s = setup({ kind });
    const first = await s.signIn();
    const second = await s.signIn(" Player@Example.COM ");
    assert.equal(second.res.json.account.id, first.res.json.account.id);
    assert.notEqual(second.cookie, first.cookie);
    // the newer sign-in is the one that works (one sign-in at a time)
    const status = async (cookie) =>
      (await s.call("GET", "/account", { cookie })).status;
    assert.equal(await status(second.cookie), 200);
    assert.equal(await status(first.cookie), 401);
    assert.equal(product(s.lines, "account-verify")[1].created, false);
  });

  test(`${kind}: the code, wrong codes and the fifth`, async () => {
    const s = setup({ kind });
    await s.start();
    const { code } = s.lastMail();
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) {
      const r = await s.call("POST", "/account/verify", {
        body: { email: EMAIL, code: wrong },
      });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, "bad-code");
    }
    const ok = await s.call("POST", "/account/verify", {
      body: { email: EMAIL.toUpperCase(), code },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.cookie);

    // five wrong kill the login: the right code and the link then fail
    await s.start();
    const m = s.lastMail();
    const wrong2 = m.code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++)
      assert.equal(
        (
          await s.call("POST", "/account/verify", {
            body: { email: EMAIL, code: wrong2 },
          })
        ).json.error,
        "bad-code",
      );
    const late = await s.call("POST", "/account/verify", {
      body: { email: EMAIL, code: m.code },
    });
    assert.equal(late.status, 404);
    assert.equal(late.json.error, "expired");
    assert.equal(
      (await s.call("POST", "/account/verify", { body: { token: m.token } }))
        .json.error,
      "expired",
    );
    assert.ok(
      product(s.lines, "account-verify").some((l) => l.outcome === "killed"),
    );
    // a malformed code is a wrong code, and spends no try
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { email: EMAIL, code: "12345" },
        })
      ).json.error,
      "bad-code",
    );
  });

  test(`${kind}: links and codes last 15 minutes, and a new one replaces the last`, async () => {
    const s = setup({ kind });
    await s.start();
    const first = s.lastMail();
    await s.start();
    const second = s.lastMail();
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { token: first.token },
        })
      ).status,
      404,
    );
    if (first.code !== second.code)
      assert.equal(
        (
          await s.call("POST", "/account/verify", {
            body: { email: EMAIL, code: first.code },
          })
        ).json.error,
        "bad-code",
      );
    s.advance(15 * 60 * 1000 + 1000);
    assert.equal(
      (await s.call("GET", "/account/link", { query: `t=${second.token}` }))
        .json.error,
      "expired",
    );
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { email: EMAIL, code: second.code },
        })
      ).json.error,
      "expired",
    );
  });

  test(`${kind}: sessions, 14 days from last use and 90 at most`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const DAY = 24 * 3600 * 1000;
    // used every 10 days: alive until day 90
    for (let d = 10; d < 90; d += 10) {
      s.advance(10 * DAY);
      assert.equal(
        (await s.call("GET", "/account", { cookie })).status,
        200,
        d,
      );
    }
    s.advance(10 * DAY); // day 90
    const gone = await s.call("GET", "/account", { cookie });
    assert.equal(gone.status, 401);
    assert.equal(gone.json.error, "signed-out");
    assert.match(gone.cookie, /Max-Age=0/);

    const idle = await s.signIn();
    s.advance(14 * DAY + 1000);
    assert.equal(
      (await s.call("GET", "/account", { cookie: idle.cookie })).status,
      401,
    );
  });

  test(`${kind}: the card: a generated name, a king, a city from the search`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const put = (body) => s.call("PUT", "/account/card", { cookie, body });
    const good = { name: NAME, king: "mars", city: CITY };
    assert.ok(NAMES.valid("player", NAME));
    const ok = await put(good);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.account.card, good);

    for (const [body, error] of [
      [{ ...good, name: "Jamie" }, "bad-name"],
      [{ ...good, name: "Player 1" }, "bad-name"],
      [{ ...good, name: `${NAME} ` }, "bad-name"],
      [{ ...good, name: 7 }, "bad-name"],
      [{ ...good, king: "kid" }, "bad-king"],
      [{ ...good, king: "minnesota" }, "bad-king"],
      [{ ...good, city: { ...CITY, name: "My House" } }, "bad-city"],
      [{ ...good, city: { ...CITY, region: "Anything typed" } }, "bad-city"],
      [{ ...good, city: { ...CITY, lat: 46 } }, "bad-city"],
      [{ ...good, city: { ...CITY, lat: 200 } }, "bad-city"],
      [{ ...good, city: "Minneapolis" }, "bad-city"],
    ]) {
      const r = await put(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.error, error, JSON.stringify(body));
    }
    // unrounded coordinates from a client are rounded and still match
    const fine = await put({
      ...good,
      king: "day",
      city: { ...CITY, lat: 44.97997, lon: -93.26384 },
    });
    assert.equal(fine.status, 200);
    assert.deepEqual(fine.json.account.card.city, CITY);
    assert.equal(fine.json.account.card.king, "day");
    // signed out: no card
    assert.equal(
      (await s.call("PUT", "/account/card", { body: good })).status,
      401,
    );
  });

  test(`${kind}: newsletter on and off, and a list that will not answer`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const set = (on) =>
      s.call("PUT", "/account/newsletter", { cookie, body: { on } });
    assert.equal((await set(true)).json.account.newsletter, true);
    assert.equal((await set(false)).json.account.newsletter, false);
    assert.deepEqual(s.list.calls, [
      ["subscribe", EMAIL],
      ["unsubscribe", EMAIL],
    ]);
    // the same again calls nobody
    await set(false);
    assert.equal(s.list.calls.length, 2);
    assert.equal((await set("yes")).json.error, "bad-message");

    const down = setup({ kind, newsletterFails: true });
    const signed = await down.signIn(EMAIL, { newsletter: true });
    // the sign-in still works; the box is not on
    assert.equal(signed.res.json.account.newsletter, false);
    const r = await down.call("PUT", "/account/newsletter", {
      cookie: signed.cookie,
      body: { on: true },
    });
    assert.equal(r.status, 503);
    assert.equal(
      (await down.call("GET", "/account", { cookie: signed.cookie })).json
        .account.newsletter,
      false,
    );
  });

  test(`${kind}: one sign-in at a time; sign out, and sign out everywhere`, async () => {
    const s = setup({ kind });
    const status = async (x, app = false) =>
      (await s.call("GET", "/account", { cookie: x.cookie, app })).status;
    const a = await s.signIn();
    const b = await s.signIn();
    // signing in on another device signs the first out (the owner, 2026-12-10, "D2")
    assert.equal(await status(a), 401);
    assert.equal(await status(b), 200);
    const out = await s.call("POST", "/account/signout", {
      cookie: b.cookie,
      body: {},
    });
    assert.equal(out.status, 204);
    assert.match(out.cookie, /^__Host-tw_session=; .*Max-Age=0/);
    assert.equal(await status(b), 401);
    const c = await s.signIn();
    await s.call("POST", "/account/signout", {
      cookie: c.cookie,
      body: { everywhere: true },
    });
    assert.equal(await status(c), 401);
    // signed out already, or no body: still 204
    assert.equal((await s.call("POST", "/account/signout")).status, 204);
  });

  test(`${kind}: simultaneous sign-ins publish exactly one session`, async () => {
    const s = setup({ kind });
    await s.signIn();
    const entered = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const atomic = s.store.atomic.bind(s.store);
    let pause = true;
    s.store.atomic = async (ops) => {
      const result = await atomic(ops);
      if (pause && ops.some((op) => op.put?.sk.startsWith("session#"))) {
        pause = false;
        entered.resolve();
        await resume.promise;
      }
      return result;
    };
    const first = s.signIn();
    await entered.promise;
    const second = await s.signIn();
    resume.resolve();
    const statuses = await Promise.all(
      [await first, second].map(
        async ({ cookie }) =>
          (await s.call("GET", "/account", { cookie })).status,
      ),
    );
    assert.deepEqual(statuses.sort(), [200, 401]);
  });

  test(`${kind}: a legacy session lasts until replaced, then stays revoked`, async () => {
    const s = setup({ kind });
    const a = await s.signIn();
    const pk = `acct#${a.res.json.account.id}`;
    const active = await s.store.take(pk, "active");
    const row = await s.store.get(pk, active.primary);
    delete row.slotted;
    await s.store.put(row);
    assert.equal((await s.call("GET", "/account", a)).status, 200);
    const b = await s.signIn();
    await s.call("POST", "/account/signout", b);
    assert.equal((await s.call("GET", "/account", a)).status, 401);
  });

  test(`${kind}: only one phone can confirm a waiting TV`, async () => {
    const s = setup({ kind });
    const phones = [await s.signIn(), await s.signIn("other@example.test")];
    const { code, poll } = (await s.call("POST", "/account/tv", { app: true }))
      .json;
    const get = s.store.get;
    const both = Promise.withResolvers();
    let reads = 0;
    s.store.get = async (pk, sk) => {
      const row = await get(pk, sk);
      if (sk === "pair") {
        if (++reads === 2) both.resolve();
        await both.promise;
      }
      return row;
    };
    const answers = await Promise.all(
      phones.map(({ cookie }) =>
        s.call("POST", "/account/tv/confirm", { cookie, body: { code } }),
      ),
    );
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 404]);
    const winner = phones[answers.findIndex((r) => r.status === 200)];
    const tv = await s.call("POST", "/account/tv/poll", {
      app: true,
      body: { code, poll },
    });
    assert.equal(tv.json.account.id, winner.res.json.account.id);
  });

  test(`${kind}: a refresh racing SIGN OUT EVERYWHERE does not bring the session back`, async () => {
    const s = setup({ kind });
    const a = await s.signIn();
    // The same session is active in two concurrent requests.
    const b = a;
    s.advance((ACCOUNT_LIMITS.sessionTouch + 1) * 1000);
    const get = s.store.get;
    let race = true;
    s.store.get = async (pk, sk) => {
      const row = await get(pk, sk);
      if (race && sk.startsWith("session#")) {
        race = false;
        // between a's read and its refresh, b signs out everywhere
        const out = await s.call("POST", "/account/signout", {
          cookie: b.cookie,
          body: { everywhere: true },
        });
        assert.equal(out.status, 204);
      }
      return row;
    };
    const late = await s.call("GET", "/account", { cookie: a.cookie });
    s.store.get = get;
    assert.equal(late.status, 401);
    assert.equal(late.json.error, "signed-out");
    assert.match(late.cookie, /^__Host-tw_session=; .*Max-Age=0/);
    assert.equal(
      (await s.call("GET", "/account", { cookie: a.cookie })).status,
      401,
    );
    const id = (await s.signIn()).res.json.account.id;
    const rows = s.fake
      ? [...s.fake.items.values()]
      : [...s.store.items.values()];
    assert.equal(
      rows.filter((r) => r.pk === `acct#${id}` && r.sk.startsWith("session#"))
        .length,
      1,
      "only the new sign-in's session",
    );
  });

  test(`${kind}: an address already on the list stays on it when the account goes`, async () => {
    // signed up with the box ticked
    const s = setup({ kind, listed: [EMAIL] });
    const one = await s.signIn(EMAIL, { newsletter: true });
    assert.equal(one.res.json.account.newsletter, true);
    await s.call("DELETE", "/account", { cookie: one.cookie });
    assert.deepEqual(s.list.calls, [["subscribe", EMAIL]]);
    assert.ok(s.list.on.has(EMAIL));

    // NEWSLETTER on later
    const t = setup({ kind, listed: [EMAIL] });
    const two = await t.signIn();
    const on = await t.call("PUT", "/account/newsletter", {
      cookie: two.cookie,
      body: { on: true },
    });
    assert.equal(on.json.account.newsletter, true);
    await t.call("DELETE", "/account", { cookie: two.cookie });
    assert.deepEqual(t.list.calls, [["subscribe", EMAIL]]);
    assert.ok(t.list.on.has(EMAIL));

    // one this account put there stays its own through off and on again
    const u = setup({ kind });
    const three = await u.signIn();
    for (const v of [true, false, true])
      await u.call("PUT", "/account/newsletter", {
        cookie: three.cookie,
        body: { on: v },
      });
    await u.call("DELETE", "/account", { cookie: three.cookie });
    assert.deepEqual(u.list.calls.at(-1), ["remove", EMAIL]);
  });

  test(`${kind}: download my data`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "snow", city: CITY },
    });
    const r = await s.call("GET", "/account/export", { cookie });
    assert.equal(r.status, 200);
    assert.match(r.headers["content-disposition"], /attachment/);
    assert.equal(r.json.account.email, EMAIL);
    assert.equal(r.json.account.card.king, "snow");
    assert.equal(r.json.sessions.length, 1);
    assert.deepEqual(Object.keys(r.json.sessions[0]).sort(), [
      "made",
      "until",
      "used",
    ]);
    assert.doesNotMatch(r.body, /[0-9a-f]{64}/); // no hash of anything
    assert.equal((await s.call("GET", "/account/export")).status, 401);
  });

  test(`${kind}: delete the account: every row, the session, the list`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL, { newsletter: true });
    const id = res.json.account.id;
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "bw", city: CITY },
    });
    await s.start(); // a login in flight goes too
    const del = await s.call("DELETE", "/account", { cookie });
    assert.equal(del.status, 204);
    assert.match(del.cookie, /Max-Age=0/);
    assert.deepEqual(s.list.calls.at(-1), ["remove", EMAIL]);
    assert.equal((await s.call("GET", "/account", { cookie })).status, 401);
    const rows = s.fake
      ? [...s.fake.items.values()]
      : [...s.store.items.values()];
    const gates = rows.filter((r) => r.pk.startsWith("acct#gate#"));
    assert.equal(gates.length, 1);
    assert.match(gates[0].pk, /^acct#gate#[a-f0-9]{64}$/);
    assert.deepEqual(gates[0], { pk: gates[0].pk, sk: "state", closed: true });
    assert.deepEqual(
      rows.filter(
        (r) =>
          !r.pk.startsWith("limit#") &&
          !r.pk.startsWith("tag#") &&
          !gates.includes(r),
      ),
      [],
      "only counters, the deletion marker and the retired tag are left",
    );
    // the account's tag stays drawn, so it is never used again, naming nobody
    const retired = rows.filter((r) => r.pk.startsWith("tag#"));
    assert.equal(retired.length, 1);
    assert.deepEqual(Object.keys(retired[0]).sort(), [
      "gone",
      "kind",
      "pk",
      "sk",
    ]);
    assert.ok(!JSON.stringify(rows).includes(id));
    assert.equal(product(s.lines, "account-delete").length, 1);
    // signing in again makes a new account
    const again = await s.signIn();
    assert.notEqual(again.res.json.account.id, id);

    // an address this account never put on the list is not taken off it
    const t = setup({ kind });
    const other = await t.signIn();
    await t.call("DELETE", "/account", { cookie: other.cookie });
    assert.deepEqual(t.list.calls, []);
  });
}

test("start: what it refuses, and the same answer for every address", async () => {
  const s = setup();
  const cases = [
    [{ email: "not an address" }, "bad-email"],
    [{ email: "a@b" }, "bad-email"],
    [{ email: "a@b.com, c@d.com" }, "bad-email"],
    [{ email: "a@b.com\r\nBcc: c@d.com" }, "bad-email"],
    [{ email: `${"a".repeat(250)}@b.com` }, "bad-email"],
    [{ email: 7 }, "bad-email"],
    [{ turnstile: "bad" }, "turnstile"],
    [{ turnstile: "" }, "turnstile"],
    [{ turnstile: undefined }, "turnstile"],
  ];
  for (const [body, error] of cases) {
    const r = await s.start(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error, error, JSON.stringify(body));
  }
  assert.equal(s.mails.length, 0);
  // an address with an account and one without are answered alike
  await s.signIn("known@example.com");
  const known = await s.start({ email: "known@example.com" });
  const unknown = await s.start({ email: "new@example.com" });
  assert.equal(known.status, unknown.status);
  assert.equal(known.body, unknown.body);
  assert.equal(
    (await s.call("POST", "/account/start", { body: "[]" })).json.error,
    "bad-message",
  );
  assert.equal(
    (await s.call("POST", "/account/start", { body: "{" })).json.error,
    "bad-message",
  );
  const big = await s.call("POST", "/account/start", {
    body: { email: EMAIL, pad: "x".repeat(5000) },
  });
  assert.equal(big.status, 413);
});

test("start: no age question; an over13 an older client sends is ignored", async () => {
  // Jamie, 2026-12-11: the 13+ box is gone. App Store 3.0.0 still sends over13: true.
  const s = setup();
  for (const over13 of [undefined, true, false, "true"])
    assert.equal((await s.start({ over13 })).status, 202, String(over13));
});

test("Turnstile in observe mode refuses nothing and says what it saw", async () => {
  const s = setup({
    turnstileMode: "observe",
    turnstile: async (t) => {
      if (t === "boom") throw new Error("network");
      return t === "good" ? "pass" : "fail";
    },
  });
  for (const turnstile of ["good", "bad", undefined, "boom"])
    assert.equal((await s.start({ turnstile })).status, 202);
  assert.deepEqual(
    product(s.lines, "account-start").map((l) => l.turnstile),
    ["pass", "fail", "missing", "error"],
  );
  // enforce: an error is a refusal
  const e = setup({
    turnstile: async () => {
      throw new Error("down");
    },
  });
  assert.equal((await e.start()).json.error, "turnstile");
});

test("Turnstile is the website's: an app's sign-in carries none and is never refused for it", async () => {
  const asked = [];
  const s = setup({
    turnstile: async (t) => {
      asked.push(t);
      return t === "good" ? "pass" : "fail";
    },
  });
  // enforce: a browser without a passing token is refused
  assert.equal(
    (await s.start({ turnstile: undefined })).json.error,
    "turnstile",
  );
  // an app (no Origin): no token, or a stray one, and the mail goes
  assert.equal(
    (await s.start({ turnstile: undefined }, { app: true })).status,
    202,
  );
  assert.equal(
    (await s.start({ turnstile: "bad" }, { app: true })).status,
    202,
  );
  assert.deepEqual(asked, [], "an app's token is never sent to Cloudflare");
  assert.deepEqual(
    product(s.lines, "account-start").map((l) => [l.turnstile, l.outcome]),
    [
      ["missing", "turnstile"],
      ["app", "sent"],
      ["app", "sent"],
    ],
  );
  // and an app's starts are held by the same limits
  for (let i = 2; i < ACCOUNT_LIMITS.linksPerAddressHour; i++)
    assert.equal((await s.start({}, { app: true })).status, 202);
  assert.equal((await s.start({}, { app: true })).status, 429);
});

test("limits: per address, per network, mail a day", async () => {
  const s = setup();
  for (let i = 0; i < ACCOUNT_LIMITS.linksPerAddressHour; i++)
    assert.equal((await s.start()).status, 202);
  const over = await s.start();
  assert.equal(over.status, 429);
  assert.equal(over.json.error, "slow-down");
  // another address goes on; the next hour the first does too
  assert.equal((await s.start({ email: "other@example.com" })).status, 202);
  s.advance(3600 * 1000);
  assert.equal((await s.start()).status, 202);

  const n = setup();
  const ip = "198.51.100.23";
  for (let i = 0; i < ACCOUNT_LIMITS.linksPerNetworkHour; i++)
    assert.equal(
      (await n.start({ email: `p${i}@example.com` }, { ip })).status,
      202,
    );
  // the same /24 is the same network
  assert.equal(
    (await n.start({ email: "late@example.com" }, { ip: "198.51.100.99" }))
      .status,
    429,
  );
  assert.equal(
    (await n.start({ email: "late@example.com" }, { ip: "198.51.101.99" }))
      .status,
    202,
  );

  const d = setup({ limits: { ...ACCOUNT_LIMITS, mailsPerDay: 3 } });
  for (let i = 0; i < 3; i++)
    assert.equal((await d.start({ email: `d${i}@example.com` })).status, 202);
  assert.equal((await d.start({ email: "d9@example.com" })).status, 429);
  assert.deepEqual(product(d.lines, "account-start").at(-1), {
    event: "product",
    action: "account-start",
    turnstile: "pass",
    outcome: "slow-down",
  });

  // codes tried from one network
  const v = setup({ limits: { ...ACCOUNT_LIMITS, verifiesPerNetworkHour: 3 } });
  await v.start();
  for (let i = 0; i < 3; i++)
    await v.call("POST", "/account/verify", {
      body: { email: EMAIL, code: "999999" },
      ip: "203.0.113.5",
    });
  assert.equal(
    (
      await v.call("POST", "/account/verify", {
        body: { email: EMAIL, code: "999999" },
        ip: "203.0.113.5",
      })
    ).json.error,
    "slow-down",
  );
});

test("a mail that cannot be sent is a 503, and the address is not said", async () => {
  const s = setup({ mailFails: true });
  const r = await s.start();
  assert.equal(r.status, 503);
  assert.equal(r.json.error, "unavailable");
});

test("places: rounded, at most eight, nothing for a short search", async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    name: `Mintown ${i}`,
    region: "",
    country: "Nowhere",
    lat: 10 + i * 0.123,
    lon: -20.06,
  }));
  const s = setup({ places: fakePlaces([...FAKE_PLACES, ...many]) });
  const r = await s.call("GET", "/places", { query: "q=minn" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.places, [
    CITY,
    {
      name: "Minnetonka",
      region: "Minnesota",
      country: "United States",
      lat: 44.9,
      lon: -93.5,
    },
  ]);
  const lots = await s.call("GET", "/places", { query: "q=Mintown" });
  assert.equal(lots.json.places.length, 8);
  assert.equal(lots.json.places[1].lat, 10.1);
  for (const q of ["", "m", "x".repeat(61)])
    assert.deepEqual(
      (await s.call("GET", "/places", { query: `q=${q}` })).json,
      { places: [] },
    );
  const down = setup({
    places: async () => {
      throw new Error("down");
    },
  });
  assert.equal(
    (await down.call("GET", "/places", { query: "q=minn" })).status,
    503,
  );
});

test("closed without an accounts table; push-only and wrong methods", async () => {
  const quiet = () => {};
  const closed = createApi({
    store: memoryStore(),
    origins: [ORIGIN],
    log: quiet,
  });
  for (const [method, path] of [
    ["POST", "/api/account/start"],
    ["GET", "/api/account"],
    ["GET", "/api/places"],
    ["DELETE", "/api/account"],
  ]) {
    const r = await closed.handle({
      method,
      path,
      query: new URLSearchParams(),
      headers: {},
      body: Buffer.alloc(0),
    });
    assert.equal(r.status, 503, path);
    assert.equal(JSON.parse(r.body).error, "accounts-off");
  }
  const push = createApi({ store: memoryStore(), routes: "push", log: quiet });
  const r = await push.handle({
    method: "GET",
    path: "/api/account",
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.alloc(0),
  });
  assert.equal(r.status, 404);

  const s = setup();
  assert.equal((await s.call("PATCH", "/account")).status, 405);
  assert.equal((await s.call("GET", "/account/start")).status, 405);
  const pre = await s.call("OPTIONS", "/account");
  assert.equal(pre.status, 204);
  assert.equal(
    pre.headers["access-control-allow-methods"],
    "GET, DELETE, OPTIONS",
  );
  // another site's origin is refused before anything is read
  const other = await s.api.handle({
    method: "GET",
    path: "/api/account",
    query: new URLSearchParams(),
    headers: { origin: "https://evil.example" },
    body: Buffer.alloc(0),
  });
  assert.equal(other.status, 403);
  assert.equal(accountsFromEnv({}), null);
  assert.equal(accountsFromEnv({ ACCOUNTS_TABLE: "t" }), null);
  const env = accountsFromEnv(
    {
      ACCOUNTS_TABLE: "t",
      MAIL_FROM: "Throwing Wood <x>",
      TURNSTILE_MODE: "on",
    },
    { client: {}, read: () => async () => null },
  );
  assert.equal(env.turnstileMode, "observe"); // anything but enforce observes
  assert.deepEqual(env.cookie, { name: "__Host-tw_session", secure: true });
  assert.equal(env.signinOrigin, "https://play.throwingwood.com");
});

test("a cookie that is not one of ours, or forged, is signed out", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  const [name, value] = cookie.split("=");
  const [id, token] = value.split(".");
  const flip = token.slice(0, -1) + (token.at(-1) === "A" ? "B" : "A");
  for (const c of [
    `${name}=${id}.${flip}`,
    `${name}=${"A".repeat(16)}.${token}`,
    `tw_session=${value}`,
    `${name}=${id}`,
    `${name}=garbage`,
  ])
    assert.equal(
      (await s.call("GET", "/account", { cookie: c })).status,
      401,
      c,
    );
  // among other cookies
  assert.equal(
    (await s.call("GET", "/account", { cookie: `a=b; ${cookie}; c=d` })).status,
    200,
  );
});

test("no log line says who: no address, token, code, id or network", async () => {
  const s = setup();
  const { cookie, res } = await s.signIn(EMAIL, { newsletter: true });
  const m = s.lastMail();
  await s.call("PUT", "/account/card", {
    cookie,
    body: { name: NAME, king: "neon", city: CITY },
  });
  await s.call("GET", "/places", { query: "q=Visby" });
  await s.call("POST", "/account/verify", {
    body: { email: EMAIL, code: "000000" },
  });
  await s.call("DELETE", "/account", { cookie });
  const all = JSON.stringify(s.lines);
  const value = cookie.split("=")[1];
  for (const secret of [
    EMAIL,
    "player@",
    m.token,
    m.code,
    res.json.account.id,
    value.split(".")[1],
    NAME,
    "Minneapolis",
    "10.0.",
  ])
    assert.ok(!all.includes(secret), secret);
  // the request lines name the routes
  assert.ok(
    s.lines.some(
      (l) =>
        l.event === "request" &&
        l.route === "account/card" &&
        l.method === "PUT",
    ),
  );
  assert.ok(
    s.lines.some(
      (l) =>
        l.event === "request" && l.route === "account" && l.method === "DELETE",
    ),
  );
});

test("nothing kept names an address, token or code in the clear but the account's own email row", async () => {
  const s = setup();
  await s.start();
  const m = s.lastMail();
  const before = JSON.stringify([...s.store.items.values()]);
  assert.ok(!before.includes(m.token));
  assert.ok(!before.includes(m.code));
  // the address is in the login (to make the account) and nowhere as a key
  assert.ok(![...s.store.items.values()].some((r) => r.pk.includes(EMAIL)));
  await s.call("POST", "/account/verify", { body: { token: m.token } });
  const rows = [...s.store.items.values()].filter((r) =>
    JSON.stringify(r).includes(EMAIL),
  );
  assert.deepEqual(
    rows.map((r) => r.sk),
    ["email"],
  );
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: verify says whether this sign-in made the account`, async () => {
    // for the clients' anonymous account_created count (docs/ANALYTICS.md): true once,
    // for the first sign-in of an address, false for every one after, by link or code
    const s = setup({ kind });
    const first = await s.signIn();
    assert.equal(first.res.json.made, true);
    const second = await s.signIn();
    assert.equal(second.res.json.made, false);
    assert.equal(second.res.json.account.id, first.res.json.account.id);
    // another address makes its own
    const other = await s.signIn("someone.else@example.org");
    assert.equal(other.res.json.made, true);
    // GET account answers the account alone, as before
    const me = await s.call("GET", "/account", { cookie: second.cookie });
    assert.deepEqual(Object.keys(me.json), ["account"]);
  });

test("the nine kings are the engine's scenes", () => {
  const lua = fs.readFileSync("vendor/engine/core/scenes.lua", "utf8");
  const ids = [...lua.matchAll(/^\s*\{ id = "([a-z]+)", group = /gm)].map(
    (m) => m[1],
  );
  assert.deepEqual([...ids].sort(), [...KINGS].sort());
  assert.equal(KINGS.length, 9);
});

test("the 28 avatars are the art manifest's, exactly", () => {
  const manifest = JSON.parse(
    fs.readFileSync("public/art/manifest.json", "utf8"),
  );
  assert.deepEqual(
    [...AVATARS],
    manifest.avatars.map((a) => a.id),
  );
  assert.equal(AVATARS.length, 28);
  for (const id of AVATARS) assert.match(id, /^[a-z]+(-[a-z]+){1,2}$/);
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: the card's king: any of the 28 avatars, or a scene id as before; nothing else`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    const put = (king) =>
      s.call("PUT", "/account/card", {
        cookie,
        body: { name: NAME, king, city: CITY },
      });
    for (const king of AVATARS) {
      const r = await put(king);
      assert.equal(r.status, 200, king);
      assert.equal(r.json.account.card.king, king);
    }
    // a card saved before the avatars (a scene id alone) still saves
    for (const king of KINGS) assert.equal((await put(king)).status, 200, king);
    for (const king of [
      "neon-baton-b",
      "day-queen",
      "moon-king",
      "Day-King",
      "day-king ",
      "https://example.org/me.png",
      "data:image/png;base64,AAAA",
      "",
      null,
      7,
      undefined,
    ]) {
      const r = await put(king);
      assert.equal(r.status, 400, String(king));
      assert.equal(r.json.error, "bad-king", String(king));
    }
    // the token carries it, and the pitch takes it
    await put("neon-kubb-b");
    const ok = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(readCard(ok.json.card, CARD_KEY, T0).card.king, "neon-kubb-b");
    const h = new Harness({ options: { cardKey: CARD_KEY }, now: T0 });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.equal(j.members[0].card.king, "neon-kubb-b");
    assert.equal(j.members[0].id.length > 0 && typeof id, "string");
  });

test("small helpers: addresses, networks, cities, the mail", () => {
  assert.equal(emailOf("  A.B+c@Example.Org "), "a.b+c@example.org");
  assert.equal(emailOf("a b@example.org"), null);
  assert.equal(emailOf("<a@example.org>"), null);
  assert.equal(networkOf("198.51.100.23"), "198.51.100");
  assert.equal(networkOf("::ffff:198.51.100.23"), "198.51.100");
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2");
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0");
  assert.equal(networkOf(""), null);
  assert.equal(cityOf({ ...CITY, name: "" }), null);
  assert.equal(cityOf({ ...CITY, name: "A\nB" }), null);
  assert.deepEqual(cityOf({ ...CITY, lat: 44.96 }), CITY);
  const mail = signinMail({ link: "https://x/signin/#t=abc", code: "012345" });
  assert.match(mail.text, /012 345/);
  assert.match(mail.text, /15 minutes/);
  assert.doesNotMatch(mail.html, /<img|<script|utm_/i);
});

test("the sign-in mail: dressed as the site, fetches nothing, the code copies whole", () => {
  const link = "https://play.throwingwood.com/signin/#t=a&b<c";
  const mail = signinMail({ link, code: "012345" });
  assert.equal(mail.subject, "Sign in to Throwing Wood");
  // the plain text carries everything without the HTML
  assert.match(mail.text, /Sign in to Throwing Wood with this link:/);
  assert.ok(mail.text.includes(link));
  assert.match(mail.text, /Or type this code: 012 345/);
  // nothing fetched: no images, web fonts, stylesheets, scripts or frames
  assert.doesNotMatch(
    mail.html,
    /<img|<script|<link|<iframe|@import|url\(|src=|utm_/i,
  );
  // the link escaped wherever it is written
  assert.ok(!mail.html.includes(link));
  assert.ok(mail.html.includes("#t=a&amp;b&lt;c"));
  // the code in two groups with nothing between them, so it copies as six digits
  assert.match(mail.html, /<span>012<\/span><span[^>]*>345<\/span>/);
  // and in the preview line
  assert.match(mail.html, /Your code is 012 345/);
  // the site's colours, one marigold button, and a dark palette
  for (const colour of ["#16130f", "#f7f0de", "#fbf6ea", "#f2b705"])
    assert.ok(mail.html.includes(colour), colour);
  assert.equal(mail.html.match(/class="tw-button"/g).length, 1);
  assert.match(mail.html, /<meta name="color-scheme" content="light dark">/);
  assert.match(mail.html, /@media \(prefers-color-scheme: dark\)/);
  assert.match(mail.html, /\[data-ogsc\]/);
  // no italics on sans-serif type
  assert.doesNotMatch(mail.html, /italic|<em>|<i>/i);
  assert.throws(() => signinMail({ link, code: "12345" }));
});

test("the function URL's cookies and the viewer's address", () => {
  const req = fromEvent({
    requestContext: { http: { method: "GET", sourceIp: "130.176.1.1" } },
    rawPath: "/api/account",
    headers: { "X-Forwarded-For": "6.6.6.6, 198.51.100.23, 130.176.1.1" },
    cookies: ["a=b", "__Host-tw_session=x.y"],
  });
  assert.equal(req.headers.cookie, "a=b; __Host-tw_session=x.y");
  // the viewer's own first entry is not believed
  assert.equal(req.ip, "198.51.100.23");
  assert.equal(
    viewerIp({ "cloudfront-viewer-address": "2001:db8::1:443" }),
    "2001:db8::1",
  );
  assert.equal(
    viewerIp({ "cloudfront-viewer-address": "198.51.100.9:5000" }),
    "198.51.100.9",
  );
  assert.equal(viewerIp({}, "192.0.2.1"), "192.0.2.1");
  const out = toResult({
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": "k=v; Path=/",
    },
    body: "{}",
  });
  assert.deepEqual(out.cookies, ["k=v; Path=/"]);
  assert.equal(out.headers["set-cookie"], undefined);
  assert.equal(
    toResult({ status: 204, headers: {}, body: "" }).cookies,
    undefined,
  );
});

test("the outside services, over a fake fetch: Turnstile, Buttondown, Open-Meteo", async () => {
  const calls = [];
  const fetch =
    (answers) =>
    async (url, init = {}) => {
      calls.push({ url: String(url), init });
      const [status, body] = answers.shift();
      return { ok: status < 300, status, json: async () => body };
    };
  const keys = async () => ({
    TURNSTILE_SECRET_KEY: "ts-key",
    BUTTONDOWN_API_KEY: "bd-key",
  });

  const ts = turnstileVerifier({
    fetch: fetch([
      [200, { success: true }],
      [200, { success: false }],
      [500, {}],
    ]),
    keys,
  });
  assert.equal(await ts("tok", "198.51.100.1"), "pass");
  assert.equal(await ts("tok"), "fail");
  await assert.rejects(ts("tok"));
  assert.match(
    calls[0].url,
    /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify$/,
  );
  assert.equal(calls[0].init.body.get("secret"), "ts-key");
  assert.equal(calls[0].init.body.get("remoteip"), "198.51.100.1");
  await assert.rejects(
    turnstileVerifier({ fetch, keys: async () => null })("tok"),
  );

  calls.length = 0;
  const bd = buttondownList({
    fetch: fetch([
      [201, {}],
      [400, {}],
      [200, {}],
      [200, {}],
      [404, {}],
      [500, {}],
    ]),
    keys,
  });
  assert.deepEqual(await bd.subscribe(EMAIL), { created: true });
  // already there: subscribed again, and not this call's
  assert.deepEqual(await bd.subscribe(EMAIL), { created: false });
  await bd.unsubscribe(EMAIL);
  await bd.remove(EMAIL); // gone already is fine
  await assert.rejects(bd.remove(EMAIL));
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Token bd-key");
  assert.deepEqual(JSON.parse(calls[0].init.body), { email_address: EMAIL });
  assert.equal(calls[2].init.method, "PATCH");
  assert.match(calls[2].url, /subscribers\/player%40example\.com$/);
  assert.deepEqual(JSON.parse(calls[3].init.body), { type: "unsubscribed" });
  assert.equal(calls[4].init.method, "DELETE");

  calls.length = 0;
  const geo = openMeteoPlaces({
    fetch: fetch([
      [
        200,
        {
          results: [
            {
              name: "Visby",
              admin1: "Gotland",
              country: "Sweden",
              latitude: 57.64,
              longitude: 18.29,
            },
          ],
        },
      ],
      [200, {}],
    ]),
  });
  assert.deepEqual(await geo("Vis", 8), [
    {
      name: "Visby",
      region: "Gotland",
      country: "Sweden",
      lat: 57.64,
      lon: 18.29,
    },
  ]);
  assert.deepEqual(await geo("Zzz"), []);
  const u = new URL(calls[0].url);
  assert.equal(u.host, "geocoding-api.open-meteo.com");
  assert.equal(u.searchParams.get("name"), "Vis");
  assert.equal(u.searchParams.get("count"), "8");
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: a card without a city: saved, signed, taken by the pitch, near me asks for a point`, async () => {
    // the city is optional (Throwing Wood 2.1.2, the profile's "city optional")
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    const put = (body) => s.call("PUT", "/account/card", { cookie, body });
    for (const city of [undefined, null, ""]) {
      const r = await put({ name: NAME, king: "snow", city });
      assert.equal(r.status, 200, String(city));
      assert.equal(r.json.account.card.city, null);
    }
    // a city given must still be the search's
    assert.equal(
      (await put({ name: NAME, king: "snow", city: { name: "My House" } })).json
        .error,
      "bad-city",
    );
    // the token carries neither country nor city, and the pitch takes it
    const ok = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(ok.status, 200);
    const read = readCard(ok.json.card, CARD_KEY, T0);
    assert.deepEqual(read.card, {
      acct: id,
      name: NAME,
      king: "snow",
      country: null,
      city: null,
      iat: T0 / 1000,
      exp: T0 / 1000 + CARD.ttl,
      t: res.json.account.tag, // the player's tag (API.md "Tags")
    });
    const payload = JSON.parse(
      Buffer.from(ok.json.card.split(".")[1], "base64url").toString(),
    );
    assert.equal("country" in payload, false);
    assert.equal("city" in payload, false);
    const h = new Harness({
      options: { cardKey: CARD_KEY, cardCity: true },
      now: T0,
    });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.deepEqual(j.members[0].card, {
      name: NAME,
      king: "snow",
      tag: res.json.account.tag,
      signedIn: true,
    });
    // pitches near me without a point: the signed-in card has no city to stand in
    const near = await s.call("GET", "/pitches/near", { cookie });
    assert.equal(near.json?.error, "bad-place");
    // and a city can be added again later
    const back = await put({ name: NAME, king: "snow", city: CITY });
    assert.deepEqual(back.json.account.card.city, CITY);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: the card token: signed, an hour, what the pitch reads`, async () => {
    const s = setup({ kind });
    const token = (cookie) => s.call("POST", "/account/card-token", { cookie });
    assert.equal((await token()).status, 401);
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    // no card yet
    const none = await token(cookie);
    assert.equal(none.status, 409);
    assert.equal(none.json.error, "no-card");
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY },
    });
    const ok = await token(cookie);
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(ok.json).sort(), ["card", "expires"]);
    assert.equal(ok.json.expires, T0 + CARD.ttl * 1000);
    assert.match(ok.json.card, /^tw1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const read = readCard(ok.json.card, CARD_KEY, T0);
    assert.deepEqual(read.card, {
      acct: id,
      name: NAME,
      king: "mars",
      country: CITY.country,
      city: { name: CITY.name, region: CITY.region },
      iat: T0 / 1000,
      exp: T0 / 1000 + CARD.ttl,
      t: res.json.account.tag, // the player's tag (API.md "Tags")
    });
    assert.equal(
      readCard(ok.json.card, CARD_KEY, ok.json.expires).why,
      "expired",
    );
    assert.equal(readCard(ok.json.card, "another key", T0).why, "invalid");
    // the pitch takes it: its core, with the same key
    const h = new Harness({ options: { cardKey: CARD_KEY }, now: T0 });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.deepEqual(j.members[0].card, {
      name: NAME,
      king: "mars",
      country: CITY.country,
      tag: res.json.account.tag,
      signedIn: true,
    });
    // GET is not the method
    assert.equal(
      (await s.call("GET", "/account/card-token", { cookie })).status,
      405,
    );
  });

test("the card token without a key is 503, and a key that fails to read too", async () => {
  for (const cardKey of [
    async () => null,
    async () => {
      throw new Error("Secrets Manager said no");
    },
  ]) {
    const s = setup({ cardKey });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY },
    });
    const r = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, "unavailable");
  }
});

test("accountsFromEnv reads the card key from CARD_KEY_ARN, else none", async () => {
  const env = { ACCOUNTS_TABLE: "accounts", MAIL_FROM: "x" };
  const none = accountsFromEnv(env, {
    client: {},
    read: () => async () => "k",
  });
  assert.equal(await none.cardKey(), null);
  const asked = [];
  const some = accountsFromEnv(
    { ...env, CARD_KEY_ARN: "arn:card" },
    {
      client: {},
      read: (id) => {
        asked.push(id);
        return async () => "the-card-key";
      },
    },
  );
  assert.equal(await some.cardKey(), "the-card-key");
  assert.ok(asked.includes("arn:card"));
});

// Signing in a TV (API.md "Signing in a TV"): a code on the TV, confirmed by a signed-in
// phone, then the TV's own session, once.
for (const kind of ["memory", "dynamo"])
  test(`${kind}: a TV signs in by a code a phone confirms`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "neon", city: CITY },
    });
    const tv = await s.call("POST", "/account/tv", { app: true });
    assert.equal(tv.status, 201);
    const { code, poll, expires, every } = tv.json;
    assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    assert.equal(expires, T0 + 10 * 60 * 1000);
    assert.equal(every, 5);
    // nothing kept holds the code or the secret
    const rows = JSON.stringify([...(s.store.items?.values() ?? [])]);
    assert.ok(!rows.includes(code) && !rows.includes(poll));
    // waiting, until the phone confirms
    const ask = (body) =>
      s.call("POST", "/account/tv/poll", { app: true, body });
    assert.deepEqual((await ask({ code, poll })).json, { waiting: true });
    // a wrong secret is no code at all
    assert.equal(
      (await ask({ code, poll: "A".repeat(43) })).json.error,
      "expired",
    );
    // signed out, the phone confirms nothing
    const out = await s.call("POST", "/account/tv/confirm", {
      body: { code },
    });
    assert.equal(out.status, 401);
    // the code as someone types it: lower case, a dash
    const yes = await s.call("POST", "/account/tv/confirm", {
      cookie,
      body: { code: `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}` },
    });
    assert.equal(yes.status, 200);
    assert.deepEqual(yes.json, { confirmed: true });
    // a second confirm (another account, or again) finds it taken
    const again = await s.call("POST", "/account/tv/confirm", {
      cookie,
      body: { code },
    });
    assert.equal(again.json.error, "expired");
    const got = await ask({ code, poll });
    assert.equal(got.status, 200);
    assert.equal(got.json.account.card.name, NAME);
    assert.equal(got.json.made, false);
    const tvCookie = s.cookieOf(got);
    assert.notEqual(tvCookie, cookie);
    // a TV's sign-in is apart from one sign-in at a time: the phone stays signed in
    assert.equal((await s.call("GET", "/account", { cookie })).status, 200);
    assert.equal(
      (await s.call("GET", "/account", { cookie: tvCookie, app: true })).json
        .account.id,
      got.json.account.id,
    );
    // once: the code is gone
    assert.equal((await ask({ code, poll })).json.error, "expired");
    // sign out everywhere ends the TV's too
    await s.call("POST", "/account/signout", {
      cookie,
      body: { everywhere: true },
    });
    assert.equal(
      (await s.call("GET", "/account", { cookie: tvCookie, app: true })).status,
      401,
    );
    assert.deepEqual(
      product(s.lines, "account-device").map((l) => [l.step, l.outcome]),
      [
        ["start", "ok"],
        ["confirm", "ok"],
        ["confirm", "expired"],
        ["signed-in", "ok"],
      ],
    );
  });

// Kubb: Pitchside's own session slot (API.md "The session"): a sign-in that says
// `app: "pitchside"` ends only an earlier Pitchside one, and leaves the others.
for (const kind of ["memory", "dynamo"])
  test(`${kind}: Pitchside signs in beside the phone, in its own slot`, async () => {
    // more sign-in mails to the one address than an hour allows
    const s = setup({
      kind,
      limits: { ...ACCOUNT_LIMITS, linksPerAddressHour: 20 },
    });
    // the app: no Origin, no Turnstile
    async function pitchside() {
      assert.equal((await s.start({}, { app: true })).status, 202);
      const res = await s.call("POST", "/account/verify", {
        app: true,
        body: { email: EMAIL, code: s.lastMail().code, app: "pitchside" },
      });
      assert.equal(res.status, 200, res.body);
      return s.cookieOf(res);
    }
    const ok = async (cookie) =>
      (await s.call("GET", "/account", { cookie, app: true })).status;
    const phone = (await s.signIn()).cookie;
    const ps = await pitchside();
    // a Pitchside sign-in leaves the phone's
    assert.equal(await ok(phone), 200);
    assert.equal(await ok(ps), 200);
    const row = await s.store.get(
      `acct#${(await s.call("GET", "/account", { cookie: ps })).json.account.id}`,
      "active",
    );
    assert.ok(row.primary && row.pitchside && row.primary !== row.pitchside);
    // a phone's sign-in leaves Pitchside's, and ends the earlier phone's
    const phone2 = (await s.signIn()).cookie;
    assert.equal(await ok(phone), 401);
    assert.equal(await ok(phone2), 200);
    assert.equal(await ok(ps), 200);
    // a second Pitchside sign-in ends only the first
    const ps2 = await pitchside();
    assert.equal(await ok(ps), 401);
    assert.equal(await ok(ps2), 200);
    assert.equal(await ok(phone2), 200);
    // the export lists the two live sessions
    const out = await s.call("GET", "/account/export", { cookie: ps2 });
    assert.equal(out.json.sessions.length, 2);
    // sign out everywhere, from the phone, ends Pitchside's too
    await s.call("POST", "/account/signout", {
      cookie: phone2,
      body: { everywhere: true },
    });
    assert.equal(await ok(ps2), 401);
    // and deleting the account from Pitchside ends it all
    const ps3 = await pitchside();
    const phone3 = (await s.signIn()).cookie;
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: ps3, app: true })).status,
      204,
    );
    assert.equal(await ok(phone3), 401);
    assert.equal(await ok(ps3), 401);
  });

test("a verify with any other `app` is refused, and spends nothing", async () => {
  const s = setup();
  assert.equal((await s.start()).status, 202);
  const { token } = s.lastMail();
  for (const app of ["tv", "PITCHSIDE", true, 1, null]) {
    const res = await s.call("POST", "/account/verify", {
      body: { token, app },
    });
    assert.equal(res.status, 400, String(app));
    assert.equal(res.json.error, "bad-message");
  }
  // the link is still good
  const res = await s.call("POST", "/account/verify", { body: { token } });
  assert.equal(res.status, 200);
  // a normal sign-in's session has no slot of its own but the primary one
  const row = await s.store.get(`acct#${res.json.account.id}`, "active");
  assert.equal(row.pitchside ?? null, null);
});

test("a TV's code lasts ten minutes, and the limits hold", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  const tv = await s.call("POST", "/account/tv", { app: true });
  s.advance(10 * 60 * 1000 + 1000);
  const late = await s.call("POST", "/account/tv/confirm", {
    cookie,
    body: { code: tv.json.code },
  });
  assert.equal(late.status, 404);
  assert.equal(late.json.error, "expired");
  // ten codes an hour from one network
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await s.call("POST", "/account/tv", { app: true, ip: "10.9.9.9" }))
        .status,
      201,
    );
  assert.equal(
    (await s.call("POST", "/account/tv", { app: true, ip: "10.9.9.8" })).json
      .error,
    "slow-down",
  );
  // ten tries an hour for one account: guessing is no way in
  for (let i = 0; i < 9; i++)
    assert.equal(
      (
        await s.call("POST", "/account/tv/confirm", {
          cookie,
          body: { code: "ZZZZZZZZ" },
        })
      ).json.error,
      "expired",
    );
  assert.equal(
    (
      await s.call("POST", "/account/tv/confirm", {
        cookie,
        body: { code: "ZZZZZZZZ" },
      })
    ).json.error,
    "slow-down",
  );
  // not a code at all
  assert.equal(
    (
      await s.call("POST", "/account/tv/poll", {
        app: true,
        body: { code: "nope", poll: "x" },
      })
    ).json.error,
    "expired",
  );
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: an interrupted deletion can finish with its original session`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL);
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (
        !failed &&
        ops.some((op) => op.remove && op.pk.startsWith("email#"))
      ) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 500);
    assert.ok(failed);
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
    assert.deepEqual(await s.store.query("acct#" + res.json.account.id), []);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: a verified login after a lost deletion session starts fresh`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL);
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (
        !failed &&
        ops.some((op) => op.remove && op.pk.startsWith("email#"))
      ) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 500);
    assert.ok(failed);
    assert.equal((await s.call("GET", "/account", { cookie })).status, 401);
    const fresh = await s.signIn(EMAIL);
    assert.equal(fresh.res.status, 200);
    assert.notEqual(fresh.res.json.account.id, res.json.account.id);
    assert.deepEqual(await s.store.query("acct#" + res.json.account.id), []);
  });

test("a signed-in call reads its session, its account and their flags in one round trip", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  // each read waits a tick; a read started after another has answered is a new round trip
  const get = s.store.get.bind(s.store);
  let answered = 0;
  const waves = new Set();
  s.store.get = async (pk, sk) => {
    waves.add(answered);
    await new Promise((r) => setTimeout(r, 1));
    const out = await get(pk, sk);
    answered++;
    return out;
  };
  const res = await s.call("GET", "/account", { cookie });
  s.store.get = get;
  assert.equal(res.status, 200);
  assert.equal(res.json.account.email, EMAIL);
  assert.equal(
    waves.size,
    1,
    "one round of reads (was four, one after another)",
  );
  // a session that is not this account's active one is still refused
  const other = await s.call("GET", "/account", {
    cookie: cookie.replace(
      /\.[^.]+$/,
      ".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ),
  });
  assert.equal(other.status, 401);
});
