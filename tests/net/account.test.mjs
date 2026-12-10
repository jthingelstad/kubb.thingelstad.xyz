// Accounts' api client (src/net/account.js), against a fake api: the contract's routes,
// methods and bodies, the cookie carried on the page's own origin, the sheet's rule
// that SEND stays off until "I'm 13 or older" is ticked and the address looks right.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accountApi,
  accountWords,
  canSend,
  cityText,
  cleanCode,
  linkToken,
  madeNow,
  validCode,
  validEmail,
} from "../../src/net/account.js";
import { startCounts } from "../../src/net/counts.js";

test("SEND stays off until the box is ticked, the address looks right and the check passed", () => {
  const ok = { email: "player@example.com", over13: true, turnstile: "tok" };
  assert.equal(canSend(ok), true);
  assert.equal(canSend({ ...ok, over13: false }), false);
  assert.equal(canSend({ ...ok, over13: undefined }), false);
  assert.equal(canSend({ ...ok, over13: "true" }), false);
  assert.equal(canSend({ ...ok, turnstile: null }), false);
  for (const email of [
    "",
    "player",
    "player@",
    "@example.com",
    "a b@c.de",
    "p@x",
    "p@x.",
  ])
    assert.equal(canSend({ ...ok, email }), false, email);
  assert.equal(validEmail("  player@example.co.uk "), true);
  assert.equal(validEmail(`${"a".repeat(250)}@b.cd`), false);
});

test("the code: six digits, spaces and dashes dropped", () => {
  assert.equal(validCode("123456"), true);
  assert.equal(validCode("123 456"), true);
  assert.equal(validCode("123-456"), true);
  assert.equal(validCode("12345"), false);
  assert.equal(validCode("12345a"), false);
  assert.equal(cleanCode(" 12 34-56 "), "123456");
});

test("the link's token from #t=, and nothing else", () => {
  const t = "a".repeat(43);
  assert.equal(linkToken(`#t=${t}`), t);
  assert.equal(linkToken(`#t=${t}&x=1`), t);
  assert.equal(linkToken("#t=short"), null);
  assert.equal(linkToken("#t=<script>alert(1)</script>xxxxxxxx"), null);
  assert.equal(linkToken(""), null);
});

test("a city reads as name, region, country", () => {
  assert.equal(
    cityText({
      name: "Saint Paul",
      region: "Minnesota",
      country: "United States",
    }),
    "Saint Paul, Minnesota, United States",
  );
  assert.equal(
    cityText({ name: "Monaco", region: "", country: "Monaco" }),
    "Monaco, Monaco",
  );
  assert.equal(cityText(null), "");
});

function fakeApi(answers) {
  const calls = [];
  const fetch = async (url, opts) => {
    const u = new URL(url, "http://127.0.0.1");
    const key = `${opts.method} ${u.pathname}`;
    calls.push({
      key,
      query: Object.fromEntries(u.searchParams),
      body: opts.body ? JSON.parse(opts.body) : undefined,
      credentials: opts.credentials,
    });
    const [status, body] = answers[key] ?? [404, { error: "not-found" }];
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (body === undefined) throw new SyntaxError("no body");
        return body;
      },
    };
  };
  return { calls, api: accountApi({ base: "/api", fetch }) };
}

const account = {
  id: "a1",
  email: "player@example.com",
  newsletter: false,
  card: null,
  created: "2026-12-08",
};

test("each call is the contract's route and method, with the cookie", async () => {
  const city = {
    name: "Saint Paul",
    region: "Minnesota",
    country: "United States",
    lat: 45,
    lon: -93.1,
  };
  const { calls, api } = fakeApi({
    "POST /api/account/start": [202, { sent: true }],
    "GET /api/account/link": [200, { email: account.email }],
    "POST /api/account/verify": [200, { account }],
    "GET /api/account": [200, { account }],
    "PUT /api/account/card": [
      200,
      {
        account: {
          ...account,
          card: { name: "Bold Birch", king: "mars", city },
        },
      },
    ],
    "GET /api/places": [200, { places: Array(10).fill(city) }],
    "PUT /api/account/newsletter": [
      200,
      { account: { ...account, newsletter: true } },
    ],
    "POST /api/account/signout": [204, undefined],
    "GET /api/account/export": [200, { account, sessions: [] }],
    "DELETE /api/account": [204, undefined],
  });
  assert.deepEqual(
    await api.start({
      email: " player@example.com ",
      turnstile: "tok",
      over13: true,
      newsletter: false,
    }),
    { sent: true },
  );
  assert.deepEqual(calls.at(-1).body, {
    email: "player@example.com",
    turnstile: "tok",
    over13: true,
    newsletter: false,
  });
  assert.deepEqual(await api.link("t".repeat(20)), { email: account.email });
  assert.deepEqual(calls.at(-1).query, { t: "t".repeat(20) });
  await api.verify({ token: "t".repeat(20) });
  assert.deepEqual(calls.at(-1).body, { token: "t".repeat(20) });
  await api.verify({ email: "player@example.com", code: "123 456" });
  assert.deepEqual(calls.at(-1).body, {
    email: "player@example.com",
    code: "123456",
  });
  assert.deepEqual(await api.me(), account);
  const saved = await api.saveCard({ name: "Bold Birch", king: "mars", city });
  assert.equal(saved.account.card.king, "mars");
  assert.equal((await api.places("Sa")).length, 8);
  assert.deepEqual(await api.places("S"), [], "too short to ask");
  assert.equal((await api.setNewsletter(true)).account.newsletter, true);
  assert.deepEqual(calls.at(-1).body, { on: true });
  assert.deepEqual(await api.signOut(true), {});
  assert.deepEqual(calls.at(-1).body, { everywhere: true });
  await api.signOut();
  assert.deepEqual(calls.at(-1).body, {});
  assert.deepEqual((await api.exportData()).sessions, []);
  assert.deepEqual(await api.remove(), {});
  assert.deepEqual(
    calls.map((c) => c.key),
    [
      "POST /api/account/start",
      "GET /api/account/link",
      "POST /api/account/verify",
      "POST /api/account/verify",
      "GET /api/account",
      "PUT /api/account/card",
      "GET /api/places",
      "PUT /api/account/newsletter",
      "POST /api/account/signout",
      "POST /api/account/signout",
      "GET /api/account/export",
      "DELETE /api/account",
    ],
  );
  for (const c of calls) assert.equal(c.credentials, "same-origin", c.key);
});

test("signed out is null; every other refusal is the api's code in the game's words", async () => {
  const { api } = fakeApi({
    "GET /api/account": [401, { error: "signed-out" }],
    "POST /api/account/start": [400, { error: "not-13" }],
    "POST /api/account/verify": [400, { error: "bad-code" }],
    "GET /api/account/link": [404, { error: "expired" }],
  });
  assert.equal(await api.me(), null);
  await assert.rejects(
    api.start({ email: "a@b.cd", turnstile: "x", over13: false }),
    (err) => err.code === "not-13" && /13 and older/.test(accountWords(err)),
  );
  await assert.rejects(api.verify({ email: "a@b.cd", code: "000000" }), {
    code: "bad-code",
  });
  await assert.rejects(api.link("t".repeat(20)), { code: "expired" });
  assert.match(accountWords({ code: "closed" }), /Could not reach/);
  const off = fakeApi({ "GET /api/account": [503, { error: "accounts-off" }] });
  await assert.rejects(off.api.me(), { code: "accounts-off" });
});

test("an account made by this sign-in is counted once, never whose (account_created)", async () => {
  const seen = [];
  startCounts(null, { onCount: (kind, name) => seen.push(`${kind}:${name}`) });
  // the api's verify says it made the account: counted
  const a = fakeApi({
    "POST /api/account/verify": [200, { account, made: true }],
  });
  await a.api.verify({ token: "t".repeat(20) });
  assert.deepEqual(seen, ["action:account_created"]);
  // a sign-in to an account made before, or an answer without `made` (however new the
  // account's created looks): not counted
  for (const answer of [
    { account, made: false },
    { account: { ...account, created: Date.now() } },
  ]) {
    const b = fakeApi({ "POST /api/account/verify": [200, answer] });
    await b.api.verify({ email: "player@example.com", code: "123456" });
  }
  assert.deepEqual(seen, ["action:account_created"]);
  // a refused code counts nothing
  const c = fakeApi({
    "POST /api/account/verify": [400, { error: "bad-code" }],
  });
  await assert.rejects(c.api.verify({ email: "a@b.cd", code: "000000" }));
  assert.deepEqual(seen, ["action:account_created"]);
  assert.equal(madeNow({ account, made: true }), true);
  assert.equal(madeNow({ account }), false);
  assert.equal(madeNow({ account, made: "yes" }), false);
  assert.equal(madeNow(null), false);
});

test("an expired link, code or TV code reads as expired when CloudFront sends its HTML 404", async () => {
  // through CloudFront a 404's body is the site's /404.html: no JSON, so only the status
  const { api } = fakeApi({
    "GET /api/account/link": [404, undefined],
    "POST /api/account/verify": [404, undefined],
    "POST /api/account/tv/confirm": [404, undefined],
  });
  await assert.rejects(api.link("t".repeat(20)), { code: "expired" });
  await assert.rejects(api.verify({ token: "t".repeat(20) }), {
    code: "expired",
  });
  await assert.rejects(
    api.confirmDevice("K7QM3RXT"),
    (err) => err.code === "expired" && /run out/.test(accountWords(err)),
  );
  // other calls keep the api's own code
  await assert.rejects(api.saveCard({ name: "x", king: "k" }), {
    code: "not-found",
  });
});
