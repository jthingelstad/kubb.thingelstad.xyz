// Making a pitch (2.1.2; Jamie, 2026-12-10: "the pitch and the game are different. The
// pitch is the scene, its mode, a possible PIN code. Those are not changeable. A game
// (progressive open, auto Kubb raise) are per game and changeable by the players.").
//
// The card the maker of a new pitch sees once, over the pitch, before its lobby: the
// scene (the grouped tiles, as the scene picker draws them), the pitch's name spun from
// the scene's words (SHUFFLE), who can find it (Invite only, Open, or Open, nearby: the
// listing for Pitches near me, which needs a signed-in maker and where the pitch is: USE
// MY LOCATION or a town), and an optional PIN. MAKE THE PITCH writes them, and the lobby
// then shows them without a way to change them. The game's options stay in the lobby.
//
//   makePitchCard({ choices, scene, mode, game, nearby, signedIn, name, places, locate,
//                   onPreview, onMake, onCancel })
//     -> { el, close() }
//
// name(scene, parts|null) -> { name, parts } or null (null: no names, no Name row).
// nearby: whether Open, nearby is offered at all (the `pitches` switch and an api).
// pin: whether the connection can set a PIN (protocol revision 3); false, no PIN step.
// onMake({ scene, mode, name, pin, point }) is awaited: a throw with an api `code` is
// said in the card (MAKE_WORDS.errors, else FIND_WORDS.placeWords), and the card stays
// to try again.
//
// Two kinds of pitch (3.0; Jamie, 2026-12-10). A signed-in maker makes a lasting pitch:
// every choice above. A guest starts a Quick Pitch, at once, with no sign-in: the scene
// only; it is Invite only, never listed, with no place and no PIN. The card says so and
// offers SIGN IN: onSignIn(scene) opens the sign-in sheet and, once signed in, the
// caller shows the card again for a lasting pitch, on the scene picked. With accounts
// off (no onSignIn) the card asks every choice it can, as before.
//
// Typing the name (3.0, socialOn("typedNames")): a lasting pitch's maker may type its
// name instead of SHUFFLE (`typed` true and `names`, the engine's names door; the field
// is src/ui/typed-name.js). The api judges it on MAKE THE PITCH; a refusal is said under
// the field with its suggestions, or sends the maker back to SHUFFLE. A Quick Pitch's
// name is always the scene's words.
import { h, button } from "./dom.js";
import { typedNameField, TYPED_WORDS } from "./typed-name.js";
import { segBar } from "./seg.js";
import { sceneTiles } from "./scene-tiles.js";
import { citySearch } from "./account.js";
import { isPin, PIN_WORDS } from "./pin.js";
import { FIND_WORDS as W } from "../net/finding.js";
import { VISIBILITY } from "./pitch-place.js";
import { locate as deviceLocation } from "../net/where.js";

export const MAKE_WORDS = {
  kicker: "NEW PITCH",
  title: "Make your pitch",
  lead: "Pick these once. They stay with the pitch. The game's options are in the lobby.",
  scene: "Scene",
  name: "Name",
  shuffle: "SHUFFLE",
  mode: W.visTitle,
  pin: PIN_WORDS.rowTitle,
  optional: PIN_WORDS.optional,
  pinNote:
    "Leave it empty and anyone with the link gets in. With four numbers here, anyone new needs the link and the PIN.",
  badPin: "A PIN is four numbers. Or leave it empty.",
  make: "MAKE THE PITCH",
  making: "MAKING…",
  cancel: "CANCEL",
  failed: "Could not reach the server. Check the connection and try again.",
  quick: "Quick Pitch",
  quickNote:
    "For the friends you send the link to. It ends a day after everyone leaves. Sign in to make a pitch that lasts: open to others, nearby, or with a PIN.",
  signIn: "SIGN IN",
  notSignedIn: "Not signed in. You can still start a Quick Pitch.",
  // the api's answers to MAKE THE PITCH (3.0, POST pitches) the card says itself
  errors: {
    "make-signed-out": "You were signed out. Sign in again to make this pitch.",
    "make-failed": "Couldn't make the pitch. Try again.",
    "bad-pin": "A PIN is four numbers. Or leave it empty.",
    "slow-down":
      "Lots of new pitches from here just now. Wait a while and try again.",
  },
};
const M = MAKE_WORDS;

export function makePitchCard({
  choices,
  scene = "day",
  mode = "invite",
  game = null,
  nearby = false,
  signedIn = false,
  pin: pinOffered = true,
  onSignIn = null,
  name = null,
  typed = false,
  names = null,
  places = null,
  locate = deviceLocation,
  onPreview = null,
  onMake,
  onCancel,
}) {
  let picked = choices.some(([v]) => v === scene) ? scene : choices[0][0];
  const modes = nearby
    ? VISIBILITY
    : VISIBILITY.filter(([v]) => v !== "nearby");
  // a guest's pitch is a Quick Pitch: Invite only, no PIN, nothing listed
  const quick = !signedIn && !!onSignIn;
  let chosen = !quick && modes.some(([v]) => v === mode) ? mode : "invite";
  let named = name?.(picked, null) ?? null;
  let point = null;

  const said = h("p.make-said", {
    role: "status",
    "data-test": "make-pitch-said",
  });

  // the scene first: the grouped tiles and the picked scene's line
  const tiles = sceneTiles({
    choices,
    value: picked,
    game,
    grouped: true,
    labelledBy: "make-scene-label",
    test: "make-pitch-scene",
    onPick: (v) => {
      picked = v;
      // the name is the scene's words: a new scene, a new name
      named = name?.(v, null) ?? named;
      drawName();
      onPreview?.(v);
    },
  });
  picked = tiles.value();

  const nameText = h("span.make-pitch-name", {
    "data-test": "make-pitch-name",
  });
  const shuffle = button(
    M.shuffle,
    () => {
      named = name(picked, named?.parts ?? null) ?? named;
      drawName();
    },
    "small quiet",
    { "data-test": "make-pitch-shuffle" },
  );
  // typing the name: a lasting pitch only
  let typing = false;
  const field =
    name && typed && names && !quick
      ? typedNameField({
          names,
          kind: "pitch",
          label: M.name,
          key: "make-pitch-name",
          onPicker: () => showTyping(false),
        })
      : null;
  const swap = field
    ? button("", () => showTyping(!typing), "small quiet", {
        "data-test": "make-pitch-name-swap",
      })
    : null;
  function showTyping(on) {
    if (!field) return;
    typing = !!on;
    nameText.hidden = typing;
    shuffle.hidden = typing;
    field.el.hidden = !typing;
    swap.textContent = typing ? TYPED_WORDS.pick : TYPED_WORDS.type;
    if (typing) field.focus();
  }
  const nameRow = name
    ? h(
        "div.opt.make-pitch-name-row",
        h("span.opt-label", M.name),
        nameText,
        shuffle,
        field?.el,
        swap,
      )
    : null;
  function drawName() {
    nameText.textContent = named?.name ?? "";
  }

  // who can find it, with the note under it
  const modeNote = h("p.opt-note", { "data-test": "make-pitch-mode-note" });
  const modeBar = segBar({
    choices: modes,
    value: chosen,
    key: "make-mode",
    labelledBy: "make-mode-label",
    onPick: (v) => {
      chosen = v;
      said.textContent = "";
      drawMode();
    },
  });

  // Open, nearby: where the pitch is (signed in), or the line asking to sign in
  const whereSaid = h("p.pitch-place-where", {
    role: "status",
    "data-test": "make-pitch-where",
  });
  const here = button(W.placeUseHere, () => useHere(), "small", {
    "data-test": "make-pitch-here",
  });
  async function useHere() {
    here.disabled = true;
    whereSaid.textContent = "";
    try {
      point = await locate();
      whereSaid.textContent = W.placeHereSet;
    } catch (err) {
      whereSaid.textContent =
        err?.code === "denied" ? W.placeWords.denied : W.placeWords.noFix;
    } finally {
      here.disabled = false;
    }
  }
  const town =
    signedIn && places
      ? citySearch({
          api: places,
          onPick: (c) => {
            point = c ? { lat: c.lat, lon: c.lon } : null;
            whereSaid.textContent = "";
          },
        })
      : null;
  const placeBox = h(
    "div.make-pitch-place",
    { "data-test": "make-pitch-place", hidden: true },
    signedIn
      ? [
          h("div.opt", h("span.opt-label", W.placeWhere), here, whereSaid),
          town
            ? h("div.opt", h("span.opt-label", W.placeOrTown), town.el)
            : null,
          h("p.opt-note", W.placeKept),
        ]
      : h("p.opt-note", { "data-test": "make-pitch-sign-in" }, W.visSignIn),
  );
  function drawMode() {
    modeNote.textContent = W.visNote[chosen];
    placeBox.hidden = chosen !== "nearby";
    makeBtn.disabled = busy || (chosen === "nearby" && !signedIn);
  }

  // an optional PIN: four numbers, or none
  const pinInput = h("input.pin-input", {
    type: "text",
    inputmode: "numeric",
    maxlength: "4",
    autocomplete: "off",
    placeholder: PIN_WORDS.none,
    id: "make-pitch-pin",
    "aria-describedby": "make-pitch-pin-note",
    "data-test": "make-pitch-pin",
  });
  pinInput.addEventListener("input", () => {
    const v = pinInput.value.replace(/\D/g, "").slice(0, 4);
    if (v !== pinInput.value) pinInput.value = v;
  });
  pinInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") make();
  });

  // a guest: the Quick Pitch's note, and SIGN IN for a lasting one
  const signInBtn = quick
    ? button(
        M.signIn,
        async () => {
          if (busy) return;
          busy = true;
          signInBtn.disabled = true;
          said.textContent = "";
          let ok = false;
          try {
            ok = !!(await onSignIn(picked));
          } catch {
            ok = false;
          }
          busy = false;
          signInBtn.disabled = false;
          drawMode();
          if (!ok) said.textContent = M.notSignedIn;
        },
        "small",
        { "data-test": "make-pitch-sign-in-go" },
      )
    : null;

  let busy = false;
  const makeBtn = button(M.make, () => make(), "go wide", {
    "data-default": true,
    "data-test": "make-pitch-go",
  });
  const cancelBtn = button(M.cancel, () => onCancel?.(), "quiet", {
    "data-test": "make-pitch-cancel",
  });

  const el = h(
    "div.card.make-pitch",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "make-pitch-title",
      "data-test": "make-pitch",
    },
    h("p.kicker", M.kicker),
    h("h2.display", { id: "make-pitch-title" }, M.title),
    h("p.opt-note.make-pitch-lead", M.lead),
    h(
      "section.make-pitch-step",
      h("h3.opt-label", { id: "make-scene-label" }, M.scene),
      tiles.el,
      nameRow,
    ),
    quick
      ? h(
          "section.make-pitch-step",
          { "data-test": "make-pitch-quick" },
          h("h3.opt-label", M.quick),
          h("p.opt-note", M.quickNote),
          signInBtn,
        )
      : [
          h(
            "section.make-pitch-step",
            h("h3.opt-label", { id: "make-mode-label" }, M.mode),
            modeBar.el,
            modeNote,
            placeBox,
          ),
          pinOffered &&
            h(
              "section.make-pitch-step",
              h(
                "label.opt-label",
                { for: "make-pitch-pin" },
                `${M.pin} `,
                h("span.pin-optional", M.optional),
              ),
              pinInput,
              h("p.opt-note", { id: "make-pitch-pin-note" }, M.pinNote),
            ),
        ],
    said,
    makeBtn,
    h("div.card-foot", cancelBtn),
  );

  async function make() {
    if (busy) return;
    said.textContent = "";
    const pin = quick || !pinOffered ? "" : pinInput.value;
    if (pin && !isPin(pin)) {
      said.textContent = M.badPin;
      return;
    }
    if (chosen === "nearby" && !signedIn) {
      said.textContent = W.visSignIn;
      return;
    }
    if (chosen === "nearby" && !point) {
      said.textContent = W.placeWords["bad-point"];
      return;
    }
    if (typing && !field.check()) return;
    busy = true;
    makeBtn.disabled = true;
    makeBtn.textContent = M.making;
    try {
      await onMake({
        scene: picked,
        mode: chosen,
        name: typing ? field.text : (named?.name ?? null),
        pin: pin || null,
        point: chosen === "nearby" ? point : null,
      });
    } catch (err) {
      // a typed name the api refused: said under the field, with its suggestions (or
      // here, when it sent the maker back to SHUFFLE)
      if (typing && field.refused(err)) {
        // picker: the field closed (onPicker), so its words go here
        if (!typing)
          said.textContent =
            TYPED_WORDS.why[err.body.why] ?? TYPED_WORDS.why.never;
        return;
      }
      said.textContent =
        M.errors[err?.code] ??
        W.placeWords[err?.code] ??
        (err?.code === "access" ? W.visFailed : M.failed);
    } finally {
      busy = false;
      makeBtn.textContent = M.make;
      drawMode();
    }
  }

  drawName();
  showTyping(false);
  drawMode();
  onPreview?.(picked);
  return {
    el,
    close: () => tiles.stop(),
  };
}
