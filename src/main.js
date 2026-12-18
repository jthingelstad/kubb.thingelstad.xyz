// The game client's entry (docs/CLIENT.md). The game pages (/practice/ and
// /p/<code>) load it as a module: it shows the title while wasmoon and the
// Lua load, then routes:
//
//   /                  the game's home (play.throwingwood.com; /play/ elsewhere):
//                      Pick a pitch, with the Park opening on a fresh visit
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
import { openingPark } from "./render/opening.js";
import { bot, botLevelOf, botName } from "./ui/bot-words.js";
import { readConfig, pitchCode, homeOf } from "./site/config.js";
import { Engine } from "./engine/index.js";
import { makeRegistry, majorMinor } from "./engine/registry.js";
import { Game } from "./game/game.js";
import { errorDetailOf } from "./game/error-game.js";
import { crumb, setDetail } from "./net/crumbs.js";
import { timedTune } from "./game/timed.js";
import { LocalEmotes } from "./game/local-emotes.js";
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
import { openSettingsPage, prefsDevice } from "./ui/settings.js";
import { slide } from "./ui/push.js";
import { firstVisit } from "./ui/welcome.js";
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
import { lineupOf, matchTeams } from "./game/backyard.js";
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
import { mountYourGames } from "./ui/your-games.js";
import { mountPickPitch, backyardLine } from "./ui/pick-pitch.js";
import { openPitchCard } from "./ui/pitch-card.js";
import { findingApi, houseNames } from "./net/finding.js";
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
  RESUME_WORDS,
  YIELD_WORDS,
  OLD_SAVE_WORDS,
} from "./game/solo-save.js";
import { holdMatch, matchHeld } from "./game/match-lock.js";
import { goTo, guardLeave, inPlay, reload } from "./game/leave-guard.js";
import { resendGame } from "./net/record.js";
import { finishSolo, resendPending } from "./net/solo-recording.js";
import { takeOldStorage } from "./net/handoff.js";
import { takeServedLook } from "./render/look.js";
import { loadBadgeList, badgeList } from "./net/badge-list.js";
import { startSocial, socialReady, socialOn } from "./net/social.js";
import { accountApi } from "./net/account.js";
import { badgesApi, knownFrom } from "./net/badges.js";
import { chipsApi, chipsShown } from "./net/chips.js";
import { matchPayment } from "./ui/end-chips.jsx";
import {
  emoteCatalog,
  emotesApi,
  emotesBought,
  emotesFavSaved,
} from "./net/emotes.js";
import { preloadGame } from "./net/preload.js";
import {
  badgesOnCard,
  factsAhead,
  engineHasBadges,
  runBadgeMoment,
} from "./game/badge-flow.js";
import { soloSides, startScene } from "./game/end-sides.js";
import { END_TEXT } from "./ui/end-card.js";
import { openBadges } from "./ui/badges-board.js";
import { openPlayerSheet } from "./ui/player-sheet.js";
import { loadName, saveName } from "./game/player-name.js";
import { accountModel, openSignIn } from "./ui/account.js";
import { badgesCaller } from "./engine/badges-host.js";
import { bootSignIn } from "./ui/signin.js";
import { bootTvSignIn } from "./ui/tv-signin.js";
import { mountHomeAccount, whoFrom } from "./ui/home-account.js";
import { mountShell } from "./ui/look/shell.jsx";
import { openYouTab } from "./ui/look/you.jsx";
import { openSettingsTab } from "./ui/look/settings.jsx";
import { openBadgesTab } from "./ui/look/badges.jsx";
import { openLockerTab } from "./ui/look/locker.jsx";
import { openGiftCard, whenQuiet } from "./ui/look/gift.jsx";
import { newsApi, giftsOf } from "./net/news.js";
import { tabsFor } from "./ui/look/bars.jsx";
import { WIDE_QUERY } from "./ui/wide.js";
import { makePitchCode } from "./net/pitch-client.js";
import {
  loadProfile,
  onProfile,
  playedName,
  profileKing,
  profileName,
  profileSignedIn,
  onSignedIn,
  profileId,
  setProfile,
} from "./game/profile.js";
import { sendGuestGames, guestGamesToday } from "./net/guest-games.js";
import { bootTagPage } from "./ui/tag-page.js";
import { tagApi, tagInPath } from "./net/tags.js";
import { kingChoices } from "./ui/king-picker.js";
import { ReplayPlayer, startReplay, problemText } from "./replay/player.js";
import { isReplay } from "./net/lobby.js";
import {
  startCounts,
  counter,
  sceneAction,
  opponentAction,
} from "./net/counts.js";

const config = readConfig();
// Start Park before the storage handoff. A pitch link or sign-in is itself
// an entry into the game, so don't run the opening when coming home from it.
if (config.mode === "home") {
  const park = document.querySelector(".opening canvas");
  if (park) requestAnimationFrame(() => openingPark(park));
} else if (config.mode !== "embed") {
  try {
    sessionStorage.setItem("kubb:opened", "1");
  } catch {
    /* unavailable */
  }
}
// What a match needs of the emotes, fetched now with the opening's progress line, the
// rest on Wi-Fi behind (src/net/preload.js). Never in the embed, which keeps nothing.
if (config.mode !== "embed")
  preloadGame({
    catalog: emoteCatalog(),
    sound: !prefs.get("muted", false),
  }).catch(() => {});
// On play.throwingwood.com, the first time: the settings this browser kept on
// throwingwood.com (src/net/handoff.js), before anything here reads them. Never in
// another site's frame (the embed keeps nothing).
if (config.mode !== "embed") await takeOldStorage();
// The social release's switches (src/net/social.js): one ask of /versions.json, every
// part off until it answers, and off on any failure. The embed asks too, for the one
// part it shows (a replay's emotes), and keeps nothing.
if (config.mode === "embed") startSocial({ keep: false });
else {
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
// testMakePitch and testMoment prefs) are this machine's only: on 127.0.0.1 and localhost, where ?test=1 is implied.
// The production site never honours ?test=1, so nobody can turn them on there.
const testing =
  location.hostname === "127.0.0.1" || location.hostname === "localhost";
// a local browser test that is not about the throw to go starts its matches without
// it (the `testTogo` pref, set by tests/game/browser.mjs; honoured only where
// `testing` is)
const togoOff = testing && prefs.get("testTogo", null) === "off";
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
    onCount: (kind, name) => {
      // an error report's breadcrumbs (src/net/crumbs.js) are the counts' names too
      crumb(kind === "screen" ? "screen" : "count", name);
      if (testing) counted.push(`${kind}:${name}`);
    },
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
          // signing in closes the sheet first: the first answer is the one kept;
          // the page knows who it is now (and today's guest games go with them)
          onSignedIn: (acc) => {
            if (acc) setProfile(acc);
            resolve(true);
          },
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

// The embed: no menu, no sound but the emotes' (src/game/emote-sound.js: no knocks),
// no how-to, nothing sent; the engine only when there is a replay to play.
async function bootEmbed() {
  const made = await startEmbed({
    ui,
    code: embedCode(),
    n: gameInHash(location.hash),
    apiUrl: apiUrl(),
    engines,
    sound: new Sound(config.sounds || "/sounds/", { knocks: false }),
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
  // signed in with a profile, Settings has no name row (src/game/profile.js): asked
  // first, for a moment at most, so the guest's name row does not show and then go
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
  });
  count.screen("/settings");
  if (testing) window.__kubb = { config, engine, names, counted };
  document.body.dataset.ready = "1";
}

// The account the You and Settings tabs show (src/ui/account.js accountModel), made
// each time one of them opens, while accounts are on (socialOn("accounts")); else null.
// The account's calls go to the page's own /api, with its cookie (src/net/account.js).
// onAccount(account|null) hears each change besides the page's profile name.
function accountRows(engine, names, onAccount = null) {
  return (dev) =>
    socialOn("accounts") && config.apiUrl
      ? accountModel({
          root: ui,
          api: accountApi({ base: config.apiUrl }),
          names,
          engine,
          turnstile: config.turnstile ?? null,
          device: dev,
          // the page's profile name follows what the account shows
          onAccount: (a) => {
            setProfile(a);
            onAccount?.(a ?? null);
          },
          badges: socialOn("badges")
            ? badgesApi({ base: config.apiUrl })
            : null,
          pitches: socialOn("pitches")
            ? findingApi({ base: config.apiUrl })
            : null,
          chips: socialOn("badges") ? chipsApi({ base: config.apiUrl }) : null,
          pitchHref: (code) => `/p/${code}${carryLocal()}`,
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
  let emoteSound = null;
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
        // the emotes' sounds only, as the embed (no knocks)
        sound: (emoteSound ??= new Sound(config.sounds || "/sounds/", {
          knocks: false,
        })),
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

// The game's home (play.throwingwood.com/), Pick a pitch since 3.0 polish (Jamie,
// 2026-12-11: "the first screen is Pick a pitch, one ranked list with the Backyard
// first"): the page draws the title, NEW PITCH, the field, the filters and the Backyard
// row from its first paint (src/site/landing.mjs homeScreen); src/ui/pick-pitch.js fills
// in the list from the api. No match plays behind it any more. The engine is loaded in
// the background only for the house pitches' names and the names in Your games.
async function bootHome() {
  count.screen("/home");
  const root = document.querySelector("[data-test=home]");
  const carry = carryLocal().replace(/^\?/, "");
  const solo = (() => {
    try {
      if (!soloKept(prefs.get("solo", null))) return FIRST_MATCH;
      return soloSaved();
    } catch {
      return prefs.get("solo", null);
    }
  })();
  let accountsOn = false;
  let gamesShow = () => {};
  // the engine, for the house pitches' names and the profile's name checks
  const engineReady = makeEngine().catch((err) => {
    console.warn("The engine did not load on the home:", err);
    return null;
  });
  const pick = root
    ? mountPickPitch(root, {
        base: apiUrl(),
        carry,
        sceneName: (id) => sceneName(id) ?? id,
        saved: solo,
        level: solo?.computer ?? null,
        onSignIn: () => acct?.signIn(),
        openCard: (row) =>
          openPitchCard(ui, {
            code: row.code,
            api: apiUrl() ? findingApi({ base: apiUrl() }) : null,
            href: `/p/${row.code}${carryLocal()}`,
            onFaded: () => pick?.refresh(),
            onChanged: () => pick?.refresh(),
          }),
      })
    : null;
  // The tabs (src/ui/look/shell.jsx; web 3.1.1, Jamie 2026-12-14: "Just build it for
  // everyone."): PLAY first, over the Park at rest; Pick a pitch is the Pitches tab, and
  // #pitches (or #games, Your games over it) opens on it. The bars carry who is signed
  // in, the chips and the gear.
  const pitchQuery = (q) => `?${q}${carry ? `&${carry}` : ""}`;
  let acct = null;
  let account; // undefined until the api answers
  // settled once the account is heard, or there is none to hear (accounts off, no
  // answer): Settings opened at its own address waits for it to draw the account's rows
  let knowAccount = () => {};
  const accountKnown = new Promise((r) => (knowAccount = r));
  let earned = null; // the chips call's answer
  let locker = null; // the Locker tab while it is open
  // the Shop card's emote sounds (no knocks): one audio context for the page; the sound
  // setting (Settings writes it to prefs, even over an open Locker) is read again before
  // each play (the Locker's `muted`)
  let shopSound = null;
  const lockerSound = () =>
    (shopSound ??= new Sound(config.sounds || "/sounds/", { knocks: false }));
  // the account for the You tab and Settings, a fresh one each time either opens
  const accountFor = async () => {
    const eng = await engineReady;
    const names = eng ? namesOf(eng) : null;
    return accountRows(eng, names, (a) => acct?.set(a))(
      prefsDevice(prefs, names),
    );
  };
  const shell = mountShell(ui, {
    pick: root,
    wideQuery: WIDE_QUERY,
    pitchHref: (q) => `/p/${makePitchCode()}${pitchQuery(q)}`,
    park: (canvas) =>
      requestAnimationFrame(() => openingPark(canvas, { still: true })),
    signIn: () => acct?.signIn(),
    // Settings over the tabs (src/ui/look/settings.jsx): the device's settings, and the
    // account's rows while signed in
    openSettings: (host, { onBack, onClose }) => {
      let page = null;
      let closed = false;
      Promise.all([engineReady, accountKnown])
        .then(([eng]) => Promise.all([eng, account ? accountFor() : null]))
        .then(([eng, model]) => {
          if (closed) return;
          page = openSettingsTab(host, {
            dev: prefsDevice(prefs, eng ? namesOf(eng) : null),
            model,
            release: config.release?.text
              ? { text: config.release.text }
              : null,
            onBack,
            onClose: (why) => {
              closed = true;
              if (why !== "tab" && why !== "back") onClose?.(why);
            },
          });
        });
      return {
        close: (why) => {
          closed = true;
          page?.close(why);
        },
      };
    },
    open: {
      you: async (host, { onClose, first = false, show, settings }) => {
        const model = await accountFor();
        if (!model) return null;
        return openYouTab(host, {
          model,
          first,
          onClose,
          onBadges: () => show("badges"),
          onGames: () => {
            show("pitches");
            location.hash = "#games";
          },
          onSettings: settings,
        });
      },
      badges: async (host, { onClose }) => {
        let tab = null;
        // a newer answer heard before the tab is drawn is the one it opens with
        let latest = null;
        const [kept, eng] = await Promise.all([
          // the kept badges at once; a newer answer redraws the tab
          badgesApi({ base: apiUrl() }).mine({
            cached: true,
            onFresh: (m) => {
              if (!m) return;
              latest = m;
              tab?.update(m);
            },
          }),
          engineReady,
          loadBadgeList(),
        ]);
        let defs = null;
        try {
          const r = eng?.call("badges.list", {}) ?? null;
          defs = r?.badges ? r : (r?.value ?? null);
        } catch {
          defs = null;
        }
        const list = badgeList(defs);
        const mine = latest ?? kept;
        if (!mine || !list) return null;
        tab = openBadgesTab(host, { list, mine, onClose });
        return tab;
      },
      // shop: open on the whole shop; emote: an emote to open on its card (both from
      // the gift card; not `show`, which is the shell's own)
      locker: async (host, { onClose, shop = false, emote = null }) => {
        const eng = await engineReady.catch(() => null);
        let defs = null;
        try {
          const r = eng?.call("badges.list", {}) ?? null;
          defs = r?.badges ? r : (r?.value ?? null);
        } catch {
          defs = null;
        }
        const named = new Map(
          (badgeList(defs)?.badges ?? []).map((b) => [b.id, b.name]),
        );
        locker = openLockerTab(host, {
          api: emotesApi({ base: apiUrl() }),
          shop,
          show: emote,
          sound: lockerSound(),
          muted: () => !!prefs.get("muted", false),
          chips: earned,
          mostUsed: account?.emotes ?? null,
          badgeName: (id) => named.get(id),
          onClose: (why) => {
            locker = null;
            onClose?.(why);
          },
          onChanged: (mine, { id } = {}) => {
            if (!id) return emotesFavSaved(mine);
            emotesBought(id);
            // the top bar's balance is the page's one: it counts down at once from
            // the purchase's own answer, then the chips call settles it
            if (earned && Number.isFinite(mine?.balance)) {
              earned = { ...earned, balance: mine.balance };
              showWho();
            }
            loadChips();
          },
        });
        return locker;
      },
    },
  });
  const who = () => whoFrom(account);
  // the tabs there are: Locker and Badges with their switches (chips shown as the
  // profile shows them, src/net/chips.js chipsShown)
  const tabsNow = () =>
    tabsFor(who().state).filter(
      (id) =>
        (id !== "badges" || socialOn("badges")) &&
        (id !== "locker" ||
          (socialOn("badges") &&
            chipsShown(earned, socialOn("chips")) &&
            (socialOn("emotes") || earned?.preview === true))),
    );
  const showWho = () =>
    shell.set({
      who: who(),
      chips: chipsShown(earned, socialOn("chips"))
        ? (earned.balance ?? 0)
        : null,
      today: chipsShown(earned, socialOn("chips"))
        ? (earned.today ?? null)
        : null,
      tabs: tabsNow(),
    });
  let chipsAsked = 0;
  let chipsHeard = false; // the chips call has answered (or failed): the tabs are known
  async function loadChips() {
    const asked = ++chipsAsked;
    if (!account || !socialOn("badges")) {
      earned = null;
      showWho();
      return;
    }
    try {
      // the kept chips at once, asked again behind them (src/net/read-cache.js)
      const answer = await chipsApi({ base: apiUrl() }).mine({
        cached: true,
        onFresh: (fresh) => {
          if (asked !== chipsAsked) return;
          earned = fresh ?? null;
          showWho();
          locker?.update({ chips: earned });
        },
      });
      if (asked === chipsAsked) earned = answer ?? null;
    } catch {
      /* no answer: the bars show no chips */
    }
    if (asked === chipsAsked) {
      chipsHeard = true;
      showWho();
      locker?.update({ chips: earned });
    }
  }
  // The gift card (web 3.2; src/ui/look/gift.jsx, API.md "Gifts"): the gifts of chips
  // and emotes paid to the account and not seen yet, asked once a load once the account
  // is heard, shown over the home once nothing else is over it (the opening, a sheet,
  // Your games). Either button marks every gift shown seen, on every device; OPEN THE
  // SHOP opens the Locker on the shop, SEE IT IN THE LOCKER the Locker on the emote's card.
  let giftsAsked = false;
  async function offerGifts() {
    if (giftsAsked || !account || !socialOn("badges") || !apiUrl()) return;
    giftsAsked = true;
    const whose = account.id;
    const api = newsApi({ base: apiUrl() });
    let answer = null;
    try {
      answer = await api.mine();
    } catch {
      return; /* no answer: the gifts wait for the next load */
    }
    const gifts = giftsOf(answer);
    if (!gifts.length || account?.id !== whose) return;
    const cat = gifts.some((g) => g.emote)
      ? await emoteCatalog()
          .load()
          .catch(() => null)
      : null;
    // once the chips call has answered, so the Locker's tab, and so the go button, is
    // known
    const shown = await whenQuiet(
      () =>
        chipsHeard &&
        location.hash !== "#games" &&
        ["play", "pitches"].includes(shell.tab()),
      { stop: () => account?.id !== whose },
    );
    if (!shown) return;
    const lockerOn = tabsNow().includes("locker");
    openGiftCard(ui, {
      gifts,
      balance: Number.isFinite(answer?.balance) ? answer.balance : null,
      cat,
      shop: lockerOn,
      locker: lockerOn,
      onChoose: (why, view) => {
        api
          .seen(view.ids)
          .then(() => loadChips())
          .catch(() => {
            /* not marked: the card shows again on the next load */
          });
        if (why === "shop") shell.show("locker", { shop: true });
        else if (why === "locker")
          shell.show("locker", { emote: view.items[0].emote.id });
      },
    });
  }
  const backyard = () => ({
    line: backyardLine(solo, (id) => sceneName(id) ?? id),
    level: solo?.computer ?? "beginner",
  });
  shell.set({ solo: backyard() });
  // who is signed in (src/ui/home-account.js), while accounts are on; signed out,
  // Yours, Following and Played on ask to sign in
  socialReady().then(() => {
    accountsOn = socialOn("accounts") && !!apiUrl();
    if (!accountsOn) {
      pick?.setSignedIn(false);
      knowAccount();
      return;
    }
    const heard = (a) => {
      const was = account;
      account = a ?? null;
      setProfile(account);
      pick?.setSignedIn(!!account);
      gamesShow(account);
      if (!was !== !account || was?.id !== account?.id) earned = null;
      showWho();
      loadChips();
      knowAccount();
      if (account) prefetchTabs();
      offerGifts();
    };
    // The You and Badges tabs' answers, asked once the home has drawn and the
    // browser is idle, one after another, so a tab opens on them at once
    // (src/net/read-cache.js: an answer kept and fresh is not asked again).
    let prefetched = null;
    const prefetchTabs = () => {
      if (prefetched === account?.id) return;
      prefetched = account?.id;
      const idle = (fn) =>
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(fn, { timeout: 3000 })
          : setTimeout(fn, 1500);
      idle(async () => {
        const base = apiUrl();
        if (!base || !account) return;
        try {
          if (socialOn("badges"))
            await badgesApi({ base }).mine({ cached: true });
          if (socialOn("pitches"))
            await findingApi({ base }).myPitches({ cached: true });
        } catch {
          /* the tab asks again when it opens */
        }
      });
    };
    mountHomeAccount({
      api: accountApi({ base: apiUrl() }),
      turnstile: config.turnstile ?? null,
      root: ui,
      // a first sign-in goes on to the You tab and the profile's editor
      openProfile: (_a, { first = false } = {}) => shell.show("you", { first }),
      onAccount: heard,
    })
      .then((a) => {
        acct = a;
      })
      .catch((err) => console.warn("The account status did not show:", err))
      .finally(() => knowAccount());
  });
  // Your games (#games, src/ui/your-games.js): signed in, the account's log; a guest,
  // this device's games of today
  let homeAccount = null;
  const openCard = (code) =>
    openPitchCard(ui, {
      code,
      api: apiUrl() ? findingApi({ base: apiUrl() }) : null,
      href: `/p/${code}${carryLocal()}`,
    });
  const games = mountYourGames(document.querySelector("[data-your-games]"), {
    api: apiUrl() ? accountApi({ base: apiUrl() }) : null,
    // the viewer's sign-in goes along: "14 games with you" is theirs
    tags: apiUrl()
      ? tagApi({ base: apiUrl(), credentials: "same-origin" })
      : null,
    finding: apiUrl() ? findingApi({ base: apiUrl() }) : null,
    me: () => ({
      signedIn: accountsOn ? profileSignedIn() : null,
      tag: homeAccount?.tag ?? null,
      king: profileKing(),
    }),
    guest: () => guestGamesToday(),
    onSignIn: () => acct?.signIn(),
    openPitch: ({ code }) => openCard(code),
    sceneName: (id) => sceneName(id) ?? id,
    backyard: {
      href: `/p/?solo=1&play=1${carry ? `&${carry}` : ""}`,
      scene: solo?.scene ?? "day",
      line: solo?.computer
        ? `you vs ${botName(solo.computer)}`
        : "you vs a bot",
    },
  });
  const showGames = () => {
    if (location.hash === "#games") games?.show();
  };
  // Your games is pushed as a page (src/ui/push.js): it slides in from the right when
  // the address turns to #games and back out when it leaves, by its BACK or the
  // browser's. A class, not :target, shows it, so the list is still there to slide
  // from when the browser's back has already changed the address.
  const gamesEl = document.querySelector("[data-your-games]");
  const gamesOpen = (on) => gamesEl?.classList.toggle("games-open", on);
  let gamesFromList = false;
  gamesOpen(location.hash === "#games");
  addEventListener("hashchange", () => {
    const on = location.hash === "#games";
    if (!gamesEl || on === gamesEl.classList.contains("games-open")) {
      showGames();
      return;
    }
    if (on) gamesFromList = true;
    slide(
      () => {
        gamesOpen(on);
        if (on) {
          showGames();
          gamesEl.focus({ preventScroll: true });
        }
      },
      { back: !on },
    );
  });
  // its BACK goes back in the browser's history when the list opened it, so the
  // browser's back after it does not open it again
  gamesEl?.addEventListener("click", (e) => {
    const a = e.target.closest?.("a.games-back");
    if (!a) return;
    e.preventDefault();
    if (gamesFromList) {
      gamesFromList = false;
      history.back();
    } else location.replace("#pitches");
  });
  onProfile(() => showGames());
  gamesShow = (account) => {
    homeAccount = account;
    showGames();
  };
  gamesAgain = showGames;
  showGames();
  const engine = await engineReady;
  if (engine) pick?.setHouse(houseNames(engine));
  if (testing) window.__kubb = { config, engine, pick, counted };
  document.body.dataset.ready = "1";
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

// Your games shown again (bootHome sets it; elsewhere nothing to show)
let gamesAgain = () => {};
// A guest's games of today go with them once they sign in (the Games board; src/net/
// guest-games.js): each time the page learns someone is signed in.
onSignedIn((account) => {
  if (!socialOn("accounts") || !apiUrl()) return;
  if (account.id) resendPending(apiUrl(), account.id);
  sendGuestGames({
    forAccount: account.id,
    url: apiUrl(),
    claim: (b) => badgesApi({ base: apiUrl() }).claim(b),
  })
    // Your games, open while they went, loads the log again with them in it
    .then((kept) => {
      if (kept > 0) gamesAgain();
    })
    .catch(() => {});
});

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
  // an error report carries the game at that moment, every name a placeholder, and
  // the match's tags (never a player's)
  setDetail(() =>
    errorDetailOf(game, {
      pitchTag: pitch?.pitchTag?.() ?? null,
      gameTag: pitch?.gameTag?.() ?? null,
    }),
  );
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
      // the throw's timings: a browser test slows the descent so its scripted THROW
      // and POWER tap fit inside it (tests/game/browser.mjs swing)
      timedTune,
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

  // Emotes off a pitch (web 3.0.28; src/game/local-emotes.js, docs/EMOTES.md "Off a
  // pitch"): a signed-in player sends them in practice, against bots and while watching
  // the computer. They play here only: at your place when you play, with the crowd when
  // you watch. A shared pitch has its own (src/net/pitch.js).
  const emotes =
    mode === "pitch"
      ? null
      : new LocalEmotes({
          game,
          ui,
          base: apiUrl(),
          place: () => (mode === "watch" ? "crowd" : "near"),
          // practice's pitch, or a match (the Backyard's own pitch behind its card is
          // practice, and the card covers it)
          when: () =>
            game.mode === (mode === "practice" ? "practice" : "match"),
        }).start();
  if (testing) window.__kubb.emotes = emotes;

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
        emotes,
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

function startSolo(
  game,
  cards,
  { sheet, record, recording, menu, asked, emotes = null },
) {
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
  // SHARE on the end card: the match is shared (with the name picked on the share card)
  // only when that card's GET THE LINK is pressed (src/ui/share.js). Not while watching
  // the computer against itself (docs/CHECKS.md), nor in practice.
  let share = null;
  // the Backyard lobby (3.0 polish, src/ui/backyard.js): you and bots, this device
  const options = () =>
    cards.options((o) => play(o), {
      home,
      // your name: signed in with a profile, the profile's, with its face; else the
      // device's generated one (it changes in Settings)
      name: game.playerName,
      onName: (f) => game.onPlayerName(f),
      profile: profileName(),
      king: profileKing(),
      onProfile,
      // ?scene= over the saved one; the pitch behind shows the pick
      scene: asked,
      onScene: (id) => game.showScene(id),
      game,
      takesThrow: takesThrow(),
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
    // the Backyard's lineup (src/game/backyard.js): 1 v 1 is the match against the
    // computer as it always was; bigger sides seat each bot as a computer player
    const side = matchTeams(o.lineup ?? lineupOf(o), {
      name: you,
      level: game.level,
      // the person's throw (engine 1.3 on): this game's, from the Backyard, else the
      // device's
      ...throwEntry(o.throw ?? game.throwLevel, takesThrow()),
    });
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: side.teams,
      ...(side.cpu ? { cpu: side.cpu } : {}),
      ...(takesComputer() ? { computer: side.computer } : {}),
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
      const { message, recorded, baseline } = finishSolo({
        id,
        record: recording ? record : null,
        badges: trail?.kind === "match" ? badges : null,
        profileAsked,
        guest: (msg) => soloGuest(need, msg),
        release: letGo,
      });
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
      // the end card (the MatchEnd board, 3.0 polish: one card in place of three);
      // the badge levels this game earned fill its row when the facts are in
      const overSnap = game.engine.snapshot();
      const overTrail = game.trail;
      // what the badges call put on the card (its row, or the guest's strip), kept so
      // the card made again after REPLAY's BACK TO THE PITCH shows it too
      const extras = { guest: null, badges: null, chips: null, card: null };
      soloEnd(need, { share, overSnap, overTrail, extras });
      if (badges && trail?.kind === "match") {
        // a guest: the wood strip at once when the account is known, else once the
        // badges call says so
        const strip = () => {
          if (extras.guest) return;
          extras.guest = () => keepSolo(badges, () => message);
          extras.card?.setGuest(extras.guest);
        };
        if (profileSignedIn() === false) strip();
        recorded.then((reward) => {
          if (!chipsShown(reward, socialOn("chips"))) return;
          extras.chips = matchPayment(reward);
          if (extras.chips) extras.card?.setChips(extras.chips);
        });
        // the match's facts begun now, on this page's engine, while the api keeps the
        // match: the row waits for the longer of the two, not one after the other
        const inputs = soloInputs(trail);
        const facts = factsAhead({
          call: badges.call,
          inputs,
          where: "device",
        });
        badgesOnCard(
          async ({ open }) => {
            const self = await baseline;
            if (!self) return null;
            return soloMoment(badges, inputs, facts, () => message, open, self);
          },
          (changes, list, me) => {
            if (me.guest) return strip();
            extras.badges = [
              changes,
              {
                open: (id) =>
                  openBadges(ui, { list, mine: me.after ?? {}, start: id }),
              },
            ];
            extras.card?.setBadges(...extras.badges);
          },
        );
      }
    }
  };
  // The end card of a match on this device (src/ui/end-card.js): the Backyard's head,
  // the sides from the match's start, SHARE (the share card, which makes the match's
  // link), REPLAY (the match played again here, src/replay/player.js) and
  // PLAY AGAIN (the Backyard). A face opens that player's sheet.
  const soloEnd = (need, { share: sh, overSnap, overTrail, extras }) => {
    const signed = profileSignedIn() === true;
    const name = playedName(game.names, profileName(), game.playerName);
    const sides = soloSides(game.trail?.start, {
      name,
      face: signed ? { card: { king: profileKing() } } : {},
      open: (who) => {
        let list = null;
        try {
          list = game.engine.call("badges.list", {});
        } catch {
          list = null;
        }
        openPlayerSheet(ui, {
          who:
            who.kind === "bot"
              ? who
              : signed
                ? { kind: "player", name, card: { king: profileKing() } }
                : { kind: "guest", name },
          list: list?.badges ? list : null,
        });
      },
    });
    const card = cards.end({
      need,
      me: sides.me,
      sides,
      head: { label: END_TEXT.backyard },
      share: sh ? () => sh.open() : null,
      replay: () => soloReplay(overSnap, overTrail, extras),
      again: { run: () => options() },
      home,
    });
    // Late replies target the current card of this match, even after a replay.
    extras.card = card;
    // a card made again (REPLAY, then BACK TO THE PITCH) keeps the row or the strip
    if (extras?.badges) card.setBadges(...extras.badges);
    else if (extras?.guest && profileSignedIn() !== true)
      card.setGuest(extras.guest);
    if (extras?.chips) card.setChips(extras.chips);
    return card;
  };
  // REPLAY on the end card: the match played again from its start on this pitch, then
  // BACK TO THE PITCH puts the finished match and its end card back.
  const soloReplay = (overSnap, overTrail, extras) => {
    extras.card = null;
    cards.close();
    const p = new ReplayPlayer({
      game,
      root: ui,
      data: {
        start: overTrail.start,
        log: overTrail.actions.map((a, i) => ({
          a,
          h: overTrail.hashes?.[i] ?? undefined,
        })),
        engine: game.engine.version,
        // the emotes sent in this match play again at their moments (kept here only:
        // never in the match's record or its share)
        ...(emotes?.keptFor(overTrail)
          ? { emotes: emotes.keptFor(overTrail) }
          : {}),
      },
      menu,
      home,
      close: () => {
        p.destroy();
        const back = game.onNeed;
        let shown = false;
        game.onNeed = (n) => {
          if (n?.kind !== "over" || shown) return;
          shown = true;
          soloEnd(n, { share, overSnap, overTrail, extras });
        };
        try {
          game.adopt(overSnap, overTrail);
        } finally {
          game.onNeed = back;
        }
        if (!shown && game.need?.kind === "over")
          soloEnd(game.need, { share, overSnap, overTrail, extras });
      },
    });
    p.start();
  };
  // A guest's game on this device, for Your games and to send again at sign-in
  // (src/net/guest-games.js): the result from the person's side, the bots by name.
  const soloGuest = (need, message) => {
    const sides = soloSides(game.trail?.start, { name: game.playerName });
    const me = sides.me ?? "A";
    const them = me === "A" ? "B" : "A";
    const w = need?.winner?.winner;
    return {
      kind: "device",
      won: w === "A" || w === "B" ? w === me : null,
      vs: sides[them].map((p) => p.name),
      with: sides[me].filter((p) => p.bot).map((p) => p.name),
      scene: startScene(game.trail?.start),
      message,
    };
  };
  // A guest's SIGN IN on the end card: signed in, the match goes again with the cookie
  // for the api to keep and count.
  const keepSolo = async (b, message) => {
    if (!(await b.signIn())) return null;
    if (!message() || !apiUrl() || !profileId()) return null;
    const ok = await resendGame({
      url: apiUrl(),
      message: { ...message(), forAccount: profileId() },
      credentials: "same-origin",
    });
    return ok ? "Kept. This game is yours." : null;
  };
  // The badge moment of a match on this device: the person's card, with what they
  // have from the api (a guest's faded, "Sign in to keep these": signing in sends the
  // match again, with the cookie, for the api to count).
  // Guest or not comes from the account (profileSignedIn), never from a badges call that
  // failed: a call that fails twice shows no moment (momentSelf).
  const soloInputs = (trail) => ({
    start: trail.start,
    log: trail.actions.map((a, i) => ({
      a,
      h: trail.hashes?.[i] ?? undefined,
    })),
  });
  const soloMoment = async (b, inputs, facts, message, open, self) => {
    const { guest, mine } = self;
    return runBadgeMoment({
      root: ui,
      call: b.call,
      open,
      inputs,
      facts,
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
        if (!message() || !apiUrl() || !profileId()) return null;
        const ok = await resendGame({
          url: apiUrl(),
          message: { ...message(), forAccount: profileId() },
          credentials: "same-origin",
        });
        return ok ? "Kept. These are yours." : null;
      },
    });
  };
  const begin = () => {
    // PLAY on the Backyard's row (?play=1, Pick a pitch): at once, on the lineup and
    // options kept last time; a device with none plays FIRST_MATCH, kept as the lobby
    // keeps its options, so the next open of the Backyard shows them
    if (params.get("play") === "1") {
      const first = !soloKept(prefs.get("solo", null));
      if (first) prefs.set("solo", FIRST_MATCH);
      const o = first
        ? FIRST_MATCH
        : soloSaved(asked ? { scene: asked } : null);
      play({ ...o, name: game.playerName });
      return;
    }
    // the pitch behind the Backyard
    const kept = soloSaved(asked ? { scene: asked } : null);
    game.newPractice({ surface: kept.surface, ...sceneOpt(kept.scene) });
    options();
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
  if (recording) resendPending(apiUrl());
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
