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
