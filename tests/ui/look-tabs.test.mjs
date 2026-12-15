// The tabs' pages (web 3.1.2; src/ui/look/page.jsx, you.jsx, settings.jsx, badges.jsx,
// docs/CLIENT.md "The tabs") and the browser's back between tabs (shell.jsx's
// addresses), drawn into the small stand-in DOM (tests/ui/fake-dom.mjs) with a stand-in
// address bar and history.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

// the engine's badge list, read before the stand-in DOM and address bar go in (wasmoon
// takes a page's document for a browser's)
const list = (await Engine.create({ sources: bundleLua() })).call(
  "badges.list",
  {},
);
const badgeList = async () => list;

fakeDom();
document.addEventListener ??= () => {};
document.removeEventListener ??= () => {};

// a stand-in address bar: the hash, pushState, replaceState, back and popstate
const stack = [""];
let at = 0;
const popListeners = new Set();
const hashOf = (url) => {
  const i = String(url).indexOf("#");
  return i < 0 ? "" : String(url).slice(i);
};
globalThis.location = {
  pathname: "/play/",
  search: "",
  get hash() {
    return stack[at];
  },
};
globalThis.history = {
  pushState(_s, _t, url) {
    stack.splice(at + 1);
    stack.push(hashOf(url));
    at++;
  },
  replaceState(_s, _t, url) {
    stack[at] = hashOf(url);
  },
  back() {
    if (at === 0) return;
    at--;
    for (const fn of [...popListeners]) fn();
  },
  forward() {
    if (at >= stack.length - 1) return;
    at++;
    for (const fn of [...popListeners]) fn();
  },
};
globalThis.addEventListener = (type, fn) => {
  if (type === "popstate") popListeners.add(fn);
};
globalThis.removeEventListener = (type, fn) => {
  if (type === "popstate") popListeners.delete(fn);
};
const reset = (hash = "") => {
  stack.splice(0, stack.length, hash);
  at = 0;
};

const { h } = await import("../../src/ui/dom.js");
const { mountShell, tabFromHash, TAB_HASH, SETTINGS_HASH } =
  await import("../../src/ui/look/shell.jsx");
const { openYouTab, youNumbers, YOU_TAB_TEXT } =
  await import("../../src/ui/look/you.jsx");
const { openSettingsTab } = await import("../../src/ui/look/settings.jsx");
const { openBadgesTab, badgesOrder, tileLine } =
  await import("../../src/ui/look/badges.jsx");
const { badgesModel } = await import("../../src/ui/badges-board.js");
const { mountScreen } = await import("../../src/ui/look/page.jsx");

// a choice's button in a card, by its value
const choiceIn = (card, v) =>
  card.querySelectorAll("button").find((b) => b.dataset.value === v);
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick();
};
const IN = { state: "in", name: "Ole", king: "day-king" };
const OUT = { state: "out" };

const MINE = {
  badges: [
    {
      id: "double",
      count: 25,
      level: "club",
      earned: { beginner: 1763683200, club: 1765000000 },
    },
    {
      id: "played",
      count: 12,
      level: "beginner",
      earned: { beginner: 1763000000 },
    },
    {
      id: "winner",
      count: 3,
      level: "beginner",
      earned: { beginner: 1764500000 },
    },
  ],
};

// a stand-in tab screen, as main.js's openers return them
const screenOf =
  (id, opened) =>
  (host, { onClose }) => {
    opened.push(id);
    const el = h("div", { "data-test": `screen-${id}` });
    host.append(el);
    return {
      el,
      close: (why) => {
        el.remove();
        onClose(why);
      },
    };
  };

test("each tab has its address; #games is Pitches'; anything else is PLAY", () => {
  assert.deepEqual(TAB_HASH, {
    play: "",
    pitches: "#pitches",
    locker: "#locker",
    badges: "#badges",
    you: "#you",
  });
  assert.equal(SETTINGS_HASH, "#settings");
  assert.equal(tabFromHash("#you"), "you");
  assert.equal(tabFromHash("#games"), "pitches");
  assert.equal(tabFromHash(""), "play");
  assert.equal(tabFromHash("#nope"), "play");
});

test("back moves between tabs and Settings, and never leaves the game from a tab", async () => {
  reset();
  const ui = h("div");
  document.body.append(ui);
  const opened = [];
  const settingsClosed = [];
  let settingsOpen = 0;
  const shell = mountShell(ui, {
    open: {
      you: screenOf("you", opened),
      badges: screenOf("badges", opened),
      locker: screenOf("locker", opened),
    },
    openSettings: (host, { onBack }) => {
      settingsOpen++;
      const el = h("div", { "data-test": "settings-stand-in" });
      host.append(el);
      return {
        el,
        back: onBack,
        close: (why) => {
          el.remove();
          settingsClosed.push(why);
        },
      };
    },
  });
  shell.set({ who: IN });
  await shell.show("badges");
  assert.equal(location.hash, "#badges");
  await shell.show("you");
  assert.equal(location.hash, "#you");
  assert.equal(stack.length, 3, "each tab picked is a step");
  // the gear: Settings over You, a step of its own
  byTest(shell.el, "home-settings").dispatch("click", { button: 0 });
  assert.equal(location.hash, "#settings");
  assert.equal(shell.el.dataset.page, "settings");
  assert.equal(settingsOpen, 1);
  // back: Settings goes, You stays
  history.back();
  await settle();
  assert.deepEqual(settingsClosed, ["back"]);
  assert.equal(shell.tab(), "you");
  assert.equal(shell.el.dataset.page, undefined);
  // back: Badges; back: PLAY, still in the game
  history.back();
  await settle();
  assert.equal(shell.tab(), "badges");
  assert.ok(byTest(shell.host, "screen-badges"));
  history.back();
  await settle();
  assert.equal(shell.tab(), "play");
  assert.equal(location.hash, "");
  // forward again
  history.forward();
  await settle();
  assert.equal(shell.tab(), "badges");
  // a tab picked over Settings takes Settings' step
  byTest(shell.el, "home-settings").dispatch("click", { button: 0 });
  const steps = stack.length;
  await shell.show("locker");
  assert.equal(stack.length, steps);
  assert.equal(location.hash, "#locker");
  assert.deepEqual(settingsClosed.at(-1), "tab");
  shell.stop();
  ui.remove();
});

test("an address for a tab not there is PLAY; one asked before the account waits for it", async () => {
  reset("#you");
  const ui = h("div");
  document.body.append(ui);
  const opened = [];
  const shell = mountShell(ui, { open: { you: screenOf("you", opened) } });
  assert.equal(shell.tab(), "play", "nothing heard yet");
  shell.set({ who: IN });
  await settle();
  assert.equal(shell.tab(), "you", "the account heard: You");
  assert.deepEqual(opened, ["you"]);
  shell.stop();
  ui.remove();

  // #locker reloaded: the account is heard before its chips, so the Locker is not a
  // tab yet; it is waited for, and opens once the chips answer
  reset("#locker");
  const uiL = h("div");
  document.body.append(uiL);
  const openedL = [];
  const shellL = mountShell(uiL, {
    open: { locker: screenOf("locker", openedL) },
  });
  shellL.set({ who: IN, tabs: ["pitches", "play", "badges", "you"] });
  await settle();
  assert.equal(shellL.tab(), "play", "the chips not heard yet");
  assert.equal(
    location.hash,
    "#locker",
    "the address still asks for the Locker",
  );
  shellL.set({ tabs: ["pitches", "locker", "play", "badges", "you"] });
  await settle();
  assert.equal(shellL.tab(), "locker");
  assert.deepEqual(openedL, ["locker"]);
  shellL.stop();
  uiL.remove();

  // signed out: #you is PLAY, and the address says so
  reset("#you");
  const ui2 = h("div");
  document.body.append(ui2);
  const shell2 = mountShell(ui2, { open: { you: screenOf("you", []) } });
  shell2.set({ who: OUT });
  await settle();
  assert.equal(shell2.tab(), "play");
  assert.equal(location.hash, "");
  // back or forward to a tab a guest has not: PLAY
  history.pushState(null, "", "#locker");
  history.pushState(null, "", "#pitches");
  history.back();
  await settle();
  assert.equal(shell2.tab(), "play");
  shell2.stop();
  ui2.remove();
});

test("signing out inside Settings keeps Settings, with PLAY under it", async () => {
  reset();
  const ui = h("div");
  document.body.append(ui);
  const closed = [];
  const shell = mountShell(ui, {
    open: { you: screenOf("you", []) },
    openSettings: () => ({ close: (why) => closed.push(why) }),
  });
  shell.set({ who: IN });
  await shell.show("you");
  byTest(shell.el, "home-settings").dispatch("click", { button: 0 });
  shell.set({ who: OUT });
  await settle();
  assert.deepEqual(closed, [], "Settings stays");
  assert.equal(shell.el.dataset.page, "settings");
  assert.equal(shell.tab(), "play");
  assert.equal(location.hash, "#settings");
  shell.stop();
  ui.remove();
});

// the account model You and Settings draw, as account.js's accountModel answers
function fakeAccount(account, more = {}) {
  const listeners = new Set();
  const did = [];
  const model = {
    account,
    badges: MINE,
    pitches: [
      { tag: "AAAA1111", name: "Lake pitch", mine: true, games: 4, last: 2 },
      { tag: "BBBB2222", name: "Back field", games: 1, last: 1 },
    ],
    chips: null,
    said: "",
    badgeList: () => list,
    sceneNames: () => [["park", "Park"]],
    editCard: (first) => did.push(["edit", first]),
    share: () => did.push(["share"]),
    allPitches: () => did.push(["pitches"]),
    signOut: () => did.push(["signout"]),
    signOutAll: () => did.push(["signout-all"]),
    remove: () => did.push(["delete"]),
    download: () => did.push(["download"]),
    setNewsletter: (on) => did.push(["newsletter", on]),
    listen: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    tell: (next) => {
      Object.assign(model, next);
      for (const fn of [...listeners]) fn();
    },
    did,
    ...more,
  };
  return model;
}

test("You: the face and name, three numbers, the badges' strip, the rows, EDIT and SHARE", async () => {
  await badgeList();
  const host = h("div");
  document.body.append(host);
  const model = fakeAccount({
    tag: "OLE12345",
    email: "x@example.com",
    card: { name: "Ole", king: "day-king", city: null },
  });
  const went = [];
  const closed = [];
  const tab = openYouTab(host, {
    model,
    onBadges: () => went.push("badges"),
    onGames: () => went.push("games"),
    onSettings: () => went.push("settings"),
    onClose: (why) => closed.push(why),
  });
  await settle();
  assert.equal(byTest(host, "account-card-name").textContent, "Ole");
  assert.match(byTest(host, "account-card-tag").textContent, /OLE12345/);
  assert.equal(byTest(host, "you-games").querySelector("b").textContent, "12");
  assert.equal(byTest(host, "you-won").querySelector("b").textContent, "25%");
  assert.equal(byTest(host, "you-pitches").querySelector("b").textContent, "2");
  assert.match(
    byTest(host, "account-pitches").textContent,
    /Lake pitch, Back field/,
  );
  byTest(host, "you-badges").dispatch("click");
  byTest(host, "you-games-row").dispatch("click");
  byTest(host, "you-settings-row").dispatch("click");
  assert.deepEqual(went, ["badges", "games", "settings"]);
  byTest(host, "account-card-edit").dispatch("click");
  byTest(host, "account-card-share").dispatch("click");
  byTest(host, "account-pitches").dispatch("click");
  assert.deepEqual(model.did, [["edit", false], ["share"], ["pitches"]]);
  assert.equal(byTest(host, "account-edit"), null, "a profile: no MAKE");
  // signed out: the tab closes itself
  model.tell({ account: null });
  assert.deepEqual(closed, ["signed-out"]);
  assert.equal(byTest(host, "profile-page"), null);
  tab.close();
  assert.deepEqual(closed, ["signed-out"], "once");
  host.remove();
});

test("You with no profile yet: MAKE YOUR PROFILE, and a first sign-in opens the editor", async () => {
  await badgeList();
  const host = h("div");
  document.body.append(host);
  const model = fakeAccount({ tag: "OLE12345", card: null });
  openYouTab(host, { model, first: true });
  await settle();
  assert.deepEqual(model.did, [["edit", true]]);
  assert.equal(byTest(host, "account-edit").textContent, YOU_TAB_TEXT.make);
  assert.equal(byTest(host, "account-card-edit"), null);
  byTest(host, "account-edit").dispatch("click");
  assert.deepEqual(model.did.at(-1), ["edit", true]);
  host.remove();
});

test("You's numbers: games and won from the badges' counts", async () => {
  const m = badgesModel(await badgeList(), MINE);
  assert.deepEqual(youNumbers(m, [1, 2, 3]), {
    games: "12",
    won: "25%",
    pitches: "3",
  });
  assert.equal(youNumbers(null, []), null);
  const none = badgesModel(await badgeList(), { badges: [] });
  assert.equal(youNumbers(none, null).won, "0%");
  assert.equal(youNumbers(none, null).pitches, null);
});

function fakeDevice() {
  const dev = {
    name: "Swift Birch",
    profile: null,
    muted: false,
    meterSide: "right",
    throwLevel: "club",
    names: { roll: () => ({ text: "Quick Alder" }) },
    setName: (t) => (dev.name = t),
    setMuted: (m) => (dev.muted = m),
    setMeterSide: (v) => (dev.meterSide = v),
    setThrowLevel: (v) => (dev.throwLevel = v),
  };
  return dev;
}

test("Settings: the guest's name, each row a choice in a card; back", async () => {
  const host = h("div");
  document.body.append(host);
  const dev = fakeDevice();
  let back = 0;
  const tab = openSettingsTab(host, {
    dev,
    release: { text: "3.1.2 (3.1.0)" },
    onBack: () => back++,
  });
  await settle();
  assert.equal(byTest(host, "settings-name-text").textContent, "Swift Birch");
  byTest(host, "settings-name-shuffle").dispatch("click");
  await settle();
  assert.equal(byTest(host, "settings-name-text").textContent, "Quick Alder");
  assert.equal(byTest(host, "mute-value").textContent, "On");
  byTest(host, "mute").dispatch("click");
  await settle();
  const pick = byTest(host, "mute-pick");
  assert.ok(pick, "the choices' card");
  const on = choiceIn(pick, "on");
  assert.equal(on.getAttribute("aria-checked"), "true");
  choiceIn(pick, "off").dispatch("click");
  await settle();
  assert.equal(dev.muted, true);
  assert.equal(byTest(host, "mute-pick"), null, "a pick closes the card");
  assert.equal(byTest(host, "mute-value").textContent, "Off");
  byTest(host, "menu-side").dispatch("click");
  await settle();
  choiceIn(byTest(host, "menu-side-pick"), "left").dispatch("click");
  await settle();
  assert.equal(dev.meterSide, "left");
  assert.equal(byTest(host, "settings-version").textContent, "3.1.2 (3.1.0)");
  // a guest has no Account section
  assert.equal(byTest(host, "settings-account"), null);
  byTest(host, "settings-back").dispatch("click");
  assert.equal(back, 1);
  tab.close();
  assert.equal(byTest(host, "settings-over"), null);
  host.remove();
});

test("Settings signed in: the account's rows and actions", async () => {
  const host = h("div");
  document.body.append(host);
  const dev = { ...fakeDevice(), profile: { name: "Ole" } };
  const model = fakeAccount({
    tag: "OLE12345",
    email: "ole@example.com",
    newsletter: false,
    card: { name: "Ole", king: "day-king" },
  });
  openSettingsTab(host, { dev, model, onBack: () => {} });
  await settle();
  assert.equal(byTest(host, "settings-name-row"), null, "the profile's name");
  assert.match(byTest(host, "account-email").textContent, /ole@example.com/);
  assert.equal(byTest(host, "account-newsletter-value").textContent, "Off");
  byTest(host, "account-newsletter").dispatch("click");
  await settle();
  choiceIn(byTest(host, "account-newsletter-pick"), "on").dispatch("click");
  for (const t of [
    "account-download",
    "account-signout",
    "account-signout-all",
    "account-delete",
  ])
    byTest(host, t).dispatch("click");
  assert.deepEqual(model.did, [
    ["newsletter", true],
    ["download"],
    ["signout"],
    ["signout-all"],
    ["delete"],
  ]);
  model.tell({ said: "Signed out." });
  await settle();
  assert.equal(byTest(host, "account-status").textContent, "Signed out.");
  host.remove();
});

test("Badges: the count, Next up, every badge had first; a tap opens its card", async () => {
  const l = await badgeList();
  const host = h("div");
  document.body.append(host);
  openBadgesTab(host, { list: l, mine: MINE });
  await settle();
  const m = badgesModel(l, MINE);
  assert.equal(
    byTest(host, "badges-summary").textContent,
    `3 of ${m.badges.length}`,
  );
  assert.ok(byTest(host, "badges-next"));
  const items = allByTest(host, "badges-item");
  assert.equal(items.length, m.badges.length);
  assert.deepEqual(
    items.slice(0, 3).map((i) => i.dataset.badge),
    badgesOrder(m)
      .slice(0, 3)
      .map((b) => b.id),
  );
  // the had come first
  for (const i of items.slice(0, 3))
    assert.ok(!i.classList.contains("lk-badge-not-yet"));
  assert.ok(items[3].classList.contains("lk-badge-not-yet"));
  const double = items.find((i) => i.dataset.badge === "double");
  assert.match(double.textContent, /Club/);
  double.querySelector("button").dispatch("click");
  await settle();
  assert.ok(byTest(host, "badge-card"));
  const b = m.badges.find((x) => x.id === "double");
  assert.match(tileLine(b), /^Club/);
  host.remove();
});

test("a screen takes the overlays it opened with it, never one from before", () => {
  const ui = h("div");
  document.body.append(ui);
  const earlier = h("div.scrim");
  ui.append(earlier);
  const screen = mountScreen(ui, null);
  // the card editor, opened from the screen, outside its element
  const editor = h("div.scrim");
  ui.append(editor);
  // a confirm that closes itself
  let asked = null;
  const confirm = h("div.scrim");
  confirm.closeLayer = (why) => {
    asked = why;
    confirm.remove();
  };
  ui.append(confirm);
  screen.close();
  assert.equal(editor.parentNode, null, "the editor goes with the screen");
  assert.equal(asked, "parent", "a layer closes itself, told why");
  assert.equal(earlier.parentNode, ui, "an overlay from before stays");
  earlier.remove();
  ui.remove();
});
