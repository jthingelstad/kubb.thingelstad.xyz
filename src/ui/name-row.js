// Names nobody types (the engine's docs/NAMES.md; the owner, 2026-11-21: no typed name
// anywhere), picked with word buttons (Throwing Wood 2.1.2, the canvas's Names board,
// option A; Jamie, 2026-12-09). A name is words from the engine's lists, and those
// lists are the safety policy; what changed is how a player chooses them:
//
//   namePicker   the picker itself (Settings' name row, the profile): the name as it
//                reads; a button per word showing the word, which opens a sheet of
//                every word that slot can take, grouped by theme (the engine's
//                names.choices with the themes' words, and names.themes for the
//                headings: the same words the site serves as /names-words.json, from
//                this page's own engine, so it works offline); under the words four
//                whole names to take, with SHUFFLE THESE right under them. Nothing
//                to hold: choosing one word leaves the others alone.
//   nameRow      the name where it is used (the solo card, the lobby's "You are" and
//                team names, the welcome card, the share card): the name and CHANGE,
//                which opens the picker over the card, with CANCEL and SAVE.
//
// A team's "The ___" shows its "The" as text. Pairs on the engine's never list are
// never offered (names.choices leaves out any word that makes no name with the
// others). Every control is a native button with words a screen reader says; the name
// is announced (aria-live) when it changes. SPIN, SURPRISE ME, HOLD, HELD, "Words
// from" and the steppers are gone.
//
//   const row = namePicker({ names, kind, text, label, onChange, key })
//   const row = nameRow({ names, kind, text, label, onChange, key })
//   row.el / row.text / row.set(text)
//
//   nameBuilder(opts)   namePicker: what Settings and the profile use
import { h, button } from "./dom.js";

// The widest a name and a word are drawn, in CSS px: a name's text at NAME_FIT.text
// (the display face at 24 px, .name-text), each word button's at NAME_FIT.word
// (.name-word). Both are measured against every name the engine can make (names.all)
// by tests/game/names-fit-client.test.mjs, so no name is ever cut. The iPhone keeps
// the same two numbers.
export const NAME_FIT = { text: 200, word: 120 };

// The words, in one place (docs/SYSTEM.md "Words", names).
export const NAME_TEXT = {
  tapWord: "Tap a word to choose another.",
  orTake: "Or take one of these",
  shuffle: "SHUFFLE THESE",
  change: "CHANGE",
  cancel: "CANCEL",
  save: "SAVE",
  done: "DONE",
  classic: "Classic",
  yourName: (label, text) => `${label}: ${text}`,
  // what a slot's list is, by the engine's list names
  slot: { adjectives: "Describing word", woods: "Tree", teams: "Team word" },
  choose: {
    adjectives: "Choose a describing word",
    woods: "Choose a tree",
    teams: "Choose a team word",
  },
  chooseWord: (what, word) => `${what}: ${word}. Choose another`,
};

// how many whole names to offer under the words
export const SUGGESTIONS = 4;

const lower = (label) =>
  /^Team /.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);

function shapeOf(names, kind, id) {
  const w = (names._words ??= names.words());
  return w.shapes?.[kind]?.find((s) => s.id === id) ?? null;
}

// Every word slot `slot` can take with the other words as they are, grouped: the
// classic words first, then each theme's, by the engine's own lists. [{ name, words }]
export function wordGroups(names, kind, parts, slot) {
  const shape = shapeOf(names, kind, parts.shape);
  const list = shape?.slots?.[slot] ?? null;
  let words;
  try {
    words = names.call("choices", { kind, parts, slot, whole: true }).words;
  } catch {
    words = names.choices(kind, parts, slot); // an engine before 2.1.0
  }
  let themes = names._themeLists;
  if (themes === undefined) {
    try {
      themes = names.call("themes", {}).themes ?? [];
    } catch {
      themes = []; // an engine before 2.1.0: the classic words alone
    }
    names._themeLists = themes;
  }
  const groups = [{ name: NAME_TEXT.classic, words: [] }];
  const byTheme = themes.map((t) => {
    const g = { name: t.name, words: [], set: new Set(t.lists?.[list] ?? []) };
    groups.push(g);
    return g;
  });
  for (const w of words ?? []) {
    const g = byTheme.find((t) => t.set.has(w)) ?? groups[0];
    g.words.push(w);
  }
  return groups
    .filter((g) => g.words.length)
    .map(({ name, words }) => ({ name, words }));
}

// `n` different whole names, none of them `not`, from the engine's own draw (the
// themes' words too), so every one is a name the engine's check takes.
export function suggestions(names, kind, not = null, n = SUGGESTIONS) {
  const out = [];
  for (let i = 0; out.length < n && i < n * 6; i++) {
    const r = drawName(names, kind);
    if (r?.text && r.text !== not && !out.some((s) => s.text === r.text))
      out.push({ text: r.text, parts: r.parts });
  }
  return out;
}

// A sheet over everything under `root`: modal, Escape and a tap outside close it, and
// the keyboard goes back where it was.
function sheet(root, body, { onClose = null, test = null } = {}) {
  const opener = document.activeElement;
  const scrim = h("div.scrim.name-scrim", test ? { "data-test": test } : {});
  scrim.append(body);
  let closed = false;
  const quieted = [...root.children].filter((el) => !el.inert);
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    onClose?.();
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    body
      .querySelector("[aria-pressed=true], [data-default]")
      ?.focus({ preventScroll: true }),
  );
  return { close };
}

// one whole name from the engine's draw: names.spin (2.1.0 on, the themes' words too),
// else names.roll (an engine before it, the classic words)
function drawName(names, kind) {
  try {
    return names.spin(kind, { surprise: true });
  } catch {
    return names.roll(kind);
  }
}

const rootOf = (el) =>
  el.closest?.("#ui") ?? document.getElementById("ui") ?? document.body;

export function namePicker({
  names,
  kind = "player",
  text,
  label = "Your name",
  onChange = null,
  key = "name",
}) {
  let parts = names.valid(kind, text).parts ?? drawName(names, kind).parts;
  let current = text;
  let offered = [];

  const shown = h("span.name-text", { "data-test": `${key}-text` });
  const live = h("span.visually-hidden", { "aria-live": "polite" });
  const words = h("div.name-words", { "data-test": `${key}-words` });
  const offers = h("div.name-suggest", {
    role: "group",
    "aria-label": NAME_TEXT.orTake,
    "data-test": `${key}-suggest`,
  });
  const shuffle = button(NAME_TEXT.shuffle, () => reshuffle(true), "small", {
    "data-test": `${key}-shuffle`,
    "aria-label": `Shuffle the names to take for ${lower(label)}`,
  });
  const el = h(
    "div.name-row.name-picker",
    { role: "group", "aria-label": label, "data-test": key },
    h("div.name-head", shown),
    words,
    h("p.opt-note.name-tap", NAME_TEXT.tapWord),
    h("p.opt-label.name-or", { "aria-hidden": "true" }, NAME_TEXT.orTake),
    offers,
    h("div.name-shuffle", shuffle),
    live,
  );

  const make = (p) => names.call("make", { kind, parts: p }).text ?? null;

  function take(p, announce = true) {
    parts = p;
    current = make(parts) ?? current;
    draw(announce);
    onChange?.(current);
  }

  function drawWords() {
    const shape = shapeOf(names, kind, parts.shape);
    const nodes = [];
    if (shape?.prefix) nodes.push(h("span.name-prefix", shape.prefix));
    parts.words.forEach((word, slot) => {
      const list = shape?.slots?.[slot];
      const what = NAME_TEXT.slot[list] ?? `Word ${slot + 1}`;
      nodes.push(
        h(
          "div.name-word-box",
          h("span.name-word-what", { "aria-hidden": "true" }, what),
          h(
            "button.name-word",
            {
              type: "button",
              "aria-haspopup": "dialog",
              "aria-label": NAME_TEXT.chooseWord(what, word),
              "data-test": `${key}-word-${slot}`,
              onclick: () => openWords(slot),
            },
            word,
          ),
        ),
      );
    });
    words.replaceChildren(...nodes);
  }

  function drawOffers() {
    offers.replaceChildren(
      ...offered.map((s, i) =>
        h(
          "button.name-suggestion",
          {
            type: "button",
            "aria-pressed": String(s.text === current),
            "data-test": `${key}-suggest-${i}`,
            onclick: () => {
              take(s.parts);
              el.querySelector(`[data-test="${key}-suggest-${i}"]`)?.focus();
            },
          },
          s.text,
        ),
      ),
    );
  }

  function draw(announce) {
    current = make(parts) ?? current;
    shown.textContent = current;
    if (announce) live.textContent = NAME_TEXT.yourName(label, current);
    drawWords();
    drawOffers();
  }

  function reshuffle(focus) {
    offered = suggestions(names, kind, current);
    drawOffers();
    if (focus) shuffle.focus();
  }

  // the sheet of every word one slot can take, by theme
  function openWords(slot) {
    const shape = shapeOf(names, kind, parts.shape);
    const list = shape?.slots?.[slot];
    const title = NAME_TEXT.choose[list] ?? `Choose word ${slot + 1}`;
    const titleId = `${key}-sheet-title`;
    let s = null;
    const pick = (w) => {
      const p = { shape: parts.shape, words: parts.words.slice() };
      p.words[slot] = w;
      // the name first, then the sheet goes and the focus lands on the new word
      if (make(p)) take(p);
      s?.close();
    };
    const groups = wordGroups(names, kind, parts, slot).map((g) =>
      h(
        "section.name-group",
        h("h3.opt-label.name-group-title", g.name),
        h(
          "div.name-group-words",
          g.words.map((w) =>
            h(
              "button.name-choice",
              {
                type: "button",
                "aria-pressed": String(w === parts.words[slot]),
                "data-test": `${key}-choice`,
                "data-word": w,
                onclick: () => pick(w),
              },
              w,
            ),
          ),
        ),
      ),
    );
    const body = h(
      "div.card.name-sheet",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": titleId,
        "data-test": `${key}-sheet`,
      },
      h(
        "div.name-sheet-head",
        h("h2.display", { id: titleId }, title),
        button(NAME_TEXT.done, () => s?.close(), "quiet small", {
          "data-test": `${key}-sheet-done`,
        }),
      ),
      h("p.name-sheet-now", NAME_TEXT.yourName(label, current)),
      h("div.name-groups", groups),
    );
    s = sheet(rootOf(el), body, {
      onClose: () =>
        el.querySelector(`[data-test="${key}-word-${slot}"]`)?.focus(),
    });
  }

  reshuffle(false);
  draw(false);
  return {
    el,
    get text() {
      return current;
    },
    set(t) {
      if (t === current) return;
      const v = names.valid(kind, t);
      if (!v.parts) return;
      parts = v.parts;
      draw(false);
    },
  };
}

export const nameBuilder = (opts) => namePicker(opts);

// The name where it is used: the name and CHANGE, which opens the picker over the card
// (CANCEL keeps the name; SAVE takes the picked one).
export function nameRow({
  names,
  kind = "player",
  text,
  label = "Your name",
  onChange = null,
  key = "name",
}) {
  let current = names.valid(kind, text).parts
    ? text
    : drawName(names, kind).text;
  const shown = h("span.name-text", { "data-test": `${key}-text` });
  const live = h("span.visually-hidden", { "aria-live": "polite" });
  const change = button(NAME_TEXT.change, () => open(), "", {
    "data-test": `${key}-change`,
    "aria-haspopup": "dialog",
    // "Change your name", "Change Team A's name"
    "aria-label": `Change ${lower(label)}`,
  });
  const el = h(
    "div.name-row.name-row-short",
    { role: "group", "aria-label": label, "data-test": key },
    h("div.name-head", shown, change),
    live,
  );
  const draw = (announce) => {
    shown.textContent = current;
    if (announce) live.textContent = NAME_TEXT.yourName(label, current);
  };

  function open() {
    let picked = current;
    const picker = namePicker({
      names,
      kind,
      text: current,
      label,
      key: `${key}-pick`,
      onChange: (t) => {
        picked = t;
      },
    });
    const titleId = `${key}-pick-title`;
    let s = null;
    const body = h(
      "div.card.name-sheet",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": titleId,
        "data-test": `${key}-pick-card`,
      },
      h("h2.display", { id: titleId }, label),
      picker.el,
      h(
        "div.card-foot",
        button(NAME_TEXT.cancel, () => s?.close(), "quiet", {
          "data-test": `${key}-pick-cancel`,
        }),
        button(
          NAME_TEXT.save,
          () => {
            s?.close();
            if (picked === current) return;
            current = picked;
            draw(true);
            onChange?.(current);
          },
          "go",
          { "data-default": true, "data-test": `${key}-pick-save` },
        ),
      ),
    );
    s = sheet(rootOf(el), body, { test: `${key}-pick-scrim` });
  }

  draw(false);
  return {
    el,
    get text() {
      return current;
    },
    set(t) {
      if (t === current || !names.valid(kind, t).parts) return;
      current = t;
      draw(false);
    },
  };
}
