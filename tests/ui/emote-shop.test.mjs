// Emotes in lists (src/ui/emotes.js, docs/EMOTES.md, docs/CLIENT.md "Emotes"): the
// picker in a match (the favorites, one tap sends), the shop on the profile (Collection:
// favorites toggled and saved; Shop: what is not owned, with prices, BUY asked once),
// Most used, and the tail-free bubble under every emote a list shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import { createEmoteCatalog, readCatalog } from "../../src/net/emotes.js";
import {
  EmoteBar,
  EMOTES_TEXT,
  LIST_SHELL,
  listShell,
  mostUsedSection,
  openEmoteShop,
} from "../../src/ui/emotes.js";

fakeDom();
// the sheet listens for Escape on the document
document.addEventListener ??= () => {};
document.removeEventListener ??= () => {};

const RAW = JSON.parse(
  readFileSync(
    new URL("../../public/art/emotes/catalog.json", import.meta.url),
  ),
);
const FREE = RAW.emotes.filter((e) => e.defaultAvailable).map((e) => e.id);
const settle = () => new Promise((r) => setTimeout(r, 0));
const PRICES = { beginner: 250, club: 1000, pro: 2500, flags: 250 };
const SHELL = "/art/emotes/bubbles/bubble-collection.png";
const catalogOf = (raw = RAW) =>
  createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => raw }),
  });

// the collection's tile for an emote, the shop's card, and the tab bar
const tileOf = (root, id) =>
  [...root.querySelectorAll(".emote-tile")].find((t) => t.dataset.emote === id);
const cardOf = (root, id) =>
  [...root.querySelectorAll(".emote-card")].find((t) => t.dataset.emote === id);
const tab = (root, v) =>
  [...root.querySelectorAll(".seg-btn")]
    .find((b) => b.dataset.value === v)
    .dispatch("click");
// the tail-free bubble a list draws an emote on: its tier's outline (Club marigold, Pro
// violet), the plain one for Beginner and the flags
const tierOf = (id) => RAW.emotes.find((e) => e.id === id)?.tier;
const shellOf = (id) =>
  "/art/emotes/" +
  (RAW.bubbleShellsByTier?.[tierOf(id)]?.collection ??
    RAW.bubbleShells.collection);
// every list tile draws the tail-free bubble first, then the still, in one box
function assertOnBubble(el, shell = shellOf(el.dataset.emote)) {
  const art = el.querySelector(".emote-art");
  assert.ok(art, "drawn on its bubble");
  const [under, over] = art.children;
  assert.ok(under.classList.contains("emote-shell"));
  assert.equal(under.getAttribute("src"), shell);
  assert.ok(over.classList.contains("emote-still"));
  assert.match(over.getAttribute("src"), /^\/art\/emotes\/stills\//);
  assert.equal(under.getAttribute("width"), over.getAttribute("width"));
  assert.equal(under.getAttribute("height"), over.getAttribute("height"));
}

test("the picker: exactly the favorites, on their bubbles; one tap sends and closes", async () => {
  const ui = document.createElement("div");
  let mine = null;
  const sent = [];
  const bar = new EmoteBar({
    ui,
    catalog: catalogOf(),
    mine: () => mine,
    send: (id) => sent.push(id),
  });
  bar.show(true);
  // the free eight until the account's answer is in
  await bar.openSheet();
  let picker = byTest(ui, "emote-picker");
  assert.ok(picker);
  assert.deepEqual(
    [...picker.querySelectorAll(".emote-tile")].map((t) => t.dataset.emote),
    FREE,
  );
  // nothing else: no title, no close button, no words
  assert.equal(picker.querySelectorAll("h2").length, 0);
  assert.equal(picker.querySelectorAll(".btn").length, 0);
  assert.equal(picker.textContent, "");
  // a tap outside closes it; a tap on the panel does not
  picker.dispatch("pointerdown");
  assert.ok(bar.open);
  picker.parentNode.dispatch("pointerdown");
  assert.equal(bar.open, false);
  assert.equal(byTest(ui, "emote-picker"), null);

  // the player's favorites, in their order, and nothing more
  mine = {
    owned: [...FREE, "timber", "flag-se"],
    fav: ["timber", FREE[2], "flag-se"],
  };
  await bar.openSheet();
  picker = byTest(ui, "emote-picker");
  const tiles = [...picker.querySelectorAll(".emote-tile")];
  assert.deepEqual(
    tiles.map((t) => t.dataset.emote),
    ["timber", FREE[2], "flag-se"],
  );
  const name = RAW.emotes.find((e) => e.id === "timber").name;
  assert.equal(tiles[0].getAttribute("aria-label"), name);
  for (const t of tiles) assertOnBubble(t);
  tiles[0].dispatch("click");
  assert.deepEqual(sent, ["timber"]);
  assert.equal(bar.open, false, "one tap sends and closes");
  assert.equal(byTest(ui, "emote-picker"), null);

  // Escape closes it
  await bar.openSheet();
  byTest(ui, "emote-picker").parentNode.dispatch("keydown", {
    key: "Escape",
    stopPropagation() {},
  });
  assert.equal(bar.open, false);
  // resting after a send: it does not open
  bar.rest(60000);
  await bar.openSheet();
  assert.equal(bar.open, false);
  bar.destroy();
});

test("the shop: balance, Collection then Shop, BUY asks once", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: PRICES,
    balance: 1200,
    used: {},
  };
  const bought = [];
  const api = {
    mine: async () => mine,
    buy: async (id) => {
      bought.push(id);
      mine = {
        ...mine,
        owned: [...mine.owned, id],
        balance: 200,
        bought: true,
      };
      return mine;
    },
    setFav: async (fav) => (mine = { ...mine, fav }),
  };
  let changed = null;
  openEmoteShop(root, {
    api,
    catalog: catalogOf(),
    page: false,
    onChanged: (m, how) => (changed = how),
  });
  await settle();
  await settle();
  assert.match(byTest(root, "emote-shop-balance").textContent, /1,200 chips/);
  // Collection first: the favorites start as the free eight, nothing else owned
  assert.ok(byTest(root, "emote-collection"));
  const favs = byTest(root, "emote-favs");
  assert.deepEqual(
    [...favs.querySelectorAll(".emote-tile")].map((t) => t.dataset.emote),
    FREE,
  );
  assert.equal(allByTest(root, "emote-slot").length, 0);
  assert.equal(byTest(root, "emote-owned"), null);
  assert.match(byTest(root, "emote-collection").textContent, /Get more/);

  // the Shop: every emote not owned, each with its price; too dear ones dimmed
  tab(root, "market");
  assert.equal(byTest(root, "emote-collection"), null);
  const cards = root.querySelectorAll(".emote-card");
  assert.equal(cards.length, RAW.emotes.length - FREE.length);
  for (const id of FREE) assert.equal(cardOf(root, id), undefined);
  for (const c of cards) assertOnBubble(c);
  const timber = cardOf(root, "timber");
  assert.match(timber.textContent, /Timber/);
  assert.match(timber.querySelector(".emote-price").textContent, /^2,500$/);
  assert.ok(timber.querySelector(".emote-chip"), "the chip icon");
  assert.equal(timber.dataset.short, "1", "1,200 chips cannot buy it");
  const tiers = [...root.querySelectorAll(".emote-tier")].map(
    (s) => s.dataset.tier,
  );
  assert.deepEqual(tiers, ["beginner", "club", "pro", "flags"]);
  const flag = RAW.emotes.find((e) => e.collection === "country-flags");
  assert.match(cardOf(root, flag.id).textContent, /250/);
  const clubSection = [...root.querySelectorAll(".emote-tier")].find(
    (s) => s.dataset.tier === "club",
  );
  const club = clubSection.querySelector(".emote-card");
  assert.equal(club.dataset.short, undefined);
  const id = club.dataset.emote;
  club.dispatch("click");
  const title = byTest(root, "emote-buy-title");
  assert.match(title.textContent, /^Buy .+ for 1,000 chips\?$/);
  byTest(root, "emote-buy-yes").dispatch("click");
  await settle();
  assert.deepEqual(bought, [id]);
  assert.deepEqual(changed?.bought, true);
  assert.match(byTest(root, "emote-shop-balance").textContent, /200 chips/);
  assert.equal(cardOf(root, id), undefined, "gone from the Shop");
  assert.match(byTest(root, "emote-shop-said").textContent, /is yours/);
  // and in the Collection, under the favorites
  tab(root, "collection");
  const owned = byTest(root, "emote-owned");
  assert.ok(owned);
  assert.deepEqual(
    [...owned.querySelectorAll(".emote-tile")].map((t) => t.dataset.emote),
    [id],
  );
  assert.equal(
    EMOTES_TEXT.buyAsk("Timber", 1000),
    "Buy Timber for 1,000 chips?",
  );
});

test("the collection: a tap takes a favorite off or puts one on, eight at most", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE, "timber"],
    fav: [],
    prices: PRICES,
    balance: 0,
    used: {},
  };
  const sent = [];
  const api = {
    mine: async () => mine,
    buy: async () => mine,
    setFav: async (fav) => {
      sent.push(fav);
      return (mine = { ...mine, fav });
    },
  };
  let heard = null;
  openEmoteShop(root, {
    api,
    catalog: catalogOf(),
    page: false,
    onChanged: (m, how) => (heard = { m, how }),
  });
  await settle();
  await settle();
  const favIds = () =>
    [...byTest(root, "emote-favs").querySelectorAll(".emote-tile")].map(
      (t) => t.dataset.emote,
    );
  // the free eight fill the favorites: timber waits below, and a tap says so
  assert.deepEqual(favIds(), FREE);
  for (const t of root.querySelectorAll(".emote-tile")) assertOnBubble(t);
  assert.equal(tileOf(root, "timber").getAttribute("aria-pressed"), "false");
  tileOf(root, "timber").dispatch("click");
  assert.equal(
    byTest(root, "emote-shop-said").textContent,
    EMOTES_TEXT.favFull,
  );
  await settle();
  assert.equal(sent.length, 0, "nothing saved");
  // a favorite tapped comes off: an empty place shows, and it waits below
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  assert.deepEqual(sent.at(-1), FREE.slice(1));
  assert.deepEqual(favIds(), FREE.slice(1));
  assert.equal(allByTest(root, "emote-slot").length, 1);
  assert.equal(tileOf(root, FREE[0]).getAttribute("aria-pressed"), "false");
  assert.equal(byTest(root, "emote-shop-said").textContent, "");
  // the pitch hears the saved favorites
  assert.deepEqual(heard.how, { bought: false });
  assert.deepEqual(heard.m.fav, FREE.slice(1));
  // timber goes on, at the end
  tileOf(root, "timber").dispatch("click");
  await settle();
  assert.deepEqual(favIds(), [...FREE.slice(1), "timber"]);
  assert.deepEqual(sent.at(-1), [...FREE.slice(1), "timber"]);
  assert.equal(allByTest(root, "emote-slot").length, 0);
  assert.equal(tileOf(root, "timber").getAttribute("aria-pressed"), "true");
  assert.match(byTest(root, "emote-collection").textContent, /8 of 8/);
});

test("the last favorite stays: an empty list would bring back the free eight", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE, "timber"],
    fav: ["timber"],
    prices: PRICES,
    balance: 0,
    used: {},
  };
  const sent = [];
  const api = {
    mine: async () => mine,
    buy: async () => mine,
    setFav: async (fav) => {
      sent.push(fav);
      return (mine = { ...mine, fav });
    },
  };
  openEmoteShop(root, { api, catalog: catalogOf(), page: false });
  await settle();
  await settle();
  const favIds = () =>
    [...byTest(root, "emote-favs").querySelectorAll(".emote-tile")].map(
      (t) => t.dataset.emote,
    );
  assert.deepEqual(favIds(), ["timber"]);
  tileOf(root, "timber").dispatch("click");
  await settle();
  assert.equal(
    byTest(root, "emote-shop-said").textContent,
    EMOTES_TEXT.favLast,
  );
  assert.equal(sent.length, 0, "nothing saved");
  assert.deepEqual(favIds(), ["timber"]);
  assert.equal(allByTest(root, "emote-slot").length, 7);
  // another can still go on beside it
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  assert.deepEqual(favIds(), ["timber", FREE[0]]);
  assert.deepEqual(sent.at(-1), ["timber", FREE[0]]);
});

test("a tap made while a save is out is kept and sent next", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [FREE[7]],
    prices: PRICES,
    balance: 0,
    used: {},
  };
  const sent = [];
  const waiting = [];
  const api = {
    mine: async () => mine,
    buy: async () => mine,
    // each save answers only when the test lets it
    setFav: (fav) => {
      sent.push(fav);
      return new Promise((done) =>
        waiting.push(() => done((mine = { ...mine, fav }))),
      );
    },
  };
  openEmoteShop(root, { api, catalog: catalogOf(), page: false });
  await settle();
  await settle();
  assert.equal(allByTest(root, "emote-slot").length, 7);
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  assert.deepEqual(sent, [[FREE[7], FREE[0]]]);
  // the second tap while the first save is out
  tileOf(root, FREE[1]).dispatch("click");
  await settle();
  assert.equal(sent.length, 1, "one save at a time");
  // the first answer comes back: the second favorite stays on screen
  waiting.shift()();
  await settle();
  assert.equal(tileOf(root, FREE[1]).getAttribute("aria-pressed"), "true");
  // and the next save sends both
  assert.deepEqual(sent[1], [FREE[7], FREE[0], FREE[1]]);
  waiting.shift()();
  await settle();
  await settle();
  assert.equal(sent.length, 2, "nothing more to send");
  assert.deepEqual(mine.fav, [FREE[7], FREE[0], FREE[1]]);
});

test("a favorites answer never undoes a purchase made while it was out", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [FREE[7]],
    prices: PRICES,
    balance: 1200,
    used: {},
  };
  let answerFav = null;
  const api = {
    mine: async () => mine,
    buy: async (id) => ({
      ...mine,
      owned: [...mine.owned, id],
      balance: 950,
      bought: true,
    }),
    // the favorites answer is the account as it was before the purchase
    setFav: (fav) => {
      const before = { ...mine, fav };
      return new Promise((done) => (answerFav = () => done(before)));
    },
  };
  openEmoteShop(root, { api, catalog: catalogOf(), page: false });
  await settle();
  await settle();
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  tab(root, "market");
  const beginner = [...root.querySelectorAll(".emote-tier")]
    .find((s) => s.dataset.tier === "beginner")
    .querySelector(".emote-card");
  const id = beginner.dataset.emote;
  beginner.dispatch("click");
  byTest(root, "emote-buy-yes").dispatch("click");
  await settle();
  assert.equal(cardOf(root, id), undefined, "bought");
  answerFav();
  await settle();
  await settle();
  assert.equal(cardOf(root, id), undefined, "still yours");
  assert.match(byTest(root, "emote-shop-balance").textContent, /950 chips/);
  tab(root, "collection");
  assert.ok(tileOf(root, id), "in the collection");
  assert.equal(tileOf(root, FREE[0]).getAttribute("aria-pressed"), "true");
});

test("a purchase answer never undoes favorites saved while it was out", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [FREE[7]],
    prices: PRICES,
    balance: 1200,
    used: {},
  };
  let answerBuy = null;
  const api = {
    mine: async () => mine,
    // the purchase answers last, with the favorites as they were when it left
    buy: (id) => {
      const before = { ...mine, owned: [...mine.owned, id], balance: 950 };
      return new Promise((done) => (answerBuy = () => done(before)));
    },
    setFav: async (fav) => (mine = { ...mine, fav }),
  };
  openEmoteShop(root, { api, catalog: catalogOf(), page: false });
  await settle();
  await settle();
  tab(root, "market");
  const buyable = [...root.querySelectorAll(".emote-tier")]
    .find((s) => s.dataset.tier === "beginner")
    .querySelector(".emote-card");
  const id = buyable.dataset.emote;
  buyable.dispatch("click");
  byTest(root, "emote-buy-yes").dispatch("click");
  tab(root, "collection");
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  await settle();
  answerBuy();
  await settle();
  await settle();
  assert.ok(tileOf(root, id), "bought");
  assert.equal(
    tileOf(root, FREE[0]).getAttribute("aria-pressed"),
    "true",
    "the saved favorite stays",
  );
});

test("Most used: each on its bubble, with its name and count", async () => {
  const catalog = catalogOf();
  await catalog.load();
  const el = mostUsedSection(
    [
      { id: "timber", count: 41 },
      { id: FREE[0], count: 1 },
      { id: "not-an-emote", count: 99 },
    ],
    { catalog },
  );
  const items = el.querySelectorAll(".emote-used-item");
  assert.deepEqual(
    [...items].map((i) => i.dataset.emote),
    ["timber", FREE[0]],
  );
  for (const i of items) assertOnBubble(i);
  assert.match(items[0].textContent, /Timber/);
  assert.match(
    items[0].querySelector(".emote-times").textContent,
    /^41 times$/,
  );
  assert.match(items[1].textContent, /1 time$/);
  assert.equal(mostUsedSection([], { catalog }), null);
});

test("each tier's outline under its emotes, in lists and at the places", async () => {
  const cat = readCatalog(RAW);
  const club = RAW.emotes.find((e) => e.tier === "club");
  const pro = RAW.emotes.find((e) => e.tier === "pro");
  const flag = RAW.emotes.find((e) => e.collection === "country-flags");
  const beginner = RAW.emotes.find((e) => e.tier === "beginner");
  const byId = (e) => cat.byId.get(e.id);
  assert.equal(
    listShell(cat, byId(club)),
    "/art/emotes/bubbles/bubble-collection-club.png",
  );
  assert.equal(
    listShell(cat, byId(pro)),
    "/art/emotes/bubbles/bubble-collection-pro.png",
  );
  assert.equal(listShell(cat, byId(beginner)), SHELL);
  assert.equal(listShell(cat, byId(flag)), SHELL);
  // an empty favorite's place has no emote: the plain bubble
  assert.equal(listShell(cat), SHELL);
  assert.equal(
    cat.tierShells.pro.far,
    "/art/emotes/bubbles/bubble-opponent-pro.png",
  );
  // a tier set missing a bubble takes the plain one
  const partial = readCatalog({
    ...RAW,
    bubbleShellsByTier: { club: { you: "bubbles/bubble-you-club.png" } },
  });
  assert.equal(
    partial.tierShells.club.near,
    "/art/emotes/bubbles/bubble-you-club.png",
  );
  assert.equal(
    partial.tierShells.club.far,
    "/art/emotes/bubbles/bubble-opponent.png",
  );
  assert.equal(listShell(partial, partial.byId.get(club.id)), SHELL);
  assert.equal(partial.tierShells.pro, undefined);
});

test("an older catalog with no list bubble: the crowd's under every list tile", async () => {
  const { collection, ...older } = RAW.bubbleShells;
  assert.ok(collection);
  // older catalogs had no tier outlines either
  const { bubbleShellsByTier, ...rest } = RAW;
  assert.ok(bubbleShellsByTier);
  const raw = { ...rest, bubbleShells: older };
  const crowd = "/art/emotes/bubbles/bubble-spectator.png";
  assert.equal(listShell(readCatalog(raw)), crowd);
  // never none
  assert.equal(listShell(null), LIST_SHELL);
  assert.equal(listShell({ shells: {} }), LIST_SHELL);
  assert.equal(LIST_SHELL, SHELL);

  const ui = document.createElement("div");
  const bar = new EmoteBar({ ui, catalog: catalogOf(raw), send: () => {} });
  bar.show(true);
  await bar.openSheet();
  for (const t of byTest(ui, "emote-picker").querySelectorAll(".emote-tile"))
    assertOnBubble(t, crowd);
  bar.destroy();

  const root = document.createElement("div");
  const mine = { owned: [...FREE], fav: [FREE[0]], prices: PRICES, used: {} };
  openEmoteShop(root, {
    api: { mine: async () => mine },
    catalog: catalogOf(raw),
    page: false,
  });
  await settle();
  await settle();
  for (const t of root.querySelectorAll(".emote-tile"))
    assertOnBubble(t, crowd);
  const slot = byTest(root, "emote-slot");
  assert.equal(slot.querySelector(".emote-shell").getAttribute("src"), crowd);
  tab(root, "market");
  for (const c of root.querySelectorAll(".emote-card"))
    assertOnBubble(c, crowd);
});
