// HOLLER on a shared pitch (2.1.2, the design's Hollers board; docs/MULTIPLAYER.md
// "Being there"). Three parts, none of them ever over the throw:
//
//   HollerBar   the HOLLER button, and one sheet from the bottom with every holler: the
//               emoji on top, then each group's phrases in a row (no tabs). It is never
//               open while you aim (`quiet`), so it never has to keep clear of the meter.
//   MomentRow   after a throw lands, three hollers that fit what it did ("NICE STICK!",
//               🔥, "WOOD ON WOOD!") and MORE, for four seconds, for everyone but the
//               next thrower. A tap sends one and the row goes.
//   HollerPops  a holler pops from the sender's name at the top of the screen; an emoji
//               floats up and fades. No list under the rail.
//
// Only items of src/net/hollers.json ever reach these: { phrase } or { emoji }.
import { h, button } from "./dom.js";
import { HOLLER_GROUPS, HOLLER_EMOJI } from "../net/hollers.js";

export const HOLLER_TEXT = {
  holler: "HOLLER",
  title: "Holler",
  close: "CLOSE",
  more: "MORE",
};
const T = HOLLER_TEXT;

export const hollerTune = {
  momentMs: 4000, // the moment row's time
  popMs: 2600, // a holler's time at the top
  pops: 4, // at most this many at once
};

const itemButton = (item, onclick, cls = "") =>
  item.emoji
    ? h(
        `button.holler-btn.holler-e${cls}`,
        {
          type: "button",
          "data-shout-e": item.emoji,
          "aria-label": `Holler ${item.emoji}`,
          onclick,
        },
        item.emoji,
      )
    : h(
        `button.holler-btn.holler-w${cls}`,
        { type: "button", "data-shout": item.phrase, onclick },
        item.phrase,
      );

// The HOLLER button and its sheet. opts: { ui, send(item) }.
export class HollerBar {
  constructor({ ui, send }) {
    this.ui = ui;
    this.send = send;
    this.quieted = false;
    this.hiddenBy = false;
    this.toggle = button(T.holler, () => this.openSheet(), "small", {
      "aria-haspopup": "dialog",
      "data-test": "shout",
    });
    this.bar = h("div.shout-bar", { hidden: true }, this.toggle);
    this.sheet = null;
  }

  get open() {
    return !!this.sheet;
  }

  openSheet() {
    if (this.sheet) return;
    const pick = (item) => () => {
      this.close(true);
      this.send(item);
    };
    const body = h(
      "div.holler-sheet",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-label": T.title,
        "data-test": "holler-panel",
      },
      h(
        "div.holler-head",
        h("h2.display", T.title),
        button(T.close, () => this.close(true), "quiet small", {
          "data-test": "holler-close",
        }),
      ),
      h(
        "div.holler-emoji",
        { role: "group", "aria-label": "Emoji" },
        HOLLER_EMOJI.map((e) => itemButton({ emoji: e }, pick({ emoji: e }))),
      ),
      HOLLER_GROUPS.map((g) =>
        h(
          "section.holler-group",
          { "data-group": g.id },
          h("p.opt-label", g.name.toUpperCase()),
          h(
            "div.holler-phrases",
            g.phrases.map((w) =>
              itemButton({ phrase: w }, pick({ phrase: w })),
            ),
          ),
        ),
      ),
    );
    const scrim = h("div.scrim.holler-scrim", body);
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
      body.querySelector(".holler-btn")?.focus({ preventScroll: true }),
    );
  }

  close(refocus) {
    if (!this.sheet) return;
    this.sheet.remove();
    this.sheet = null;
    if (refocus && this.toggle.isConnected && !this.bar.hidden)
      this.toggle.focus({ preventScroll: true });
  }

  // not shown at all (an observer, a refused engine, Hollers off)
  hide(on) {
    this.hiddenBy = on;
    this.sync();
  }

  // while this browser aims: no HOLLER, no sheet
  quiet(on) {
    if (on === this.quieted) return;
    this.quieted = on;
    this.sync();
  }

  sync() {
    const off = this.hiddenBy || this.quieted;
    this.bar.hidden = off;
    if (off) this.close(false);
  }

  destroy() {
    this.close(false);
  }
}

// The moment row. opts: { send(item), more() }.
export class MomentRow {
  constructor({ send, more }) {
    this.send = send;
    this.more = more;
    this.timer = 0;
    this.el = h("div.moment-row", {
      hidden: true,
      role: "group",
      "aria-label": "Holler",
      "data-test": "moment-row",
    });
  }

  get shown() {
    return !this.el.hidden;
  }

  // { kicker, items: [{ phrase } | { emoji }] }
  show({ kicker, items }) {
    clearTimeout(this.timer);
    const pick = (item) => () => {
      this.hide();
      this.send(item);
    };
    const bar = h("span.moment-bar", h("span.moment-fill"));
    this.el.replaceChildren(
      h("p.moment-kicker", { "data-test": "moment-kicker" }, kicker),
      h(
        "div.moment-items",
        items.map((it) => itemButton(it, pick(it), ".moment-btn")),
        button(
          T.more,
          () => {
            this.hide();
            this.more();
          },
          "quiet small",
          { "data-test": "moment-more" },
        ),
      ),
      bar,
    );
    this.el.hidden = false;
    // the bar runs down over the row's time
    const fill = bar.firstChild;
    fill.style.transitionDuration = `${hollerTune.momentMs}ms`;
    requestAnimationFrame(() => {
      fill.style.width = "0%";
    });
    this.timer = setTimeout(() => this.hide(), hollerTune.momentMs);
  }

  hide() {
    clearTimeout(this.timer);
    this.el.hidden = true;
    this.el.replaceChildren();
  }
}

// Hollers at the top: each pops with its sender's name; an emoji floats up.
export class HollerPops {
  constructor() {
    this.el = h("div.holler-pops", { "aria-live": "polite" });
  }

  pop(from, name, { phrase, emoji }) {
    const li = h(
      "div.shout",
      { "data-from": from, ...(emoji ? { "data-emoji": "" } : {}) },
      h("span.shout-name", name),
      emoji
        ? h("span.shout-emoji", { role: "img", "aria-label": emoji }, emoji)
        : h("span.shout-word", phrase),
    );
    this.el.append(li);
    while (this.el.children.length > hollerTune.pops)
      this.el.firstChild.remove();
    setTimeout(() => li.remove(), hollerTune.popMs);
    if (emoji) {
      const f = h("span.holler-float", { "aria-hidden": "true" }, emoji);
      f.style.left = `${30 + Math.random() * 40}%`;
      this.el.append(f);
      setTimeout(() => f.remove(), hollerTune.popMs);
    }
    return li;
  }
}
