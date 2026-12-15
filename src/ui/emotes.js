// Emotes on the screen (Throwing Wood 3.0; docs/EMOTES.md, docs/CLIENT.md "Emotes"):
// the emote button and its picker in a match, the three places an emote plays, the
// shop on the profile (Collection and Shop), and Most used. The rules and the catalog
// are src/net/emotes.js; the words are EMOTES_TEXT (docs/SYSTEM.md "Words", Emotes).
//
// Only the places on the pitch make a sound; every list is silent. Every list of emotes
// (the picker, the collection, the shop, Most used) draws each still on the catalog's
// tail-free bubble (`shells.list`), the 164 by 124 artboard:
// the still alone is only the foreground. Only the places on the pitch use the
// sender's bubbles, with their tails.
//
//   new EmoteBar({ ui, catalog, mine, send })   the button where HOLLER was
//   coveredByCard(ui)                           a card, sheet, menu or replay over the
//                                               pitch: the button goes
//   new EmotePlaces({ catalog, sound })         near, far and crowd; play(place, id, who),
//                                               each with its sound (src/game/emote-sound.js)
//   openEmoteShop(root, { api, catalog, onChanged })
//   mostUsedSection(list, { title, test })      Most used, or null when there is none
import { h, button, clear } from "./dom.js";
import { EmoteSounds } from "../game/emote-sound.js";
import { youSheet, confirmSheet, sectionHead } from "./you.js";
import { segBar } from "./seg.js";
import {
  collectionOrder,
  emoteCatalog,
  emoteTune,
  marketOrder,
  mineOf,
  quickEight,
  toggleFav,
  topUsed,
} from "../net/emotes.js";

const count = (n) => Number(n || 0).toLocaleString("en-US");

export const CHIP_ICON = "/art/emotes/chips/inline.png";
export const CHIP_COUNTER = "/art/emotes/chips/counter.png";
// the tail-free bubble, served with the site: the last stand-in when a catalog names
// neither it nor the crowd's
export const LIST_SHELL = "/art/emotes/bubbles/bubble-collection.png";

export const EMOTES_TEXT = {
  button: "Emotes",
  title: "Emotes",
  shopKicker: "EMOTES",
  shopRow: "Emotes",
  shopRowLine: (owned, all) => `${owned} of ${all} yours`,
  balance: (n) => `${count(n)} ${n === 1 ? "chip" : "chips"}`,
  price: (n) => count(n),
  tabs: [
    ["collection", "Collection"],
    ["market", "Shop"],
  ],
  favorites: "Favorites",
  favCount: (n) => `${n} of 8`,
  favHelp: "You send these in a match. Tap one to take it off.",
  more: "More of yours",
  moreHelp: "Tap one to make it a favorite.",
  noMore: "Get more in the Shop.",
  favFull: "You have eight favorites. Take one off first.",
  favLast: "Keep at least one favorite.",
  buyAsk: (name, n) => `Buy ${name} for ${count(n)} chips?`,
  buyLine: "It's yours for good.",
  buy: "BUY",
  bought: (name) => `${name} is yours! Find it in Collection.`,
  card: (name, n) => `${name}, ${count(n)} chips`,
  allBought: "You have every emote. Nice!",
  noChips: "Not enough chips yet. Play a match to earn more.",
  shopShut: "The shop is not open yet.",
  failed: "That did not work. Try again.",
  loading: "Loading...",
  tiers: { beginner: "Beginner", club: "Club", pro: "Pro", flags: "Flags" },
  mostUsed: "Most used",
  mostUsedHere: "Most used here",
  times: (n) => (n === 1 ? "1 time" : `${count(n)} times`),
  crowd: "CROWD",
};
const T = EMOTES_TEXT;

const reduced = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

// The bubble every list draws under a still: the catalog's tail-free one in the
// emote's tier's outline (docs/EMOTES.md), else the plain one, else the crowd's, never
// none. With no emote (an empty favorite's place) the plain one.
export const listShell = (cat, e = null) =>
  (e?.tier ? cat?.tierShells?.[e.tier]?.list : null) ??
  cat?.shells?.list ??
  cat?.shells?.crowd ??
  LIST_SHELL;

// One emote as a list shows it: the bubble, then the still over it, the same 164 by
// 124 box (CSS sizes it; the width and height only give the ratio)
function emoteArt(e, cat, { lazy = true } = {}) {
  const img = (cls, src) =>
    h(`img.${cls}`, {
      src,
      alt: "",
      width: 164,
      height: 124,
      loading: lazy ? "lazy" : null,
      decoding: "async",
      draggable: "false",
    });
  return h(
    "span.emote-art",
    { "aria-hidden": "true" },
    img("emote-shell", listShell(cat, e)),
    img("emote-still", e.still),
  );
}

const chipImg = (cls = "emote-chip") =>
  h(`img.${cls}`, { src: CHIP_ICON, alt: "", width: 14, height: 14 });

// ---------- the button and its picker ----------

// The button goes while something covers the pitch (as the aim's controls go, game.css
// `#ui:has(...)`): a card that dims it (a notice, the lobby, the winner card of a watched
// match, the Backyard), the badge moment, the menu, a sheet, the report card, or a
// replay. The end card leaves the pitch undimmed above it, so the button stays there.
export function coveredByCard(ui) {
  if (!ui) return false;
  if (ui.classList?.contains("replaying")) return true;
  for (const el of ui.children ?? []) {
    const c = el.classList;
    if (!c) continue;
    if (c.contains("scrim") || c.contains("badge-moment")) return true;
    if (c.contains("card-layer"))
      for (const k of el.children ?? [])
        if (
          k.classList?.contains("scrim") &&
          !k.classList.contains("end-scrim")
        )
          return true;
  }
  return false;
}

// Keys on the button or in the picker stay there: the game's keys (Space or Enter
// throws or skips a flight, the arrows aim) listen on the window and must never act
// on a key meant for an emote (docs/CLIENT.md "Emotes"). A key's release stays only
// when its press did: one pressed for the game (an arrow held to aim, Space winding
// a throw) is let go for the game too, wherever the focus is by then.
const ACTIVATE = new Set(["Space", "Enter", "NumpadEnter"]);
const kept = new Set(); // the codes whose press stayed here, until their release
let watching = false;
const keepPress = (e) => {
  kept.add(e.code);
  e.stopPropagation?.();
  // a release that reached the window (the focus moved on) forgets its press
  if (!watching && typeof window !== "undefined") {
    watching = true;
    window.addEventListener("keyup", (u) => kept.delete(u.code));
  }
};
export const keepRelease = (e) => {
  if (!kept.delete(e.code)) return;
  e.stopPropagation?.();
};
const keepKey = (e) => {
  if (ACTIVATE.has(e.code) || e.key === " " || e.key === "Enter") keepPress(e);
};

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
    // never the throw's: a press on it is not the pitch's, and its keys stay here
    this.toggle.addEventListener("keydown", keepKey);
    this.toggle.addEventListener("keyup", keepRelease);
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

  // while something covers the pitch (coveredByCard): no button, no sheet. Never for
  // the aim: the button stays through your own throw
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

  // The picker: the favorites, 4 by 2, in a small panel by the button, nothing else.
  // One tap sends that emote and closes it; a tap anywhere else or Escape closes it.
  async openSheet() {
    if (this.sheet || this.resting()) return;
    const cat = await this.catalog.load();
    if (!cat || this.sheet || this.bar.hidden) return;
    // focus goes back to the button after a key (a click's `detail` is 0), never
    // after a tap: a focused button would take the Space that throws next
    const pick = (id) => (e) => {
      this.close(e?.detail === 0);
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
        emoteArt(e, cat, { lazy: false }),
      );
    };
    const panel = h(
      "div.emote-pop",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-label": T.title,
        "data-test": "emote-picker",
      },
      h(
        "div.emote-grid.emote-quick",
        { "data-test": "emote-quick" },
        quickEight(cat, this.mine()).map(tile),
      ),
    );
    // see-through over the pitch: a tap outside the panel closes it and goes no
    // further (never a throw)
    const scrim = h("div.emote-pop-scrim", panel);
    scrim.addEventListener("pointerdown", (e) => {
      if (e.target === scrim) this.close(false);
    });
    // every key in the picker stays in it (the game's keys listen on the window)
    scrim.addEventListener("keydown", (e) => {
      keepPress(e);
      if (e.key === "Escape") this.close(true);
    });
    scrim.addEventListener("keyup", keepRelease);
    this.sheet = scrim;
    this.ui.append(scrim);
    this.place(panel);
    requestAnimationFrame(() =>
      panel.querySelector(".emote-tile")?.focus({ preventScroll: true }),
    );
  }

  // The panel by the button, kept on the screen and off the throw's controls (the
  // ARC and TILT/SPIN plates, STAND, practice's tray, SKIP, the watcher's camera bar):
  // the button stays through your own aim, so the picker may open over it
  // (placePicker)
  place(panel) {
    const b = this.toggle.getBoundingClientRect?.();
    const u = this.ui.getBoundingClientRect?.();
    if (!b || !u || !u.width) return;
    const rel = (r) => ({
      left: r.left - u.left,
      top: r.top - u.top,
      right: r.right - u.left,
      bottom: r.bottom - u.top,
    });
    const clear = [...(this.ui.querySelectorAll?.(KEEP_CLEAR) ?? [])]
      .map((el) => el.getBoundingClientRect?.())
      .filter((r) => r && r.width > 0 && r.height > 0)
      .map(rel);
    const at = placePicker({
      button: rel(b),
      size: { w: panel.offsetWidth, h: panel.offsetHeight },
      screen: { w: u.width, h: u.height },
      clear,
    });
    panel.style.left = `${Math.round(at.left)}px`;
    panel.style.top = `${Math.round(at.top)}px`;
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

// What the picker keeps clear of: the throw's controls on the screen
export const KEEP_CLEAR = ".plate, .tray, .skip-btn, .cam-bar > *";

// Where the picker goes ({ left, top } in the game layer): the first of under the
// button at its left, above it, beside it on the right, then right of every control at
// the screen's left (a phone held sideways: the ARC and TILT plates under the button),
// that fits on the screen and covers none of `clear` (rects in the layer). With none
// that does, the one that covers the least.
export function placePicker({ button: b, size, screen, clear = [], gap = 6 }) {
  const { w, h: ht } = size;
  const x = (left) => Math.max(gap, Math.min(left, screen.w - w - gap));
  const y = (top) => Math.max(gap, Math.min(top, screen.h - ht - gap));
  const leftSide = clear.filter((r) => r.left < screen.w / 2);
  const pastLeft = Math.max(b.right, ...leftSide.map((r) => r.right)) + gap;
  const tries = [
    { left: x(b.left), top: b.bottom + gap },
    { left: x(b.left), top: b.top - ht - gap },
    { left: b.right + gap, top: y(b.top) },
    { left: pastLeft, top: y(b.top) },
  ];
  const fits = (p) =>
    p.left >= gap - 0.5 &&
    p.top >= gap - 0.5 &&
    p.left + w <= screen.w - gap + 0.5 &&
    p.top + ht <= screen.h - gap + 0.5;
  const overlap = (p) =>
    clear.reduce((sum, r) => {
      const dx =
        Math.min(p.left + w, r.right + gap / 2) -
        Math.max(p.left, r.left - gap / 2);
      const dy =
        Math.min(p.top + ht, r.bottom + gap / 2) -
        Math.max(p.top, r.top - gap / 2);
      return sum + (dx > 0 && dy > 0 ? dx * dy : 0);
    }, 0);
  const good = tries.find((p) => fits(p) && overlap(p) === 0);
  if (good) return good;
  // none is clear: on the screen, the least covered (the first on a tie)
  const shown = tries.map((p) => ({ left: x(p.left), top: y(p.top) }));
  return shown.reduce((best, p) => (overlap(p) < overlap(best) ? p : best));
}

// The favorites, fetched ahead once the account's answer is in: their animations (and
// their sounds while the game's sound is on), and their stills and the bubble warmed so
// the picker opens at once.
export function prefetchQuick(catalog, mine, { sounds = false } = {}) {
  const cat = catalog.current();
  if (!cat) return;
  const ids = quickEight(cat, mine);
  catalog.prefetch(ids, { sounds });
  if (typeof Image !== "function") return;
  const favs = ids.map((id) => cat.byId.get(id)).filter(Boolean);
  const srcs = new Set([
    ...favs.map((e) => listShell(cat, e)),
    ...favs.map((e) => e.still),
  ]);
  for (const src of srcs) {
    if (!src) continue;
    const img = new Image();
    img.decoding = "async";
    img.src = src;
  }
}

// ---------- where emotes play ----------

// Three places over the pitch (art/emotes/review/match.html): near, the bottom of this
// view's side (yours, or the side at the bottom for a watcher); far, the other side;
// crowd, a watcher's. Each shows one emote at a time: a newer one there replaces it.
// The still shows at once, the animation once it is in; with reduced motion the still
// stays for the same time. The sound (with `sound`, the game's src/game/sound.js) is
// fetched with the animation and starts with its first frame (with reduced motion, as
// the still shows), only when it is decoded by then; a newer emote at a place takes its
// sound, a crowd sound plays alone (src/game/emote-sound.js).
export class EmotePlaces {
  constructor({
    catalog = emoteCatalog(),
    reducedMotion = reduced,
    sound = null,
    sounds = null,
  } = {}) {
    this.catalog = catalog;
    this.reducedMotion = reducedMotion;
    this.sounds =
      sounds ?? (sound ? new EmoteSounds({ sound, catalog }) : null);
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
    // its sound, fetched and decoded with the animation; the one before at a player's
    // place goes now (a crowd sound plays on, and this one is skipped if it still does)
    this.sounds?.prepare(e);
    if (place !== "crowd") this.sounds?.stop(place);
    // the one before is replaced: its animation's address goes now
    if (p.url) {
      URL.revokeObjectURL?.(p.url);
      p.url = null;
    }
    // the place's tail, in the emote's tier's outline (docs/EMOTES.md)
    p.shell.src =
      (e.tier ? cat.tierShells?.[e.tier]?.[place] : null) ??
      cat.shells[place] ??
      "";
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
    this.fit(place, p.box);
    const ms = e.ms ?? cat.playMs ?? emoteTune.playMs;
    p.timer = setTimeout(() => this.clear(place, n), ms);
    // reduced motion: the still is the emote's showing, and its sound starts with it
    if (this.reducedMotion()) this.sounds?.start(place, e);
    else {
      this.catalog.art(e).anim.then((url) => {
        if (!url) return;
        if (p.n !== n || p.box.hidden) return URL.revokeObjectURL?.(url);
        const anim = new Image();
        anim.alt = "";
        anim.className = "foreground";
        anim.onload = () => {
          if (p.n !== n || p.box.hidden) return URL.revokeObjectURL?.(url);
          // the animation plays its whole 2.5 s from here, its sound from frame zero
          p.art.replaceWith(anim);
          p.art = anim;
          this.sounds?.start(place, e);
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

  // What an emote at the near or the crowd's place keeps off: the end card, which
  // leaves the pitch undimmed above it (src/ui/end-card.js), and at the near place the
  // throw's plates (ARC, TILT/SPIN: the button stays through your own aim). One that
  // would land on them goes just above the highest, when there is room there; anything
  // else plays where it always does.
  fit(place, box) {
    if (!box.style || place === "far") return;
    box.style.bottom = "";
    box.style.top = "";
    const root = this.el.parentNode;
    const r = box.getBoundingClientRect?.();
    const u = root?.getBoundingClientRect?.();
    if (!r || !u) return;
    const sel =
      place === "near"
        ? ".end-scrim > .end-card, .plate"
        : ".end-scrim > .end-card";
    const hit = [...(root.querySelectorAll?.(sel) ?? [])]
      .map((el) => el.getBoundingClientRect?.())
      .filter(
        (c) =>
          c &&
          c.width > 0 &&
          c.height > 0 &&
          r.left < c.right &&
          r.right > c.left &&
          r.bottom > c.top &&
          r.top < c.bottom,
      );
    if (!hit.length) return;
    const gap = 6;
    const over = Math.min(...hit.map((c) => c.top));
    const top = over - u.top - r.height - gap;
    if (top < gap) return; // no room above: it plays where it is
    if (place === "near")
      box.style.bottom = `${Math.round(u.bottom - over + gap)}px`;
    else box.style.top = `${Math.round(top)}px`;
  }

  // n: the play whose time is up (its sound has ended with it); none: cleared now (a
  // replay's BACK, the match over), its sound faded out at once
  clear(place, n = null) {
    const p = this.places[place];
    if (!p || (n != null && p.n !== n)) return;
    if (n == null) this.sounds?.stop(place);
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
    this.sounds?.destroy();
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

// The shop on the profile: the balance at the top, then two tabs. Collection: the
// favorites (4 a row, eight places, the empty ones shown), then every other emote the
// player owns; a tap puts one in or takes it out of the favorites (at most eight, in
// the order chosen), saved at once. Shop: every emote not owned, in groups by price, 3
// a row, each a card with its price; a tap asks once to buy it.
export function openEmoteShop(
  root,
  {
    api,
    catalog = emoteCatalog(),
    onChanged = null,
    page = true,
    tab = "collection",
    // the new look's Locker tab (src/ui/look/shell.js): no DONE, no history, no slide
    inTab = false,
    onClose = null,
  },
) {
  let cat = null;
  let mine = null; // the api's answer
  let view = tab === "market" ? "market" : "collection";
  let saving = Promise.resolve();
  let wantFav = null; // the newest favorites not yet saved
  const said = h("p.you-said.emote-said", {
    role: "status",
    "data-test": "emote-shop-said",
  });
  const balance = h("p.emote-balance", { "data-test": "emote-shop-balance" });
  const tabs = segBar({
    choices: T.tabs,
    value: view,
    key: "emote-tab",
    label: T.title,
    onPick: (v) => {
      if (v === view) return;
      view = v;
      said.textContent = "";
      draw({ top: true });
    },
  });
  const sheet = youSheet(root, {
    kicker: T.shopKicker,
    test: "emote-shop",
    band: true,
    page,
    ...(inTab ? { tab: true, close: [null, null] } : {}),
    onClose,
    head: [h("div.emote-shop-top", balance, tabs.el), said],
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

  // Drawn again after each change: the list keeps its place, and a tile that had the
  // keyboard's focus gives it to the same emote's tile (or the first) in the new one
  function draw({ top = false } = {}) {
    drawBalance();
    const body = sheet.body;
    const at = top ? 0 : (body.scrollTop ?? 0);
    const focused = document.activeElement;
    const had =
      focused && body.contains?.(focused) ? focused.dataset?.emote : null;
    clear(body);
    if (!cat || !mine) {
      body.append(h("p.you-empty", T.loading));
      return;
    }
    body.append(view === "market" ? market() : collection());
    if (body.scrollTop != null) body.scrollTop = at;
    if (had)
      (
        body.querySelector?.(`[data-emote="${had}"]`) ??
        body.querySelector?.(".emote-tile, .emote-card")
      )?.focus({ preventScroll: true });
  }

  function collection() {
    const { fav, rest } = collectionOrder(cat, mine);
    const tile = (id, on) => {
      const e = cat.byId.get(id);
      return h(
        "button.emote-tile",
        {
          type: "button",
          "aria-label": e.name,
          "aria-pressed": String(on),
          title: e.name,
          "data-emote": id,
          onclick: () => star(id),
        },
        emoteArt(e, cat),
      );
    };
    const slots = Array.from({ length: emoteTune.favMax - fav.length }, () =>
      h(
        "span.emote-slot",
        { "aria-hidden": "true", "data-test": "emote-slot" },
        h("img.emote-shell", {
          src: listShell(cat),
          alt: "",
          width: 164,
          height: 124,
        }),
      ),
    );
    return h(
      "div.emote-collection",
      { "data-test": "emote-collection" },
      sectionHead(T.favorites, T.favCount(fav.length)),
      h("p.you-muted.emote-help", T.favHelp),
      h(
        "div.emote-well",
        h(
          "div.emote-grid.emote-favs",
          { "data-test": "emote-favs" },
          fav.map((id) => tile(id, true)),
          slots,
        ),
      ),
      h("hr.emote-divider"),
      sectionHead(T.more),
      rest.length
        ? [
            h("p.you-muted.emote-help", T.moreHelp),
            h(
              "div.emote-well",
              h(
                "div.emote-grid.emote-owned",
                { "data-test": "emote-owned" },
                rest.map((id) => tile(id, false)),
              ),
            ),
          ]
        : h("p.you-muted.emote-help", T.noMore),
    );
  }

  function market() {
    const groups = marketOrder(cat, mine);
    const have = mine.balance ?? 0;
    const card = (id) => {
      const e = cat.byId.get(id);
      const price = priceOf(e, mine.prices) ?? 0;
      const short = price > have;
      return h(
        "button.emote-card",
        {
          type: "button",
          "aria-label": T.card(e.name, price),
          "data-emote": id,
          "data-short": short ? "1" : null,
          onclick: () => buy(e, price),
        },
        h("span.emote-card-art", emoteArt(e, cat)),
        h("span.emote-name", e.name),
        h("span.emote-price", chipImg(), T.price(price)),
      );
    };
    return h(
      "div.emote-market",
      { "data-test": "emote-market" },
      groups.length
        ? groups.map((g) =>
            h(
              "section.emote-tier",
              { "data-tier": g.tier },
              sectionHead(T.tiers[g.tier]),
              h("div.emote-cards", g.ids.map(card)),
            ),
          )
        : h("p.you-muted.emote-help", T.allBought),
    );
  }

  function star(id) {
    const m = mineOf(cat, mine);
    const next = toggleFav(quickEight(cat, mine), id, m.owned);
    if (next.full) {
      said.textContent = T.favFull;
      return;
    }
    // the last one stays: an empty list is "not chosen" to the api and the picker, which
    // show the free eight for it, so taking the last off would quietly bring them back
    if (!next.fav.length) {
      said.textContent = T.favLast;
      return;
    }
    said.textContent = "";
    wantFav = next.fav;
    mine = { ...mine, fav: wantFav };
    draw();
    // One save at a time, each sending the newest list. An answer to an older list
    // never replaces a newer one the player has chosen since; a save with nothing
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
    said.textContent = "";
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
        said.textContent = T.bought(e.name);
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
// on its bubble with its name and count, 3 a row; null when there are none. Drawn once
// the catalog is in; an emote it does not know is left out, and a section left empty
// goes.
export function mostUsedSection(
  list,
  {
    title = T.mostUsed,
    test = "emotes-most-used",
    catalog = emoteCatalog(),
  } = {},
) {
  if (!topUsed(list, null).length) return null;
  const rows = h("ul.emote-used");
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
          "li.emote-used-item",
          { "data-emote": emote.id },
          h("span.emote-card-art", emoteArt(emote, cat)),
          h("span.emote-name", emote.name),
          h("span.emote-times", T.times(n)),
        ),
      ),
    );
  };
  const cat = catalog.current();
  if (cat) fill(cat);
  else catalog.load().then(fill, () => fill(null));
  return el;
}
