// Finding a game (2.1, src/net/finding.js, behind socialOn("pitches")): GET /open's
// answer read row by row, the maker's proof as the api checks it, the card token kept in
// memory, and the pitch client's revision 3 against the pitch core served here by
// tools/pitch-dev.mjs: a card shown to a revision 3 member and never to a revision 2 one,
// a revision 2 join exactly as before, and a busy house copy sending a newcomer on.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startPitchServer, LOCAL_CARD_KEY } from "../../tools/pitch-dev.mjs";
import {
  connect,
  REVISION,
  REVISION_CARDS,
} from "../../src/net/pitch-client.js";
import {
  cardKeeper,
  cardOf,
  cardPayload,
  CARD_RENEW_MS,
  CARD_LEAD_MS,
  FIND_WORDS,
  findingApi,
  makerProof,
  openUrlOf,
  readOpen,
} from "../../src/net/finding.js";
import { ApiError } from "../../src/net/api.js";
import { signCard } from "../../backend/pitch-server/card.mjs";
import {
  makerProof as apiProof,
  makerCommitment,
} from "../../backend/api/social.mjs";

const HOUSE = "kubbtest2beg";
let server;
before(async () => {
  server = await startPitchServer({
    env: {
      HOUSE_PITCHES: "on",
      PLAYING_NOW: "on",
      HOUSE_COPIES: "3",
      HOUSE_CODES_LOCAL: `beginner=${HOUSE}`,
    },
  });
});
after(async () => {
  await server?.close();
});

const fast = { firstRetryMs: 20, retryMs: 40, retryMaxMs: 120 };
const clients = [];
const join = (code, name, opts = {}) => {
  const c = connect({
    url: server.url,
    pitch: code,
    member: `${name.replace(/ /g, "")}-member-id`,
    me: { name },
    tune: fast,
    ...opts,
  });
  clients.push(c);
  return c;
};
after(() => {
  while (clients.length) clients.pop().close();
});

async function until(fn, ms = 3000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const token = (name = "Mighty Maple", secs = 3600) => {
  const t = Math.floor(Date.now() / 1000);
  return signCard(
    {
      acct: "acct000000000001",
      name,
      king: "beach",
      country: "Sweden",
      city: { name: "Visby", region: "Gotland" },
      iat: t,
      exp: t + secs,
    },
    LOCAL_CARD_KEY,
  );
};

test("GET /open's answer is read row by row; anything not as the protocol says goes", () => {
  const r = readOpen({
    now: 5,
    games: [{ pitch: "k7mpq2rstwxy", made: 1, players: 1, seats: 2 }],
    house: [
      { pitch: "kubbhaus2ace", level: "pro", players: 1 },
      { pitch: "kubbhaus2beg", level: "beginner", players: 0 },
      { pitch: "NOT A CODE", level: "club" },
      { pitch: "kubbhaus2cub", level: "kid" },
    ],
    join: [
      {
        pitch: "k7mpq2rstwxy",
        players: 3,
        seats: 11,
        free: 8,
        level: "club",
        country: "Sweden",
        pin: true,
      },
      { pitch: "k7mpq2rstwxz", players: 2, seats: 2, free: 0, level: "pro" },
      {
        pitch: "k7mpq2rstwx3",
        players: 1,
        seats: 2,
        level: "huge",
        country: "<b>",
      },
    ],
    watch: [
      {
        pitch: "m3nbv8cxzqrt",
        players: 2,
        seats: 2,
        level: "pro",
        score: { A: 3, B: 1 },
      },
      { pitch: "m3nbv8cxzqrv", players: 2, seats: 2, score: { A: -1, B: 1 } },
    ],
  });
  // the houses in their order, Kid and a bad code left out
  assert.deepEqual(
    r.house.map((h) => h.level),
    ["beginner", "pro"],
  );
  // a game with no seat free is not a game to join; an unknown level or country is null
  assert.deepEqual(
    r.join.map((g) => [g.pitch, g.free, g.level, g.country]),
    [
      ["k7mpq2rstwxy", 8, "club", "Sweden"],
      ["k7mpq2rstwx3", 1, null, null],
    ],
  );
  // a pitch with a PIN (PROTOCOL.md 4c) carries pin: true; anything else is false
  assert.deepEqual(
    r.join.map((g) => g.pin),
    [true, false],
  );
  assert.deepEqual(r.watch[0].score, { A: 3, B: 1 });
  assert.equal(r.watch[1].score, null);
  // the sections the server did not send stay null: the list is as before
  const old = readOpen({ now: 1, games: [] });
  assert.equal(old.house, null);
  assert.equal(old.join, null);
  assert.equal(old.watch, null);
  assert.equal(
    openUrlOf("wss://pitch.example.dev/"),
    "https://pitch.example.dev/open",
  );
  assert.equal(FIND_WORDS.onNow(0), "Nobody on now");
  assert.equal(
    FIND_WORDS.houseLine("Clubhouse Green", "club"),
    "Clubhouse Green · Club",
  );
});

test("the maker's proof is the api's: its sha256 is the commitment the pitch sends", async () => {
  const key = "A".repeat(32);
  const proof = await makerProof("k7mpq2rstwxy", key);
  assert.match(proof, /^[0-9a-f]{64}$/);
  assert.equal(proof, apiProof("k7mpq2rstwxy", key));
  assert.equal(makerCommitment(proof).length, 64);
  assert.equal(await makerProof("k7mpq2rstwxy", null), null);
  assert.equal(await makerProof("not a code", key), null);
});

test("the card token: kept in memory, asked again with under five minutes left", async () => {
  let t = 1_000_000;
  let asked = 0;
  let answer = () => ({ card: `tw1.x${asked}.y`, expires: t + 3600_000 });
  const pending = [];
  const keep = cardKeeper({
    api: {
      cardToken: async () => {
        const r = answer();
        asked++;
        return r;
      },
    },
    now: () => t,
    timers: {
      set: (fn, ms) => pending.push({ fn, at: t + ms }) - 1,
      clear: (i) => (pending[i] = null),
    },
  });
  assert.equal(keep.get(), null);
  assert.equal(await keep.ensure(), "tw1.x0.y");
  assert.equal(await keep.ensure(), "tw1.x0.y");
  assert.equal(asked, 1);
  t += 3600_000 - CARD_RENEW_MS + 1;
  assert.equal(keep.get(), null);
  assert.equal(await keep.ensure(), "tw1.x1.y");
  // kept fresh while used: a refresh is set a minute before it would go stale (Codex:
  // a reconnect after ~55 minutes joined with no card)
  const due = pending.filter(Boolean).at(-1);
  assert.equal(due.at, t + 3600_000 - CARD_RENEW_MS - CARD_LEAD_MS);
  t = due.at;
  due.fn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asked, 3);
  assert.equal(keep.get(), "tw1.x2.y");
  // a stale token's get() asks for the next one, for the next join
  t += 3600_000;
  assert.equal(keep.get(), null);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asked, 4);
  assert.equal(keep.get(), "tw1.x3.y");
  // signed out or no card: null, never a rejection, and not asked again until renew
  answer = () => {
    asked++;
    throw new ApiError("no-card", "no card", 409);
  };
  assert.equal(await keep.renew(), null);
  assert.equal(await keep.ensure(), null);
  assert.equal(asked, 5);
  keep.forget();
});

test("a card's payload names the player; a member view's card is read strictly", () => {
  assert.equal(cardPayload(token("Bold Birch")).name, "Bold Birch");
  assert.equal(cardPayload("nonsense"), null);
  assert.deepEqual(
    cardOf({
      card: {
        name: "Bold Birch",
        king: "day",
        country: "Norway",
        signedIn: true,
      },
    }),
    { name: "Bold Birch", king: "day", country: "Norway", signedIn: true },
  );
  assert.equal(cardOf({ card: { name: "x" } }), null);
  assert.equal(cardOf({}), null);
});

test("the api calls: the place, near me and the watch list, with the cookie", async () => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push([init.method, String(url), init.credentials, init.body ?? null]);
    if (String(url).endsWith("/place") && init.method === "GET")
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: "no-place" }),
      };
    if (String(url).includes("pitches/near"))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          pitches: [{ code: "k7mpq2rstwxy" }, { code: "bad" }],
        }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({ place: { code: "k7mpq2rstwxy" } }),
    };
  };
  const api = findingApi({ base: "/api", fetch });
  assert.equal(await api.place("k7mpq2rstwxy"), null);
  assert.equal((await api.near()).length, 1);
  await api.near({ lat: 44.98, lon: -93.27 });
  assert.ok(
    seen.some(
      ([m, u]) => m === "GET" && u === "/api/pitches/near?lat=44.98&lon=-93.27",
    ),
  );
  await api.setPlace("k7mpq2rstwxy", {
    name: "Bold Birch",
    scene: "day",
    point: { lat: 57.64, lon: 18.3 },
    listed: true,
    proof: "ab".repeat(32),
  });
  const put = seen.find(([m]) => m === "PUT");
  assert.equal(put[1], "/api/pitch/k7mpq2rstwxy/place");
  assert.equal(put[2], "same-origin");
  const body = JSON.parse(put[3]);
  assert.equal(body.listed, true);
  assert.deepEqual(body.point, { lat: 57.64, lon: 18.3 });
  assert.ok(!("town" in body));
  assert.equal(body.proof, "ab".repeat(32));
  assert.ok(!("key" in body));
});

test("revision 3: a card is shown to revision 3 members and never to revision 2 ones", async () => {
  const code = "k7mpq2rstw2a";
  const a = join(code, "Mighty Maple", {
    rev: REVISION_CARDS,
    card: () => token(),
  });
  await a.ready;
  assert.deepEqual(a.cardStatus, { taken: true });
  const b = join(code, "Bold Birch", { rev: REVISION_CARDS });
  await b.ready;
  // a guest's join carries no card and gets no card answer
  assert.equal(b.cardStatus, null);
  const old = join(code, "Plucky Poplar", { rev: REVISION });
  await old.ready;
  await until(() => b.members.length === 3, 3000, "three members");
  const seen = b.members.find((m) => m.id === a.member);
  assert.deepEqual(cardOf(seen), {
    name: "Mighty Maple",
    king: "beach",
    country: "Sweden",
    signedIn: true,
  });
  assert.ok(!JSON.stringify(b.members).includes("acct0000"));
  // the revision 2 member hears of no card at all
  await until(() => old.members.length === 3, 3000, "three members (rev 2)");
  assert.ok(old.members.every((m) => !("card" in m)));
});

test("revision 3: a card that ran out joins as a guest, and says why", async () => {
  const code = "k7mpq2rstw2b";
  const card = (() => {
    const t = Math.floor(Date.now() / 1000) - 7200;
    return signCard(
      {
        acct: "acct000000000002",
        name: "Bold Birch",
        king: "day",
        country: "Norway",
        city: { name: "Oslo", region: "Oslo" },
        iat: t,
        exp: t + 3600,
      },
      LOCAL_CARD_KEY,
    );
  })();
  const heard = [];
  const a = join(code, "Bold Birch", { rev: REVISION_CARDS, card: () => card });
  a.on("card", (c) => heard.push(c));
  await a.ready;
  assert.equal(a.cardStatus.taken, false);
  assert.equal(a.cardStatus.why, "expired");
  assert.equal(heard.length, 1);
});

test("a busy house copy sends a revision 3 newcomer on; revision 2 is never sent on", async () => {
  // the Beginner house's copy 1, with one player's place: full for the next
  const host = join(HOUSE, "Mighty Maple", { rev: REVISION_CARDS });
  await host.ready;
  assert.equal(host.doc?.house?.level, "beginner");
  const hostState = server.pitch(HOUSE);
  assert.ok(hostState);
  // a match under way on copy 1 that the newcomer is not in: it is sent on
  await host.update((doc) => ({
    ...doc,
    teams: { A: [host.member], B: [] },
  }));
  await host.start({
    doc: {
      ...host.doc,
      started: true,
      n: 1,
      match: { players: { A: [host.member], B: [] } },
    },
    n: 1,
    h: "h0",
    snap: "snap0",
    meta: {},
  });
  const went = [];
  const c = join(HOUSE, "Bold Birch", { rev: REVISION_CARDS });
  c.on("house", (x) => went.push(x));
  await assert.rejects(
    c.ready,
    (err) => err.code === "house" && err.go === `${HOUSE}24`,
  );
  assert.equal(went[0].go, `${HOUSE}24`);
  assert.equal(c.status, "closed");
  // a revision 2 join to the same copy joins (and waits) as before
  const old = join(HOUSE, "Plucky Poplar", { rev: REVISION });
  await old.ready;
  assert.equal(old.status, "open");
});

test("GET /open names the houses and Playing now's sections while their switches are on", async () => {
  const res = await fetch(openUrlOf(server.url));
  const r = readOpen(await res.json());
  assert.ok(Array.isArray(r.house));
  assert.equal(r.house[0].level, "beginner");
  assert.ok(Array.isArray(r.join));
  assert.ok(Array.isArray(r.watch));
});
