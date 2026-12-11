// Settings inside the profile (Jamie, 2026-12-10: "settings probably should just be a
// section inside of your profile ... once a player actually has an account and a name,
// they should not see the shuffle name selector or any of that stuff. That's only for
// anonymous players that do not have an account."): src/game/profile.js and the cards
// that read it (src/ui/settings.js youRow, deviceRows, settingsCard), drawn into the
// small stand-in DOM on the vendored engine's names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

// wasmoon reads `document` as it loads: bring the modules in first, then the stand-in.
const { Engine } = await import("../../src/engine/index.js");
const { bundleLua } = await import("../../tools/lua-bundle.mjs");
const { namesOf } = await import("../../src/game/names.js");
const profile = await import("../../src/game/profile.js");
const { youRow, deviceRows, settingsCard, SETTINGS_TEXT } =
  await import("../../src/ui/settings.js");
const engine = await Engine.create({ sources: bundleLua() });
const names = namesOf(engine);
fakeDom();
globalThis.requestAnimationFrame ??= () => 0;

const GUEST = names.roll("player").text;
const TYPED = "King Thing";

const device = (over = {}) => ({
  names,
  name: GUEST,
  setName() {},
  get profile() {
    return profile.profileName();
  },
  meterSide: "right",
  setMeterSide() {},
  oneKey: false,
  setOneKey() {},
  ...over,
});

test("the profile name: an account's card name, else null, heard on each change", async () => {
  profile.setProfile(null);
  const heard = [];
  const stop = profile.onProfile((n) => heard.push(n));
  profile.setProfile({ email: "x", card: null });
  assert.equal(profile.profileName(), null, "no profile yet");
  profile.setProfile({ card: { name: TYPED } });
  assert.equal(profile.profileName(), TYPED);
  profile.setProfile({ card: { name: TYPED } }); // the same: not heard again
  profile.setProfile(null);
  stop();
  profile.setProfile({ card: { name: GUEST } });
  assert.deepEqual(heard, [TYPED, null]);
  // an api that does not answer is the guest's view
  profile.setProfile(null);
  assert.equal(
    await profile.loadProfile({ me: () => Promise.reject(new Error("down")) }),
    null,
  );
  assert.equal(
    await profile.loadProfile({ me: async () => ({ card: { name: TYPED } }) }),
    TYPED,
  );
  profile.setProfile(null);
});

test("the profile keeps the king and whether anyone is signed in", async () => {
  profile.setProfile(null);
  assert.equal(profile.profileSignedIn(), false);
  assert.equal(profile.profileKing(), null);
  profile.setProfile({ card: { name: TYPED, king: "mars" } });
  assert.equal(profile.profileSignedIn(), true);
  assert.equal(profile.profileKing(), "mars");
  // signed in with no card yet: signed in, no king
  profile.setProfile({ card: null });
  assert.equal(profile.profileSignedIn(), true);
  assert.equal(profile.profileKing(), null);
  profile.setProfile(null);
});

test("a solo match is played under the profile's name, typed or made, on this engine", () => {
  assert.equal(profile.playedName(names, null, GUEST), GUEST);
  assert.equal(profile.playedName(names, TYPED, GUEST), TYPED);
  const made = names.roll("player").text;
  assert.equal(profile.playedName(names, made, GUEST), made);
  // a name the engine would not take (here: posing as a bot) plays as the guest
  assert.equal(profile.playedName(names, "Robot Ann", GUEST), GUEST);
  // an engine before typed names: the guest's
  const old = { passes: () => false, typed: () => null };
  assert.equal(profile.playedName(old, TYPED, GUEST), GUEST);
});

test("the solo card's name row: a guest's picker, or the profile's name with no CHANGE", () => {
  const guest = youRow("solo", { names, name: GUEST });
  assert.equal(byTest(guest.el, "solo-name").hidden, false);
  assert.equal(byTest(guest.el, "solo-profile").hidden, true);
  assert.equal(byTest(guest.el, "solo-name-text").textContent, GUEST);

  const mine = youRow("lobby", {
    names,
    name: GUEST,
    profile: TYPED,
    caption: "You are",
  });
  assert.equal(byTest(mine.el, "lobby-name").hidden, true, "no picker");
  assert.equal(byTest(mine.el, "lobby-profile").hidden, false);
  assert.equal(byTest(mine.el, "lobby-profile-name").textContent, TYPED);
  assert.match(
    byTest(mine.el, "lobby-profile").textContent,
    /From your profile\./,
  );
  // signing out brings the guest's name back
  mine.setProfile(null);
  assert.equal(byTest(mine.el, "lobby-name").hidden, false);
  assert.equal(byTest(mine.el, "lobby-profile").hidden, true);
});

test("Settings' rows: the name row for a guest only", () => {
  profile.setProfile(null);
  const tests = (rows) =>
    rows.map((r) => r.dataset?.test ?? r.tagName?.toLowerCase());
  assert.ok(
    tests(deviceRows(device(), () => {})).includes("settings-name-row"),
  );
  profile.setProfile({ card: { name: TYPED } });
  const rows = tests(deviceRows(device(), () => {}));
  assert.ok(!rows.includes("settings-name-row"));
  assert.ok(rows.includes("menu-side"));
  profile.setProfile(null);
});

test("signed in with a profile, the card is Your profile: the profile first, then This device", () => {
  profile.setProfile(null);
  const account = { el: document.createElement("div") };
  account.el.dataset.test = "account";
  const card = settingsCard(device(), { done() {}, account });
  document.body.append(card.el);
  const title = () => byTest(card.el, "settings-title").textContent;
  // a guest: Settings, kept on this device, the name for now with SHUFFLE, This device
  assert.equal(title(), "Settings");
  assert.ok(byTest(card.el, "settings-kept"));
  assert.ok(byTest(card.el, "settings-name-row"));
  assert.ok(byTest(card.el, "settings-name-shuffle"));
  assert.equal(byTest(card.el, "settings-heading").textContent, "This device");

  profile.setProfile({ card: { name: TYPED } });
  assert.equal(title(), SETTINGS_TEXT.profileTitle);
  assert.equal(title(), "Your profile");
  assert.equal(card.el.getAttribute("aria-label"), "Your profile");
  assert.equal(byTest(card.el, "settings-name-row"), null, "no name picker");
  assert.equal(byTest(card.el, "settings-kept"), null);
  const heading = byTest(card.el, "settings-heading");
  assert.equal(heading.textContent, "This device");
  const kids = card.el.children;
  assert.ok(
    kids.indexOf(account.el) < kids.indexOf(heading.parentNode),
    "the profile first, then This device",
  );
  assert.ok(byTest(card.el, "settings-done"));

  // signed out: Settings again, with the guest's name
  profile.setProfile(null);
  assert.equal(title(), "Settings");
  assert.ok(byTest(card.el, "settings-name-row"));
  card.destroy();
  card.el.remove();
});

test("without accounts the card is Settings, whatever the profile", () => {
  profile.setProfile({ card: { name: TYPED } });
  const card = settingsCard(device(), { done() {} });
  assert.equal(byTest(card.el, "settings-title").textContent, "Settings");
  assert.ok(byTest(card.el, "settings-name-row"), "the name row stays");
  card.destroy();
  profile.setProfile(null);
});

test("on a pitch a guest's name is plain text, changed in Settings", () => {
  const row = youRow("lobby", {
    names,
    name: GUEST,
    change: false,
    caption: "You are",
  });
  assert.equal(byTest(row.el, "lobby-name-change"), null, "no CHANGE");
  assert.equal(byTest(row.el, "lobby-name-text").textContent, GUEST);
  assert.equal(
    byTest(row.el, "lobby-name-note").textContent,
    "Change your name in Settings.",
  );
  const other = names.roll("player").text;
  row.setName(other);
  assert.equal(byTest(row.el, "lobby-name-text").textContent, other);
  row.setProfile(TYPED);
  assert.equal(byTest(row.el, "lobby-name").hidden, true);
  assert.equal(byTest(row.el, "lobby-profile-name").textContent, TYPED);
});
