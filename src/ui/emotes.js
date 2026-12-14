// Emotes on the screen (Throwing Wood 3.0; docs/EMOTES.md, docs/CLIENT.md "Emotes"):
// the emote button and its picker in a match, the three places an emote plays, the
// shop on the profile, and Most used. The rules and the catalog are
// src/net/emotes.js; the words are EMOTES_TEXT (docs/SYSTEM.md "Words", Emotes).
//
//   new EmoteBar({ ui, catalog, mine, send })   the button where HOLLER was
//   new EmotePlaces({ catalog })                near, far and crowd; play(place, id, who)
//   openEmoteShop(root, { api, catalog, onChanged })
//   mostUsedSection(list, { title, test })      Most used, or null when there is none
import { h, button, clear } from "./dom.js";
import { youSheet, confirmSheet, sectionHead } from "./you.js";
import {
  emoteCatalog,
  emoteTune,
  mineOf,
  pickerOrder,
  quickEight,
  toggleFav,
  topUsed,
} from "../net/emotes.js";

const count = (n) => Number(n || 0).toLocaleString("en-US");

export const CHIP_ICON = "/art/emotes/chips/inline.png";
export const CHIP_COUNTER = "/art/emotes/chips/counter.png";

export const EMOTES_TEXT = {
  button: "Emotes",
  title: "Emotes",
  close: "CLOSE",
  allYours: "ALL YOURS",
  more: "Get more in the shop. It's on your profile.",
  shop: "Emotes",
  shopKicker: "EMOTES",
  shopRow: "Emotes",
  shopRowLine: (owned, all) => `${owned} of ${all} yours`,
  balance: (n) => `${count(n)} ${n === 1 ? "chip" : "chips"}`,
  price: (n) => count(n),
  yours: "YOURS",
  buy: "BUY",
  buyAsk: (name, n) => `Buy ${name} for ${count(n)} chips?`,
  buyLine: "It's yours for good.",
  noChips: "Not enough chips yet. Play a match to earn more.",
  shopShut: "The shop is not open yet.",
  failed: "That did not work. Try again.",
  favHelp: "Star up to eight. They come first when you tap Emotes.",
  favFull: "You have eight stars. Take one off first.",
  star: (name) => `Star ${name}`,
  loading: "Loading...",
  tiers: { beginner: "Beginner", club: "Club", pro: "Pro" },
  flag: "Flag",
  filters: [
    ["all", "All"],
    ["yours", "Yours"],
    ["beginner", "Beginner"],
    ["club", "Club"],
    ["pro", "Pro"],
    ["flags", "Flags"],
  ],
  mostUsed: "Most used",
  mostUsedHere: "Most used here",
  times: (n) => (n === 1 ? "1 time" : `${count(n)} times`),
  crowd: "CROWD",
};
const T = EMOTES_TEXT;

const reduced = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

function stillImg(e, size = 64) {
  return h("img.emote-still", {
    src: e.still,
    alt: "",
    width: size,
    height: Math.round((size * 124) / 164),
    loading: "lazy",
    decoding: "async",
  });
}

const chipImg = (cls = "emote-chip") =>
  h(`img.${cls}`, { src: CHIP_ICON, alt: "", width: 14, height: 14 });

// ---------- the button and its picker ----------

export class EmoteBar {
  // ui: the game's layer; catalog: emoteCatalog(); mine: () => the account's emotes
  // answer or null (the free eight until it is in); send(id): one emote out
  constructor({ ui, catalog = emoteCatalog(), mine = () => null, send }) {
    Object.assign(this, { ui, catalog, mine, send });
    this.shown = false;
    this.quieted = false;
    this.restUntil = 0;
    this.sheet = null;
    this.img = h("img", { alt: "", width: 40, height: 36 });
    this.toggle = h(
      "button.emote-btn",
      {
        type: "button",
        "aria-label": T.button,
        "aria-haspopup": "dialog",
        "data-test": "emote-button",
        onclick: () => this.openSheet(),
      },
      this.img,
    );
    this.bar = h("div.emote-bar", { hidden: true }, this.toggle);
    catalog.load().then((cat) => {
      if (cat?.button?.url) this.img.src = cat.button.url;
    });
    if (!catalog.current()) this.img.src = "/art/emotes/button.png";
  }

  get open() {
    return !!this.sheet;
  }

  // shown at all: a signed-in member in a match
  show(on) {
    if (on === this.shown) return;
    this.shown = on;
    this.sync();
  }

  // while this browser aims: no button, no sheet
  quiet(on) {
    if (on === this.quieted) return;
    this.quieted = on;
    this.sync();
  }

  sync() {
    const off = !this.shown || this.quieted;
    this.bar.hidden = off;
    if (off) this.close(false);
  }

  // the 2 seconds after a send: the button rests (the pitch takes one every 2 s)
  rest(ms = emoteTune.cooldownMs) {
    this.restUntil = Date.now() + ms;
    this.toggle.classList.remove("resting");
    void this.toggle.offsetWidth; // the ring starts again
    this.toggle.classList.add("resting");
    this.toggle.setAttribute("aria-disabled", "true");
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => {
      this.toggle.classList.remove("resting");
      this.toggle.removeAttribute("aria-disabled");
    }, ms);
  }

  resting() {
    return Date.now() < this.restUntil;
  }

  async openSheet() {
    if (this.sheet || this.resting()) return;
    const cat = await this.catalog.load();
    if (!cat || this.sheet || this.bar.hidden) return;
    const { quick, rest } = pickerOrder(cat, this.mine());
    const pick = (id) => () => {
      this.close(true);
      this.send(id);
    };
    const tile = (id) => {
      const e = cat.byId.get(id);
      return h(
        "button.emote-tile",
        {
          type: "button",
          "aria-label": e.name,
          title: e.name,
          "data-emote": id,
          onclick: pick(id),
        },
        stillImg(e, 72),
      );
    };
    const body = h(
      "div.emote-sheet",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-label": T.title,
        "data-test": "emote-picker",
      },
      h(
        "div.holler-head",
        h("h2.display", T.title),
        button(T.close, () => this.close(true), "quiet small", {
          "data-test": "emote-close",
        }),
      ),
      h(
        "div.emote-grid.emote-quick",
        { "data-test": "emote-quick" },
        quick.map(tile),
      ),
      rest.length
        ? [
            h("p.opt-label", T.allYours),
            h(
              "div.emote-grid.emote-rest",
              { "data-test": "emote-rest" },
              rest.map(tile),
            ),
          ]
        : null,
      h("p.emote-more", T.more),
    );
    const scrim = h("div.scrim.holler-scrim.emote-scrim", body);
    scrim.addEventListener("pointerdown", (e) => {
      if (e.target === scrim) this.close(false);
    });
    scrim.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      this.close(true);
    });
    this.sheet = scrim;
    this.ui.append(scrim);
    requestAnimationFrame(() =>
      body.querySelector(".emote-tile")?.focus({ preventScroll: true }),
    );
  }

  close(refocus) {
    if (!this.sheet) return;
    this.sheet.remove();
    this.sheet = null;
    if (refocus && this.toggle.isConnected && !this.bar.hidden)
      this.toggle.focus({ preventScroll: true });
  }

  destroy() {
    this.close(false);
    clearTimeout(this.restTimer);
    this.bar.remove();
  }
}

// The quick eight, fetched ahead once the account's answer is in.
export function prefetchQuick(catalog, mine) {
  const cat = catalog.current();
  if (cat) catalog.prefetch(quickEight(cat, mine));
}

// ---------- where emotes play ----------

// Three places over the pitch (art/emotes/review/match.html): near, the bottom of this
// view's side (yours, or the side at the bottom for a watcher); far, the other side;
// crowd, a watcher's. Each shows one emote at a time: a newer one there replaces it.
// The still shows at once, the animation once it is in; with reduced motion the still
// stays for the same time.
export class EmotePlaces {
  constructor({ catalog = emoteCatalog(), reducedMotion = reduced } = {}) {
    this.catalog = catalog;
    this.reducedMotion = reducedMotion;
    this.places = {};
    this.el = h("div.emote-places", { "aria-live": "off" });
    for (const place of ["far", "near", "crowd"]) {
      const shell = h("img.shell", { alt: "" });
      const art = h("img.foreground", { alt: "" });
      const who = h("span.emote-who");
      const stage = h("div.emote-stage", shell, art);
      const box = h(
        "div.emote-place",
        { "data-place": place, "data-test": `emote-${place}`, hidden: true },
        stage,
        who,
      );
      this.places[place] = { box, stage, shell, art, who, n: 0, timer: null };
      this.el.append(box);
    }
  }

  // id: the emote; who: the sender's name (or null)
  play(place, id, who = null) {
    const p = this.places[place];
    const cat = this.catalog.current();
    const e = cat?.byId.get(id);
    if (!p || !e) {
      // the catalog not in yet: the emote plays once it is
      if (p && !cat)
        this.catalog
          .load()
          .then((c) => c?.byId.has(id) && this.play(place, id, who));
      return false;
    }
    const n = ++p.n;
    clearTimeout(p.timer);
    // the one before is replaced: its animation's address goes now
    if (p.url) {
      URL.revokeObjectURL?.(p.url);
      p.url = null;
    }
    p.shell.src = cat.shells[place] ?? "";
    p.box.dataset.emote = id;
    p.box.setAttribute("aria-label", e.name);
    p.who.textContent = who
      ? place === "crowd"
        ? `${T.crowd} · ${String(who).toUpperCase()}`
        : String(who).toUpperCase()
      : "";
    p.who.hidden = !who;
    const still = h("img.foreground", { alt: "", src: e.still });
    p.art.replaceWith(still);
    p.art = still;
    p.stage.classList.remove("playing");
    void p.stage.offsetWidth; // the shell's fade starts again
    p.stage.classList.add("playing");
    p.box.hidden = false;
    const ms = e.ms ?? cat.playMs ?? emoteTune.playMs;
    p.timer = setTimeout(() => this.clear(place, n), ms);
    if (!this.reducedMotion()) {
      this.catalog.art(e).anim.then((url) => {
        if (!url) return;
        if (p.n !== n || p.box.hidden) return URL.revokeObjectURL?.(url);
        const anim = new Image();
        anim.alt = "";
        anim.className = "foreground";
        anim.onload = () => {
          if (p.n !== n || p.box.hidden) return URL.revokeObjectURL?.(url);
          // the animation plays its whole 2.5 s from here
          p.art.replaceWith(anim);
          p.art = anim;
          clearTimeout(p.timer);
          p.stage.classList.remove("playing");
          void p.stage.offsetWidth;
          p.stage.classList.add("playing");
          p.timer = setTimeout(() => this.clear(place, n), ms);
        };
        anim.onerror = () => {
          URL.revokeObjectURL?.(url);
          if (p.url === url) p.url = null;
        };
        anim.src = url;
        p.url = url;
      });
    }
    return true;
  }

  clear(place, n = null) {
    const p = this.places[place];
    if (!p || (n != null && p.n !== n)) return;
    p.n++;
    clearTimeout(p.timer);
    p.box.hidden = true;
    p.stage.classList.remove("playing");
    if (p.url) {
      URL.revokeObjectURL?.(p.url);
      p.url = null;
    }
  }

  clearAll() {
    for (const place of Object.keys(this.places)) this.clear(place);
  }

  destroy() {
    this.clearAll();
    this.el.remove();
  }
}

// ---------- the shop (from the profile) ----------

// The profile's row that opens the shop, under Chips.
export function shopRow({ onOpen, owned = null, all = null }) {
  return h(
    "section.you-section.emotes-row",
    { "data-test": "account-emotes" },
    h(
      "ul.you-rows",
      h(
        "li.you-row-item",
        h(
          "button.you-row",
          {
            type: "button",
            onclick: onOpen,
            "data-test": "account-emotes-open",
          },
          h("img.emote-row-pic", {
            src: "/art/emotes/button.png",
            alt: "",
            width: 40,
            height: 36,
          }),
          h(
            "span.you-row-words",
            h("span.you-person-name", T.shopRow),
            owned != null && all
              ? h("span.you-row-line", T.shopRowLine(owned, all))
              : null,
          ),
          h("span.you-chevron", { "aria-hidden": "true" }, "›"),
        ),
      ),
    ),
  );
}

const priceOf = (e, prices) =>
  e.flag ? prices?.flags : e.tier ? prices?.[e.tier] : null;

const tierWord = (e) => (e.flag ? T.flag : (T.tiers[e.tier] ?? ""));

// Every emote as a still with its name, tier and price; yours marked and starred as
// favorites (at most eight, in the order starred); BUY asks once.
export function openEmoteShop(
  root,
  { api, catalog = emoteCatalog(), onChanged = null, page = true },
) {
  let cat = null;
  let mine = null; // the api's answer
  let filter = "all";
  let saving = Promise.resolve();
  let wantFav = null; // the newest favorites not yet saved
  const said = h("p.you-said", {
    role: "status",
    "data-test": "emote-shop-said",
  });
  const balance = h("p.emote-balance", { "data-test": "emote-shop-balance" });
  const sheet = youSheet(root, {
    kicker: T.shopKicker,
    test: "emote-shop",
    band: true,
    page,
    head: [balance],
  });
  sheet.sheet.classList.add("emote-shop");

  function drawBalance() {
    clear(balance);
    if (!mine) return;
    balance.append(
      h("img.emote-counter", {
        src: CHIP_COUNTER,
        alt: "",
        width: 24,
        height: 24,
      }),
      h("span", T.balance(mine.balance ?? 0)),
    );
  }

  function draw() {
    drawBalance();
    clear(sheet.body);
    if (!cat || !mine) {
      sheet.body.append(h("p.you-empty", T.loading), said);
      return;
    }
    const m = mineOf(cat, mine);
    const list = cat.list.filter((e) =>
      filter === "all"
        ? true
        : filter === "yours"
          ? m.owned.has(e.id)
          : filter === "flags"
            ? e.flag
            : e.tier === filter,
    );
    // yours first (the favorites in their order), then the rest by price, then roster
    const favAt = (id) => {
      const i = m.fav.indexOf(id);
      return i < 0 ? 99 : i;
    };
    list.sort(
      (a, b) =>
        Number(m.owned.has(b.id)) - Number(m.owned.has(a.id)) ||
        favAt(a.id) - favAt(b.id) ||
        (priceOf(a, mine.prices) ?? 0) - (priceOf(b, mine.prices) ?? 0) ||
        a.n - b.n,
    );
    sheet.body.append(
      h(
        "div.emote-filters",
        h(
          "div.seg",
          { role: "radiogroup", "aria-label": "Show" },
          T.filters.map(([v, text]) =>
            h(
              "button.seg-btn",
              {
                type: "button",
                role: "radio",
                "aria-checked": String(v === filter),
                "data-value": v,
                onclick: () => {
                  filter = v;
                  draw();
                },
              },
              text,
            ),
          ),
        ),
      ),
      h("p.you-muted.emote-help", T.favHelp),
      said,
      h(
        "ul.emote-shop-grid",
        { "data-test": "emote-shop-list" },
        list.map((e) => shopTile(e, m)),
      ),
    );
  }

  function shopTile(e, m) {
    const owned = m.owned.has(e.id);
    const price = priceOf(e, mine.prices);
    const starred = m.fav.includes(e.id);
    return h(
      "li.emote-item",
      { "data-emote": e.id, "data-owned": owned ? "1" : null },
      stillImg(e, 96),
      h("span.emote-name", e.name),
      h("span.emote-tier", tierWord(e)),
      owned
        ? h(
            "span.emote-foot",
            h("span.emote-yours", T.yours),
            h(
              "button.emote-star",
              {
                type: "button",
                "aria-pressed": String(starred),
                "aria-label": T.star(e.name),
                "data-test": "emote-star",
                onclick: () => star(e.id),
              },
              starred ? "★" : "☆",
            ),
          )
        : h(
            "span.emote-foot",
            h("span.emote-price", chipImg(), T.price(price ?? 0)),
            button(T.buy, () => buy(e, price), "small", {
              "data-test": "emote-buy",
              "aria-label": `${T.buy} ${e.name}`,
            }),
          ),
    );
  }

  function star(id) {
    const m = mineOf(cat, mine);
    const next = toggleFav(m.fav, id, m.owned);
    if (next.full) {
      said.textContent = T.favFull;
      return;
    }
    said.textContent = "";
    wantFav = next.fav;
    mine = { ...mine, fav: wantFav };
    draw();
    // One save at a time, each sending the newest list. An answer to an older list
    // never replaces a newer one the player has starred since; a save with nothing
    // new to send is skipped.
    saving = saving.then(async () => {
      const sent = wantFav;
      if (sent == null) return;
      try {
        const r = await api.setFav(sent);
        if (wantFav === sent) wantFav = null;
        // only the favorites from this answer: a purchase made while it was out stays
        mine = { ...mine, fav: wantFav ?? r?.fav ?? mine?.fav ?? [] };
        onChanged?.(mine, { bought: false });
      } catch {
        wantFav = null;
        said.textContent = T.failed;
        mine = (await api.mine().catch(() => null)) ?? mine;
      }
      if (!sheet.closed) draw();
    });
  }

  function buy(e, price) {
    confirmSheet(root, {
      title: T.buyAsk(e.name, price ?? 0),
      lines: [T.buyLine],
      act: T.buy,
      test: "emote-buy",
      onAct: async () => {
        const r = await api.buy(e.id);
        // the favorites stay this page's (only a favorites save changes them), so an
        // answer that left before a save finished cannot undo it
        mine = { ...r, fav: wantFav ?? mine?.fav ?? r?.fav ?? [] };
        draw();
        onChanged?.(r, { bought: r?.bought === true, id: e.id });
      },
      sayFail: (err) =>
        err?.code === "chips"
          ? T.noChips
          : err?.code === "chips-off"
            ? T.shopShut
            : T.failed,
    });
  }

  draw();
  Promise.all([catalog.load(), api.mine()])
    .then(([c, m]) => {
      cat = c;
      mine = m;
      if (!sheet.closed) draw();
    })
    .catch(() => {
      said.textContent = T.failed;
      if (!sheet.closed) draw();
    });
  return sheet;
}

// ---------- Most used ----------

// A profile's or a pitch's three most used emotes ([{ id, count }] from the api), each
// as its still, name and count; null when there are none. Drawn once the catalog is
// in; an emote it does not know is left out, and a section left empty goes.
export function mostUsedSection(
  list,
  {
    title = T.mostUsed,
    test = "emotes-most-used",
    catalog = emoteCatalog(),
  } = {},
) {
  if (!topUsed(list, null).length) return null;
  const rows = h("ul.you-rows.emote-used");
  const el = h(
    "section.you-section",
    { "data-test": test },
    sectionHead(title),
    rows,
  );
  const fill = (cat) => {
    const top = cat ? topUsed(list, cat) : [];
    if (!top.length) {
      el.remove();
      el.hidden = true;
      return;
    }
    rows.replaceChildren(
      ...top.map(({ emote, count: n }) =>
        h(
          "li.you-row-item",
          { "data-emote": emote.id },
          h(
            "div.you-row",
            stillImg(emote, 56),
            h(
              "span.you-row-words",
              h("span.you-person-name", emote.name),
              h("span.you-row-line", T.times(n)),
            ),
          ),
        ),
      ),
    );
  };
  const cat = catalog.current();
  if (cat) fill(cat);
  else catalog.load().then(fill, () => fill(null));
  return el;
}
