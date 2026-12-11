// Making a pitch (2.1.2; Jamie, 2026-12-10: "the pitch and the game are different. The
// pitch is the scene, its mode, a possible PIN code. Those are not changeable. A game
// (progressive open, auto Kubb raise) are per game and changeable by the players.").
//
// The card the maker of a new pitch sees once, over the pitch, before its lobby: the
// scene (the grouped tiles, as the scene picker draws them), an optional typed name, who
// can find it (Invite only, Open, or Open, nearby: the
// listing for Pitches near me, which needs a signed-in maker and where the pitch is: USE
// MY LOCATION or a town), and an optional PIN. MAKE THE PITCH writes them, and the lobby
// then shows them without a way to change them. The game's options stay in the lobby.
//
//   makePitchCard({ choices, scene, mode, game, nearby, signedIn, typed, names, places,
//                   locate, onPreview, onMake, onCancel })
//     -> { el, close() }
//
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
// The name (3.0; Jamie, 2026-12-10: "the pitches should either be known by their tag, or
// a name given to them. Never the name generator."): nothing is spun. A lasting pitch's
// maker may type one (socialOn("typedNames"): `typed` true and `names`, the engine's
// names door; the field is src/ui/typed-name.js), or leave it empty, and the pitch goes
// by its tag. The api judges a typed one on MAKE THE PITCH; a refusal is said under the
// field with its suggestions. A Quick Pitch has no name: it goes by its tag.
import { h, button } from "./dom.js";
import { typedNameField } from "./typed-name.js";
import { segBar } from "./seg.js";
import { sceneTiles } from "./scene-tiles.js";
import { citySearch } from "./account.js";
import { isPin } from "./pin.js";
import { FIND_WORDS as W } from "../net/finding.js";
import { locate as deviceLocation } from "../net/where.js";

export const MAKE_WORDS = {
  kicker: "NEW PITCH",
  title: "Make your pitch",
  lead: "Who can find it and the PIN are set for good. The scene can change later.",
  scene: "Scene",
  name: "Name",
  skip: "(you can skip it)",
  namePlaceholder: "Like Lakeside Lawn",
  nameNote:
    "Leave it empty and the pitch goes by its tag. We check every name is kind.",
  // the api could not check a name, or typing is off: no name, its tag
  nameUnchecked:
    "Names cannot be checked right now. Leave it empty and the pitch goes by its tag.",
  mode: W.visTitle,
  // the three choices, one size each (the Make a pitch board)
  modes: [
    ["invite", "Invite"],
    ["open", "Open"],
    ["nearby", "Nearby"],
  ],
  modeNote: {
    invite: "Only people with the link can join.",
    open: "Listed for everyone. Anyone can find it and join.",
    nearby:
      "Open, and listed near its place. Anyone close by can find it and join.",
  },
  pin: "PIN to get in",
  pinOff: [
    ["off", "Off"],
    ["on", "On"],
  ],
  pinNote:
    "Anyone new needs the link and the PIN to play or watch, like a lock on the gate.",
  badPin: "A PIN is four numbers. Or turn it off.",
  make: "MAKE THE PITCH",
  making: "MAKING…",
  cancel: "CANCEL",
  failed: "Could not reach the server. Check the connection and try again.",
  quick: "Quick Pitch",
  quickGo: "START A QUICK PITCH",
  quickNote:
    "For the friends you send the link to. It ends a day after everyone leaves. Sign in to make a pitch that lasts: open to others, nearby, or with a PIN.",
  signIn: "SIGN IN",
  notSignedIn: "Not signed in. You can still start a Quick Pitch.",
  // the api's answers to MAKE THE PITCH (3.0, POST pitches) the card says itself
  errors: {
    "make-signed-out": "You were signed out. Sign in again to make this pitch.",
    "make-failed": "Couldn't make the pitch. Try again.",
    "bad-pin": "A PIN is four numbers. Or turn it off.",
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
    ? M.modes
    : M.modes.filter(([v]) => v !== "nearby");
  // a guest's pitch is a Quick Pitch: Invite only, no PIN, nothing listed
  const quick = !signedIn && !!onSignIn;
  let chosen = !quick && modes.some(([v]) => v === mode) ? mode : "invite";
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
    flat: true,
    labelledBy: "make-scene-label",
    test: "make-pitch-scene",
    onPick: (v) => {
      picked = v;
      onPreview?.(v);
    },
  });
  picked = tiles.value();

  // the name: typed, or none (a lasting pitch only, while typing is on)
  const field =
    typed && names && !quick
      ? typedNameField({
          names,
          kind: "pitch",
          label: M.name,
          key: "make-pitch-name",
          hint: M.nameNote,
          placeholder: M.namePlaceholder,
          why: { unavailable: M.nameUnchecked, off: M.nameUnchecked },
        })
      : null;
  const nameRow = field
    ? h(
        "div.opt.make-pitch-name-row",
        { "data-test": "make-pitch-name" },
        h(
          "label.opt-label",
          { for: "make-pitch-name-typed" },
          M.name,
          " ",
          h("span.you-aside", M.skip),
        ),
        field.el,
      )
    : null;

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
    modeNote.textContent = M.modeNote[chosen];
    placeBox.hidden = chosen !== "nearby";
    makeBtn.disabled = busy || (chosen === "nearby" && !signedIn);
  }

  // the PIN: Off or On, then four boxes over one real field
  let pinOn = false;
  const pinInput = h("input.account-code-input", {
    type: "text",
    inputmode: "numeric",
    maxlength: "4",
    autocomplete: "off",
    id: "make-pitch-pin",
    "aria-label": M.pin,
    "aria-describedby": "make-pitch-pin-note",
    "data-test": "make-pitch-pin",
  });
  const pinCells = Array.from({ length: 4 }, () => h("span.account-code-box"));
  const pinBoxes = h(
    "div.account-code-boxes.pin-boxes",
    { "data-test": "make-pitch-pin-boxes", hidden: true },
    pinCells,
    pinInput,
  );
  const paintPin = () => {
    const v = pinInput.value;
    pinCells.forEach((c, i) => {
      c.textContent = v[i] ?? "";
      c.classList.toggle(
        "next",
        document.activeElement === pinInput && i === Math.min(v.length, 3),
      );
    });
  };
  pinInput.addEventListener("input", () => {
    const v = pinInput.value.replace(/\D/g, "").slice(0, 4);
    if (v !== pinInput.value) pinInput.value = v;
    paintPin();
  });
  pinInput.addEventListener("focus", paintPin);
  pinInput.addEventListener("blur", paintPin);
  pinInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") make();
  });
  const pinBar = segBar({
    choices: M.pinOff,
    value: "off",
    key: "make-pin",
    labelledBy: "make-pin-label",
    onPick: (v) => {
      pinOn = v === "on";
      pinBoxes.hidden = !pinOn;
      if (pinOn) pinInput.focus();
    },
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
        "",
        { "data-test": "make-pitch-sign-in-go" },
      )
    : null;

  let busy = false;
  const makeBtn = button(quick ? M.quickGo : M.make, () => make(), "go", {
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
              { "data-test": "make-pitch-pin-row" },
              h("h3.opt-label", { id: "make-pin-label" }, M.pin),
              pinBar.el,
              pinBoxes,
              h("p.opt-note", { id: "make-pitch-pin-note" }, M.pinNote),
            ),
        ],
    said,
    h("div.card-foot", cancelBtn, makeBtn),
  );

  async function make() {
    if (busy) return;
    said.textContent = "";
    const pin = quick || !pinOffered || !pinOn ? "" : pinInput.value;
    if ((pinOn && !quick && pinOffered && !pin) || (pin && !isPin(pin))) {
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
    // an empty name is none: the pitch goes by its tag
    const typedName = field?.filled ? field : null;
    if (typedName && !typedName.check()) return;
    busy = true;
    makeBtn.disabled = true;
    makeBtn.textContent = M.making;
    try {
      await onMake({
        scene: picked,
        mode: chosen,
        name: typedName ? typedName.text : null,
        pin: pin || null,
        point: chosen === "nearby" ? point : null,
      });
    } catch (err) {
      // a typed name the api refused: said under the field, with its suggestions
      if (typedName && typedName.refused(err)) return;
      said.textContent =
        M.errors[err?.code] ??
        W.placeWords[err?.code] ??
        (err?.code === "access" ? W.visFailed : M.failed);
    } finally {
      busy = false;
      makeBtn.textContent = quick ? M.quickGo : M.make;
      drawMode();
    }
  }

  drawMode();
  onPreview?.(picked);
  return {
    el,
    close: () => tiles.stop(),
  };
}
