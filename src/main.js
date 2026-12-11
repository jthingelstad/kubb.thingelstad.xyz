// The game client's entry (docs/CLIENT.md). The game pages (/practice/ and
// /p/<code>) load it as a module: it shows the title while wasmoon and the
// Lua load, then routes:
//
//   /                  the game's home (play.throwingwood.com; /play/ elsewhere): the
//                      menu is the page's own, a computer's match plays behind it
//   /practice/         the open practice pitch
//   /settings/         the device's settings, from the web game's page
//   /p/<code>?solo=1   a match against the computer on this pitch
//   /p/<code>?watch=1  the computer against itself, match after match
//   /p/<code>?kid=1    the same as ?solo=1 (KID MODE's old link; Kid is gone,
//                      src/game/kid-mode.js)
//   /p/<code>?observe=1  a shared pitch watched without a seat (docs/OBSERVER.md)
//   /p/<code>          a shared pitch: the lobby, then a match with friends
//                      on the link (src/net/pitch.js, docs/MULTIPLAYER.md),
//                      driving the same Game through its seam
//   /e/<code>          the embed: the pitch's replay, read only, in another
//                      site's frame (src/embed/embed.js)
//   /signin/#t=<token> a sign-in link from the mail (accounts, while they are on:
//                      src/ui/signin.js)
//   /t/<TAG>           what a tag names, a player, pitch or game (3.0, while accounts
//                      are on: src/ui/tag-page.js); a game's WATCH plays its replay here
// first, so an error while the other modules load is reported too (src/net/errors.js)
import "./net/errors-boot.js";
import { bot, botLevelOf, unbot } from "./ui/bot-words.js";
import { readConfig, pitchCode, homeOf } from "./site/config.js";
import { Engine } from "./engine/index.js";
import { makeRegistry, majorMinor } from "./engine/registry.js";
import { Game } from "./game/game.js";
import { Sound } from "./game/sound.js";
import { prefs } from "./game/prefs.js";
import {
  Cards,
  FIRST_MATCH,
  SOLO_DEFAULTS,
  soloKept,
  soloSaved,
} from "./ui/cards.js";
import { Menu } from "./ui/menu.js";
import { openSettingsPage } from "./ui/settings.js";
import { firstVisit, openJoinCode } from "./ui/welcome.js";
import { namesOf } from "./game/names.js";
import { showHowto, shouldShowHowto } from "./ui/howto.js";
import { kidStart } from "./game/kid-mode.js";
import { h, button } from "./ui/dom.js";
import { startPitch, tune as pitchTune } from "./net/pitch.js";
import { WatchView } from "./ui/watch-view.js";
import { openReport } from "./ui/report.js";
import { Share } from "./ui/share.js";
import { shareable } from "./net/share.js";
import { openSheet } from "./ui/sheet.js";
import { recordMatch } from "./net/record.js";
import { throwEntry } from "./game/throw-level.js";
import { clientLabel, LOCATION } from "./net/sync.js";
import {
  MATCH_OPTIONS,
  engineConstants,
  OPTION_DEFAULTS,
  useOlderEngine,
  useRoomEngine,
} from "./net/lobby.js";
import { watchFreshness } from "./net/freshness.js";
import { showUpdate } from "./ui/update.js";
import { enginesChanged } from "./site/release.js";
import { startEmbed, embedCode } from "./embed/embed.js";
import { gameInHash } from "./replay/games.js";
import { showOnlineGames } from "./ui/online-games.js";
import { playingNow } from "./ui/playing-now.js";
import { findingApi } from "./net/finding.js";
import {
  sceneFromQuery,
  sceneId,
  takesScene,
  sceneName,
} from "./render/scenes.js";
import { startStamp } from "./game/clock.js";
import {
  saveOf,
  keepSave,
  keptSave,
  readSave,
  clearSave,
  matchId,
  addPending,
  dropPending,
  pendingRecords,
  RECORD_TRIES,
  RESUME_WORDS,
  YIELD_WORDS,
  OLD_SAVE_WORDS,
} from "./game/solo-save.js";
import { holdMatch, matchHeld } from "./game/match-lock.js";
import { goTo, guardLeave, inPlay, reload } from "./game/leave-guard.js";
import { resendGame } from "./net/record.js";
import { takeOldStorage } from "./net/handoff.js";
import { takeServedLook } from "./render/look.js";
import { loadBadgeList } from "./net/badge-list.js";
import { startSocial, socialReady, socialOn } from "./net/social.js";
import { accountApi } from "./net/account.js";
import { badgesApi, knownFrom, momentSelf } from "./net/badges.js";
import {
  engineHasBadges,
  momentThenWinner,
  runBadgeMoment,
} from "./game/badge-flow.js";
import { loadName, saveName } from "./game/player-name.js";
import { accountSection, openSignIn } from "./ui/account.js";
import { badgesCaller } from "./engine/badges-host.js";
import { bootSignIn } from "./ui/signin.js";
import { bootTvSignIn } from "./ui/tv-signin.js";
import { mountHomeAccount } from "./ui/home-account.js";
import {
  loadProfile,
  onProfile,
  playedName,
  profileKing,
  profileName,
  profileSignedIn,
  setProfile,
} from "./game/profile.js";
import { bootTagPage } from "./ui/tag-page.js";
import { findTagForm } from "./ui/find-tag.js";
import { tagApi, tagInPath } from "./net/tags.js";
import { kingChoices } from "./ui/king-picker.js";
import { startReplay, problemText } from "./replay/player.js";
import { isReplay } from "./net/lobby.js";
import {
  startCounts,
  counter,
  sceneAction,
  opponentAction,
} from "./net/counts.js";

const config = readConfig();
// On play.throwingwood.com, the first time: the settings this browser kept on
// throwingwood.com (src/net/handoff.js), before anything here reads them. Never in
// another site's frame (the embed keeps nothing).
if (config.mode !== "embed") await takeOldStorage();
// The social release's switches (src/net/social.js): one ask of /versions.json, every
// part off until it answers, and off on any failure. Never in the embed.
if (config.mode !== "embed") {
  startSocial();
  // the served badge list (/badges.json, src/net/badge-list.js) once badges are on: the
  // board, a player's sheet (an observer's too) and the moment draw from it
  socialReady()
    .then(() => {
      if (socialOn("badges")) loadBadgeList();
    })
    .catch(() => {});
}
const ui = document.getElementById("ui");
const canvas = document.getElementById("pitch");
const params = new URLSearchParams(location.search);
const watching = params.get("watch") === "1";
// /p/<code>?observe=1: watch a shared pitch without taking a seat (docs/OBSERVER.md)
const observing = params.get("observe") === "1";
// The whole pitch in the thrower's view (src/game/pitch-view.js; the default since web
// 1.39.0 on a computer and a tablet, the owner, 2026-12-04; a phone's default is the
// engine's aim camera since 1.41.2, his pick the same day): ?view=off keeps the engine's
// aim camera on this device, ?view=pitch the whole pitch, ?view=auto goes back to the
// default for the device.
{
  const asked = params.get("view");
  if (asked === "off") prefs.set("view", "off");
  else if (asked === "pitch") prefs.set("view", "whole");
  else if (asked === "auto") prefs.set("view", null);
}
// Watching the other side throw (engine 1.13.2's watch cameras): the director, "tv", cuts
// between three angles by default; ?cam=near, side or target holds one on this device,
// ?cam=off keeps the engine's end camera, ?cam=tv goes back to the default.
{
  const asked = params.get("cam");
  if (["near", "side", "target", "off"].includes(asked))
    prefs.set("cam", asked);
  else if (asked === "tv") prefs.set("cam", null);
}
// The test hooks (window.__kubb, the ?pitchserver= and ?api= overrides, the testTogo,
// testScenePick, testMakePitch and testMoment prefs) are this machine's only: on 127.0.0.1 and localhost, where ?test=1 is implied.
// The production site never honours ?test=1, so nobody can turn them on there.
const testing =
  location.hostname === "127.0.0.1" || location.hostname === "localhost";
// a local browser test that is not about the throw to go starts its matches without
// it (the `testTogo` pref, set by tests/game/browser.mjs; honoured only where
// `testing` is)
const togoOff = testing && prefs.get("testTogo", null) === "off";
// and one not about scene first opens the solo card without the scene picker over it
// (the `testScenePick` pref, likewise)
const scenePickOff = testing && prefs.get("testScenePick", null) === "off";
// and one not about making a pitch makes a new one without the card that asks its
// scene, who can find it and a PIN (2.1.2; the `testMakePitch` pref, likewise)
const makeOff = testing && prefs.get("testMakePitch", null) === "off";
// and one not about badges ends its matches on the winner card, with no badge moment
// before it (the `testMoment` pref, likewise)
const momentOff = testing && prefs.get("testMoment", null) === "off";

// The anonymous counts (src/net/counts.js, docs/ANALYTICS.md): sent only by the deploy
// build on the game's own host; a local test reads what would have gone in `counted`.
// The embed counts nothing (another site's readers).
const counted = [];
if (config.mode !== "embed")
  startCounts(config.counts, {
    onCount: testing ? (kind, name) => counted.push(`${kind}:${name}`) : null,
  });
const count = counter();
// the page carries the loading card from its first paint (src/site/layout.mjs LOADING);
// the game's home has none (its menu is up from the first paint), so a card that is
// never shown stands in for it
const loading =
  ui.querySelector("[data-test=loading]") ??
  (config.mode === "home" ? h("div") : null) ??
  ui.appendChild(
    h(
      "div.loading",
      { "data-test": "loading", role: "status" },
      h("h1.display.loading-title", "Kubb", h("span", "Throwing Wood")),
      h("p.loading-text", "Setting out the pitch..."),
    ),
  );

function fail(err) {
  console.error(err);
  loading.remove();
  const box = h(
    "div.card.error",
    { role: "alert", "data-test": "error" },
    h("h2.display", "The pitch did not load"),
    h(
      "p",
      "Something went wrong starting the game in this browser. Reload the page to try again.",
    ),
    h("p.detail", String(err && err.message ? err.message : err)),
    h(
      "div.row",
      button("RELOAD", reload, "go"),
      button("TRY AGAIN", reload, "quiet", {
        "data-test": "offline-retry",
      }),
    ),
  );
  ui.append(h("div.scrim", box));
}

// A shared pitch (or watching one) with no network: the installed game opened offline
// (docs/CLIENT.md "Installed and offline"). The match against the computer and
// practice play from the cache; a pitch needs the pitch server. TRY AGAIN reloads (no
// reload of its own on "online": Chromium fires it on a page that loads offline).
function offlinePitch() {
  const box = h(
    "div.card",
    { role: "alert", "data-test": "offline" },
    h("h2.display", "You are offline"),
    h(
      "p",
      bot(
        "A pitch with friends needs the internet. You can still play the computer or practice.",
      ),
    ),
    h(
      "div.row",
      h(
        "a.btn.go",
        { href: `${location.pathname}?solo=1` },
        bot("PLAY THE COMPUTER"),
      ),
      h("a.btn", { href: "/practice/" }, "PRACTICE"),
      button("TRY AGAIN", reload, "quiet", {
        "data-test": "offline-retry",
      }),
    ),
  );
  ui.append(h("div.scrim", box));
}

const home = () => {
  goTo(homeOf(config));
};

// Every engine the site carries, each made the first time it is asked for
// (docs/ENGINES.md). The page plays on the newest.
const engines = makeRegistry({
  engines: config.engines,
  newest: config.engine,
  create: ({ luaUrl }) =>
    Engine.create({
      sources: luaUrl,
      wasmUrl: config.wasmUrl,
      client: clientLabel(config.version),
      location: LOCATION,
    }),
});
// the room's logic (a shared pitch's document, seats, staying in step) is the
// engine's too: src/net/lobby.js, seats.js and sync.js call it, on the newest
// unless a call names another (a match on a live older engine, docs/ENGINES.md)
engines.onLoad((engine, mm) => {
  if (mm !== engines.newest) return useOlderEngine(engine);
  useRoomEngine(engine);
  // the site's served look (src/render/look.js): the engine checks it, and only a look
  // it takes recolours the renderer; anything else keeps the build's colours
  takeServedLook({ engine });
});

// The Tournament's live neighbours (src/game/neighbours.js): their worker, and the
// bundle it loads, the newest engine's, as the page's own engine does.
const neighbours = config.neighboursUrl
  ? {
      workerUrl: config.neighboursUrl,
      luaUrl: config.engines?.[engines.newest]?.luaUrl ?? config.luaUrl,
      wasmUrl: config.wasmUrl,
    }
  : null;

// The badge moment (socialOn("badges"); src/game/badge-flow.js, docs/CLIENT.md
// "Badges"), or null when badges are off: the engine's work in a worker of its own on
// the newest engine's bundle (or on the page, `engine`, without one), the api's badge
// calls, and signing in from a guest's card.
let badgesCall = null;
function badgesEnv(engine) {
  if (!socialOn("badges") || !socialOn("accounts") || !apiUrl()) return null;
  // a local browser test not about badges plays its matches without the moment
  if (momentOff) return null;
  badgesCall ??= badgesCaller({
    workerUrl: config.badgesUrl ?? null,
    luaUrl: config.engines?.[engines.newest]?.luaUrl ?? config.luaUrl,
    wasmUrl: config.wasmUrl,
    engine,
  });
  const accounts = accountApi({ base: apiUrl() });
  return {
    call: badgesCall,
    api: badgesApi({ base: apiUrl() }),
    accounts,
    // the sign-in sheet over the moment; resolves true once signed in
    signIn: () =>
      new Promise((resolve) => {
        openSignIn(ui, {
          api: accounts,
          turnstile: config.turnstile ?? null,
          // signing in closes the sheet first: the first answer is the one kept
          onSignedIn: () => resolve(true),
          onClose: () => setTimeout(() => resolve(false), 0),
        });
      }),
  };
}

async function makeEngine() {
  if (!engines.newest) throw new Error("this build has no Lua sources");
  const [engine] = await Promise.all([
    engines.loadEngine(engines.newest),
    document.fonts?.load('900 40px "Londrina Solid"').catch(() => null),
  ]);
  return engine;
}

// The embed: no menu, no sound, no how-to, nothing sent; the engine only when
// there is a replay to play.
async function bootEmbed() {
  const made = await startEmbed({
    ui,
    code: embedCode(),
    n: gameInHash(location.hash),
    apiUrl: apiUrl(),
    engines,
    makeGame: async () => {
      const engine = await makeEngine();
      const cards = new Cards(ui);
      const game = new Game({
        engine,
        canvas,
        ui,
        sound: null,
        cards,
        neighbours,
      });
      game.onError = fail;
      game.start();
      return game;
    },
  });
  loading.remove();
  if (testing) window.__kubb = { config, engines, embed: made };
  document.body.dataset.ready = "1";
}

// /settings/: the device's settings (src/ui/settings.js) from the web game's page,
// the same rows as MENU's. No game: the engine is loaded for the name row only (its
// names.* calls, src/game/names.js).
async function bootSettings() {
  const engine = await makeEngine();
  const names = namesOf(engine);
  await socialReady();
  // signed in with a profile, the page is Your profile (src/game/profile.js): asked
  // first, for a moment at most, so the guest's page does not show and then turn
  loadProfileOnce();
  await Promise.race([
    profileAsked,
    new Promise((done) => setTimeout(done, switchWaitMs)),
  ]);
  loading.remove();
  openSettingsPage(ui, {
    home,
    names,
    release: config.release,
    account: accountRows(engine, names),
  });
  count.screen("/settings");
  if (testing) window.__kubb = { config, engine, names, counted };
  document.body.dataset.ready = "1";
}

// Settings' Account rows (src/ui/account.js), made each time Settings opens, while
// accounts are on (socialOn("accounts")); else null and nothing about accounts shows.
// The account's calls go to the page's own /api, with its cookie (src/net/account.js).
function accountRows(engine, names) {
  return (dev) =>
    socialOn("accounts") && config.apiUrl
      ? accountSection({
          root: ui,
          api: accountApi({ base: config.apiUrl }),
          names,
          engine,
          turnstile: config.turnstile ?? null,
          device: dev,
          // the page's profile name follows what the account rows show
          onAccount: setProfile,
          badges: socialOn("badges")
            ? badgesApi({ base: config.apiUrl })
            : null,
          pitches: socialOn("pitches")
            ? findingApi({ base: config.apiUrl })
            : null,
        })
      : null;
}

// /signin/: the link in a sign-in mail (src/ui/signin.js). The engine only for the
// player card a first sign-in makes.
async function bootSignInPage() {
  await socialReady();
  loading.remove();
  await bootSignIn(ui, {
    on: socialOn("accounts") && !!config.apiUrl,
    api: config.apiUrl ? accountApi({ base: config.apiUrl }) : null,
    engine: () => makeEngine(),
    names: namesOf,
    deviceName: (names) => loadName(prefs, names),
    setDeviceName: (names, t) => saveName(prefs, names, t),
    home,
  });
  if (testing) window.__kubb = { config, counted };
  document.body.dataset.ready = "1";
}

// /tv/#<code>: a phone signs in an Apple TV (src/ui/tv-signin.js). No engine.
async function bootTvPage() {
  await socialReady();
  loading.remove();
  await bootTvSignIn(ui, {
    on: socialOn("accounts") && !!config.apiUrl,
    api: config.apiUrl ? accountApi({ base: config.apiUrl }) : null,
    turnstile: config.turnstile ?? null,
    home,
  });
  if (testing) window.__kubb = { config };
  document.body.dataset.ready = "1";
}

// /t/<TAG>: what a tag names (src/ui/tag-page.js), from GET /api/tag/<TAG>. The engine
// only for a player's badges and avatar names, or for WATCH, which plays a kept game's
// replay on this page over a Game made then (as the embed does).
async function bootTag() {
  await socialReady();
  loading.remove();
  let game = null;
  let player = null;
  const shown = await bootTagPage(ui, {
    on: socialOn("accounts") && !!apiUrl(),
    api: apiUrl() ? tagApi({ base: apiUrl() }) : null,
    tag: tagInPath(location.pathname),
    engine: () => makeEngine(),
    sceneNames: (engine) => kingChoices(engine),
    badgeList: (engine) => {
      const r = engine.call("badges.list", {}) ?? null;
      return r?.badges ? r : (r?.value ?? null);
    },
    watch: async (data, back) => {
      const engine = await makeEngine();
      if (!isReplay(data)) return { problem: problemText("old") };
      if (!game) {
        game = new Game({
          engine,
          canvas,
          ui,
          sound: null,
          cards: new Cards(ui),
          neighbours,
        });
        game.onError = fail;
        game.start();
      }
      const p = await startReplay({
        data,
        engines,
        game,
        root: ui,
        close: () => {
          player?.destroy();
          player = null;
          back();
        },
      });
      if (!p) return { problem: problemText("old") };
      if (p.problem) return { problem: problemText(p.problem) };
      player = p;
      count.screen("/replay");
      if (testing) (window.__kubb ??= {}).replay = p;
      return { ok: true };
    },
    home,
    go: (code) => location.assign(`/t/${code}${carryLocal()}`),
  });
  if (testing) window.__kubb = { config, counted, tag: shown };
  document.body.dataset.ready = "1";
}

// The local test overrides a link on this page carries on (127.0.0.1 and localhost).
function carryLocal() {
  if (!testing) return "";
  const carry = ["pitchserver", "api", "social"]
    .filter((k) => params.get(k))
    .map((k) => `${k}=${encodeURIComponent(params.get(k))}`)
    .join("&");
  return carry ? `?${carry}` : "";
}

// ---------- the game's home ----------

// The game's home (play.throwingwood.com/; the owner, 2026-12-04: "That should take us
// directly to the game ... it still looks like a website"): the menu is in the page from
// its first paint (src/site/landing.mjs homeScreen), and behind it, as on the iPhone's
// home, the computer plays the computer in the Park, Pro against Pro, raising by
// itself, no wind, at most 40 turns, the next match starting by itself. Scenery only:
// no sound, no HUD, no card, nothing kept or sent. Under Reduce Motion the pitch stands
// still. A hidden tab plays nothing.
export const homeTune = {
  level: "pro",
  scene: "day",
  maxTurns: 40,
  nextMs: 2200, // a finished match rests this long before the next is set out
};

async function bootHome() {
  count.screen("/home");
  socialReady().then(() => {
    // The page paints the bot words from the first (the Words board: no "Play the
    // computer" flash); with `bots` off they go back to today's (src/ui/bot-words.js)
    for (const el of document.querySelectorAll(
      '[data-test="home-solo"], [data-test="home-watch"]',
    ))
      el.textContent = unbot(el.textContent);
  });
  // who is signed in, beside the gear (Jamie, 2026-12-09: on the main screen, not only
  // in Settings): src/ui/home-account.js, while accounts are on
  socialReady().then(() => {
    if (!socialOn("accounts") || !apiUrl()) return;
    mountHomeAccount({
      el: document.querySelector("[data-home-account]"),
      api: accountApi({ base: apiUrl() }),
      turnstile: config.turnstile ?? null,
      root: ui,
    }).catch((err) => console.warn("The account status did not show:", err));
    // Find by tag (3.0): a tag typed or pasted goes to its page, /t/<TAG>
    const find = document.querySelector("[data-find-tag]");
    if (find) {
      find.replaceChildren(
        findTagForm({
          go: (code) => location.assign(`/t/${code}${carryLocal()}`),
        }),
      );
      find.hidden = false;
    }
  });
  // Playing now, pitches near me and the pitches you watch (2.1, while the `pitches`
  // switch is on: src/ui/playing-now.js), in place of the open games list
  const finding = mountPlayingNow();
  // JOIN WITH A CODE (2.1.2, the Arriving board): the whole code or a pasted link, in
  // one sheet over the home (src/ui/welcome.js); the local overrides travel on the link
  const joinCode = document.querySelector("[data-join-code]");
  if (joinCode) {
    joinCode.hidden = false;
    joinCode.addEventListener("click", () =>
      openJoinCode(ui, {
        go: (code) => {
          const carry = testing
            ? ["pitchserver", "api", "social"]
                .filter((k) => params.get(k))
                .map((k) => `${k}=${encodeURIComponent(params.get(k))}`)
                .join("&")
            : "";
          location.assign(`/p/${code}${carry ? `?${carry}` : ""}`);
        },
      }),
    );
  }
  // Your online games (#games): from the device's list at once, the names judged
  // again once the engine is here
  showOnlineGames(document);
  let game = null;
  try {
    const engine = await makeEngine();
    const cards = new Cards(ui);
    game = new Game({
      engine,
      canvas,
      ui,
      sound: null,
      cards,
      neighbours: null,
    });
  } catch (err) {
    // the menu works without it: the pitch behind simply stays empty
    console.warn("The match behind the home screen did not start:", err);
    document.body.dataset.ready = "1";
    return;
  }
  finding.then((f) => {
    f?.setEngine(game.engine);
    f?.setGame?.(game);
  });
  showOnlineGames(document, { names: game.names });
  addEventListener("hashchange", () => {
    if (location.hash === "#games")
      showOnlineGames(document, { names: game.names });
  });
  game.noCards = true;
  game.scenery = true;
  game.seat = { sides: [], cpu: true };
  game.localSide = null;
  game.fastCpu = false;
  game.onError = (err) => console.warn("The home screen's match stopped:", err);
  let first = "A";
  let timer = null;
  const play = () => {
    clearTimeout(timer);
    timer = null;
    const team = (name) => ({
      name,
      players: [{ name, level: homeTune.level }],
    });
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: { A: team("North"), B: team("South") },
      cpu: "both",
      ...(takesComputer() ? { computer: homeTune.level } : {}),
      first,
      raising: "auto",
      wind: "off",
      ...sceneOpt(homeTune.scene),
      maxTurns: homeTune.maxTurns,
      start: startStamp(new Date()),
    });
    first = first === "A" ? "B" : "A";
  };
  const still = !!game.reducedMotion?.matches;
  if (still) game.newPractice(sceneOpt(homeTune.scene));
  else {
    game.onNeed = (need) => {
      if (need.kind === "over") timer = setTimeout(play, homeTune.nextMs);
    };
    play();
  }
  game.start();
  document.body.classList.add("home-live");
  if (testing) window.__kubb = { config, engine: game.engine, game, counted };
  document.body.dataset.ready = "1";
}

// The game's home's Playing now (src/ui/playing-now.js), once the switches have
// answered and only while `pitches` is on: the open games list in #online goes, and
// this takes its place. Resolves the panel, or null.
async function mountPlayingNow() {
  await socialReady();
  const server = pitchUrl();
  if (!socialOn("pitches") || !server) return null;
  const online = document.getElementById("online");
  if (!online) return null;
  online.querySelector("[data-pitchserver]")?.remove();
  const base = config.apiUrl ?? null;
  let signedIn = false;
  if (socialOn("accounts") && base)
    signedIn = !!(await accountApi({ base })
      .me()
      .catch(() => null));
  // the local overrides travel on the links, as public/js/open-games.js carries them
  const carry = testing
    ? ["pitchserver", "api", "social"]
        .filter((k) => params.get(k))
        .map((k) => `${k}=${encodeURIComponent(params.get(k))}`)
        .join("&")
    : "";
  return playingNow(online, {
    pitchUrl: server,
    carry,
    api: base ? findingApi({ base }) : null,
    signedIn,
    sheetRoot: ui,
  });
}

// The signed-in player's profile name (src/game/profile.js), asked of the api once a
// page, while accounts are on; never waited on by a match. Signed out, no profile or no
// answer: the guest's view.
let profileAsked = Promise.resolve(null);
let profileAsking = false;
function loadProfileOnce() {
  if (profileAsking || !socialOn("accounts") || !apiUrl()) return profileAsked;
  profileAsking = true;
  profileAsked = loadProfile(accountApi({ base: apiUrl() }));
  return profileAsked;
}

// The social switches, waited for at most switchWaitMs (src/net/social.js).
const switchWaitMs = 1500;
const switches = () =>
  Promise.race([
    socialReady(),
    new Promise((done) => setTimeout(done, switchWaitMs)),
  ]);

async function boot() {
  if (config.mode === "home") return bootHome();
  if (config.mode === "embed") return bootEmbed();
  if (config.mode === "settings") return bootSettings();
  if (config.mode === "signin") return bootSignInPage();
  if (config.mode === "tag") return bootTag();
  if (config.mode === "tv") return bootTvPage();
  const engine = await makeEngine();
  // the social switches (src/net/social.js), which have almost always answered by now:
  // waited for a moment at most, then read as the device last saw them
  await switches();
  // who is signed in (src/game/profile.js), in the background
  loadProfileOnce();
  const sound = new Sound(config.sounds || "/sounds/");
  const cards = new Cards(ui);
  const game = new Game({
    engine,
    canvas,
    ui,
    sound,
    cards,
    neighbours,
  });
  game.onError = fail;
  // closing the tab mid-match asks first (src/game/leave-guard.js)
  guardLeave(() => inPlay(game));
  const howto = (onDone) => showHowto(ui, game, onDone);
  const code = pitchCode();
  const mode =
    config.mode === "practice" || !code
      ? "practice"
      : params.get("solo") === "1" || params.get("kid") === "1"
        ? "solo"
        : watching
          ? "watch"
          : "pitch";
  // ?scene=night (neon, day) on practice, solo and watch, over the saved Scene;
  // never on a shared pitch, whose scene is the host's (src/render/scenes.js)
  const asked =
    mode !== "pitch" ? sceneFromQuery(location.search, MATCH_OPTIONS) : null;
  let pitch = null;
  // Feedback goes to the api: none in this build, no SEND FEEDBACK.
  const report = apiUrl()
    ? () =>
        openReport(ui, {
          game,
          mode,
          config,
          pitch,
          url: apiUrl(),
        })
    : null;
  // a shared pitch's finished match is read from its own engine (docs/ENGINES.md)
  const sheet = () =>
    pitch?.openSheet ? pitch.openSheet() : openSheet(ui, { game });
  // A solo or watch match, when it ends, goes to the api to be kept
  // (src/net/record.js); a shared pitch's server records it.
  const record = (opts = {}) =>
    apiUrl()
      ? recordMatch({ game, mode, config, url: apiUrl(), ...opts })
      : Promise.resolve(false);
  const menu = new Menu(ui, {
    game,
    sound,
    account: accountRows(engine, game.names),
    howto: () => howto(),
    home,
    resign: () => {
      const r = game.resign(game.localSide || "A");
      if (r?.ok !== false) count.action("match_resigned");
      return r;
    },
    // the practice pitch's Scene (the solo card has its own row)
    scene:
      mode === "practice"
        ? (s) => {
            prefs.set("practiceScene", s);
            game.practiceScene(s);
            const scene = sceneAction(currentScene(s));
            if (scene) count.action(scene);
          }
        : null,
    sheet,
    report,
    // watching: WIDE VIEW or THROWER'S VIEW (startWatch sets it)
    view: null,
    // the release label at the foot of the menu, "0.2.0 (0.8.1)"
    release: config.release?.text ? { text: config.release.text } : null,
  });

  // A new deploy while this tab is open: say so, never reload on our own. On a
  // shared pitch the button waits for the match to end (src/ui/update.js).
  const canReload = () =>
    mode !== "pitch" ||
    !(game.mode === "match" && game.need && game.need.kind !== "over");
  const freshness = watchFreshness({
    release: config.release,
    onStale: (deployed) =>
      showUpdate(ui, {
        canReload,
        changed: enginesChanged(config.release, deployed),
      }),
  });

  if (testing) {
    window.__kubb = {
      engine,
      engines,
      game,
      sound,
      cards,
      menu,
      config,
      pitch: null,
      watchTune,
      // a shared pitch's timings (the host's absence, an observer's step back)
      pitchTune,
      report,
      sheet,
      freshness,
      recorded: [],
      counted,
    };
  }
  loading.remove();

  if (mode === "practice") {
    startPractice(game, cards, asked);
  } else if (mode === "solo" || mode === "watch") {
    const env = {
      sheet,
      // the test hook keeps each send's outcome
      record: (opts) => {
        const sent = record(opts);
        if (testing) window.__kubb.recorded.push(sent);
        return sent;
      },
      // whether this page can send a record at all (an api address)
      recording: !!apiUrl(),
    };
    if (mode === "solo")
      startSolo(game, cards, {
        ...env,
        menu,
        asked,
      });
    else startWatch(game, cards, { ...env, menu, asked });
  } else if (navigator.onLine === false) {
    offlinePitch();
  } else {
    pitch = startPitch({
      game,
      togoOff,
      makeOff,
      cards,
      ui,
      code,
      home,
      pitchUrl: pitchUrl(),
      apiUrl: apiUrl(),
      // 2.1, finding a game (docs/MULTIPLAYER.md "Finding a game"): revision 3, cards,
      // house pitches, a pitch's place and Watch a pitch, while the switch is on
      pitches: socialOn("pitches"),
      accounts: socialOn("accounts"),
      accountUrl: config.apiUrl ?? null,
      // making a pitch needs an account (3.0): the sign-in sheet, true once signed in
      signIn: socialOn("accounts")
        ? () =>
            new Promise((resolve) => {
              openSignIn(ui, {
                api: accountApi({ base: apiUrl() }),
                turnstile: config.turnstile ?? null,
                onSignedIn: () => resolve(true),
                onClose: () => setTimeout(() => resolve(false), 0),
              });
            })
        : null,
      sheet: () => openSheet(ui, { game }),
      menu,
      engines,
      observe: observing,
      // the lobby asks whether this tab is behind when its players share no version
      freshness,
      // the welcome's HOW TO THROW (src/ui/welcome.js)
      howto: (onDone) => howto(onDone),
      // the badge moment at a match's end, while badges are on
      badges: observing ? null : badgesEnv(game.engine),
      // Settings' Hollers (the Hollers board): off, no HOLLER and no holler shown
      hollersOn: () => prefs.get("hollers", "on") !== "off",
    });
    if (testing) window.__kubb.pitch = pitch;
  }
  game.start();
  document.body.dataset.ready = "1";
  // a device new to the game on a pitch link has the welcome card, which offers
  // HOW TO THROW itself (src/ui/welcome.js); and a device that has thrown has
  // learnt (it came in by a pitch's welcome and never saw the guide): reloading a
  // shared pitch mid-match must not put the guide over its turn
  const welcomed = mode === "pitch" && firstVisit(prefs);
  if (
    shouldShowHowto() &&
    firstVisit(prefs) &&
    !params.has("nohowto") &&
    !watching &&
    !observing &&
    !welcomed
  )
    howto();
}

// ---------- practice ----------

// The scene the engine takes on this page's newest engine (0.9 on), as an option for
// newPractice and newMatch: none on an older one, which draws the day.
const sceneOpt = (id) =>
  takesScene({ OPTION_DEFAULTS }) ? { scene: currentScene(id) } : {};
const currentScene = (id) =>
  MATCH_OPTIONS?.find(([k]) => k === "scene")?.[2]?.some(([v]) => v === id)
    ? sceneId(id)
    : "day";

function startPractice(game, cards, asked) {
  // the scene decides the surface (engine 1.10.0: a scene, its surface and its set
  // are one unit)
  const scene = asked ?? prefs.get("practiceScene", "day");
  game.newPractice(sceneOpt(scene));
  count.screen("/practice");
  count.action("practice_started");
  const sceneCount = sceneAction(currentScene(scene));
  if (sceneCount) count.action(sceneCount);
  // What practice throws: BATONS or KUBBS, both shown, the one in use
  // pressed. It was one DRILL button labelled with the mode it switched to
  // (BATONS while drilling), a Playdate menu toggle; the rail says the same
  // word as the pressed button.
  const pick = (kubbs) => {
    if (!!game.need?.drill !== kubbs)
      game.practiceDo(
        () => game.engine.setDrill(kubbs),
        { type: "drill", on: kubbs },
        mark,
      );
    mark();
  };
  const batons = button("BATONS", () => pick(false), "small", {
    "aria-pressed": "true",
    "data-test": "batons",
  });
  const kubbs = button("KUBBS", () => pick(true), "small", {
    "aria-pressed": "false",
    "data-test": "drill",
  });
  const mark = () => {
    const on = !!game.need?.drill;
    batons.setAttribute("aria-pressed", String(!on));
    kubbs.setAttribute("aria-pressed", String(on));
  };
  const tray = h(
    "div.tray",
    { "data-test": "tray" },
    h("div.tray-pair", { role: "group", "aria-label": "Throw" }, batons, kubbs),
    button(
      "RESET",
      () => {
        game.practiceDo(() => game.engine.reset(), { type: "reset" }, mark);
        mark();
      },
      "small",
      { "data-test": "reset" },
    ),
  );
  document.getElementById("ui").append(tray);
  game.setHeader("practice");
  cards.root.dataset.mode = "practice";
}

// ---------- a match against the computer ----------

// The computer's level is a match option since engine 0.9 (`computer`, recorded in
// the match's setup); the computer's player entry names it too, which is how an
// older engine is told.
const takesComputer = () => MATCH_OPTIONS.some(([k]) => k === "computer");
// engine 1.4's throw to go, and engine 1.3's throw levels, by what the newest engine has
const takesTogo = () => MATCH_OPTIONS.some(([k]) => k === "togo");
const takesThrow = () => {
  try {
    return Array.isArray(engineConstants()?.THROW_LEVELS);
  } catch {
    return false;
  }
};

function startSolo(game, cards, { sheet, record, recording, menu, asked }) {
  game.seat = { sides: ["A"], cpu: true };
  game.localSide = "A";
  // the computer's turn at 1x, 2x or 4x, or skipped (engine 1.4; Game.cpuFactor)
  game.fastCpu = true;
  // the match is kept on the device after every action (src/game/solo-save.js): it
  // claims the slot when it starts or is resumed, then writes while the slot is its own;
  // a newer match in another tab takes it, and this one is told once
  let told = false;
  const tab = Math.random().toString(36).slice(2, 10);
  const keep = (claim = false) => {
    // the engine the match plays on: the newest, or the carried one a kept match
    // was made on (resume)
    const s = saveOf(game, majorMinor(game.engine?.version) ?? engines.newest);
    if (!s || !locks.has(s.id) || keepSave(s, { claim, tab }) || told) return;
    told = true;
    let close;
    close = cards.notice({
      kicker: bot(YIELD_WORDS.kicker),
      title: YIELD_WORDS.title,
      text: bot(YIELD_WORDS.text),
      actions: [[YIELD_WORDS.back, () => close(), "go"]],
      test: "kept-elsewhere",
    });
  };
  game.onTracked = () => keep(false);
  // the lock on the match this tab plays (match-lock.js), and its id
  const locks = new Map();
  const own = async (id) => {
    const release = await holdMatch(id);
    if (!release) return false;
    locks.set(id, release);
    told = false;
    return true;
  };
  const letGo = (id) => {
    locks.get(id)?.();
    locks.delete(id);
  };
  const playingId = () => matchId(game.trail?.start);
  // the counts of a match starting and ending (docs/ANALYTICS.md): the screen, its
  // scene and the computer's level
  let finished = null;
  const countStart = (o) => {
    count.screen("/solo");
    count.action("match_started_solo");
    const scene = sceneAction(currentScene(o.scene));
    if (scene) count.action(scene);
    const level = opponentAction(o.computer);
    if (level) count.action(level);
  };
  // MAKE A HIGHLIGHT REEL on the winner card: the match is shared (with the name picked
  // on the share card) only when that card's SHARE is pressed (src/ui/share.js). Not
  // while watching the computer against itself (docs/REEL.md), nor in practice.
  let share = null;
  const options = ({ sceneFirst = false } = {}) =>
    cards.options((o) => play(o), {
      sceneFirst,
      home,
      // and your name, this device's too: a generated one, shown plain and changed in
      // Settings (SETTINGS; Jamie, 2026-12-10: a guest's name changes only there);
      // signed in with a profile, the profile's name
      names: game.names,
      name: game.playerName,
      setName: (t) => game.setPlayerName(t),
      onName: (f) => game.onPlayerName(f),
      settings: menu ? () => menu.settingsAlone() : null,
      profile: profileName(),
      onProfile,
      // the Scene row: ?scene= over the saved one; the pitch behind shows the pick
      scene: asked,
      onScene: (id) => game.showScene(id),
      // the Scene tiles' pictures are the game's own drawing of the pitch
      game,
    });
  const play = async (o) => {
    share?.destroy();
    share = null;
    // a new match plays on the newest engine, after a kept one on an older (resume)
    const newest = engines.loaded(engines.newest);
    if (newest && game.engine !== newest) game.useEngine(newest);
    game.showScene(null); // the match's own view carries it now
    // signed in with a profile, the match is played under the profile's name, typed
    // (engine 3.0.1 on) or made; else the device's (src/game/profile.js playedName)
    const you = playedName(game.names, profileName(), o.name);
    const now = new Date();
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: {
        A: {
          name: you,
          players: [
            {
              name: you,
              level: game.level,
              // the person's throw (engine 1.3 on), the device's
              ...throwEntry(game.throwLevel, takesThrow()),
            },
          ],
        },
        B: {
          name: "Computer",
          players: [{ name: "Computer", level: o.computer }],
        },
      },
      cpu: "B",
      ...(takesComputer() ? { computer: o.computer } : {}),
      ...sceneOpt(o.scene),
      first: "A",
      opening: o.opening,
      raising: o.raising,
      wind: o.wind,
      surface: o.surface,
      set: o.set,
      // the throw to go (engine 1.4): on unless the card turned it off
      ...(takesTogo() ? { togo: o.togo !== "off" && !togoOff } : {}),
      start: startStamp(now),
    });
    countStart(o);
    if (await own(playingId())) keep(true);
  };
  game.onNeed = (need) => {
    cards.tick(game);
    if (need.kind === "over") {
      // sent once (the trail is marked), kept apart until the api has kept it; the
      // finished match leaves the slot, if it is still its own (solo-save.js)
      const id = playingId();
      // the winner card of a match this device played, once a match
      if (finished !== id) {
        finished = id;
        count.action("match_finished_solo");
      }
      // the badge moment (docs/CLIENT.md "Badges"): never on an engine before badges;
      // the match goes with the sign-in cookie, so a signed-in player's earns
      const badges = engineHasBadges(game.engine?.version)
        ? badgesEnv(game.engine)
        : null;
      const trail = game.trail;
      let sentMessage = null;
      if (!recording) {
        clearSave(id);
        letGo(id);
      } else {
        const sent = record({
          ...(badges ? { credentials: "same-origin" } : {}),
          onMessage: (message) => {
            sentMessage = message;
            addPending(id, message);
            clearSave(id);
          },
        });
        Promise.resolve(sent).then((ok) => {
          settlePending(id, ok);
          letGo(id);
        });
      }
      share?.destroy();
      share =
        apiUrl() && shareable({ trail: game.trail, need })
          ? new Share({
              root: ui,
              game,
              url: apiUrl(),
              // a guest's name changes in Settings, not on the share card
              settings: menu ? () => menu.settingsAlone() : null,
            })
          : null;
      if (testing && window.__kubb) window.__kubb.share = share;
      const winner = () =>
        cards.winner(need, {
          rematch: () => options(),
          sheet,
          home,
          // SHARE: the share card, which makes the match's link and its reel
          shareMatch: share,
          // "Club Bot wins": the computer's side by its level
          botLevel: botLevelOf(game.trail?.start),
        });
      // the badge moment first, then the winner card (the MatchEnd board)
      if (badges && trail?.kind === "match")
        momentThenWinner(
          ({ open }) => soloMoment(badges, trail, () => sentMessage, open),
          winner,
          { onOpen: () => cards.dropCue() },
        );
      else winner();
    }
  };
  // The badge moment of a match on this device: the person's card, with what they
  // have from the api (a guest's faded, "Sign in to keep these": signing in sends the
  // match again, with the cookie, for the api to count).
  // Guest or not comes from the account (profileSignedIn), never from a badges call that
  // failed: a call that fails twice shows no moment (momentSelf).
  const soloMoment = async (b, trail, message, open) => {
    const self = await momentSelf(b.api, profileSignedIn());
    if (!self) return null;
    const { guest, mine } = self;
    return runBadgeMoment({
      root: ui,
      call: b.call,
      open,
      inputs: {
        start: trail.start,
        log: trail.actions.map((a, i) => ({
          a,
          h: trail.hashes?.[i] ?? undefined,
        })),
      },
      where: "device",
      players: [
        {
          name: playedName(game.names, profileName(), game.playerName),
          // the player's own king (avatar), signed in; a guest's is the moment's own
          king: guest ? null : profileKing(),
          me: true,
          guest,
          known: knownFrom(mine),
        },
      ],
      keep: async () => {
        if (!(await b.signIn())) return null;
        if (!message() || !apiUrl()) return null;
        const ok = await resendGame({
          url: apiUrl(),
          message: message(),
          credentials: "same-origin",
        });
        return ok ? "Kept. These are yours." : null;
      },
    });
  };
  const begin = () => {
    // PLAY NOW on the landing page (?play=1, src/site/landing.mjs): a device with no
    // kept match options plays at once on FIRST_MATCH, kept as the card's options as
    // START keeps them, so the next PLAY NOW opens the card; else the card as ever.
    if (params.get("play") === "1" && !soloKept(prefs.get("solo", null))) {
      prefs.set("solo", FIRST_MATCH);
      play({ ...FIRST_MATCH, name: game.playerName });
      return;
    }
    // a pitch behind the options card
    const kept = soloSaved(asked ? { scene: asked } : null);
    game.newPractice({ surface: kept.surface, ...sceneOpt(kept.scene) });
    // scene first (2.1.2): the picker, unless the address asked for a scene
    options({ sceneFirst: !asked && !scenePickOff });
  };
  const resume = async (offered) => {
    if (!(await own(offered.id))) return begin();
    // The card may have stayed open while another tab played and closed.
    const save = readSave(engines.carried());
    if (save?.id !== offered.id) {
      letGo(offered.id);
      return begin();
    }
    try {
      // a match kept on an older engine the page carries goes on on that engine
      // (docs/ENGINES.md): it is loaded first
      if (save.engine !== engines.newest)
        game.useEngine(await engines.loadEngine(save.engine));
      // the slot holds this save already; a match that is over records itself as it
      // is entered and leaves the slot (onNeed), so nothing is written here
      game.resumeMatch(save);
      // a match carried on is the same match: the screen again, no new start
      count.screen("/solo");
    } catch (err) {
      console.warn("The kept match could not be resumed:", err);
      letGo(save.id);
      clearSave(save.id);
      begin();
    }
  };
  // records a finished match left unsent (a closed tab, a failed send), not live in
  // another tab: tried once more, in the background
  if (recording) resendPending();
  // a match in progress kept on this device: RESUME or NEW MATCH (PLAY NOW too); never
  // one being played in another tab
  // (the newest engine or a live older one: one kept for replays alone is not played on)
  const found = keptSave(engines.live());
  const { old, save } = found;
  // one made on an older engine than the page carries: told once, plainly, then the
  // normal start (the save is gone, so a reload does not tell it again)
  if (old) {
    const kept = soloSaved(asked ? { scene: asked } : null);
    game.newPractice({ surface: kept.surface, ...sceneOpt(kept.scene) });
    let close;
    close = cards.notice({
      kicker: bot(OLD_SAVE_WORDS.kicker),
      title: OLD_SAVE_WORDS.title,
      text: OLD_SAVE_WORDS.text,
      actions: [
        [
          OLD_SAVE_WORDS.ok,
          () => {
            close();
            begin();
          },
          "go",
        ],
      ],
      test: "solo-old",
    });
    count.action("old_data_refused");
    return;
  }
  if (!save) return begin();
  matchHeld(save.id).then(async (held) => {
    if (held) return begin();
    // a Kid match KID MODE kept before Kid was taken out (src/game/kid-mode.js): let go
    // without a word, never offered, never recorded
    if (kidStart(save.start)) {
      if (await own(save.id)) {
        clearSave(save.id);
        letGo(save.id);
      }
      return begin();
    }
    // one that is already over (the page went during its last throw): straight to its
    // winner card, which records it; never offered
    if (save.over) return resume(save);
    game.newPractice({ ...sceneOpt(save.scene) });
    cards.resume(save, RESUME_WORDS, sceneName(save.scene) ?? null, {
      resume: () => resume(save),
      fresh: async () => {
        if (await own(save.id)) {
          clearSave(save.id);
          letGo(save.id);
        }
        begin();
      },
    });
  });
}

// A finished match's record (solo-save.js "pending"): kept, it is dropped; not kept,
// it waits for a later load, which tries it once more (resendPending), then it is
// dropped with a warning. Only ever its own entry, by id.
function settlePending(id, ok) {
  if (ok) return dropPending(id);
  const p = pendingRecords().find((r) => r.id === id);
  if (p && p.tries >= RECORD_TRIES) {
    console.warn(
      `This match could not be recorded (${p.tries} tries); it is not kept to try again.`,
    );
    dropPending(id);
  }
}

async function resendPending() {
  for (const p of pendingRecords()) {
    if (await matchHeld(p.id)) continue;
    addPending(p.id, p.message); // the try counts before it is made
    resendGame({ url: apiUrl(), message: p.message }).then((ok) =>
      settlePending(p.id, ok),
    );
  }
}

// ---------- the computer against itself ----------

export const watchTune = {
  nextMs: 20000, // the winner card stays up this long before the next match
  // The pace (Jamie, 2026-11-16: "slow it down. Think more like Zen
  // screensaver ... more natural player like pauses"): seconds, each a range
  // drawn from evenly. Shown only; a hidden tab plays at the match's pace.
  zen: {
    before: [1.5, 4], // the thrower stands before every throw
    turn: [4, 7], // more when the other team steps up
    change: [2, 4], // more between the kubbs and the batons
    holdAfter: 2.4, // the pitch rests after a throw (a match: 0.8)
  },
  maxTurns: 60, // a safety net: matches end in 5 to 30 turns
};

// Nobody touches it. The computer throws for both teams and raises and places
// its own punishment kubbs (the session shows no cards for a computer's
// side). When a match ends the winner card stays up for watchTune.nextMs and
// the next match starts by itself, the other team throwing first; STOP on
// the card holds it there. The options are the solo card's, as last saved.
// The Game runs unattended: a timer steps it while the tab is hidden. Each
// match is sent to be recorded once, when it ends, hidden tab or not.
function startWatch(game, cards, { sheet, record, menu, asked }) {
  game.seat = { sides: [], cpu: true };
  game.localSide = null;
  game.fastCpu = false;
  game.unattended = true;
  game.zen = watchTune.zen;
  watchView(game, menu);
  count.screen("/watch");
  count.action("watch_started");
  let first = "A";
  let timer = null;
  const play = () => {
    clearTimeout(timer);
    timer = null;
    cards.close();
    const o = soloSaved();
    const now = new Date();
    const team = (name) => ({ name, players: [{ name, level: o.computer }] });
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: { A: team("North"), B: team("South") },
      cpu: "both",
      // the card's Computer level for both
      ...(takesComputer() ? { computer: o.computer } : {}),
      first,
      opening: o.opening,
      raising: "auto",
      wind: o.wind,
      surface: o.surface,
      set: o.set,
      // the solo card's Scene, or the address's
      ...sceneOpt(asked ?? o.scene),
      maxTurns: watchTune.maxTurns,
      start: startStamp(now),
    });
    first = first === "A" ? "B" : "A";
  };
  game.onNeed = (need) => {
    cards.tick(game);
    if (need.kind !== "over") return;
    record();
    cards.winner(need, {
      rematch: play,
      again: "NEXT MATCH",
      sheet,
      note: `The next match starts in ${Math.round(watchTune.nextMs / 1000)} seconds.`,
      stop: () => {
        clearTimeout(timer);
        timer = null;
      },
      home,
    });
    timer = setTimeout(play, watchTune.nextMs);
  };
  play();
}

// The view while watching: the wide view (the default) or the thrower's, and the
// free camera in the wide view (src/ui/watch-view.js, docs/OBSERVER.md).
function watchView(game, menu) {
  new WatchView({ game, ui, menu }).on();
}

// ---------- a shared pitch ----------

// The pitch server's address and the api's: the build's, or, only when testing
// (127.0.0.1 or localhost), ?pitchserver= and ?api= overrides so a test (or
// `npm run dev`) can run its own (tools/pitch-dev.mjs).
function pitchUrl() {
  const o = params.get("pitchserver");
  if (testing && o && /^wss?:\/\//.test(o)) return o;
  return config.pitchUrl;
}

function apiUrl() {
  const o = params.get("api");
  if (testing && o && /^https?:\/\//.test(o)) return o;
  return config.apiUrl;
}

boot().catch(fail);
