// The device's settings, in one place (the owner's settings sheet, 2026-11-20):
// your name (a generated one, picked with the name row: src/ui/name-row.js), the
// throw's level, side and One key, and the sound. Each is kept on
// this device and is never asked per match. The same rows are MENU's top half
// (src/ui/menu.js, inside every mode) and the /settings/ page, reached from the
// web game's page (openSettingsPage below). Match options (surface, scene, the
// computer's level, ...) are not here: they live on the solo card, the practice
// MENU and the lobby.
import { h, button } from "./dom.js";
import {
  THROWS,
  THROW_NOTE,
  loadThrow,
  saveThrow,
} from "../game/throw-level.js";
import { prefs } from "../game/prefs.js";
import { loadName, saveName } from "../game/player-name.js";
import { nameRow, nameBuilder } from "./name-row.js";
import { segBar } from "./seg.js";

// The solo card's, the lobby's and the welcome card's one name row: the device's name
// and CHANGE, which opens the name picker (src/ui/name-row.js; 2.1.2, the Names
// board), so it is picked where it is shown; a pick is the device's name
// everywhere (setName). There is no level here: from engine 0.13 a person throws on
// one meter (src/game/throw-level.js). `key` names the row for tests (`<key>-you`, its
// name row `<key>-name`). `caption`: a label over the name ("You are" in the lobby,
// "You will be" on the welcome card); the solo card shows the name alone.
export function youRow(key, { names, name, setName = null, caption = null }) {
  const row = nameRow({
    names,
    kind: "player",
    text: name,
    label: "Your name",
    key: `${key}-name`,
    onChange: (t) => setName?.(t),
  });
  const el = h(
    `div.you${caption ? ".boxed" : ""}`,
    { "data-test": `${key}-you` },
    caption ? h("span.opt-label.you-caption", caption) : null,
    row.el,
  );
  return {
    el,
    setName(v) {
      row.set(v);
    },
  };
}

// Throw side (src/game/game.js setMeterSide): the screen edge the throw's bar sits at.
export const SIDES = [
  ["left", "Left"],
  ["right", "Right"],
];
// One key (src/game/game.js setOneKey): the throw on a single key or switch, Space
// three times (wind back, swing, throw), for anyone who cannot hold a key.
export const ONE_KEY = [
  ["off", "Off"],
  ["on", "On"],
];
export const SOUND = [
  ["on", "On"],
  ["off", "Off"],
];

// The rows for a device:
//   { names, name, setName(t), meterSide, setMeterSide(v), oneKey, setOneKey(on),
//     muted, setMuted(on), hollers, setHollers(on) }
// render() draws them again after a pick.
export function deviceRows(dev, render) {
  // the name picker (2.1.2: word buttons, four names to take, SHUFFLE THESE)
  const name = nameBuilder({
    names: dev.names,
    kind: "player",
    text: dev.name,
    label: "Your name",
    key: "settings-name",
    onChange: (t) => dev.setName(t),
  });
  const row = (test, label, control, note = null, noteTest = null) =>
    h(
      "div.opt",
      { "data-test": test },
      h("span.opt-label", label),
      control,
      note ? h("p.opt-note", { "data-test": noteTest }, note) : null,
    );
  return [
    h(
      "div.opt.opt-name",
      { "data-test": "settings-name-row" },
      h("span.opt-label", "Your name"),
      name.el,
    ),
    h("hr.rule"),
    // the person's throw (engine 1.3 on): the meter's bars, the device's
    dev.setThrowLevel
      ? row(
          "menu-throw",
          "Throw",
          seg(
            THROWS,
            dev.throwLevel,
            (v) => {
              dev.setThrowLevel(v);
              render();
            },
            "throw",
            "Throw",
          ),
          THROW_NOTE,
          "menu-throw-note",
        )
      : null,
    // the sound as a choice that shows which it is (it was one button, SOUND: ON,
    // that read as its own state)
    dev.setMuted
      ? row(
          "mute",
          "Sound",
          seg(
            SOUND,
            dev.muted ? "off" : "on",
            (v) => {
              dev.setMuted(v === "off");
              render();
            },
            "sound",
            "Sound",
          ),
        )
      : null,
    // Hollers on a shared pitch (the Hollers board): off, none sent or shown here
    dev.setHollers
      ? row(
          "hollers",
          "Hollers",
          seg(
            SOUND,
            dev.hollers ? "on" : "off",
            (v) => {
              dev.setHollers(v === "on");
              render();
            },
            "hollers",
            "Hollers",
          ),
        )
      : null,
    row(
      "menu-side",
      "Throw side",
      seg(
        SIDES,
        dev.meterSide,
        (v) => {
          dev.setMeterSide(v);
          render();
        },
        "meter-side",
        "Throw side",
      ),
    ),
    row(
      "menu-one-key",
      "One key",
      seg(
        ONE_KEY,
        dev.oneKey ? "on" : "off",
        (v) => {
          dev.setOneKey(v === "on");
          render();
        },
        "one-key",
        "One key",
      ),
      "Throw with Space or a switch alone: press to wind back, press to swing, press to throw.",
      "menu-one-key-note",
    ),
  ].filter(Boolean);
}

// The same settings with no game around them: read from and written to the prefs
// the game reads when it starts (src/game/game.js, src/game/sound.js). names: the
// engine's door (src/game/names.js).
export function prefsDevice(store = prefs, names) {
  return {
    names,
    name: loadName(store, names),
    setName(t) {
      this.name = saveName(store, names, t);
    },
    meterSide: store.get("meterSide", "right") === "left" ? "left" : "right",
    setMeterSide(v) {
      this.meterSide = v === "left" ? "left" : "right";
      store.set("meterSide", this.meterSide);
    },
    oneKey: !!store.get("oneKey", false),
    setOneKey(on) {
      this.oneKey = !!on;
      store.set("oneKey", this.oneKey);
    },
    throwLevel: loadThrow(store),
    setThrowLevel(v) {
      this.throwLevel = saveThrow(store, v);
    },
    muted: !!store.get("muted", false),
    setMuted(on) {
      this.muted = !!on;
      store.set("muted", this.muted);
    },
    // Hollers (the Hollers board): off, no HOLLER and no holler shown on this device
    hollers: store.get("hollers", "on") !== "off",
    setHollers(on) {
      this.hollers = !!on;
      store.set("hollers", on ? "on" : "off");
    },
  };
}

// /settings/: the device's settings as a card of their own, reached from the web
// game's page, with DONE back to it. The engine is loaded for the names only.
// account(dev): Settings' Account rows (src/ui/account.js accountSection), or null while
// accounts are off (src/net/social.js).
export function openSettingsPage(
  root,
  { home, names, release = null, account = null },
) {
  const dev = prefsDevice(prefs, names);
  // the card is the page: its title is the page's one h1
  const body = settingsCard(dev, {
    done: home,
    release,
    heading: "h1",
    account: account?.(dev) ?? null,
  });
  root.append(h("div.scrim", body.el));
  const esc = (e) => {
    if (e.key === "Escape") home();
  };
  window.addEventListener("keydown", esc);
  return body.el;
}

// The Settings card (the 1.0 design: "Settings closes with DONE at the bottom
// right"): its title, "Kept on this device.", the device's rows, and a foot with the
// release label at the left and DONE, the one go button, at the right. MENU opens it
// over the match (src/ui/menu.js) and /settings/ shows it alone. done: DONE (and
// Escape, which the opener listens for). release: { text } or null. heading: the
// title's element, "h2" over a match, "h1" where the card is the page. account: the
// Account rows' element (accounts on: src/ui/account.js), kept across redraws, under a
// rule after the device's rows; null shows nothing about accounts.
export function settingsCard(
  dev,
  { done, release = null, heading = "h2", account = null },
) {
  // the page (/settings/, its h1) with an account: on a wide screen the Desktop board's
  // profile page, the device's rows at the left and the account, your profile and your
  // badges at the right (game.css .settings-cols); over a match, one column
  const page = heading === "h1" && !!account;
  const el = h(`div.card.menu.settings${page ? ".settings-page" : ""}`, {
    "data-test": "settings",
    role: "dialog",
    "aria-label": "Settings",
  });
  const render = () => {
    const device = [
      h(
        "p.opt-note",
        "Kept on this device. The match options are on each match's card.",
      ),
      ...deviceRows(dev, render),
    ];
    const acc = account ? [h("hr.rule"), account.el ?? account] : [];
    el.replaceChildren(
      h(`${heading}.display`, "Settings"),
      ...(page
        ? [
            h(
              "div.settings-cols",
              h("div.settings-device", ...device),
              h("div.settings-account", ...acc),
            ),
          ]
        : [...device, ...acc]),
      h(
        "div.card-foot",
        release?.text
          ? h(
              "span.menu-version",
              { "data-test": "settings-version" },
              release.text,
            )
          : h("span"),
        button("DONE", done, "go", {
          "data-default": true,
          "data-test": "settings-done",
        }),
      ),
    );
  };
  render();
  requestAnimationFrame(() =>
    el.querySelector("[data-default]")?.focus({ preventScroll: true }),
  );
  return { el, render };
}

// A row's segmented bar (src/ui/seg.js). key: the row's data-key (the Scene row's
// swatches; the keyboard's focus kept across a redraw).
export function seg(choices, value, onPick, key = null, label = null) {
  return segBar({ choices, value, onPick, key, label }).el;
}
