// The tabs and the new look's parts (src/ui/look/, docs/CLIENT.md "The tabs"), drawn
// into the small stand-in DOM (tests/ui/fake-dom.mjs): the parts, the three bars as the
// canvas draws them signed in and out, the Play tab's words and links, and the shell
// moving between tabs, opening each tab's screen in the middle and closing it again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDom, byTest } from "./fake-dom.mjs";

const { createElement: c } = await import("preact");
const { mount } = await import("../../src/ui/preact/bridge.js");
const { h } = await import("../../src/ui/dom.js");
const { PopTitle, BigButton, Card, RoundButton, PitchArt, PARTS_TEXT } =
  await import("../../src/ui/look/parts.jsx");
const {
  TopBar,
  GameBar,
  WideBar,
  tabsFor,
  TAB_IDS,
  BAR_TEXT,
  chipsWords,
  faceSrc,
} = await import("../../src/ui/look/bars.jsx");
const { PlayScreen, PLAY_TEXT, chipLine, mountShell } =
  await import("../../src/ui/look/shell.jsx");
const { whoFrom, mountHomeAccount } =
  await import("../../src/ui/home-account.js");
const { body } = fakeDom();

const settle = () => new Promise((r) => setTimeout(r, 0));

function draw(Component, props) {
  const parent = h("div");
  body.append(parent);
  mount(Component, props, parent);
  return parent;
}

const IN = { state: "in", name: "Ole", king: "day-king" };
const OUT = { state: "out" };

test("the parts: the pop title, the two buttons, the round control", () => {
  const t = draw(PopTitle, { children: "Pitches", size: 44, test: "t" });
  assert.equal(byTest(t, "t").className, "lk-pop");
  assert.equal(byTest(t, "t").tagName, "H1");
  assert.equal(byTest(t, "t").style.fontSize, "44px");

  const go = draw(BigButton, { children: "PLAY", size: "xl", test: "go" });
  assert.equal(byTest(go, "go").className, "lk-big lk-big-go lk-big-xl");
  assert.equal(byTest(go, "go").tagName, "BUTTON");
  const link = draw(BigButton, {
    kind: "plain",
    href: "/practice/",
    children: "Practice",
    test: "plain",
  });
  assert.equal(byTest(link, "plain").tagName, "A");
  assert.equal(
    byTest(link, "plain").className,
    "lk-big lk-big-plain lk-big-md",
  );

  let tapped = 0;
  const round = draw(RoundButton, {
    label: "Settings",
    onClick: () => tapped++,
    test: "round",
    size: "lg",
  });
  assert.equal(byTest(round, "round").className, "lk-round lk-round-lg");
  byTest(round, "round").dispatch("click");
  assert.equal(tapped, 1);
  assert.ok(draw(PitchArt, { h: 36 }).querySelector(".lk-pitch-art"));
});

test("the card: a title, a line, the close X; X and a tap on the dim close it", () => {
  const why = [];
  const el = draw(Card, {
    title: "Seat open",
    sub: "Anyone can sit here.",
    onClose: (w) => why.push(w),
    test: "seat",
    children: c("p", null, "Body"),
  });
  const card = byTest(el, "seat");
  assert.equal(card.getAttribute("role"), "dialog");
  assert.equal(card.querySelector(".lk-card-title").textContent, "Seat open");
  assert.equal(
    card.querySelector(".lk-card-sub").textContent,
    "Anyone can sit here.",
  );
  const close = byTest(el, "seat-close");
  assert.equal(close.getAttribute("aria-label"), PARTS_TEXT.close);
  close.dispatch("click");
  const scrim = byTest(el, "seat-scrim");
  scrim.dispatch("pointerdown", { target: scrim, currentTarget: scrim });
  assert.deepEqual(why, ["close", "scrim"]);
  // no onClose, no X
  const fixed = draw(Card, { title: "Wait", test: "fixed" });
  assert.equal(byTest(fixed, "fixed-close"), null);
});

test("the tabs a player has: five signed in, Pitches and PLAY otherwise", () => {
  assert.deepEqual(TAB_IDS, ["pitches", "locker", "play", "badges", "you"]);
  assert.deepEqual(tabsFor("in"), TAB_IDS);
  assert.deepEqual(tabsFor("no-card"), TAB_IDS);
  assert.deepEqual(tabsFor("out"), ["pitches", "play"]);
  assert.deepEqual(tabsFor("unknown"), ["pitches", "play"]);
  assert.equal(chipsWords(1240), "1,240");
  assert.equal(chipsWords(null), "0");
  assert.equal(BAR_TEXT.chips(1240), "1,240 chips. Open the Locker");
});

test("who the bars show, from the account", () => {
  assert.deepEqual(whoFrom(undefined), { state: "unknown" });
  assert.deepEqual(whoFrom(null), { state: "out" });
  assert.deepEqual(whoFrom({ id: "a" }), { state: "no-card" });
  assert.deepEqual(whoFrom({ card: { name: "Ole", king: "night" } }), {
    state: "in",
    name: "Ole",
    king: "night",
  });
  // your face: your avatar; anyone else the Park king (greyed by the style)
  assert.match(faceSrc(IN, 36), /^\/art\/avatars\/day-king-\d+\.png$/);
  assert.match(faceSrc(OUT, 36), /^\/art\/avatars\/day-king-\d+\.png$/);
});

test("the top bar: the logo, the chips and the gear signed in; SIGN IN signed out", () => {
  let gear = 0;
  let chips = 0;
  const signed = draw(TopBar, {
    who: IN,
    chips: 1240,
    onSettings: () => gear++,
    onChips: () => chips++,
  });
  const pill = byTest(signed, "look-chips");
  assert.equal(pill.textContent, "1,240");
  assert.equal(pill.getAttribute("aria-label"), "1,240 chips. Open the Locker");
  pill.dispatch("click");
  assert.equal(chips, 1);
  assert.equal(byTest(signed, "home-signin"), null);
  const g = byTest(signed, "home-settings");
  assert.equal(g.getAttribute("href"), "/settings/");
  assert.equal(g.getAttribute("aria-label"), "Settings");
  g.dispatch("click", { button: 0 });
  assert.equal(gear, 1);
  assert.ok(signed.querySelector(".lk-logo"));
  // emotes off: the balance stays, but there is no Locker to open
  const plain = byTest(draw(TopBar, { who: IN, chips: 80 }), "look-chips");
  assert.equal(plain.textContent, "80");
  assert.equal(plain.tagName.toLowerCase(), "span");
  assert.equal(plain.getAttribute("aria-label"), "80 chips");

  let asked = 0;
  const out = draw(TopBar, { who: OUT, chips: null, onSignIn: () => asked++ });
  assert.equal(byTest(out, "look-chips"), null);
  const sign = byTest(out, "home-signin");
  assert.equal(sign.textContent, "Sign in");
  sign.dispatch("click");
  assert.equal(asked, 1);
  // not heard yet: no SIGN IN, no chips, the gear alone
  const unknown = draw(TopBar, { who: { state: "unknown" } });
  assert.equal(byTest(unknown, "home-signin"), null);
  assert.ok(byTest(unknown, "home-settings"));
});

test("the game bar: five tabs with art, PLAY the King with no word, your name on You", () => {
  const picked = [];
  const el = draw(GameBar, {
    active: "play",
    who: IN,
    onTab: (id) => picked.push(id),
  });
  const tabs = el.querySelectorAll(".lk-tab");
  assert.deepEqual(
    tabs.map((t) => t.dataset.tab),
    ["pitches", "locker", "play", "badges", "you"],
  );
  const play = tabs[2];
  assert.equal(play.getAttribute("aria-current"), "page");
  assert.equal(play.querySelector(".lk-tab-word"), null);
  assert.ok(play.querySelector(".lk-tab-king"));
  assert.equal(tabs[0].getAttribute("aria-current"), null);
  // You: your face and name, the old head's hooks
  const you = byTest(el, "home-account-card");
  assert.equal(you, tabs[4]);
  assert.equal(byTest(el, "home-account-name").textContent, "Ole");
  assert.equal(you.getAttribute("aria-label"), "Ole. Your profile");
  for (const t of tabs) t.dispatch("click");
  assert.deepEqual(picked, TAB_IDS);

  // signed out: two tabs
  const out = draw(GameBar, { active: "pitches", who: OUT });
  assert.deepEqual(
    out.querySelectorAll(".lk-tab").map((t) => t.dataset.tab),
    ["pitches", "play"],
  );
  assert.equal(byTest(out, "look-gamebar").dataset.tabs, "2");
  // signed in with no profile yet: You makes one
  const bare = draw(GameBar, { who: { state: "no-card" } });
  assert.ok(byTest(bare, "home-make-card"));
  assert.equal(
    byTest(bare, "home-make-card").querySelector(".lk-tab-word").textContent,
    "You",
  );
  // a switch off: the shell's list
  const two = draw(GameBar, { who: IN, tabs: ["pitches", "play", "you"] });
  assert.equal(two.querySelectorAll(".lk-tab").length, 3);
});

test("the wide bar: logo, the tabs in a pill, the chips, the gear", () => {
  const el = draw(WideBar, { active: "pitches", who: IN, chips: 12 });
  const tabs = el.querySelectorAll(".lk-wtab");
  assert.equal(tabs.length, 5);
  assert.equal(tabs[0].getAttribute("aria-current"), "page");
  assert.equal(tabs[2].textContent, "PLAY");
  assert.ok(byTest(el, "look-chips"));
  assert.ok(byTest(el, "home-settings"));
  assert.equal(byTest(el, "home-account-name").textContent, "Ole");
  const out = draw(WideBar, { who: OUT });
  assert.equal(out.querySelectorAll(".lk-wtab").length, 2);
  assert.equal(byTest(out, "home-signin").textContent, "Sign in");
});

test("PLAY: hello, the Backyard to play or change, today's chips, three more ways", () => {
  const hrefs = [];
  const pitchHref = (q) => {
    hrefs.push(q);
    return `/p/abc?${q}`;
  };
  const el = draw(PlayScreen, {
    who: IN,
    today: { paid: 3, of: 5 },
    solo: { line: "Park · you vs Club Bot", level: "club" },
    pitchHref,
  });
  assert.equal(byTest(el, "look-hello").textContent, "Back for more, Ole?");
  assert.equal(
    byTest(el, "look-backyard-line").textContent,
    "Park · you vs Club Bot",
  );
  assert.equal(
    byTest(el, "look-backyard-play").getAttribute("href"),
    "/p/abc?solo=1&play=1",
  );
  assert.equal(
    byTest(el, "look-backyard-change").getAttribute("href"),
    "/p/abc?solo=1",
  );
  assert.equal(
    byTest(el, "look-chipline").textContent,
    "2 more chip games today",
  );
  assert.equal(byTest(el, "look-friend").getAttribute("href"), "/p/abc?make=1");
  assert.equal(byTest(el, "look-practice").getAttribute("href"), "/practice/");
  assert.equal(byTest(el, "look-watch").getAttribute("href"), "/p/abc?watch=1");
  // a fresh pitch as it is pressed
  const before = hrefs.length;
  byTest(el, "look-friend").dispatch("pointerdown", {
    currentTarget: byTest(el, "look-friend"),
  });
  assert.equal(hrefs.length, before + 1);

  let asked = 0;
  const out = draw(PlayScreen, {
    who: OUT,
    pitchHref,
    onSignIn: () => asked++,
    wide: true,
  });
  assert.equal(byTest(out, "look-hello").textContent, "Hej! Want a game?");
  assert.equal(byTest(out, "look-hello").className, "lk-pop");
  byTest(out, "look-chipline").querySelector("button").dispatch("click");
  assert.equal(asked, 1);
});

test("the chip line's words", () => {
  assert.equal(chipLine(OUT, null), PLAY_TEXT.signIn);
  assert.equal(chipLine(IN, null), null);
  assert.equal(chipLine(IN, { paid: 4, of: 5 }), "1 more chip game today");
  assert.equal(chipLine(IN, { paid: 5, of: 5 }), PLAY_TEXT.chipsDone);
  assert.equal(
    chipLine({ state: "unknown" }, { paid: 0, of: 5 }),
    "5 more chip games today",
  );
});

test("the shell: PLAY first, a tab's screen opens in the middle and goes with the next tab", async () => {
  const ui = h("div#ui");
  const pick = h("div.pick", { "data-test": "home" });
  ui.append(pick);
  body.append(ui);
  const opened = [];
  const closed = [];
  const screen =
    (id) =>
    (host, { onClose }) => {
      opened.push(id);
      const el = h("div", { "data-test": `screen-${id}` });
      host.append(el);
      return {
        close: (why) => {
          el.remove();
          closed.push([id, why]);
          onClose(why);
        },
        el,
      };
    };
  let settings = 0;
  const shell = mountShell(ui, {
    pick,
    open: {
      you: screen("you"),
      badges: screen("badges"),
      locker: screen("locker"),
    },
    openSettings: () => {
      settings++;
      return { close: () => {} };
    },
  });
  assert.equal(ui.firstChild, shell.el);
  assert.equal(pick.parentNode, shell.host);
  assert.equal(shell.tab(), "play");
  assert.equal(pick.hidden, true);
  assert.ok(byTest(shell.el, "look-play"));
  // not signed in: two tabs; You is not there, so PLAY
  await shell.show("you");
  assert.equal(shell.tab(), "play");
  assert.deepEqual(opened, []);

  shell.set({ who: IN, chips: 5 });
  assert.equal(byTest(shell.el, "look-chips").textContent, "5");
  await shell.show("pitches");
  assert.equal(pick.hidden, false);
  assert.equal(shell.el.dataset.shown, "pitches");
  await shell.show("you");
  assert.deepEqual(opened, ["you"]);
  assert.ok(byTest(shell.host, "screen-you"));
  assert.equal(pick.hidden, true);
  // the next tab closes it
  byTest(shell.el, "tab-badges").dispatch("click");
  await settle();
  assert.deepEqual(closed, [["you", "tab"]]);
  assert.equal(shell.tab(), "badges");
  assert.ok(byTest(shell.host, "screen-badges"));
  // the chips open the Locker, closing Badges; the gear opens Settings
  byTest(shell.el, "look-chips").dispatch("click");
  await settle();
  assert.equal(shell.tab(), "locker");
  assert.deepEqual(closed.at(-1), ["badges", "tab"]);
  byTest(shell.el, "home-settings").dispatch("click", { button: 0 });
  assert.equal(settings, 1);
  // signed out from inside a tab: back to PLAY, two tabs
  shell.set({ who: OUT, chips: null });
  await settle();
  assert.equal(shell.tab(), "play");
  assert.equal(shell.el.querySelectorAll(".lk-tab").length, 2);
  ui.remove();
});

test("a screen closed from inside goes back to PLAY", async () => {
  const ui = h("div");
  body.append(ui);
  let close;
  const shell = mountShell(ui, {
    open: {
      you: (host, { onClose }) => {
        close = (why) => onClose(why);
        return { close: () => onClose("tab") };
      },
    },
  });
  shell.set({ who: IN });
  await shell.show("you");
  assert.equal(shell.tab(), "you");
  close("signed-out");
  await settle();
  assert.equal(shell.tab(), "play");
  ui.remove();
});

test("the account half: heard once, sign in, set", async () => {
  const heard = [];
  const acct = await mountHomeAccount({
    api: { me: async () => null },
    root: h("div"),
    onAccount: (a) => heard.push(a),
  });
  assert.deepEqual(heard, [null]);
  assert.equal(acct.account(), null);
  acct.set({ card: { name: "Ole" } });
  assert.equal(heard.at(-1).card.name, "Ole");
  // no answer: nothing said, the home a guest's
  const none = [];
  const quiet = await mountHomeAccount({
    api: {
      me: async () => {
        throw new Error("down");
      },
    },
    root: h("div"),
    onAccount: (a) => none.push(a),
  });
  assert.deepEqual(none, []);
  assert.equal(quiet.account(), undefined);
  assert.equal(await mountHomeAccount({ api: null }), null);
});

test("the style has every part, and the home shows the shell", () => {
  const css = readFileSync(
    new URL("../../public/game.css", import.meta.url),
    "utf8",
  );
  for (const sel of [
    ".lk-shell",
    ".lk-host",
    ".lk-pop",
    ".lk-big",
    ".lk-round",
    ".lk-card",
    ".lk-close",
    ".lk-topbar",
    ".lk-gamebar",
    ".lk-widebar",
    ".lk-pill",
    ".lk-chips",
    ".lk-signin",
    ".lk-backyard",
    ".lk-tiles",
    ".lk-page",
    ".lk-page-main",
    ".lk-row",
    ".lk-set-row",
    ".lk-choice",
    ".lk-badge-grid",
    ".lk-emote-grid",
    ".lk-star",
    ".lk-shop-grid",
    ".lk-shop-tile",
    ".lk-shop-stage",
    ".pick-more-card",
  ])
    assert.ok(css.includes(`${sel} {`) || css.includes(`${sel},`), sel);
  assert.match(css, /body\.home\s+#ui\s+> :not\(\s*\.pick,\s*\.lk-shell,/);
  // no italics on sans-serif type in the new look
  const look = css.slice(css.indexOf("the tabs and the new look's parts"));
  assert.doesNotMatch(look, /font-style:\s*italic/);
});
