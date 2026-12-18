// The gift card (src/ui/look/gift.jsx, src/net/news.js; API.md "Gifts"): the gifts of
// chips and emotes a signed-in player has not seen, shown once over the home. One gift
// of chips, one emote, or several in a list; LATER and the one go button (OPEN THE
// SHOP, or ADD TO FAVORITES for an emote) each close it once and say which; Escape is
// LATER. The news calls, and the waits before it shows and before an emote is starred.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import { readCatalog } from "../../src/net/emotes.js";
import { newsApi, giftsOf } from "../../src/net/news.js";
import {
  GIFT_TEXT,
  giftView,
  openGiftCard,
  starWhenOwned,
  whenQuiet,
} from "../../src/ui/look/gift.jsx";

const { doc } = fakeDom();
// the card listens for its keys on the document
const keys = new Set();
doc.addEventListener = (type, fn) => type === "keydown" && keys.add(fn);
doc.removeEventListener = (type, fn) => type === "keydown" && keys.delete(fn);
const press = (key, more = {}) => {
  for (const fn of [...keys]) fn({ key, preventDefault() {}, ...more });
};

const CAT = readCatalog(
  JSON.parse(
    readFileSync(
      new URL("../../public/art/emotes/catalog.json", import.meta.url),
    ),
  ),
);
const CLUB = CAT.list.find((e) => e.tier === "club" && !e.free);

const CHRISTMAS = {
  id: "christmas-2026",
  kind: "gift",
  chips: 1000,
  emote: null,
  title: "Merry Christmas",
  message:
    "Thank you for playing this year. That’s enough for any Club emote in the Shop.",
  at: 1798178400000,
};
const EMOTE = {
  id: "thanks-32",
  kind: "gift",
  chips: 0,
  emote: CLUB.id,
  title: "Thank you",
  message: "A thank-you for testing 3.2.",
  at: 1798178500000,
};

const host = () => doc.createElement("div");
const text = (el) => el?.textContent ?? "";

test("giftsOf keeps the gifts the card can show", () => {
  assert.deepEqual(giftsOf(null), []);
  assert.deepEqual(giftsOf({ news: "no" }), []);
  const list = giftsOf({
    news: [
      CHRISTMAS,
      { ...CHRISTMAS, id: "Bad Id" },
      { ...CHRISTMAS, id: "other", kind: "badge" },
      { ...CHRISTMAS, id: "nothing", chips: 0, emote: null },
      EMOTE,
    ],
  });
  assert.deepEqual(
    list.map((g) => g.id),
    ["christmas-2026", "thanks-32"],
  );
});

test("what the card shows: chips, an emote, several, and the go button", () => {
  const chips = giftView([CHRISTMAS], CAT);
  assert.equal(chips.kind, "chips");
  assert.equal(chips.go, "shop");
  assert.deepEqual(chips.ids, ["christmas-2026"]);
  assert.equal(chips.chips, true);
  const emote = giftView([EMOTE], CAT);
  assert.equal(emote.kind, "emote");
  assert.equal(emote.go, "favorites");
  assert.equal(emote.items[0].emote.id, CLUB.id);
  assert.equal(emote.chips, false);
  // an emote this page's catalog does not know shows as the gift's words alone
  assert.equal(
    giftView([{ ...EMOTE, chips: 50, emote: "nope" }], CAT).kind,
    "chips",
  );
  assert.equal(giftView([EMOTE], null).kind, "chips");
  const many = giftView([CHRISTMAS, EMOTE], CAT);
  assert.equal(many.kind, "several");
  assert.equal(many.go, "shop");
  assert.deepEqual(many.ids, ["christmas-2026", "thanks-32"]);
  // no Locker, nothing to open: GOT IT
  assert.equal(giftView([CHRISTMAS], CAT, { shop: false }).go, "ok");
  assert.equal(giftView([EMOTE], CAT, { favorites: false }).go, "ok");
  assert.equal(giftView([], CAT), null);
});

test("one gift of chips: the band, the title, the amount, the message, the balance", () => {
  const root = host();
  const chosen = [];
  const g = openGiftCard(root, {
    gifts: [CHRISTMAS],
    balance: 1055,
    cat: CAT,
    onChoose: (why, view) => chosen.push([why, view.ids]),
  });
  const card = byTest(root, "gift-card");
  assert.equal(card.getAttribute("role"), "dialog");
  assert.equal(card.getAttribute("aria-modal"), "true");
  assert.equal(card.getAttribute("aria-labelledby"), "gift-title");
  assert.equal(card.getAttribute("aria-describedby"), "gift-message");
  assert.equal(card.dataset.kind, "chips");
  assert.equal(text(root.querySelector(".lk-gift-band")), GIFT_TEXT.band);
  assert.equal(text(root.querySelector(".lk-gift-title")), "Merry Christmas");
  assert.equal(text(byTest(root, "gift-chips")), "+1,000 chips");
  assert.equal(text(root.querySelector(".lk-gift-message")), CHRISTMAS.message);
  assert.equal(text(byTest(root, "gift-balance")), "Your chips1,055");
  assert.equal(
    root.querySelector(".lk-gift-chip").getAttribute("src"),
    "/art/emotes/chips/counter.png",
  );
  assert.equal(text(byTest(root, "gift-later")), "LATER");
  assert.equal(text(byTest(root, "gift-go")), "OPEN THE SHOP");
  byTest(root, "gift-go").dispatch("click");
  assert.deepEqual(chosen, [["shop", ["christmas-2026"]]]);
  // closed, once
  assert.equal(byTest(root, "gift-card"), null);
  assert.equal(root.children.length, 0);
  g.close();
  press("Escape");
  assert.equal(chosen.length, 1);
});

test("one emote: its still, A new emote, its name and tier, ADD TO FAVORITES", () => {
  const root = host();
  const chosen = [];
  openGiftCard(root, {
    gifts: [EMOTE],
    balance: 40,
    cat: CAT,
    onChoose: (why, view) => chosen.push([why, view.items[0].emote.id]),
  });
  const card = byTest(root, "gift-card");
  assert.equal(card.dataset.kind, "emote");
  assert.equal(
    root.querySelector(".lk-gift-still").getAttribute("src"),
    CLUB.still,
  );
  assert.equal(text(root.querySelector(".lk-gift-title")), GIFT_TEXT.newEmote);
  assert.equal(text(byTest(root, "gift-emote")), CLUB.name);
  assert.equal(text(root.querySelector(".lk-gift-tier")), "Club");
  assert.equal(text(root.querySelector(".lk-gift-message")), EMOTE.message);
  // no chips came: no balance
  assert.equal(byTest(root, "gift-balance"), null);
  assert.equal(text(byTest(root, "gift-go")), "ADD TO FAVORITES");
  byTest(root, "gift-go").dispatch("click");
  assert.deepEqual(chosen, [["favorites", CLUB.id]]);
});

test("several: While you were away, a row each, the balance; Escape is LATER", () => {
  const root = host();
  const chosen = [];
  openGiftCard(root, {
    gifts: [CHRISTMAS, EMOTE],
    balance: 1055,
    cat: CAT,
    onChoose: (why, view) => chosen.push([why, view.ids]),
  });
  assert.equal(byTest(root, "gift-card").dataset.kind, "several");
  assert.equal(text(root.querySelector(".lk-gift-band")), GIFT_TEXT.bandMany);
  assert.equal(text(root.querySelector(".lk-gift-title")), GIFT_TEXT.several);
  const rows = root.querySelectorAll(".lk-gift-row");
  assert.equal(rows.length, 2);
  assert.equal(
    text(rows[0].querySelector(".lk-gift-row-what")),
    "+1,000 chips",
  );
  assert.equal(
    text(rows[0].querySelector(".lk-gift-row-note")),
    `Merry Christmas. ${CHRISTMAS.message}`,
  );
  assert.equal(text(rows[1].querySelector(".lk-gift-row-what")), CLUB.name);
  assert.equal(text(byTest(root, "gift-balance")), "Your chips1,055");
  assert.equal(allByTest(root, "gift-go").length, 1);
  assert.equal(text(byTest(root, "gift-go")), "OPEN THE SHOP");
  press("Escape");
  assert.deepEqual(chosen, [["later", ["christmas-2026", "thanks-32"]]]);
  assert.equal(byTest(root, "gift-card"), null);
  assert.equal(keys.size, 0);
});

test("a tap on the dim is LATER; without a Locker the go button is GOT IT", () => {
  const root = host();
  const chosen = [];
  openGiftCard(root, {
    gifts: [CHRISTMAS],
    balance: null,
    cat: CAT,
    shop: false,
    onChoose: (why) => chosen.push(why),
  });
  assert.equal(byTest(root, "gift-balance"), null);
  assert.equal(text(byTest(root, "gift-go")), "GOT IT");
  const scrim = byTest(root, "gift-scrim");
  scrim.dispatch("pointerdown", {
    target: byTest(root, "gift-card"),
    currentTarget: scrim,
  });
  assert.deepEqual(chosen, []);
  scrim.dispatch("pointerdown", { target: scrim, currentTarget: scrim });
  assert.deepEqual(chosen, ["later"]);
});

test("the news calls: GET account/news, POST account/news/seen", async () => {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push([init.method, url, init.body ?? null, init.credentials]);
    return {
      ok: true,
      status: 200,
      json: async () => ({ news: [CHRISTMAS], balance: 1055 }),
    };
  };
  const api = newsApi({ base: "/api", fetch });
  assert.equal((await api.mine()).balance, 1055);
  await api.seen(["christmas-2026"]);
  assert.deepEqual(asked, [
    ["GET", "/api/account/news", null, "same-origin"],
    [
      "POST",
      "/api/account/news/seen",
      '{"ids":["christmas-2026"]}',
      "same-origin",
    ],
  ]);
  const out = newsApi({
    base: "/api",
    fetch: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "signed-out" }),
    }),
  });
  assert.equal(await out.mine(), null);
});

test("the card waits for the opening and any other dialog, and gives up on stop", async () => {
  let opening = true;
  let other = true;
  let wanted = false;
  const page = {
    visibilityState: "visible",
    querySelector: (sel) => (sel === "dialog.opening" && opening ? {} : null),
    querySelectorAll: () => (other ? [{ getClientRects: () => [1] }] : []),
  };
  let done = null;
  whenQuiet(() => wanted, { every: 1, doc: page }).then((v) => (done = v));
  const wait = () => new Promise((r) => setTimeout(r, 5));
  await wait();
  assert.equal(done, null);
  opening = false;
  await wait();
  assert.equal(done, null);
  // a dialog in the markup but not showing does not count
  page.querySelectorAll = () => [{ getClientRects: () => [] }];
  await wait();
  assert.equal(done, null);
  wanted = true;
  await wait();
  assert.equal(done, true);
  let stopped = null;
  whenQuiet(() => false, { every: 1, doc: page, stop: () => true }).then(
    (v) => (stopped = v),
  );
  await wait();
  assert.equal(stopped, false);
});

test("ADD TO FAVORITES stars the emote once the Locker shows it owned", () => {
  const listeners = new Set();
  const starred = [];
  const model = {
    cat: CAT,
    mine: null,
    owned: false,
    owns() {
      return this.owned;
    },
    star: (id) => starred.push(id),
    listen(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const tell = () => [...listeners].forEach((fn) => fn());
  starWhenOwned(model, CLUB.id);
  assert.equal(listeners.size, 1);
  // the kept answer, from before the gift: not owned yet
  model.mine = { owned: [], fav: [] };
  tell();
  assert.deepEqual(starred, []);
  model.owned = true;
  model.mine = {
    owned: [CLUB.id],
    fav: ["timber"].filter((id) => CAT.byId.has(id)),
  };
  tell();
  assert.deepEqual(starred, [CLUB.id]);
  assert.equal(listeners.size, 0);
  // already a favorite: left as it is (a star would take it off)
  const again = [];
  starWhenOwned(
    {
      ...model,
      mine: { owned: [CLUB.id], fav: [CLUB.id] },
      star: (id) => again.push(id),
    },
    CLUB.id,
  );
  assert.deepEqual(again, []);
});
