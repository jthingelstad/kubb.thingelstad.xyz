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
import { profileName, onProfile } from "../game/profile.js";

// The words (docs/SYSTEM.md "Words", Settings and the profile).
export const SETTINGS_TEXT = {
  title: "Settings",
  // signed in with a profile (src/game/profile.js): Settings is a section of the profile
  profileTitle: "Your profile",
  section: "Settings",
  kept: "Kept on this device. The match options are on each match's card.",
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
//   { names, name, setName(t), profile, meterSide, setMeterSide(v), oneKey, setOneKey(on),
//     muted, setMuted(on), hollers, setHollers(on) }
// render() draws them again after a pick. `profile`: the signed-in player's profile
// name (src/game/profile.js), or null; with one there is no name row (the name is the
// profile's, changed with EDIT PROFILE).
export function deviceRows(dev, render, { profile = dev.profile } = {}) {
  const guest = !profile;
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
    // the signed-in player's profile name, or null (src/game/profile.js)
    get profile() {
      return profileName();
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
//
// Signed in with a profile (dev.profile, src/game/profile.js; Jamie, 2026-12-10:
// "settings probably should just be a section inside of your profile"), the card is
// "Your profile": the account rows first (avatar, name, tag, badges, EDIT PROFILE, ...),
// then a "Settings" heading over the device's rows, with no name row. It is drawn again
// when the profile comes or goes (signing in or out, saving a profile).
export function settingsCard(
  dev,
  { done, release = null, heading = "h2", account = null },
) {
  // the page (/settings/, its h1) with an account: on a wide screen two columns
  // (game.css .settings-cols): a guest's device rows at the left and the account at the
  // right; with a profile, the profile at the left and its Settings at the right. Over a
  // match, one column.
  const page = heading === "h1" && !!account;
  const sub = heading === "h1" ? "h2" : "h3";
  const el = h(`div.card.menu.settings${page ? ".settings-page" : ""}`, {
    "data-test": "settings",
    role: "dialog",
    "aria-label": SETTINGS_TEXT.title,
  });
  const render = () => {
    const profiled = !!account && !!dev.profile;
    const title = profiled ? SETTINGS_TEXT.profileTitle : SETTINGS_TEXT.title;
    el.setAttribute("aria-label", title);
    el.dataset.profile = profiled ? "1" : "0";
    const note = h("p.opt-note", SETTINGS_TEXT.kept);
    const rows = deviceRows(dev, render, {
      profile: profiled ? dev.profile : null,
    });
    const accEl = account ? (account.el ?? account) : null;
    let body;
    if (profiled) {
      const settings = [
        h(
          `${sub}.settings-heading`,
          { "data-test": "settings-heading" },
          SETTINGS_TEXT.section,
        ),
        note,
        ...rows,
      ];
      body = page
        ? [
            h(
              "div.settings-cols.settings-profile",
              h("div.settings-account", accEl),
              h("div.settings-device", h("hr.rule"), ...settings),
            ),
          ]
        : [accEl, h("hr.rule"), ...settings];
    } else {
      const device = [note, ...rows];
      const acc = accEl ? [h("hr.rule"), accEl] : [];
      body = page
        ? [
            h(
              "div.settings-cols",
              h("div.settings-device", ...device),
              h("div.settings-account", ...acc),
            ),
          ]
        : [...device, ...acc];
    }
    el.replaceChildren(
      h(`${heading}.display`, { "data-test": "settings-title" }, title),
      ...body,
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
  // the profile came or went (src/game/profile.js): drawn again while the card is up;
  // a card taken away stops listening at the next change
  let shown = true;
  const stop = onProfile(() => {
    if (!shown || (el.isConnected === false && el.dataset.drawn === "1")) {
      stop();
      return;
    }
    const focused = !!el.contains?.(globalThis.document?.activeElement);
    render();
    if (focused)
      el.querySelector("[data-default]")?.focus({ preventScroll: true });
  });
  el.dataset.drawn = "1";
  requestAnimationFrame(() =>
    el.querySelector("[data-default]")?.focus({ preventScroll: true }),
  );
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
