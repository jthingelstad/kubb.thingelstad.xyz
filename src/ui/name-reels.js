// The name builder as reels (Throwing Wood 2.1; the plan's "A more fun name builder",
// Jamie, 2026-12-08; the engine's docs/NAMES.md section 12 "Reels" and docs/SESSION.md
// "Names"). Shown only while socialOn("accounts") and socialOn("names")
// (src/net/social.js), where the name row has its word steppers: Settings' name row and
// the player card's. With either off, those rows are the name row as before
// (src/ui/name-row.js), unchanged.
//
//   the name as it reads, then a reel per word, like a slot machine: a team's "The" is
//   text, not a reel. Tap a reel to spin that word alone; HOLD keeps a word while the
//   others spin. Words from: every word, or one theme's (Wood, Weather, Animals, The
//   pitch, Old kings). SPIN turns every reel not held; SURPRISE ME makes a whole new
//   name, of any shape, and lets go of every hold.
//
// Every turn is the engine's names.spin, from a seed this browser draws (crypto, through
// the names door), so every name it gives is one the engine's check takes. Every control
// is a native button with a label a screen reader says ("Spin the first word, Mossy",
// "Hold Mossy", pressed or not), 48 px to a finger; the name is announced (aria-live)
// when it changes. The same interface as nameRow:
//
//   const row = nameReels({ names, kind, text, label, onChange, key })
//   row.el / row.text / row.set(text)
//
//   nameBuilder(opts)   the reels where the switch is on and the row has steppers (the
//                       engine has the reels: 2.1.0 on), else nameRow(opts)
import { h, button } from "./dom.js";
import { nameRow } from "./name-row.js";
import { socialOn } from "../net/social.js";

// The words, in one place (docs/SYSTEM.md "Words", name reels).
export const REEL_TEXT = {
  spin: "SPIN",
  surprise: "SURPRISE ME",
  hold: "HOLD",
  held: "HELD",
  from: "Words from",
  every: "Every word",
  spinOne: (ord, word) => `Spin the ${ord} word, ${word}`,
  holdOne: (word) => `Hold ${word}`,
};

const SLOT_WORDS = ["first", "second", "third"];
// how long a reel that changed shows its turn (none with reduced motion: CSS)
const SPUN_MS = 360;

const lower = (label) =>
  /^Team /.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);

export function nameBuilder(opts) {
  if (
    opts.steppers &&
    socialOn("accounts") &&
    socialOn("names") &&
    opts.names?.themes?.().length > 0
  )
    return nameReels(opts);
  return nameRow(opts);
}

export function nameReels({
  names,
  kind = "player",
  text,
  label = "Your name",
  onChange = null,
  key = "name",
}) {
  let state = names.parts(kind, text);
  if (!state?.parts) state = names.spin(kind, { surprise: true });
  let held = new Set();
  let theme = null;
  let spun = [];

  const shown = h("span.name-text", { "data-test": `${key}-text` });
  const live = h("span.visually-hidden", { "aria-live": "polite" });
  const reels = h("div.reels", { "data-test": `${key}-reels` });
  const themes = h("div.reel-themes", {
    role: "group",
    "aria-label": REEL_TEXT.from,
  });
  const spinAll = button(REEL_TEXT.spin, () => turn({}), "", {
    "data-test": `${key}-spin`,
    "aria-label": `Spin ${lower(label)}`,
  });
  const surprise = button(
    REEL_TEXT.surprise,
    () => turn({ surprise: true }),
    "",
    { "data-test": `${key}-surprise` },
  );
  const el = h(
    "div.name-row.name-reels",
    { role: "group", "aria-label": label, "data-test": key },
    h("div.name-head", shown),
    reels,
    h(
      "div.reel-from",
      h("span.opt-label", { "aria-hidden": "true" }, REEL_TEXT.from),
      themes,
    ),
    h("div.reel-actions", spinAll, surprise),
    live,
  );

  // the slots a spin may change: those not held (a team's "The" is never a slot)
  const slots = () => state.parts.words.map((_, i) => i);

  // one turn: spin the open reels (or only `only`), or a whole new name
  function turn({ only = null, surprise: whole = false }) {
    const lock = whole
      ? []
      : only != null
        ? slots().filter((i) => i !== only)
        : [...held];
    if (!whole && lock.length >= slots().length) return;
    let r = null;
    // a turn always changes something: a reel can land on the word it showed
    for (let i = 0; i < 5; i++) {
      r = names.spin(kind, {
        parts: whole ? null : state.parts,
        lock,
        theme,
        surprise: whole,
      });
      if (r?.parts && r.text !== state.text) break;
    }
    if (!r?.parts) return;
    if (whole) held = new Set();
    spun = r.spun ?? [];
    state = r;
    draw(true);
    onChange?.(state.text);
    if (only != null)
      el.querySelector(`[data-test="${key}-reel-${only}"]`)?.focus();
  }

  function hold(slot) {
    if (held.has(slot)) held.delete(slot);
    else held.add(slot);
    draw(false);
    el.querySelector(`[data-test="${key}-hold-${slot}"]`)?.focus();
  }

  function pickTheme(id) {
    theme = id;
    drawThemes();
    el.querySelector(`[data-test="${key}-theme-${id ?? "every"}"]`)?.focus();
  }

  function drawThemes() {
    const chip = (id, name) =>
      h(
        "button.reel-theme",
        {
          type: "button",
          "aria-pressed": String(theme === id),
          "data-test": `${key}-theme-${id ?? "every"}`,
          onclick: () => pickTheme(id),
        },
        name,
      );
    themes.replaceChildren(
      chip(null, REEL_TEXT.every),
      ...names.themes().map((t) => chip(t.id, t.name)),
    );
  }

  function draw(announce) {
    shown.textContent = state.text;
    if (announce) live.textContent = `${label}: ${state.text}`;
    const nodes = [];
    for (const reel of state.reels ?? []) {
      if (reel.slot == null) {
        nodes.push(h("span.name-prefix", reel.word));
        continue;
      }
      const slot = reel.slot;
      const ord = SLOT_WORDS[slot] ?? `word ${slot + 1}`;
      const on = held.has(slot);
      nodes.push(
        h(
          `div.reel${spun.includes(slot) && announce ? ".reel-spun" : ""}`,
          { role: "group", "aria-label": `${ord} word` },
          h(
            "button.reel-word",
            {
              type: "button",
              "aria-label": REEL_TEXT.spinOne(ord, reel.word),
              "data-test": `${key}-reel-${slot}`,
              onclick: () => turn({ only: slot }),
            },
            reel.word,
          ),
          h(
            "button.reel-hold",
            {
              type: "button",
              "aria-pressed": String(on),
              "aria-label": REEL_TEXT.holdOne(reel.word),
              "data-test": `${key}-hold-${slot}`,
              onclick: () => hold(slot),
            },
            on ? REEL_TEXT.held : REEL_TEXT.hold,
          ),
        ),
      );
    }
    reels.replaceChildren(...nodes);
    spinAll.disabled = held.size >= slots().length;
    if (announce && spun.length)
      setTimeout(() => {
        for (const n of reels.querySelectorAll(".reel-spun"))
          n.classList.remove("reel-spun");
      }, SPUN_MS);
  }

  drawThemes();
  draw(false);
  return {
    el,
    get text() {
      return state.text;
    },
    set(t) {
      if (t === state.text) return;
      const r = names.parts(kind, t);
      if (!r?.parts) return;
      state = r;
      held = new Set();
      spun = [];
      draw(false);
    },
  };
}
