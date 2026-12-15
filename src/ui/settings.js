// The device's settings, in one place (the owner's settings sheet, 2026-11-20):
// your name (a generated one, picked with the name row: src/ui/name-row.js), the
// throw's level and side, and the sound. Each is kept on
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
import { profileName, onProfile } from "../game/profile.js";
import { faceImg } from "./art.js";
import { youSheet } from "./you.js";
import { emotesOn } from "../net/emotes.js";
import { canVibrate, hapticsOn } from "../game/king-moment.js";

// The words (docs/SYSTEM.md "Words", Settings and the profile).
export const SETTINGS_TEXT = {
  title: "Settings",
  kept: "Kept on this device. Game options are in each game's lobby.",
  // the device's rows (the canvas's Settings board), for every player
  device: "This device",
  // a guest's generated name (the Settings board): the face, the name, SHUFFLE
  nameForNow: "Your name for now",
  shuffle: "SHUFFLE",
  nameNote: "A name we picked for you. Players see it on the pitch.",
  done: "DONE",
  back: "BACK",
  // under the profile's name where a guest has the name picker
  fromProfile: "From your profile.",
  // under a guest's name on a pitch (the lobby, the welcome card): changed in Settings
  inSettings: "Change your name in Settings.",
};

// The solo card's, the lobby's and the welcome card's one name row: on the solo card the
// device's name and CHANGE, which opens the name picker (src/ui/name-row.js; 2.1.2, the
// Names board), so it is picked where it is shown; a pick is the device's name
// everywhere (setName). There is no level here: from engine 0.13 a person throws on
// one meter (src/game/throw-level.js). `key` names the row for tests (`<key>-you`, its
// name row `<key>-name`). `caption`: a label over the name ("You are" in the lobby,
// "You will be" on the welcome card); the solo card shows the name alone.
// profile: the signed-in player's profile name (src/game/profile.js), or null. With one
// the row is that name as plain text and "From your profile.", no CHANGE (Jamie,
// 2026-12-10: the name picker is for players without an account); EDIT PROFILE in
// Settings changes it. setProfile(name|null) switches between the two.
// change: false on a pitch (the lobby, the welcome card; Jamie, 2026-12-10: a guest
// changes their name only in Settings, not on the pitch): a guest's name is plain text
// with "Change your name in Settings.", no CHANGE (`<key>-name-text`, `<key>-name-note`),
// and SETTINGS (`<key>-name-settings`) when `settings` opens them.
export function youRow(
  key,
  {
    names,
    name,
    setName = null,
    caption = null,
    profile = null,
    change = true,
    settings = null,
  },
) {
  const row = change
    ? nameRow({
        names,
        kind: "player",
        text: name,
        label: "Your name",
        key: `${key}-name`,
        onChange: (t) => setName?.(t),
      })
    : guestName(key, name, settings);
  const fixed = h("span.name-text", { "data-test": `${key}-profile-name` });
  const mine = h(
    "div.you-profile",
    { "data-test": `${key}-profile`, role: "group", "aria-label": "Your name" },
    fixed,
    h("p.opt-note", SETTINGS_TEXT.fromProfile),
  );
  const el = h(
    `div.you${caption ? ".boxed" : ""}`,
    { "data-test": `${key}-you` },
    caption ? h("span.opt-label.you-caption", caption) : null,
    row.el,
    mine,
  );
  const show = (p) => {
    const on = typeof p === "string" && p !== "";
    row.el.hidden = on;
    mine.hidden = !on;
    fixed.textContent = on ? p : "";
  };
  show(profile);
  return {
    el,
    setName(v) {
      row.set(v);
    },
    setProfile: show,
  };
}

// A guest's name where it is not changed (a pitch, the solo card, the share card): the
// name, where to change it and, when `settings` is given, SETTINGS to go there.
export function guestName(key, name, settings) {
  const text = h("span.name-text", { "data-test": `${key}-name-text` }, name);
  return {
    el: h(
      "div.you-profile.you-guest",
      { "data-test": `${key}-name`, role: "group", "aria-label": "Your name" },
      h(
        "div.you-guest-line",
        text,
        settings
          ? button("SETTINGS", settings, "small quiet", {
              "data-test": `${key}-name-settings`,
            })
          : null,
      ),
      h(
        "p.opt-note",
        { "data-test": `${key}-name-note` },
        SETTINGS_TEXT.inSettings,
      ),
    ),
    set(v) {
      if (typeof v === "string") text.textContent = v;
    },
  };
}

// Throw side (src/game/game.js setMeterSide): the screen edge the throw's bar sits at.
export const SIDES = [
  ["left", "Left"],
  ["right", "Right"],
];
export const SOUND = [
  ["on", "On"],
  ["off", "Off"],
];

// The rows for a device:
//   { names, name, setName(t), profile, meterSide, setMeterSide(v),
//     muted, setMuted(on), haptics, setHaptics(on) (null where nothing vibrates),
//     hollers, setHollers(on) }
// render() draws them again after a pick. `profile`: the signed-in player's profile
// name (src/game/profile.js), or null; with one there is no name row (the name is the
// profile's, changed with EDIT PROFILE).
export function deviceRows(
  dev,
  render,
  { profile = dev.profile, nameRow: withName = true } = {},
) {
  const guest = !profile && withName;
  // the name picker (2.1.2: word buttons, four names to take, SHUFFLE THESE), a guest's
  const name =
    guest &&
    nameBuilder({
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
  // the Throw row (the Settings board): its label over a bar the card's width
  const wide = (...args) => {
    const el = row(...args);
    el.classList.add("opt-wide");
    return el;
  };
  return [
    guest
      ? h(
          "div.opt.opt-name",
          { "data-test": "settings-name-row" },
          h("span.opt-label", "Your name"),
          name.el,
        )
      : null,
    guest ? h("hr.rule") : null,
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
    // Haptics (web 3.1.29): the king's buzz (src/game/king-moment.js), only on a
    // device that can vibrate
    dev.setHaptics
      ? row(
          "haptics",
          "Haptics",
          seg(
            SOUND,
            dev.haptics ? "on" : "off",
            (v) => {
              dev.setHaptics(v === "on");
              render();
            },
            "haptics",
            "Haptics",
          ),
        )
      : null,
    // Hollers on a shared pitch (the Hollers board): off, none sent or shown here.
    // Gone with emotes on, which replace them (docs/EMOTES.md "No more Holler")
    dev.setHollers && !emotesOn()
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
    // the person's throw (engine 1.3 on): the meter's bars, the device's
    dev.setThrowLevel
      ? wide(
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
    // the signed-in player's profile name, or null (src/game/profile.js)
    get profile() {
      return profileName();
    },
    meterSide: store.get("meterSide", "right") === "left" ? "left" : "right",
    setMeterSide(v) {
      this.meterSide = v === "left" ? "left" : "right";
      store.set("meterSide", this.meterSide);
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
    // Haptics: the king's buzz, where the device can vibrate (src/game/king-moment.js)
    haptics: hapticsOn(store),
    setHaptics: canVibrate()
      ? function (on) {
          this.haptics = !!on;
          store.set("haptics", on ? "on" : "off");
        }
      : null,
    // Hollers (the Hollers board): off, no HOLLER and no holler shown on this device
    hollers: store.get("hollers", "on") !== "off",
    setHollers(on) {
      this.hollers = !!on;
      store.set("hollers", on ? "on" : "off");
    },
  };
}

// /settings/: the device's settings as a card of their own, reached from the gear on
// the web game's page, with DONE back to it. The engine is loaded for the names only.
export function openSettingsPage(root, { home, names, release = null }) {
  const dev = prefsDevice(prefs, names);
  // the card is the page: its title is the page's one h1
  const body = settingsCard(dev, {
    done: home,
    release,
    heading: "h1",
  });
  root.append(h("div.scrim", body.el));
  const esc = (e) => {
    if (e.key === "Escape") home();
  };
  window.addEventListener("keydown", esc);
  return body.el;
}

// Settings as a page off Pick a pitch (its gear, for every player): pushed in from the
// right as the profile and a pitch's card are (src/ui/push.js; Jamie, 2026-12-11),
// "Settings" and BACK in its head, its own history entry, the device's rows under it.
// The /settings/ page (openSettingsPage) stays for links from elsewhere.
export function openSettingsOver(
  root,
  { names, release = null, onClose = null },
) {
  const dev = prefsDevice(prefs, names);
  let sheet = null;
  const card = settingsCard(dev, {
    done: () => sheet?.close(),
    release,
    inPage: true,
  });
  card.el.removeAttribute("role");
  card.el.removeAttribute("aria-label");
  card.el.classList.add("settings-in-page");
  sheet = youSheet(root, {
    kicker: SETTINGS_TEXT.title,
    close: [SETTINGS_TEXT.back, "settings-back"],
    test: "settings-over",
    page: () => openSettingsOver(root, { names, release, onClose }),
    body: [card.el],
    onClose: (why) => {
      card.destroy?.();
      onClose?.(why);
    },
  });
  return sheet;
}

// A guest's name on Settings (the Settings board, 3.0 polish): the grey guest face, the
// name and SHUFFLE, which spins a new one from the engine's words
// (names.roll("player")); "A name we picked for you. Players see it on the pitch."
export function guestNameRow(dev, render) {
  const face = faceImg({}, 40);
  face.classList.add("you-face");
  return h(
    "section.you-section",
    { "data-test": "settings-name-row" },
    h("p.you-label", SETTINGS_TEXT.nameForNow),
    h(
      "div.you-guest-name",
      face,
      h(
        "span.display.you-guest-text",
        { "data-test": "settings-name-text" },
        dev.name,
      ),
      button(
        SETTINGS_TEXT.shuffle,
        () => {
          let next = null;
          try {
            next = dev.names?.roll("player")?.text ?? null;
          } catch {
            next = null;
          }
          if (typeof next === "string" && next) {
            dev.setName(next);
            render();
            // the row is drawn again: the keyboard stays on the new SHUFFLE
            globalThis.document
              ?.querySelector?.("[data-test=settings-name-shuffle]")
              ?.focus({ preventScroll: true });
          }
        },
        "small",
        { "data-test": "settings-name-shuffle" },
      ),
    ),
    h("p.you-muted", SETTINGS_TEXT.nameNote),
  );
}

// The Settings card: the device's settings alone (Jamie, 2026-12-11: "your profile and
// the game settings should be two diff things"; the profile is src/ui/profile-page.js,
// opened from the face on Pick a pitch). "Settings", "Kept on this device. Game options
// are in each game's lobby.", for a guest "Your name for now" with SHUFFLE (signed in,
// the name is the profile's), then "This device" and its rows.
//
// The foot holds the version line at the left and DONE, a quiet word, at the right.
// MENU opens it over the match (src/ui/menu.js) and /settings/ shows it alone, from the
// gear on Pick a pitch that every player sees. done: DONE (and Escape, which the opener
// listens for). release: { text } or null. heading: the title's element, "h2" over a
// match, "h1" where the card is the page. It is drawn again when signing in or out
// turns the name row on or off.
// inPage: inside a page that has its own head (openSettingsOver): no title and no DONE
export function settingsCard(
  dev,
  { done, release = null, heading = "h2", inPage = false },
) {
  const page = heading === "h1";
  const sub = heading === "h1" ? "h2" : "h3";
  const el = h(`div.card.menu.settings${page ? ".settings-page" : ""}`, {
    "data-test": "settings",
    role: "dialog",
    "aria-label": SETTINGS_TEXT.title,
  });
  // signed in with a profile: the guest's name row goes (the name is the profile's,
  // changed on Your profile); Settings is the device's settings alone either way
  const signedIn = () => !!dev.profile;
  let shape = null;
  const render = () => {
    const profiled = signedIn();
    shape = profiled;
    const title = SETTINGS_TEXT.title;
    el.setAttribute("aria-label", title);
    el.dataset.profile = profiled ? "1" : "0";
    const rows = deviceRows(dev, render, {
      profile: profiled ? (dev.profile ?? "") : null,
      nameRow: false,
    });
    const device = h(
      "section.you-section.settings-device",
      h(
        `${sub}.you-label.you-ink.settings-heading`,
        { "data-test": "settings-heading" },
        SETTINGS_TEXT.device,
      ),
      ...rows,
    );
    const body = [
      h("p.you-muted", { "data-test": "settings-kept" }, SETTINGS_TEXT.kept),
      profiled ? null : guestNameRow(dev, render),
      device,
    ];
    el.replaceChildren(
      inPage
        ? ""
        : h(`${heading}.display`, { "data-test": "settings-title" }, title),
      ...body.filter(Boolean),
      h(
        "div.card-foot.settings-foot",
        release?.text
          ? h(
              "span.menu-version",
              { "data-test": "settings-version" },
              release.text,
            )
          : h("span"),
        inPage
          ? null
          : button(SETTINGS_TEXT.done, done, "quiet", {
              "data-default": true,
              "data-test": "settings-done",
            }),
      ),
    );
  };
  render();
  // the profile came or went (src/game/profile.js): drawn again while the card is up;
  // a card taken away stops listening at the next change
  let shown = true;
  const stop = onProfile(() => {
    if (!shown || (el.isConnected === false && el.dataset.drawn === "1")) {
      stop();
      return;
    }
    // the same shape draws nothing new: a redraw would take the keyboard off its row
    if (signedIn() === shape) return;
    const focused = !!el.contains?.(globalThis.document?.activeElement);
    render();
    if (focused)
      el.querySelector("[data-default]")?.focus({ preventScroll: true });
  });
  el.dataset.drawn = "1";
  // DONE takes the focus on the first frame, unless the keyboard is already on a row
  requestAnimationFrame(() => {
    if (el.contains(globalThis.document?.activeElement)) return;
    el.querySelector("[data-default]")?.focus({ preventScroll: true });
  });
  return {
    el,
    render,
    destroy() {
      shown = false;
      stop();
    },
  };
}

// A row's segmented bar (src/ui/seg.js). key: the row's data-key (the Scene row's
// swatches; the keyboard's focus kept across a redraw).
export function seg(choices, value, onPick, key = null, label = null) {
  return segBar({ choices, value, onPick, key, label }).el;
}
