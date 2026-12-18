// Emotes in lists (src/ui/emotes.js, src/ui/look/locker.jsx, src/ui/look/shop.jsx,
// docs/EMOTES.md, docs/CLIENT.md "Emotes"): the picker in a match (the favorites, one
// tap sends), the Locker tab (Your emotes: favorites starred, toggled and saved; New in
// the shop; SHOP: what is not owned, large, with prices; a tap opens the emote's card,
// which plays it and has the one BUY), Most used, and the tail-free bubble under every
// emote a list shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import { createEmoteCatalog, readCatalog } from "../../src/net/emotes.js";
import {
  lockerModel,
  EmoteBar,
  EMOTES_TEXT,
  LIST_SHELL,
  emotePreview,
  listShell,
  mostUsedSection,
} from "../../src/ui/emotes.js";
import { NEW_IN_SHOP, openLockerTab } from "../../src/ui/look/locker.jsx";
import { setFrames } from "../../src/ui/motion.js";

// a count (src/ui/motion.js) runs its frames at once here, so a balance reads its end
let clock = 0;
setFrames((step) => step((clock += 10_000)));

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
const tick = () => new Promise((r) => setTimeout(r, 0));
// the Locker loads the catalog and the account, then Preact draws on its next tick
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick();
};
const PRICES = { beginner: 250, club: 1000, pro: 2500, flags: 250 };
const SHELL = "/art/emotes/bubbles/bubble-collection.png";
const catalogOf = (raw = RAW) =>
  createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => raw }),
  });

// the Locker tab in a host of its own (src/ui/look/locker.jsx), its cards over it
const openShop = (root, opts) => openLockerTab(root, opts);
// Your emotes' tile for an emote, the shop's card, the favorites (starred) and every
// one owned in order, and SHOP and its back button
const tileOf = (root, id) =>
  [...root.querySelectorAll(".emote-tile")].find((t) => t.dataset.emote === id);
const cardOf = (root, id) =>
  [...root.querySelectorAll(".lk-shop-tile")].find(
    (t) => t.dataset.emote === id,
  );
// a shop tile tapped, its card drawn; BUY in it
async function openCard(root, tile) {
  tile.dispatch("click");
  await settle();
}
async function buyIn(root) {
  byTest(root, "emote-buy-yes").dispatch("click");
  await settle();
  await settle();
}
const ownedIds = (root) =>
  [...byTest(root, "emote-owned").querySelectorAll(".emote-tile")].map(
    (t) => t.dataset.emote,
  );
const favIds = (root) =>
  [...byTest(root, "emote-owned").querySelectorAll(".emote-tile")]
    .filter((t) => t.getAttribute("aria-pressed") === "true")
    .map((t) => t.dataset.emote);
async function tab(root, v) {
  byTest(root, v === "market" ? "locker-shop" : "locker-back").dispatch(
    "click",
  );
  await settle();
}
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

test("the Locker: chips, Your emotes, New in the shop; SHOP lists the rest, BUY asks once", async () => {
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
  openShop(root, {
    api,
    catalog: catalogOf(),
    chips: { balance: 1200, today: { of: 5, paid: 3 } },
    onChanged: (m, how) => (changed = how),
  });
  await settle();
  await settle();
  assert.equal(byTest(root, "emote-shop-balance").textContent, "1,200");
  assert.match(
    byTest(root, "locker-chips").textContent,
    /2 more chip games today/,
  );
  // Your emotes: every one owned, the favorites (the free eight until chosen) starred
  assert.ok(byTest(root, "emote-collection"));
  assert.deepEqual(favIds(root), FREE);
  assert.deepEqual(ownedIds(root), FREE);
  assert.equal(root.querySelectorAll(".lk-star").length, FREE.length);
  assert.match(byTest(root, "emote-fav-count").textContent, /8 of 8 favorites/);
  // New in the shop: the first few not owned, each with its price
  const fresh = byTest(root, "locker-new").querySelectorAll(".lk-shop-tile");
  assert.equal(fresh.length, NEW_IN_SHOP);
  for (const c of fresh) assertOnBubble(c);

  // the Shop: every emote not owned, each with its price; too dear ones dimmed
  await tab(root, "market");
  assert.equal(byTest(root, "emote-collection"), null);
  const cards = root.querySelectorAll(".lk-shop-tile");
  assert.equal(cards.length, RAW.emotes.length - FREE.length);
  for (const id of FREE) assert.equal(cardOf(root, id), undefined);
  for (const c of cards) assertOnBubble(c);
  const timber = cardOf(root, "timber");
  assert.match(timber.getAttribute("aria-label"), /Timber/);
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
  const club = clubSection.querySelector(".lk-shop-tile");
  assert.equal(club.dataset.short, undefined);
  const id = club.dataset.emote;
  const name = RAW.emotes.find((e) => e.id === id).name;
  // a tile is the picture and the price; its name is in its label and its card
  assert.equal(club.textContent, "1,000");
  assert.match(club.getAttribute("aria-label"), new RegExp(name));
  // a tap opens the emote's card, centered (never a sheet), nothing bought yet
  await openCard(root, club);
  const card = byTest(root, "emote-buy");
  assert.ok(card, "the card");
  assert.equal(card.getAttribute("role"), "dialog");
  assert.ok(byTest(root, "emote-buy-scrim").classList.contains("lk-scrim"));
  assert.equal(byTest(root, "emote-buy-title").textContent, name);
  assert.match(card.querySelector(".emote-price").textContent, /^1,000$/);
  assert.ok(byTest(root, "emote-buy-replay"), "REPLAY");
  assert.equal(root.querySelectorAll(".sheet").length, 0, "no bottom sheet");
  assert.deepEqual(bought, []);
  // one BUY, and it is theirs: Owned in the card, gone from the Shop
  await buyIn(root);
  assert.deepEqual(bought, [id]);
  assert.deepEqual(changed?.bought, true);
  // one balance on the page: the top bar's (no second one in the Shop's head)
  assert.equal(root.querySelector(".lk-shop-balance"), null);
  assert.equal(cardOf(root, id), undefined, "gone from the Shop");
  assert.equal(byTest(root, "emote-buy-owned").textContent, "Yours!");
  // the moment: the chips fly off the price, the emote pops
  assert.ok(root.querySelector(".lk-chip-burst"), "chips off the price");
  assert.match(byTest(root, "emote-buy-stage").className, /\bgot\b/);
  assert.equal(byTest(root, "emote-buy-yes"), null);
  byTest(root, "emote-buy-close").dispatch("click");
  await settle();
  assert.equal(byTest(root, "emote-buy"), null, "closed");
  // and in Your emotes, after the favorites
  await tab(root, "collection");
  assert.equal(byTest(root, "emote-shop-balance").textContent, "200");
  assert.deepEqual(ownedIds(root), [...FREE, id]);
  assert.equal(tileOf(root, id).getAttribute("aria-pressed"), "false");
  // bought on this page: NEW on its tile, on no other
  assert.equal(byTest(tileOf(root, id), "emote-new")?.textContent, "NEW");
  assert.equal(byTest(tileOf(root, FREE[0]), "emote-new"), null);
});

test("Your emotes: a tap stars a favorite or takes the star off, eight at most", async () => {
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
  openShop(root, {
    api,
    catalog: catalogOf(),
    onChanged: (m, how) => (heard = { m, how }),
  });
  await settle();
  await settle();
  // the free eight are the favorites: timber is not starred, and a tap says why
  assert.deepEqual(favIds(root), FREE);
  for (const t of root.querySelectorAll(".emote-tile")) assertOnBubble(t);
  assert.equal(tileOf(root, "timber").getAttribute("aria-pressed"), "false");
  tileOf(root, "timber").dispatch("click");
  await settle();
  assert.equal(
    byTest(root, "emote-shop-said").textContent,
    EMOTES_TEXT.favFull,
  );
  assert.equal(sent.length, 0, "nothing saved");
  // a favorite tapped loses its star
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  await settle();
  assert.deepEqual(sent.at(-1), FREE.slice(1));
  assert.deepEqual(favIds(root), FREE.slice(1));
  assert.equal(tileOf(root, FREE[0]).getAttribute("aria-pressed"), "false");
  assert.equal(byTest(root, "emote-shop-said").textContent, "");
  assert.match(byTest(root, "emote-fav-count").textContent, /7 of 8/);
  // the pitch hears the saved favorites
  assert.deepEqual(heard.how, { bought: false });
  assert.deepEqual(heard.m.fav, FREE.slice(1));
  // timber gets the star, at the end
  tileOf(root, "timber").dispatch("click");
  await settle();
  await settle();
  assert.deepEqual(favIds(root), [...FREE.slice(1), "timber"]);
  assert.deepEqual(sent.at(-1), [...FREE.slice(1), "timber"]);
  assert.equal(tileOf(root, "timber").getAttribute("aria-pressed"), "true");
  assert.match(byTest(root, "emote-fav-count").textContent, /8 of 8/);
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
  openShop(root, { api, catalog: catalogOf() });
  await settle();
  await settle();
  assert.deepEqual(favIds(root), ["timber"]);
  tileOf(root, "timber").dispatch("click");
  await settle();
  assert.equal(
    byTest(root, "emote-shop-said").textContent,
    EMOTES_TEXT.favLast,
  );
  assert.equal(sent.length, 0, "nothing saved");
  assert.deepEqual(favIds(root), ["timber"]);
  // another can still go on beside it
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  await settle();
  assert.deepEqual(favIds(root), ["timber", FREE[0]]);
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
  openShop(root, { api, catalog: catalogOf() });
  await settle();
  await settle();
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
  openShop(root, { api, catalog: catalogOf() });
  await settle();
  await settle();
  tileOf(root, FREE[0]).dispatch("click");
  await settle();
  await tab(root, "market");
  const beginner = [...root.querySelectorAll(".emote-tier")]
    .find((s) => s.dataset.tier === "beginner")
    .querySelector(".lk-shop-tile");
  const id = beginner.dataset.emote;
  await openCard(root, beginner);
  await buyIn(root);
  assert.equal(cardOf(root, id), undefined, "bought");
  answerFav();
  await settle();
  await settle();
  assert.equal(cardOf(root, id), undefined, "still yours");
  await tab(root, "collection");
  assert.equal(byTest(root, "emote-shop-balance").textContent, "950");
  assert.ok(tileOf(root, id), "in Your emotes");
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
  openShop(root, { api, catalog: catalogOf() });
  await settle();
  await settle();
  await tab(root, "market");
  const buyable = [...root.querySelectorAll(".emote-tier")]
    .find((s) => s.dataset.tier === "beginner")
    .querySelector(".lk-shop-tile");
  const id = buyable.dataset.emote;
  await openCard(root, buyable);
  byTest(root, "emote-buy-yes").dispatch("click");
  byTest(root, "emote-buy-close").dispatch("click");
  await tab(root, "collection");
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

test("Most used shows in the Locker, and the Locker closes once", async () => {
  const root = document.createElement("div");
  const mine = { owned: [...FREE], fav: [], prices: PRICES, used: {} };
  let closed = [];
  const tab_ = openShop(root, {
    api: { mine: async () => mine },
    catalog: catalogOf(),
    mostUsed: [{ id: FREE[0], count: 3 }],
    onClose: (why) => closed.push(why),
  });
  await settle();
  await settle();
  await settle();
  assert.ok(byTest(root, "account-emotes-used"));
  tab_.close("tab");
  tab_.close("tab");
  assert.deepEqual(closed, ["tab"]);
  assert.equal(byTest(root, "emote-shop"), null);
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
  openShop(root, {
    api: { mine: async () => mine },
    catalog: catalogOf(raw),
  });
  await settle();
  await settle();
  for (const t of root.querySelectorAll(".emote-tile"))
    assertOnBubble(t, crowd);
  await tab(root, "market");
  for (const c of root.querySelectorAll(".lk-shop-tile"))
    assertOnBubble(c, crowd);
});

// ---------- the Shop's card (src/ui/look/shop.jsx, web 3.1.9) ----------

// a catalog whose animations come at once, and sounds that say what they did
function playable() {
  const catalog = catalogOf();
  const art = [];
  const wrapped = {
    ...catalog,
    art(e) {
      art.push(e.id);
      return { still: e.still, anim: Promise.resolve(`blob:anim-${e.id}`) };
    },
  };
  const heard = [];
  const sounds = {
    prepare: async (e) => (heard.push(["prepare", e.id]), {}),
    start: (place, e) => (heard.push(["start", place, e.id]), "played"),
    stop: (place) => heard.push(["stop", place]),
  };
  return { catalog: wrapped, art, heard, sounds };
}

test("the Locker: one SHOP, no SEE THE SHOP; New in the shop opens the same card", async () => {
  const root = document.createElement("div");
  const mine = {
    owned: [...FREE],
    fav: [],
    prices: PRICES,
    balance: 300,
    used: {},
  };
  const { catalog, sounds } = playable();
  openShop(root, { api: { mine: async () => mine }, catalog, sounds });
  await settle();
  await settle();
  assert.equal(byTest(root, "locker-see-shop"), null);
  // the small print, short
  assert.doesNotMatch(root.textContent, /tap to favorite|ones you can send/);
  const tile = byTest(root, "locker-new").querySelector(".lk-shop-tile");
  await openCard(root, tile);
  assert.equal(
    byTest(root, "emote-buy-title").textContent,
    RAW.emotes.find((e) => e.id === tile.dataset.emote).name,
  );
  // the page under the card is inert
  assert.equal(root.querySelector(".lk-page-paper").inert, true);
  byTest(root, "emote-buy-close").dispatch("click");
  await settle();
  assert.equal(byTest(root, "emote-buy"), null);
  assert.ok(!root.querySelector(".lk-page-paper").inert);
});

test("the card: not enough chips says how many more, with no BUY; a failed BUY says why", async () => {
  const root = document.createElement("div");
  let fail = { code: "chips" };
  const mine = {
    owned: [...FREE],
    fav: [],
    prices: PRICES,
    balance: 1200,
    used: {},
  };
  const api = {
    mine: async () => mine,
    buy: async () => {
      throw fail;
    },
  };
  const { catalog, sounds } = playable();
  openShop(root, { api, catalog, sounds });
  await settle();
  await settle();
  await tab(root, "market");
  await openCard(root, cardOf(root, "timber"));
  assert.equal(byTest(root, "emote-buy-yes"), null, "no BUY");
  assert.equal(byTest(root, "emote-buy-short").textContent, "Need 1,300 more");
  byTest(root, "emote-buy-close").dispatch("click");
  await settle();
  // a club one it can pay for: the api says no all the same
  const club = [...root.querySelectorAll(".emote-tier")]
    .find((s) => s.dataset.tier === "club")
    .querySelector(".lk-shop-tile");
  await openCard(root, club);
  await buyIn(root);
  assert.equal(byTest(root, "emote-buy-said").textContent, EMOTES_TEXT.noChips);
  assert.ok(byTest(root, "emote-buy-yes"), "BUY stays to try again");
  fail = { code: "chips-off" };
  await buyIn(root);
  assert.equal(
    byTest(root, "emote-buy-said").textContent,
    EMOTES_TEXT.shopShut,
  );
});

test("the card plays the emote with its sound, again on REPLAY; the tap unlocks the sound", async () => {
  const root = document.createElement("div");
  const mine = {
    owned: [...FREE],
    fav: [],
    prices: PRICES,
    balance: 300,
    used: {},
  };
  const { catalog, art, heard, sounds } = playable();
  let unlocked = 0;
  const sound = { unlock: () => unlocked++ };
  openShop(root, {
    api: { mine: async () => mine },
    catalog,
    sound,
    sounds,
    reducedMotion: () => false,
  });
  await settle();
  await settle();
  await tab(root, "market");
  const tile = cardOf(root, "timber");
  await openCard(root, tile);
  await settle();
  assert.equal(unlocked, 1, "the tap lets the browser start audio");
  assert.deepEqual(art, ["timber"]);
  const anim = byTest(root, "emote-buy-stage").querySelector(".emote-anim");
  assert.ok(anim, "the animation drawn");
  assert.equal(anim.getAttribute("src"), "blob:anim-timber");
  assert.equal(
    heard.filter(([w]) => w === "start").length,
    0,
    "the sound waits for the first frame",
  );
  anim.dispatch("load");
  assert.deepEqual(heard.at(-1), ["start", "near", "timber"]);
  // REPLAY: fetched and played again
  byTest(root, "emote-buy-replay").dispatch("click");
  await settle();
  await settle();
  assert.equal(unlocked, 2);
  assert.deepEqual(art, ["timber", "timber"]);
  byTest(root, "emote-buy-stage").querySelector(".emote-anim").dispatch("load");
  assert.equal(heard.filter(([w]) => w === "start").length, 2);
  // closing stops the sound
  byTest(root, "emote-buy-close").dispatch("click");
  await settle();
  assert.deepEqual(heard.at(-1), ["stop", "near"]);
});

test("the card with reduced motion: the still stays, the sound plays", async () => {
  const root = document.createElement("div");
  const mine = { owned: [...FREE], fav: [], prices: PRICES, used: {} };
  const { catalog, art, heard, sounds } = playable();
  openShop(root, {
    api: { mine: async () => mine },
    catalog,
    sounds,
    reducedMotion: () => true,
  });
  await settle();
  await settle();
  await tab(root, "market");
  await openCard(root, cardOf(root, "timber"));
  await settle();
  assert.deepEqual(art, [], "no animation fetched");
  const stage = byTest(root, "emote-buy-stage");
  assert.equal(stage.querySelector(".emote-anim"), null);
  assert.ok(stage.querySelector(".emote-still"));
  assert.deepEqual(heard.at(-1), ["start", "near", "timber"]);
});

test("Escape closes the card, and the focus goes back to the tile", async () => {
  const root = document.createElement("div");
  const mine = { owned: [...FREE], fav: [], prices: PRICES, used: {} };
  const { catalog, sounds } = playable();
  const keys = [];
  const add = document.addEventListener;
  const remove = document.removeEventListener;
  document.addEventListener = (type, fn) => type === "keydown" && keys.push(fn);
  document.removeEventListener = (type, fn) => {
    const i = keys.indexOf(fn);
    if (i >= 0) keys.splice(i, 1);
  };
  try {
    openShop(root, { api: { mine: async () => mine }, catalog, sounds });
    await settle();
    await settle();
    await tab(root, "market");
    const tile = cardOf(root, "timber");
    let focused = null;
    tile.isConnected = true;
    tile.focus = () => (focused = tile);
    tile.dispatch("click", { currentTarget: tile });
    await settle();
    assert.ok(byTest(root, "emote-buy"));
    assert.equal(keys.length, 1);
    keys[0]({ key: "Escape", stopPropagation() {} });
    await settle();
    assert.equal(byTest(root, "emote-buy"), null);
    assert.equal(keys.length, 0);
    assert.equal(focused, tile);
  } finally {
    document.addEventListener = add;
    document.removeEventListener = remove;
  }
});

test("from the gift card: a kept answer from before the gift is asked again, and BUY is never offered", async () => {
  const root = document.createElement("div");
  const gift = RAW.emotes.find(
    (e) => !e.defaultAvailable && e.tier === "club",
  ).id;
  const before = { owned: [...FREE], fav: [], prices: PRICES, used: {} };
  const after = { ...before, owned: [...FREE, gift] };
  const asks = [];
  const api = {
    // the first ask is the kept answer, from before the gift was paid
    mine: async ({ cached } = {}) => {
      asks.push(cached);
      return asks.length === 1 ? before : after;
    },
  };
  const { catalog, sounds } = playable();
  const shop = openShop(root, { api, catalog, sounds, show: gift });
  await settle();
  await settle();
  await settle();
  // asked once more, of the api itself
  assert.deepEqual(asks, [true, false]);
  assert.equal(!!byTest(root, "emote-buy"), true, "emote-buy");
  assert.equal(!!byTest(root, "emote-buy-owned"), true, "emote-buy-owned");
  assert.equal(!!byTest(root, "emote-buy-yes"), false, "emote-buy-yes");
  assert.equal(!!byTest(root, "emote-buy-short"), false, "emote-buy-short");
  shop.close("tab");
  // still not owned after that: no card, the Locker as it is, asked no more
  const root2 = document.createElement("div");
  const asks2 = [];
  const never = openShop(root2, {
    api: {
      mine: async ({ cached } = {}) => (asks2.push(cached), before),
    },
    catalog,
    sounds,
    show: gift,
  });
  await settle();
  await settle();
  await settle();
  assert.deepEqual(asks2, [true, false]);
  assert.equal(!!byTest(root2, "emote-buy"), false, "emote-buy");
  assert.equal(!!byTest(root2, "locker-shop"), true, "locker-shop");
  never.close("tab");
});

test("emotePreview: a newer play replaces the one before, and its address is let go", async () => {
  const { catalog, heard, sounds } = playable();
  const p = emotePreview({ catalog, sounds, reducedMotion: () => false });
  const e = { id: "timber", still: "/s.png", ms: 5 };
  const shown = [];
  p.play(e, (url, go) => shown.push(["one", url, go]));
  p.play(e, (url, go) => shown.push(["two", url, go]));
  await settle();
  assert.deepEqual(
    shown.map(([w, u]) => [w, u]),
    [["two", "blob:anim-timber"]],
  );
  shown[0][2]();
  assert.deepEqual(heard.at(-1), ["start", "near", "timber"]);
  // it has played: back to the still
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(shown.at(-1).slice(0, 2), ["two", null]);
  p.stop();
  assert.deepEqual(heard.at(-1), ["stop", "near"]);
});

test("emotePreview: a sound that does not come never holds the picture for long", async () => {
  const { catalog } = playable();
  const sounds = {
    prepare: () => new Promise(() => {}),
    start: () => "silent",
    stop: () => {},
  };
  const p = emotePreview({
    catalog,
    sounds,
    reducedMotion: () => false,
    waitMs: 5,
  });
  const shown = [];
  p.play({ id: "timber", still: "/s.png", ms: 50 }, (url) => shown.push(url));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(shown, ["blob:anim-timber"]);
  p.stop();
});

test("the card reads the sound setting again before each play", async () => {
  const root = document.createElement("div");
  const mine = { owned: [...FREE], fav: [], prices: PRICES, used: {} };
  const { catalog, sounds } = playable();
  let off = false;
  const set = [];
  const sound = {
    muted: false,
    unlock() {},
    setMuted(on) {
      set.push(on);
      this.muted = on;
    },
  };
  openShop(root, {
    api: { mine: async () => mine },
    catalog,
    sound,
    sounds,
    muted: () => off,
  });
  await settle();
  await settle();
  await tab(root, "market");
  await openCard(root, cardOf(root, "timber"));
  assert.deepEqual(set, [], "unchanged: nothing set");
  // Settings, over the Locker, turns the sound off: the next play hears it
  off = true;
  byTest(root, "emote-buy-replay").dispatch("click");
  await settle();
  assert.deepEqual(set, [true]);
  assert.equal(sound.muted, true);
});

test("a failed save drains newer favorites and never rolls back a purchase", async () => {
  const mine = { owned: FREE, fav: [FREE[0]], balance: 500 };
  const sent = [];
  let fail;
  const api = {
    mine: async () => mine,
    setFav: (fav) => {
      sent.push(fav);
      return sent.length === 2
        ? Promise.resolve({ fav })
        : new Promise((_, reject) => {
            fail = reject;
          });
    },
    buy: async (id) => ({
      ...mine,
      owned: [...FREE, id],
      balance: 250,
      bought: false,
    }),
  };
  const model = lockerModel({ api, catalog: catalogOf() });
  await settle();
  model.star(FREE[1]);
  await tick();
  model.star(FREE[2]);
  fail(new Error("offline"));
  await settle();
  assert.deepEqual(sent, [FREE.slice(0, 2), FREE.slice(0, 3)]);
  model.star(FREE[3]);
  await tick();
  const e = RAW.emotes.find((x) => !FREE.includes(x.id));
  assert.equal((await model.buy(e)).bought, false);
  fail(new Error("offline"));
  await settle();
  assert.deepEqual(model.mine.fav, FREE.slice(0, 3));
  assert.equal(model.mine.balance, 250);
  assert.ok(model.owns(e.id));
});
test("a missing catalog leaves a retryable Locker", async () => {
  let first = true;
  const catalog = catalogOf();
  const model = lockerModel({
    api: { mine: async () => ({ owned: FREE }) },
    catalog: { load: () => (first ? null : catalog.load()) },
  });
  await settle();
  assert.ok(model.failed);
  first = false;
  model.retry();
  await settle();
  assert.ok(model.cat && model.mine && !model.failed);
});

test("from the gift card: the Locker opens on the shop, or on the emote given", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: PRICES,
    balance: 1000,
    used: {},
  };
  const saved = [];
  const api = {
    mine: async () => mine,
    buy: async () => mine,
    setFav: async (fav) => {
      saved.push(fav);
      return (mine = { ...mine, fav });
    },
  };
  // OPEN THE SHOP: the whole shop at once, its back button to the Locker
  const shop = openShop(root, { api, catalog: catalogOf(), shop: true });
  await settle();
  await settle();
  assert.ok(byTest(root, "locker-back"));
  assert.equal(byTest(root, "locker-shop"), null);
  await tab(root, "locker");
  assert.ok(byTest(root, "locker-shop"));
  shop.close("tab");
  // SEE IT IN THE LOCKER: the gift is owned; the Locker opens on its card, marked
  // owned, the favorites left as they are (the free eight are the most there can be)
  const gift = RAW.emotes.find(
    (e) => !e.defaultAvailable && e.tier === "club",
  ).id;
  mine = { ...mine, owned: [...FREE, gift] };
  // the card plays the emote: its art and sound through stand-ins, as the card's tests
  const { catalog, sounds } = playable();
  let unlocked = 0;
  const seen = openShop(root, {
    api,
    catalog,
    sounds,
    sound: { unlock: () => unlocked++ },
    show: gift,
  });
  await settle();
  await settle();
  assert.ok(byTest(root, "emote-buy"));
  assert.equal(
    byTest(root, "emote-buy-title").textContent,
    RAW.emotes.find((e) => e.id === gift).name,
  );
  assert.ok(byTest(root, "emote-buy-owned"));
  assert.equal(byTest(root, "emote-buy-yes"), null);
  // the gift card's tap is the gesture that lets its sound start
  assert.equal(unlocked, 1);
  // its close leaves the Locker, the focus on the emote in Your emotes
  const tile = tileOf(root, gift);
  let focused = null;
  tile.focus = () => (focused = tile);
  byTest(root, "emote-buy-close").dispatch("click");
  await settle();
  assert.equal(byTest(root, "emote-buy"), null);
  assert.ok(byTest(root, "locker-shop"));
  assert.equal(focused, tile);
  assert.ok(ownedIds(root).includes(gift));
  assert.deepEqual(saved, []);
  seen.close("tab");
});
