// The emote shop on the profile (src/ui/emotes.js openEmoteShop, docs/EMOTES.md): the
// balance, every emote with its tier and price, BUY asked once, a star saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import { createEmoteCatalog } from "../../src/net/emotes.js";
import { openEmoteShop, EMOTES_TEXT } from "../../src/ui/emotes.js";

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

test("the shop: balance, every emote with its price, BUY asks once", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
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
  const catalog = createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => RAW }),
  });
  let changed = null;
  openEmoteShop(root, {
    api,
    catalog,
    page: false,
    onChanged: (m, how) => (changed = how),
  });
  await settle();
  await settle();
  assert.match(byTest(root, "emote-shop-balance").textContent, /1,200 chips/);
  const items = root.querySelectorAll(".emote-item");
  assert.equal(items.length, RAW.emotes.length);
  // yours first, marked
  assert.equal(items[0].dataset.owned, "1");
  const timber = [...items].find((i) => i.dataset.emote === "timber");
  assert.match(timber.textContent, /Timber/);
  assert.match(timber.textContent, /Pro/);
  assert.match(timber.textContent, /2,500/);
  const club = [...items].find(
    (i) => !i.dataset.owned && /Club/.test(i.textContent),
  );
  club.querySelector("[data-test=emote-buy]").dispatch("click");
  const title = byTest(root, "emote-buy-title");
  assert.match(title.textContent, /^Buy .+ for 1,000 chips\?$/);
  byTest(root, "emote-buy-yes").dispatch("click");
  await settle();
  assert.equal(bought.length, 1);
  assert.deepEqual(changed?.bought, true);
  assert.match(byTest(root, "emote-shop-balance").textContent, /200 chips/);
  // a star on an owned one saves the favorites
  allByTest(root, "emote-star")[0].dispatch("click");
  await settle();
  assert.equal(mine.fav.length, 1);
  assert.equal(
    EMOTES_TEXT.buyAsk("Timber", 1000),
    "Buy Timber for 1,000 chips?",
  );
});

test("a star made while a save is out is kept and sent next", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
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
  const catalog = createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => RAW }),
  });
  openEmoteShop(root, { api, catalog, page: false });
  await settle();
  await settle();
  const starOf = (id) =>
    [...root.querySelectorAll(".emote-item")]
      .find((i) => i.dataset.emote === id)
      .querySelector("[data-test=emote-star]");
  starOf(FREE[0]).dispatch("click");
  await settle();
  assert.deepEqual(sent, [[FREE[0]]]);
  // the second star while the first save is out
  starOf(FREE[1]).dispatch("click");
  await settle();
  assert.equal(sent.length, 1, "one save at a time");
  // the first answer comes back: the second star stays on screen
  waiting.shift()();
  await settle();
  assert.equal(starOf(FREE[1]).getAttribute("aria-pressed"), "true");
  // and the next save sends both
  assert.deepEqual(sent[1], [FREE[0], FREE[1]]);
  waiting.shift()();
  await settle();
  await settle();
  assert.equal(sent.length, 2, "nothing more to send");
  assert.deepEqual(mine.fav, [FREE[0], FREE[1]]);
});

test("a favorites answer never undoes a purchase made while it was out", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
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
  const catalog = createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => RAW }),
  });
  openEmoteShop(root, { api, catalog, page: false });
  await settle();
  await settle();
  const item = (id) =>
    [...root.querySelectorAll(".emote-item")].find(
      (i) => i.dataset.emote === id,
    );
  item(FREE[0]).querySelector("[data-test=emote-star]").dispatch("click");
  await settle();
  const club = [...root.querySelectorAll(".emote-item")].find(
    (i) => !i.dataset.owned && /Beginner/.test(i.textContent),
  );
  const id = club.dataset.emote;
  club.querySelector("[data-test=emote-buy]").dispatch("click");
  byTest(root, "emote-buy-yes").dispatch("click");
  await settle();
  assert.equal(item(id).dataset.owned, "1");
  answerFav();
  await settle();
  await settle();
  assert.equal(item(id).dataset.owned, "1", "still yours");
  assert.match(byTest(root, "emote-shop-balance").textContent, /950 chips/);
  assert.equal(
    item(FREE[0])
      .querySelector("[data-test=emote-star]")
      .getAttribute("aria-pressed"),
    "true",
  );
});

test("a purchase answer never undoes favorites saved while it was out", async () => {
  const root = document.createElement("div");
  let mine = {
    owned: [...FREE],
    fav: [],
    prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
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
  const catalog = createEmoteCatalog({
    fetch: async () => ({ ok: true, json: async () => RAW }),
  });
  openEmoteShop(root, { api, catalog, page: false });
  await settle();
  await settle();
  const item = (id) =>
    [...root.querySelectorAll(".emote-item")].find(
      (i) => i.dataset.emote === id,
    );
  const buyable = [...root.querySelectorAll(".emote-item")].find(
    (i) => !i.dataset.owned && /Beginner/.test(i.textContent),
  );
  const id = buyable.dataset.emote;
  buyable.querySelector("[data-test=emote-buy]").dispatch("click");
  byTest(root, "emote-buy-yes").dispatch("click");
  item(FREE[0]).querySelector("[data-test=emote-star]").dispatch("click");
  await settle();
  await settle();
  answerBuy();
  await settle();
  await settle();
  assert.equal(item(id).dataset.owned, "1");
  assert.equal(
    item(FREE[0])
      .querySelector("[data-test=emote-star]")
      .getAttribute("aria-pressed"),
    "true",
    "the saved star stays",
  );
});
