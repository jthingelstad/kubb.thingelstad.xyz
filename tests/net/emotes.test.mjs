// Emotes on the web (src/net/emotes.js, src/ui/emotes.js, docs/EMOTES.md): the catalog
// as the page reads it (and the last good one kept), the favorites, the collection's
// and the shop's order, where an emote plays, a replay's timing, the switch and the chips preview,
// the pitch client's join and frames, and the Holler gone while emotes are on. The
// shop is tests/ui/emote-shop.test.mjs.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  collectionOrder,
  createEmoteCatalog,
  emotesApi,
  emotesFavSaved,
  emotesOn,
  emoteTune,
  learnPreview,
  marketOrder,
  MARKET_TIERS,
  mineOf,
  notePreview,
  onEmotesGate,
  placeOf,
  quickEight,
  readCatalog,
  replayEmoteDelayMs,
  replayEmotes,
  toggleFav,
  topUsed,
} from "../../src/net/emotes.js";
import { resetSocial, startSocial } from "../../src/net/social.js";
import { PitchClient, REVISION_CARDS } from "../../src/net/pitch-client.js";
import { SOCIAL, SOCIAL_NAMES } from "../../src/site/versions.mjs";
import { Pitch } from "../../src/net/pitch.js";
import { ReplayPlayer } from "../../src/replay/player.js";
import "./room-engine.mjs"; // the room engine the pitch asks

// prefs read localStorage: a plain one for these tests
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const RAW = JSON.parse(
  readFileSync(
    new URL("../../public/art/emotes/catalog.json", import.meta.url),
  ),
);
const CAT = readCatalog(RAW);
const FREE = RAW.emotes.filter((e) => e.defaultAvailable).map((e) => e.id);

beforeEach(() => {
  store.clear();
  resetSocial();
});

test("the switch: social.emotes, on with chips, after chips", () => {
  assert.equal(SOCIAL.emotes, true);
  assert.equal(SOCIAL.chips, true);
  assert.equal(SOCIAL_NAMES.at(-1), "emotes");
  const doc = readFileSync(
    new URL("../../docs/VERSIONS.md", import.meta.url),
    "utf8",
  );
  assert.match(doc, /\| `emotes` +\|/);
  assert.match(doc, /"emotes": true/);
});

test("the served catalog as the page reads it", () => {
  assert.ok(CAT);
  assert.equal(CAT.list.length, RAW.emotes.length);
  assert.deepEqual(CAT.free, FREE);
  assert.equal(CAT.free.length, 8);
  const timber = CAT.byId.get("timber");
  assert.ok(timber.still.startsWith("/art/emotes/stills/timber."));
  assert.ok(timber.anim.startsWith("/art/emotes/animations/timber."));
  assert.equal(timber.tier, "pro");
  assert.equal(timber.flag, false);
  const flag = CAT.list.find((e) => e.flag);
  assert.equal(flag.tier, null);
  assert.equal(CAT.shells.far, "/art/emotes/bubbles/bubble-opponent.png");
  assert.equal(CAT.shells.near, "/art/emotes/bubbles/bubble-you.png");
  assert.equal(CAT.shells.crowd, "/art/emotes/bubbles/bubble-spectator.png");
  // the tail-free bubble every list draws under a still
  assert.equal(CAT.shells.list, "/art/emotes/bubbles/bubble-collection.png");
  assert.equal(CAT.button.url, "/art/emotes/button.png");
  assert.equal(CAT.button.name, "Emotes");
  assert.equal(CAT.playMs, 2500);
  assert.deepEqual(CAT.rect, RAW.bubbleRect);
});

test("a catalog it cannot read is none; a bad emote is left out", () => {
  assert.equal(readCatalog({ ...RAW, schemaVersion: 2 }), null);
  assert.equal(readCatalog({ ...RAW, emotes: "x" }), null);
  assert.equal(readCatalog(null), null);
  const odd = readCatalog({
    ...RAW,
    emotes: [
      RAW.emotes[0],
      { ...RAW.emotes[1], id: "Not An Id" },
      { ...RAW.emotes[2], still: "https://elsewhere.example/x.png" },
      { ...RAW.emotes[3], asset: "../../secret.png" },
      { ...RAW.emotes[0], n: 99 }, // the same id twice
      { ...RAW.emotes[4], n: 0 },
      RAW.emotes[5],
    ],
  });
  assert.deepEqual(
    odd.list.map((e) => e.id),
    [RAW.emotes[0].id, RAW.emotes[5].id],
  );
});

test("the catalog is fetched once, and the last good one kept", async () => {
  let asks = 0;
  let answer = RAW;
  const fetch = async (url) => {
    asks++;
    if (answer === "fail") throw new Error("offline");
    return { ok: true, json: async () => answer };
  };
  const c = createEmoteCatalog({ fetch });
  assert.equal(c.current(), null);
  const first = await c.load();
  assert.equal(first.list.length, RAW.emotes.length);
  await c.load();
  assert.equal(asks, 1, "kept, not asked again");
  answer = { ...RAW, schemaVersion: 9 };
  assert.equal(await c.load({ again: true }), first, "unreadable: kept");
  answer = "fail";
  assert.equal(await c.load({ again: true }), first, "offline: kept");
  answer = {
    ...RAW,
    catalogRevision: "next",
    emotes: [...RAW.emotes, { ...RAW.emotes[0], id: "new-one", n: 999 }],
  };
  const next = await c.load({ again: true });
  assert.equal(next.revision, "next");
  assert.ok(next.byId.has("new-one"));
});

test("a redrawn emote keeps its id and fetches the new animation", async () => {
  let answer = RAW;
  const catalog = createEmoteCatalog({
    fetch: async (url) => ({
      ok: true,
      json: async () => answer,
      blob: async () => url,
    }),
  });
  const old = (await catalog.load()).list[0];
  assert.equal(await catalog.blob(old), old.anim);
  answer = {
    ...RAW,
    catalogRevision: "next",
    emotes: [{ ...RAW.emotes[0], asset: "animations/again.abcdefabcdef.png" }],
  };
  const next = (await catalog.load({ again: true })).list[0];
  assert.equal(old.id, next.id);
  assert.notEqual(next.anim, old.anim);
  assert.equal(await catalog.blob(next), next.anim);
});

test("art: the still at once, the animation fetched once and kept", async () => {
  const fetched = [];
  const fetch = async (url) => {
    fetched.push(url);
    if (url.endsWith("catalog.json"))
      return { ok: true, json: async () => RAW };
    return { ok: true, blob: async () => ({ url }) };
  };
  let made = 0;
  const c = createEmoteCatalog({ fetch, makeUrl: () => `blob:${++made}` });
  const cat = await c.load();
  const e = cat.byId.get("timber");
  const a = c.art(e);
  assert.equal(a.still, e.still);
  assert.equal(await a.anim, "blob:1");
  assert.equal(await c.art(e).anim, "blob:2", "a fresh address each play");
  assert.equal(fetched.filter((u) => u === e.anim).length, 1, "fetched once");
  // ahead: only the ids given (the quick eight), and only known ones
  c.prefetch(["ready", "not-an-emote"]);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(c.has("ready"));
  assert.ok(!c.has("not-an-emote"));
  assert.ok(!c.has("crown-tip"));
});

test("an older catalog with no list bubble gives the crowd's, never none", () => {
  const { collection, ...older } = RAW.bubbleShells;
  assert.ok(collection);
  const cat = readCatalog({ ...RAW, bubbleShells: older });
  assert.equal(cat.shells.list, "/art/emotes/bubbles/bubble-spectator.png");
  assert.equal(cat.shells.crowd, cat.shells.list);
});

test("the favorites: chosen ones in order, else the free eight", () => {
  assert.deepEqual(quickEight(CAT, null), FREE, "until the account answers");
  const mine = {
    owned: [...FREE, "timber", "flag-se", "not-in-catalog"],
    fav: [],
    used: { "flag-se": 3, timber: 9 },
  };
  assert.deepEqual(quickEight(CAT, mine), FREE);
  const fav = { ...mine, fav: ["timber", "ready", "timber", "unknown"] };
  assert.deepEqual(quickEight(CAT, fav), ["timber", "ready"]);
});

test("the collection: the favorites, then every other one owned in catalog order", () => {
  assert.deepEqual(collectionOrder(null, null), { fav: [], rest: [] });
  const none = collectionOrder(CAT, null);
  assert.deepEqual(none.fav, FREE);
  assert.deepEqual(none.rest, []);
  const mine = {
    owned: [...FREE, "flag-se", "timber", "not-in-catalog"],
    fav: ["timber", "ready"],
    used: { "flag-se": 30 },
  };
  const o = collectionOrder(CAT, mine);
  assert.deepEqual(o.fav, ["timber", "ready"]);
  const byN = (ids) =>
    [...ids].sort((a, b) => CAT.byId.get(a).n - CAT.byId.get(b).n);
  const rest = [...FREE.filter((id) => id !== "ready"), "flag-se"];
  assert.deepEqual(o.rest, byN(rest), "not repeated, the catalog's order");
});

test("the shop: only what is not owned, by price group, catalog order", () => {
  const mine = { owned: [...FREE, "timber", "flag-se"], fav: [] };
  const groups = marketOrder(CAT, mine);
  assert.deepEqual(
    groups.map((g) => g.tier),
    MARKET_TIERS.filter((t) => groups.some((g) => g.tier === t)),
  );
  const all = groups.flatMap((g) => g.ids);
  assert.equal(all.length, CAT.list.length - FREE.length - 2);
  for (const id of [...FREE, "timber", "flag-se"]) assert.ok(!all.includes(id));
  for (const g of groups) {
    for (const id of g.ids) {
      const e = CAT.byId.get(id);
      assert.equal(e.flag ? "flags" : e.tier, g.tier);
    }
    const ns = g.ids.map((id) => CAT.byId.get(id).n);
    assert.deepEqual(
      ns,
      [...ns].sort((a, b) => a - b),
    );
  }
  // owning every one leaves no groups
  const every = { owned: CAT.list.map((e) => e.id) };
  assert.deepEqual(marketOrder(CAT, every), []);
});

test("favorites: at most eight, owned, none twice, in the order starred", () => {
  const owned = new Set([...FREE, "timber"]);
  let r = toggleFav([], "timber", owned);
  assert.deepEqual(r, { fav: ["timber"], full: false });
  r = toggleFav(r.fav, "timber", owned);
  assert.deepEqual(r.fav, [], "a second tap takes the star off");
  assert.deepEqual(toggleFav([], "flag-se", owned).fav, [], "not owned");
  const eight = FREE.slice(0, 8);
  r = toggleFav(eight, "timber", owned);
  assert.equal(r.full, true);
  assert.deepEqual(r.fav, eight);
  // what the api says, cleaned: owned, known, once, eight at most
  const m = mineOf(CAT, {
    owned: ["timber"],
    fav: ["timber", "timber", "flag-se", ...FREE],
  });
  assert.equal(m.fav.length, emoteTune.favMax);
  assert.deepEqual(m.fav.slice(0, 2), ["timber", FREE[0]]);
  assert.ok(m.owned.has(FREE[3]), "the free eight are every account's");
});

test("where an emote plays: near, far, the crowd's", () => {
  assert.equal(placeOf("A", "A"), "near");
  assert.equal(placeOf("B", "A"), "far");
  assert.equal(placeOf("B", "B"), "near");
  assert.equal(placeOf("w", "A"), "crowd");
  assert.equal(placeOf(undefined, "A"), "crowd");
});

test("a replay's emote waits its delay at the replay's speed, 3 s at most", () => {
  assert.equal(replayEmoteDelayMs(1200, 1), 1200);
  assert.equal(replayEmoteDelayMs(1200, 2), 600);
  assert.equal(replayEmoteDelayMs(1200, 4), 300);
  assert.equal(replayEmoteDelayMs(9000, 1), 3000);
  assert.equal(replayEmoteDelayMs(9000, 2), 3000);
  assert.equal(replayEmoteDelayMs(0, 1), 0);
  assert.equal(replayEmoteDelayMs(-5, 1), 0);
  assert.equal(replayEmoteDelayMs(NaN, 1), 0);
  assert.deepEqual(
    replayEmotes(
      [
        { s: 0, d: 500, by: "A", seat: 0, id: "ready" },
        { s: 3, d: 10, by: "w", id: "timber" },
        { s: 4, d: 10, by: "B", id: "made-up" },
        { s: -1, d: 10, by: "B", id: "ready" },
        { s: 5, by: "x", id: "ready" },
        null,
      ],
      CAT,
    ),
    [
      { s: 0, d: 500, by: "A", id: "ready" },
      { s: 3, d: 10, by: "w", id: "timber" },
      { s: 5, d: 0, by: "w", id: "ready" },
    ],
  );
});

test("a replay plays each emote after its action, at its place", async () => {
  const played = [];
  const p = Object.create(ReplayPlayer.prototype);
  Object.assign(p, {
    emotes: replayEmotes(
      [
        { s: 0, d: 0, by: "w", id: "ready" },
        { s: 1, d: 1000, by: "A", id: "timber" },
        { s: 2, d: 6000, by: "B", id: "ready" },
      ],
      CAT,
    ),
    emoteNext: 0,
    emoteWait: [],
    info: { i: 0 },
    speed: 2,
    game: { phase: "idle", wide: { kind: "wide" }, need: { side: "B" } },
    places: {
      play: (place, id) => played.push([place, id]),
      clearAll() {},
    },
  });
  p.emoteTick(0);
  assert.deepEqual(played, [["crowd", "ready"]], "at the start, at once");
  // action 1 stepped and still playing back: nothing yet
  p.info.i = 1;
  p.game.phase = "play";
  p.emoteTick(1);
  assert.equal(played.length, 1);
  // played: waits 1000 ms / 2 = 0.5 s of real time (dt is at the replay's speed)
  p.game.phase = "idle";
  p.emoteTick(0);
  p.emoteTick(0.8); // 0.4 s real
  assert.equal(played.length, 1);
  p.emoteTick(0.2);
  assert.deepEqual(
    played[1],
    ["near", "timber"],
    "Team A at the bottom (wide)",
  );
  // capped: 6000 ms at 2x would be 3 s, the cap; far in the wide view
  p.info.i = 2;
  p.emoteTick(0);
  p.emoteTick(5.9);
  assert.equal(played.length, 2);
  p.emoteTick(0.2);
  assert.deepEqual(played[2], ["far", "ready"]);
  // BACK: the emotes after the action go back to waiting
  p.emotesFrom(1);
  assert.equal(p.emoteNext, 1);
  assert.deepEqual(p.emoteWait, []);
});

test("emotes show while the switch is on, or for a preview account", async () => {
  assert.equal(emotesOn(), false);
  let heard = 0;
  const off = onEmotesGate(() => heard++);
  notePreview({ balance: 0, preview: true });
  assert.equal(emotesOn(), true);
  assert.equal(heard, 1);
  notePreview({ balance: 0, preview: true });
  assert.equal(heard, 1, "told only on a change");
  notePreview(null); // signed out
  assert.equal(emotesOn(), false);
  assert.equal(heard, 2);
  // the preview is learnt from the chips answer
  const fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ balance: 5, preview: true }),
  });
  assert.equal(await learnPreview({ base: "/api", fetch }), true);
  notePreview({ balance: 5, preview: false });
  off();
  // a local test may turn the switch on
  await startSocial({
    fetch: async () => ({ ok: false }),
    search: "?social=emotes",
    hostname: "127.0.0.1",
  });
  assert.equal(emotesOn(), true);
});

test('the account\'s emote calls (API.md "Emotes")', async () => {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push([init.method, url, init.body ?? null, init.credentials]);
    if (url.endsWith("/buy"))
      return {
        ok: false,
        status: 409,
        json: async () => ({ error: "chips", message: "Not enough." }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({ owned: [], fav: [] }),
    };
  };
  const api = emotesApi({ base: "/api", fetch });
  await api.mine();
  await api.setFav(["timber"]);
  await assert.rejects(api.buy("timber"), (e) => e.code === "chips");
  assert.deepEqual(
    asked.map(([m, u, b, c]) => [m, u, b, c]),
    [
      ["GET", "/api/account/emotes", null, "same-origin"],
      ["PUT", "/api/account/emotes/fav", '{"fav":["timber"]}', "same-origin"],
      ["POST", "/api/account/emotes/buy", '{"id":"timber"}', "same-origin"],
    ],
  );
  const out = emotesApi({
    base: "/api",
    fetch: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "signed-out" }),
    }),
  });
  assert.equal(await out.mine(), null);
});

test("Most used: known emotes with a count, three at most", () => {
  const top = topUsed(
    [
      { id: "ready", count: 2 },
      { id: "timber", count: 9 },
      { id: "nope", count: 50 },
      { id: "my-bad", count: 0 },
      { id: "crown-tip", count: 4 },
      { id: "close-one", count: 1 },
    ],
    CAT,
  );
  assert.deepEqual(
    top.map((x) => [x.id, x.count]),
    [
      ["timber", 9],
      ["crown-tip", 4],
      ["ready", 2],
    ],
  );
  assert.deepEqual(topUsed([], CAT), []);
  assert.deepEqual(topUsed(undefined, CAT), []);
});

test("the pitch client: emotes: 1 and a watcher's card on a revision 3 join", () => {
  const make = (role, on) =>
    new PitchClient({
      url: "ws://127.0.0.1:1",
      pitch: "abcdefgh2345",
      member: "m1",
      role,
      rev: REVISION_CARDS,
      card: () => "card-token",
      emotes: () => on,
    });
  const p = make("player", true).joinMessage();
  assert.equal(p.emotes, 1);
  assert.equal(p.card, "card-token");
  const w = make("observer", true).joinMessage();
  assert.equal(w.emotes, 1);
  assert.equal(w.card, "card-token", "a signed-in watcher sends emotes");
  const wOff = make("observer", false).joinMessage();
  assert.equal(wOff.emotes, undefined);
  assert.equal(wOff.card, undefined, "no card for a watcher without emotes");
  assert.equal(make("player", false).joinMessage().emotes, undefined);
  const r2 = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: "abcdefgh2345",
    member: "m1",
    emotes: () => true,
  }).joinMessage();
  assert.equal(r2.emotes, undefined, "never at revision 2");
});

test("the pitch client: an emote heard, and one sent", () => {
  const c = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: "abcdefgh2345",
    member: "m1",
    rev: REVISION_CARDS,
    emotes: () => true,
  });
  const heard = [];
  c.on("emote", (e) => heard.push(e));
  c.frame({ t: "emote", m: "m2", id: "ready" });
  assert.deepEqual(heard, [], "not joined yet");
  c.joined = true;
  c.frame({ t: "emote", m: "m2", id: "ready" });
  c.frame({ t: "emote", m: "m2" });
  assert.deepEqual(heard, [{ from: "m2", id: "ready" }]);
  const sent = [];
  c.send = (m) => (sent.push(m), true);
  assert.equal(c.sendEmote("timber"), true);
  assert.deepEqual(sent, [{ t: "emote", id: "timber" }]);
  c.emotes = () => false;
  assert.equal(c.sendEmote("timber"), false);
  // a refusal is passed on with what it answers
  const errs = [];
  c.on("error", (e) => errs.push(e));
  c.frame({
    t: "error",
    code: "rate",
    re: "emote",
    message: "One emote every 2 seconds.",
  });
  assert.deepEqual(errs, [
    { code: "rate", message: "One emote every 2 seconds.", re: "emote" },
  ]);
});

test("with emotes on, the Holler is gone: none shown, none sent", async () => {
  const p = Object.create(Pitch.prototype);
  let shown = 0;
  Object.assign(p, {
    pitches: true,
    accounts: true,
    hollersOn: () => true,
    mode: "match",
    showShout: () => shown++,
    aimIn: { push() {} },
  });
  assert.equal(p.hollersShown(), true);
  p.onCast({ from: "m2", d: { t: "shout", w: "NICE STICK!" } });
  assert.equal(shown, 1);
  notePreview({ preview: true });
  assert.equal(p.emotesOn(), true);
  assert.equal(p.hollersShown(), false);
  p.onCast({ from: "m2", d: { t: "shout", w: "NICE STICK!" } });
  assert.equal(shown, 1, "a shout is ignored");
  // shout() sends nothing: it asks hollersShown first
  let cast = 0;
  Object.assign(p, {
    lastShout: 0,
    observe: false,
    mayHoller: () => true,
    room: { cast: () => cast++ },
    aimOut: { spend() {} },
  });
  p.shout({ phrase: "NICE STICK!" });
  assert.equal(cast, 0);
  // without accounts or pitches, emotes stay off on a pitch
  p.accounts = false;
  assert.equal(p.emotesOn(), false);
});

test("favorites saved in the shop reach the pitch's picker", () => {
  const p = Object.create(Pitch.prototype);
  Object.assign(p, { pitches: true, accounts: true, accountUrl: null });
  notePreview({ preview: true });
  p.startEmotes();
  assert.equal(p.emoteMine, null);
  const mine = { owned: ["ready"], fav: ["ready"], used: {} };
  emotesFavSaved(mine);
  assert.equal(p.emoteMine, mine);
  // nothing taken while emotes are off here
  p.accounts = false;
  emotesFavSaved({ owned: [], fav: [], used: {} });
  assert.equal(p.emoteMine, mine);
  p.stopEmotesFav();
  p.stopEmotesBought();
  p.stopEmotesGate();
});

test("a new account on the pitch gets its own emotes, never the last one's", async () => {
  const p = Object.create(Pitch.prototype);
  const answers = [];
  Object.assign(p, {
    pitches: true,
    accounts: true,
    accountUrl: "https://api.test",
    // each ask waits until the test answers it
    fetch: () =>
      new Promise((done) =>
        answers.push((body) =>
          done({ ok: true, status: 200, json: async () => body }),
        ),
      ),
    cardKeep: { renew: async () => null, get: () => null },
    setCardName() {},
    loadOwned() {},
  });
  notePreview({ preview: true });
  const first = p.loadEmoteMine();
  p.emoteMine = { owned: ["old"], fav: ["old"], used: {} };
  // signed in as someone else while the first ask is out
  await p.profileChanged();
  assert.equal(p.emoteMine, null, "the last account's are gone");
  answers[1]({ owned: ["new"], fav: ["new"], used: {} });
  answers[0]({ owned: ["old"], fav: ["old"], used: {} });
  await first;
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(p.emoteMine?.owned, ["new"], "the older answer is dropped");
});

test("the replay at a match's end keeps the emotes seen here, as the pitch keeps them", async () => {
  const { LIMITS } = await import("../../backend/pitch-server/core.mjs");
  assert.equal(emoteTune.kept, LIMITS.emotesKept, "the pitch's own limit");
  const p = Object.create(Pitch.prototype);
  Object.assign(p, {
    acts: [{}, {}, {}],
    emotesHere: [],
    actAt: Date.now() - 400,
    isWatcher: () => true,
  });
  p.keepEmote("w9", "ready");
  assert.equal(p.emotesHere.length, 1);
  const [w] = p.emotesHere;
  assert.equal(w.s, 3, "after the third action");
  assert.equal(w.by, "w", "a watcher's");
  assert.equal(w.id, "ready");
  assert.ok(w.d >= 400 && w.d < 5000);
  // nothing kept once the log here is not whole
  p.acts = null;
  p.keepEmote("w9", "ready");
  assert.equal(p.emotesHere.length, 1);
  // and at most the pitch's limit
  p.acts = [];
  p.emotesHere = Array.from({ length: emoteTune.kept }, () => w);
  p.keepEmote("w9", "ready");
  assert.equal(p.emotesHere.length, emoteTune.kept);
});
