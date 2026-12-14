// Emotes nearly anytime (web 3.0.28, docs/EMOTES.md "Off a pitch", docs/CLIENT.md
// "Emotes"): the button stays through your own aim and leaves the throw's keys alone,
// hides only under a card that covers the pitch (not the end card), the picker keeps
// off the throw's controls, and off a pitch (LocalEmotes) a signed-in player's emote
// plays here, at its place, kept for the end card's REPLAY and sent nowhere.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";
import { EmoteBar, coveredByCard, placePicker } from "../../src/ui/emotes.js";
import { LocalEmotes } from "../../src/game/local-emotes.js";
import { startSocial, resetSocial } from "../../src/net/social.js";

fakeDom();

const ids = [
  "ready",
  "crown-tip",
  "pitch-wave",
  "timber",
  "nice",
  "oops",
  "close",
  "gg",
];
const cat = {
  byId: new Map(
    ids.map((id) => [
      id,
      { id, name: id, still: `${id}.png`, ms: 2500, tier: "free" },
    ]),
  ),
  emotes: ids.map((id) => ({ id, name: id, tier: "free", free: true })),
  free: ids,
  shells: {},
  playMs: 2500,
};
const catalog = {
  current: () => cat,
  load: async () => cat,
  art: () => ({ still: "x.png", anim: new Promise(() => {}) }),
  prefetch() {},
};

const el = (cls, ...kids) => {
  const e = document.createElement("div");
  e.className = cls;
  for (const k of kids) e.append(k);
  return e;
};

test("covered: a dim card, a sheet, the badge moment or a replay; never the end card", () => {
  assert.equal(coveredByCard(el("ui")), false);
  assert.equal(coveredByCard(el("ui", el("card-layer"))), false);
  assert.equal(
    coveredByCard(el("ui", el("card-layer", el("scrim end-scrim")))),
    false,
    "the end card leaves the pitch above it",
  );
  assert.equal(coveredByCard(el("ui", el("card-layer", el("scrim")))), true);
  assert.equal(coveredByCard(el("ui", el("scrim"))), true);
  assert.equal(coveredByCard(el("ui", el("badge-moment"))), true);
  assert.equal(coveredByCard(el("ui replaying")), true);
  assert.equal(coveredByCard(null), false);
});

test("the picker keeps off the throw's controls", () => {
  const size = { w: 300, h: 150 };
  // portrait phone: the button at the top left, room below it
  const button = { left: 10, top: 100, right: 50, bottom: 140 };
  assert.deepEqual(placePicker({ button, size, screen: { w: 500, h: 900 } }), {
    left: 10,
    top: 146,
  });
  // sideways phone: ARC and TILT under the button, no room above it: right of them
  const screen = { w: 844, h: 390 };
  const clear = [
    { left: 10, top: 200, right: 120, bottom: 290 },
    { left: 10, top: 296, right: 120, bottom: 380 },
    { left: 780, top: 40, right: 830, bottom: 380 }, // the light bar's side
  ];
  const at = placePicker({ button, size, screen, clear });
  const hits = clear.filter(
    (r) =>
      at.left < r.right &&
      at.left + size.w > r.left &&
      at.top < r.bottom &&
      at.top + size.h > r.top,
  );
  assert.deepEqual(hits, [], JSON.stringify(at));
  assert.ok(at.top + size.h <= screen.h && at.left + size.w <= screen.w);
  // nowhere is clear: the least covered, still on the screen
  const all = [{ left: 0, top: 0, right: 844, bottom: 390 }];
  const forced = placePicker({ button, size, screen, clear: all });
  assert.ok(forced.left >= 0 && forced.top >= 0);
  assert.ok(forced.top + size.h <= screen.h);
});

test("a key on the button or in the picker never reaches the game's keys", async () => {
  const ui = document.createElement("div");
  const sent = [];
  const bar = new EmoteBar({ ui, catalog, send: (id) => sent.push(id) });
  bar.show(true);
  let stopped = 0;
  const key = (code, key) => ({
    code,
    key,
    stopPropagation: () => stopped++,
  });
  bar.toggle.dispatch("keydown", key("Space", " "));
  bar.toggle.dispatch("keyup", key("Space", " "));
  bar.toggle.dispatch("keydown", key("Enter", "Enter"));
  assert.equal(stopped, 3);
  // an arrow on the button still aims
  bar.toggle.dispatch("keydown", key("ArrowLeft", "ArrowLeft"));
  assert.equal(stopped, 3);
  bar.toggle.dispatch("keyup", key("Enter", "Enter"));
  assert.equal(stopped, 4, "a release whose press stayed here stays too");
  await bar.openSheet();
  const scrim = byTest(ui, "emote-picker").parentNode;
  scrim.dispatch("keydown", key("ArrowUp", "ArrowUp"));
  scrim.dispatch("keyup", key("ArrowUp", "ArrowUp"));
  assert.equal(stopped, 6, "every key pressed in the picker stays there");
  // an arrow held for the aim (its press went to the game) and Space winding a
  // throw, let go in the picker: the game hears them let go
  scrim.dispatch("keyup", key("ArrowLeft", "ArrowLeft"));
  scrim.dispatch("keyup", key("Space", " "));
  bar.toggle.dispatch("keyup", key("ArrowRight", "ArrowRight"));
  assert.equal(stopped, 6, "a key held for the game is let go for it");
  scrim.dispatch("keydown", key("Escape", "Escape"));
  assert.equal(bar.open, false);
  // quiet only under a card: the button stays shown otherwise
  bar.quiet(false);
  assert.equal(bar.bar.hidden, false);
  bar.quiet(true);
  assert.equal(bar.bar.hidden, true);
  bar.destroy();
});

describeLocal();

function describeLocal() {
  before(() => {
    resetSocial();
    startSocial({
      fetch: null,
      search: "?social=emotes,accounts",
      hostname: "127.0.0.1",
    });
  });
  after(() => resetSocial());

  const fakeGame = () => ({
    sound: null,
    mode: "match",
    need: { kind: "throw" },
    trail: { kind: "match", start: "s1", actions: [] },
  });
  const make = (opts = {}) => {
    const ui = document.createElement("div");
    const game = opts.game ?? fakeGame();
    const asked = [];
    const fetch = async (url, init) => {
      asked.push(`${init?.method ?? "GET"} ${url}`);
      return new Response(JSON.stringify({ owned: ids, fav: ids }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    let t = 1000;
    const local = new LocalEmotes({
      game,
      ui,
      base: "/api",
      catalog,
      fetch,
      now: () => t,
      signedIn: () => true,
      ...opts,
    });
    local.tick();
    return { local, ui, game, asked, later: (ms) => (t += ms) };
  };

  test("off a pitch: a signed-in player's emote plays here and goes nowhere", async () => {
    const { local, ui, game, asked, later } = make();
    assert.equal(local.bar.bar.hidden, false, "the button");
    game.trail.actions.push({}, {});
    local.tick();
    later(700);
    local.send("ready");
    const near = byTest(ui, "emote-near");
    assert.equal(near.hidden, false);
    assert.equal(near.dataset.emote, "ready");
    // the rest: a second at once is not sent
    local.send("timber");
    assert.equal(near.dataset.emote, "ready");
    assert.deepEqual(local.keptFor(game.trail), [
      { s: 2, d: 700, by: "A", id: "ready" },
    ]);
    // after the match is over: played, not kept
    local.bar.restUntil = 0;
    game.need = { kind: "over" };
    local.send("gg");
    assert.equal(near.dataset.emote, "gg");
    assert.equal(local.keptFor(game.trail).length, 1);
    // another match: nothing of the last one
    assert.equal(local.keptFor({ kind: "match", start: "s2" }), null);
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(
      asked.every((a) => a.startsWith("GET ")),
      `only asks: ${asked}`,
    );
    local.destroy();
  });

  test("watching: with the crowd, kept as the watcher's", () => {
    const { local, ui, game } = make({ place: () => "crowd" });
    local.send("pitch-wave");
    assert.equal(byTest(ui, "emote-crowd").dataset.emote, "pitch-wave");
    assert.equal(local.keptFor(game.trail)[0].by, "w");
    local.destroy();
  });

  test("a guest, or no match in play: no button, nothing plays", () => {
    const guest = make({ signedIn: () => false });
    assert.equal(guest.local.bar.bar.hidden, true);
    guest.local.send("ready");
    assert.equal(byTest(guest.ui, "emote-near").hidden, true);
    guest.local.destroy();

    let playing = true;
    const between = make({ when: () => playing });
    assert.equal(between.local.bar.bar.hidden, false);
    playing = false;
    between.local.tick();
    assert.equal(between.local.bar.bar.hidden, true);
    between.local.destroy();

    const noApi = make({ base: null });
    assert.equal(noApi.local.bar.bar.hidden, true);
    noApi.local.destroy();
  });
}
