// Typing a name (Throwing Wood 3.0; Jamie, 2026-12-10: players type their own name and
// the name of each pitch they make, and names stay "completely family friendly" with
// nobody reviewing them). Only while /versions.json's `social.typedNames` is on, and only
// for a signed-in player: their own name (the profile card) and a lasting pitch's name
// (the making card). Since web 1.92.0 (the 3.0 polish) the field stands alone, with no
// picker or SHUFFLE beside it.
//
// Two checks, as the player types and when they save:
//   * the engine's shape, live (names.typed, src/game/names.js): length, letters,
//     no links or handles, not the game's own names. It says what to change, in the
//     same words the api uses (TYPED_WORDS, held to backend/api/typed-names.mjs by a
//     test).
//   * the api's verdict, on SAVE or MAKE THE PITCH (backend/api/API.md "Typed names"): a
//     word list and Claude Haiku. A refusal (`bad-name`, with `why`, `suggestions` and
//     `picker`) is said under the field, with up to three family-friendly names close to
//     it as buttons to take; `picker` true (no suggestion passed, the check could not
//     run, or typing is off) calls onPicker when a caller gives one; else the why's
//     words are said under the field.
//
//   const field = typedNameField({ names, kind, text, label, key, onPicker, why })
//   (why: the caller's own words for some why codes, over TYPED_WORDS.why)
//   field.el / field.text (the clean text, or null when it does not pass the shape)
//   field.filled (anything typed)
//   field.check() -> true when the shape passes, else says why and false
//   field.refused(err) -> true when err was a typed name's refusal, now said
//   field.focus()
import { h, button } from "./dom.js";

// The longest typed name (the engine's core/typednames MAX).
export const TYPED_MAX = 24;

// The words. The why codes' words are the api's own (TYPED_WORDS in
// backend/api/typed-names.mjs; tests/ui/typed-name.test.mjs holds them equal).
export const TYPED_WORDS = {
  type: "TYPE A NAME",
  pick: "PICK WITH WORDS",
  placeholder: { player: "Type your name", pitch: "Type a name for the pitch" },
  hint: "Up to 24 letters. Every name is checked to keep the game family friendly.",
  ok: "Looks good. It is checked when you save.",
  suggest: "Try one of these:",
  take: (name) => `Use ${name}`,
  why: {
    short: "That name is too short.",
    long: "That name is too long.",
    handle: "A name cannot be an email or a handle.",
    link: "A name cannot be a link.",
    character: "Use letters, numbers, spaces and ' - . & only.",
    letter: "A name needs a letter.",
    digits: "That is a lot of numbers for a name.",
    punctuation: "Put ' - . & between letters.",
    clean: "Take out the extra spaces.",
    text: "That is not a name.",
    default: "That name is the game's own.",
    bot: "Only bots are bots.",
    staff: "That name sounds like it runs the game.",
    game: "That name sounds like the game itself.",
    house: "That is a house pitch's name.",
    never: "Pick another name.",
    words: "That name is not family friendly.",
    judged: "That name is not family friendly.",
    unavailable: "Names cannot be checked right now. Pick one instead.",
    off: "Pick a name the game makes.",
  },
};
const W = TYPED_WORDS;

export function typedNameField({
  names,
  kind,
  text = "",
  label,
  key,
  onPicker = null,
  why = null,
  // the line under the field while nothing is typed (the profile's own words)
  hint = null,
  placeholder = null,
}) {
  const id = `${key}-typed`;
  const WHY = why ? { ...W.why, ...why } : W.why;
  const input = h("input.typed-name-input", {
    type: "text",
    id,
    maxlength: String(TYPED_MAX),
    autocomplete: "off",
    autocapitalize: "words",
    spellcheck: "false",
    enterkeyhint: "done",
    placeholder: placeholder ?? W.placeholder[kind] ?? "",
    "aria-label": label,
    "aria-describedby": `${id}-said`,
    "data-test": `${key}-typed`,
  });
  input.value = typeof text === "string" ? text : "";
  const said = h("p.opt-note.typed-name-said", {
    id: `${id}-said`,
    role: "status",
    "data-test": `${key}-typed-said`,
  });
  const chips = h("div.typed-name-chips", {
    "data-test": `${key}-typed-chips`,
    hidden: true,
  });
  const el = h(
    "div.typed-name",
    { "data-test": `${key}-typed-field` },
    input,
    said,
    chips,
  );

  // The engine's answer for what is in the box: { ok, text, why } or null (no engine
  // that types, or nothing typed yet).
  const shape = () => {
    const v = input.value;
    if (!v.trim()) return null;
    return names.typed(kind, v);
  };
  function live() {
    chips.hidden = true;
    chips.replaceChildren();
    const r = shape();
    if (!r) said.textContent = hint ?? W.hint;
    else if (r.ok) said.textContent = W.ok;
    else said.textContent = WHY[r.why] ?? WHY.never;
  }
  input.addEventListener("input", live);

  function suggest(list) {
    const good = (Array.isArray(list) ? list : [])
      .filter((n) => typeof n === "string" && n)
      .slice(0, 3);
    chips.replaceChildren(
      ...(good.length ? [h("span.typed-name-try", W.suggest)] : []),
      ...good.map((n) =>
        button(
          n,
          () => {
            input.value = n;
            live();
            input.focus();
          },
          "small",
          { "aria-label": W.take(n), "data-test": `${key}-typed-chip` },
        ),
      ),
    );
    chips.hidden = good.length === 0;
  }

  live();
  return {
    el,
    get filled() {
      return !!input.value.trim();
    },
    get text() {
      const r = shape();
      return r?.ok ? r.text : null;
    },
    check() {
      const r = shape();
      if (r?.ok) return true;
      said.textContent = r ? (WHY[r.why] ?? WHY.never) : WHY.short;
      input.focus();
      return false;
    },
    refused(err) {
      if (err?.code !== "bad-name" || typeof err.body?.why !== "string")
        return false;
      said.textContent =
        WHY[err.body.why] ??
        (typeof err.message === "string" ? err.message : WHY.never);
      suggest(err.body.suggestions);
      if (err.body.picker === true) onPicker?.();
      return true;
    },
    focus: () => input.focus(),
  };
}
