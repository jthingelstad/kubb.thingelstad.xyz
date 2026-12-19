// The landing pages: the game as a whole at /, the iPhone app at /ios/, the
// Playdate game at /playdate/, the Kubb Engine at /engine/ and the Kubb sites we
// love at /love/ (Jamie, 2026-11-20: "We need to separately land the
// throwingwood.com website as a real landing page for the game, not just the
// game."). The web game's own page, /web/, is part of / since the 1.0 design.
//
// Every picture is a real capture: the web game in Playwright, the iPhone app's
// App Store screenshots (throwingwood-apple docs/store), the Playdate game's
// launcher card (throwingwood-playdate source/launcher/card.png) and a frame of a
// gameplay clip (public/landing/video/, fixed files made before web 3.0.24). They live in
// public/landing/ as WebP; img() reads each one's size from the file, so the
// page holds its place before it loads.
import fs from "node:fs";
import { esc, gamePage, page } from "./layout.mjs";
import { heroScene } from "./art.mjs";
import { signup } from "./newsletter.mjs";
import { homeData, iosData } from "./structured.mjs";
import { ONLINE_NOTE } from "./versions.mjs";
import {
  ANDROID_PREVIEW,
  ANDROID_REPO,
  APP_STORE_BADGE,
  APP_STORE_ID,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  ENGINE_REPO,
  GAME_READY,
  IOS_REPO,
  PLAYDATE_REPO,
  SITE_TITLE,
  TESTFLIGHT_URL,
  VISION_IN_STORE,
  WEB_REPO,
  WEEKLY_BUILD_ISSUE,
  ref,
} from "./site.mjs";

// A WebP's width and height from its header (VP8X, VP8 or VP8L).
export function webpSize(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF")
    throw new Error("not a RIFF file");
  if (buf.toString("ascii", 8, 12) !== "WEBP") throw new Error("not a WebP");
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X")
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    };
  if (chunk === "VP8 ")
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  if (chunk === "VP8L") {
    const b = buf.readUInt32LE(21);
    return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
  }
  throw new Error(`unknown WebP chunk ${chunk}`);
}

const PUBLIC = new URL("../../public/", import.meta.url);

// The engine's golden corpus, as vendored: /engine/ counts it, never a number
// typed by hand (it said 505 after 0.9.0 made it 523).
const GOLDEN = JSON.parse(
  fs.readFileSync(
    new URL("../../vendor/engine/golden/hashes.json", import.meta.url),
    "utf8",
  ),
).matches;
export const GOLDEN_COUNT = {
  matches: GOLDEN.length,
  hashes: GOLDEN.reduce((n, m) => n + m.actions.length, 0),
};

// <img> for public/landing/<name>.webp, its size read from the file.
// eager: the hero's picture, loaded at once; every other one waits.
export function img(name, alt, { eager = false, cls = "shot" } = {}) {
  const src = `/landing/${name}.webp`;
  const { width, height } = webpSize(
    fs.readFileSync(new URL(src.slice(1), PUBLIC)),
  );
  return `<img class="${cls}" src="${src}" width="${width}" height="${height}" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

// A gameplay clip (public/landing/video/<name>.mp4, with its poster <name>.webp beside
// it): nothing is fetched but the poster until a reader presses play (preload "none"),
// so a page of nine clips weighs nine pictures. The alt words label the player and,
// for a browser that plays no video, the link to the file.
export function clip(alt, src) {
  const poster = src.replace(/\.mp4$/, ".webp");
  const { width, height } = webpSize(
    fs.readFileSync(new URL(poster.slice(1), PUBLIC)),
  );
  return `<figure class="clip"><video class="shot clip__video" src="${esc(src)}" poster="${esc(poster)}" width="${width}" height="${height}" controls playsinline preload="none" aria-label="${esc(alt)}"><a href="${esc(src)}">${esc(alt)} (MP4)</a></video></figure>`;
}

const external = (href, text) =>
  `<a href="${esc(href)}" rel="noopener">${text}</a>`;

// PLAY NOW (the Throwing Wood 1.0 build list, "The website" 1): a match against
// the computer on a pitch of its own (public/js/start.js makes the code; without
// scripts /p/ does). `play=1` asks the game to start at once on a device with no
// kept match options, and to open the options card on one that has played
// (src/main.js startSolo, src/ui/cards.js soloKept).
export const PLAY_NOW = "?solo=1&play=1";
// base: where the game is (config.gameBase: the game's host in the deploy build once
// it is live, else "" for this host; gameBase in src/site/site.mjs).
export const playNow = (base = "") =>
  `<a class="button button--start" href="${esc(base)}/p/${esc(PLAY_NOW)}" data-pitch="${esc(PLAY_NOW)}" data-test="play-now">Play now</a>`;

// The iPhone app's way in, wherever a page offers it: Apple's badge while
// APP_STORE_URL is set (src/site/site.mjs, the one switch), without it the
// TestFlight wording, and the /ios/ page if neither link is there.
export function storeLink({
  appStore = APP_STORE_URL,
  testflight = TESTFLIGHT_URL,
} = {}) {
  if (appStore)
    return `<a class="store-badge" href="${esc(appStore)}" rel="noopener" data-test="app-store"><img src="${APP_STORE_BADGE}" width="144" height="48" alt="Download on the App Store"></a>`;
  if (testflight)
    return `<a class="button" href="${esc(testflight)}" rel="noopener" data-test="testflight">Join the TestFlight</a>`;
  return `<a class="button" href="/ios/">iPhone and iPad</a>`;
}

// Everything the page promises is playable once the game is in place: a
// pitch link with friends, the computer and practice. No notice then.
const BUILDING = GAME_READY
  ? ""
  : `<p class="notice">The game is still being built. Until it is, a pitch only says so.</p>`;

// The list of open games (public/js/open-games.js reads the pitch server's
// GET /open): only when this build has a pitch server. `quiet` (the home page) keeps
// it hidden while no game is listed; the game's own home says there are none.
function openGames(pitchUrl, base = "", { quiet = false } = {}) {
  if (!pitchUrl) return "";
  return `<div class="open-games" aria-labelledby="open-games" role="region" data-pitchserver="${esc(pitchUrl)}" data-game="${esc(base)}"${quiet ? " data-quiet" : ""} hidden>
      <h3 class="display" id="open-games">Open games</h3>
      <p>These pitches are open to anyone. Join one and pick a side, or watch a match.</p>
      <ul class="open-list" data-open-list></ul>
      <p class="open-status" data-open-status role="status">Looking for open games...</p>
    </div>`;
}

// The game's own home on the reading pages' links: play.throwingwood.com's root where it
// is live, else /play/ on this host. Signing in, chips and badges live there.
const gameHome = (base = "") => (base ? `${base}/` : "/play/");

// Art the game itself draws, served from public/art/ (src/ui/art-list.json, the emote
// catalog): an emote's still by its id, a badge by its id and level, a bot by its level.
const ART = new URL("../../public/art/", import.meta.url);
const EMOTES = JSON.parse(
  fs.readFileSync(new URL("emotes/catalog.json", ART), "utf8"),
).emotes;
const CHIPS = JSON.parse(
  fs.readFileSync(new URL("../chips/chips.json", import.meta.url), "utf8"),
);
// The page's numbers, from the files the game reads, never typed by hand.
export const HOME_COUNTS = {
  emotes: EMOTES.length,
  freeEmotes: EMOTES.filter((e) => e.defaultAvailable).length,
  // a match finished and won against the Club Bot
  clubWin: CHIPS.played + CHIPS.win.club,
};
export function emoteArt(id, { cls = "emote" } = {}) {
  const e = EMOTES.find((x) => x.id === id);
  if (!e) throw new Error(`no emote ${id}`);
  return `<img class="${cls}" src="/art/emotes/${esc(e.still)}" width="${e.width}" height="${e.height}" alt="${esc(e.name)} emote" loading="lazy" decoding="async">`;
}
const badgeArt = (id, level, name) =>
  `<img class="rewards__badge" src="/art/badges/${esc(id)}-${esc(level)}-256.png" width="256" height="256" alt="${esc(name)} badge" loading="lazy" decoding="async">`;
const botArt = (level) =>
  `<img class="bots__face" src="/art/bots/bot-${esc(level)}-128.png" width="128" height="128" alt="" loading="lazy" decoding="async">`;

const WORDS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];
const countWord = (n) => WORDS[n] ?? String(n);

// A screenshot of the game in a phone's frame (public/landing/app-*.webp, captured from
// the web game at a phone's size).
const phone = (name, alt, opts = {}) =>
  `<div class="phone">${img(name, alt, { cls: "phone__shot", ...opts })}</div>`;

// The hero (the marketing design of 2026-12-15, Jamie: "focus on being an amazing
// marketing professional who's bringing in new users to the game and explain to them
// why it's worth their time and why it's fun to play together"): the Park scene behind
// a promise about friends, the game's own home in a phone, PLAY NOW and the store badge.
// The NEW line points returning players at what changed.
function hero(base) {
  return `<section class="hero hero--landing hero--park">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      <p class="hero__new"><a href="#new"><span class="hero__new-tag">New</span> Chips, badges and emotes</a></p>
      <h1 class="hero__title hero__headline">Grab your friends. Topple the king.</h1>
      <p class="lede hero__lede">Kubb is a Swedish lawn game. Throw wooden batons to knock over the other team’s kubbs, then knock over the king. Play it free in your browser.</p>
      <div class="actions">
        <div class="actions__row">
          ${playNow(base)}
          ${storeLink()}
          <a class="button hero__android" href="#on-android">Android <span>${ANDROID_PREVIEW.label}</span></a>
        </div>
      </div>
      ${BUILDING}
    </div>
    <figure class="hero__phone">
      ${phone("app-home", "The game’s home on a phone: Hej! Want a game? over the park, with a big PLAY button.", { eager: true })}
      <span class="hero__sticker">${emoteArt("side-eye-king", { cls: "hero__sticker-art" })}</span>
    </figure>
  </div>
</section>`;
}

// What a newcomer asks first, in one line each: free, no ads, in the browser, and the
// other screens (from the store switches).
function facts(inStore = {}) {
  const tv = inStore.tv ?? APPLE_TV_IN_STORE;
  const vision = inStore.vision ?? VISION_IN_STORE;
  const apps = [
    "iPhone",
    "iPad",
    "Android (preview)",
    tv && "Apple TV",
    vision && "Vision Pro",
  ].filter(Boolean);
  const also = `${apps.slice(0, -1).join(", ")} and ${apps.at(-1)}`;
  return `<section class="facts" aria-label="At a glance">
  <ul class="frame facts__list">
    <li>Free</li>
    <li>No ads</li>
    <li>Plays in your browser</li>
    <li><a href="#platforms">Also on ${esc(also)}</a></li>
  </ul>
</section>`;
}

// Playing together, the reason to come: a link, turns, and the emotes that make it a
// game night. Each step is a real emote's still.
function together(base) {
  const steps = [
    [
      "group-hug",
      "1. Send a link",
      "Make a pitch and text the link to your friends. They tap it and they’re in, on a phone or a laptop.",
    ],
    [
      "timber",
      "2. Take turns throwing",
      "Up to six a side, each on their own screen. Short a player? A bot plays the empty side.",
    ],
    [
      "tiny-violin",
      "3. Talk a little trash",
      "Missed the king? Expect a Tiny Violin. Signed in, you can send one back while they throw.",
    ],
  ];
  return `<section class="frame together" id="together" aria-labelledby="together-title">
  <h2 class="display together__title" id="together-title">Game night in three taps</h2>
  <ol class="together__steps">
    ${steps
      .map(
        ([id, title, words]) => `<li class="together__step">
      <div class="together__art">${emoteArt(id)}</div>
      <h3 class="together__step-title">${esc(title)}</h3>
      <p>${esc(words)}</p>
    </li>`,
      )
      .join("\n    ")}
  </ol>
  <p class="together__go"><a class="button" href="${base}/p/?make=1" data-pitch="?make=1" data-start>Make a pitch</a> <a class="more" href="/play-together/">Playing with friends</a></p>
</section>`;
}

// The throw and the bots: what you do is what the baton does (the engine's promise, in
// a player's words), and someone to play when nobody is around.
function throwSection() {
  const bots = [
    ["beginner", "Beginner Bot"],
    ["club", "Club Bot"],
    ["pro", "Pro Bot. Good luck."],
  ];
  return `<section class="band band--grass throw" id="throw" aria-labelledby="throw-title">
  <div class="frame throw__inner">
    <figure class="throw__phone">
      ${phone("app-throw", "Throwing in practice on a phone: the baton's line down the pitch, the steps THROW, POWER and RELEASE, and the THROW button.")}
      <span class="throw__tok" aria-hidden="true">TOK!</span>
    </figure>
    <div class="throw__text">
      <h2 class="display throw__title" id="throw-title">Every throw is up to you</h2>
      <p class="section__lede">Tap THROW, then time your swing. The baton bounces, skids and knocks one kubb into the next, the way real wood does. No dice and no luck, so a win is yours.</p>
      <ul class="bots">
        ${bots.map(([level, name]) => `<li class="bots__one">${botArt(level)}<span>${esc(name)}</span></li>`).join("\n        ")}
      </ul>
      <p>Nobody around? Play a bot. New to kubb? <a href="/rules/">Read the rules</a>.</p>
      <p><a class="more" href="/throw/">How the throw works</a> <a class="more" href="/engine/">The Kubb Engine</a></p>
    </div>
  </div>
</section>`;
}

// Chips, emotes and badges (3.0): the reward for playing and the way to rub it in,
// never a price list. The numbers come from src/chips/chips.json and the emote catalog.
function rewards(base) {
  const emotes = [
    "king-shot",
    "on-fire",
    "chefs-kiss",
    "crying-baton",
    "happy-dance",
    "flag-us",
  ];
  return `<section class="frame rewards" id="rewards" aria-labelledby="rewards-title">
  <h2 class="display rewards__title" id="rewards-title">Earn chips as you play</h2>
  <p class="section__lede rewards__lede">Sign in to earn chips for your first ${CHIPS.perDay} eligible matches each day. Each new badge level earns extra chips. Spend them on emotes.</p>
  <ul class="rewards__list">
    <li class="rewards__one">
      <div class="rewards__art"><img class="rewards__chip" src="/art/emotes/chips/counter.png" width="72" height="72" alt="" loading="lazy" decoding="async"><span class="rewards__plus">+${HOME_COUNTS.clubWin}</span></div>
      <h3>Chips</h3>
      <p>Finish a match, win, beat a harder bot, win again. Chips are earned, never bought.</p>
    </li>
    <li class="rewards__one">
      <div class="rewards__art rewards__emotes">${emotes.map((id) => emoteArt(id, { cls: "rewards__emote" })).join("")}</div>
      <h3>${HOME_COUNTS.emotes} emotes</h3>
      <p>Each one moves and plays a sound. ${countWord(HOME_COUNTS.freeEmotes)} are free, and chips unlock the rest.</p>
    </li>
    <li class="rewards__one">
      <div class="rewards__art rewards__badges">${badgeArt("double", "club", "Double")}${badgeArt("comeback", "pro", "Comeback")}${badgeArt("beatPro", "beginner", "Beat the Pro Bot")}</div>
      <h3>Badges</h3>
      <p>Your first double, a comeback, the day you beat the Pro Bot.</p>
    </li>
  </ul>
  <p class="rewards__go"><a class="button" href="${esc(gameHome(base))}">Sign in</a> <span>Sign in with your email to keep chips and badges. No password.</span></p>
</section>`;
}

// Line drawings of each device, in the ink of the page: drawn here, not pictures of
// Apple's or Panic's hardware. Decorative (aria-hidden): the item's heading names it.
const ICON = {
  web: '<rect x="6" y="10" width="52" height="38" rx="4"/><path d="M6 19h52"/><circle cx="12" cy="14.5" r="1.4"/><circle cx="17" cy="14.5" r="1.4"/><path d="M24 54h16M32 48v6"/>',
  iphone:
    '<rect x="20" y="6" width="24" height="52" rx="6"/><path d="M29 11h6"/>',
  android:
    '<rect x="18" y="6" width="28" height="52" rx="5"/><circle cx="32" cy="11" r="1.5" fill="currentColor" stroke="none"/><path d="M27 53h10"/>',
  ipad: '<rect x="12" y="6" width="40" height="52" rx="5"/><circle cx="32" cy="53" r="1.6"/>',
  tv: '<rect x="4" y="10" width="56" height="34" rx="3"/><path d="M22 54h20M32 44v10"/>',
  vision:
    '<path d="M8 26c0-6 5-9 12-9h24c7 0 12 3 12 9v6c0 6-5 10-11 10-4 0-6-2-8-4-2-2-3-3-5-3s-3 1-5 3c-2 2-4 4-8 4-6 0-11-4-11-10z"/>',
  playdate:
    '<rect x="10" y="10" width="40" height="44" rx="5"/><rect x="16" y="16" width="28" height="18" rx="1"/><path d="M50 26h6v8h-6"/><circle cx="22" cy="44" r="3"/><circle cx="38" cy="44" r="2"/><circle cx="44" cy="40" r="2"/>',
};
const icon = (name) =>
  `<svg class="platform__icon" viewBox="0 0 64 64" width="48" height="48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

// Every screen the game is on (Jamie, 2026-12-04: the site "doesn't do an adequate job
// of showing the different 'platforms' (Web, iPhone, iPad, TV, Vision Pro, Playdate)"),
// led by what matters to a group: one match across any mix of them. Each item says what
// is true of the build people can get today: the TV's and the headset's words are their
// App Store listings' (throwingwood-apple docs/store/LISTING.md), and until App Review
// releases them they say "In beta" and point at /ios/, where the TestFlight is (the
// TestFlight link itself stays on /ios/ alone). A plain list, no cards (2026-12-15).
export function platforms(config = {}, inStore = {}) {
  const tv = inStore.tv ?? APPLE_TV_IN_STORE;
  const vision = inStore.vision ?? VISION_IN_STORE;
  const status = (live, href) =>
    live
      ? storeLink()
      : `<a class="button" href="${href}">In beta: how to try it</a>`;
  const list = [
    {
      id: "web",
      title: "Web",
      words:
        "Any up-to-date browser on a computer, a phone or a tablet. Install it from the game’s page and it plays offline.",
      go: `<a class="button" href="${esc(config.gameBase || "")}/p/?solo=1" data-pitch="?solo=1">Play in your browser</a>`,
    },
    {
      id: "iphone",
      title: "iPhone",
      words:
        "Throw with your thumb. The app joins the same pitches as a browser.",
      go: storeLink(),
    },
    {
      id: "ipad",
      title: "iPad",
      words: "The same free app, with more room for the pitch.",
      go: storeLink(),
    },
    {
      id: "tv",
      title: "Apple TV",
      words:
        "The room’s screen for a match. Everyone throws from their own phone, and the TV shows every throw.",
      go: status(tv, "/ios/#tv"),
      beta: !tv,
    },
    {
      id: "vision",
      title: "Apple Vision Pro",
      words:
        "A life-size pitch on your floor, your throwing spot at your feet.",
      go: status(vision, "/ios/#vision"),
      beta: !vision,
    },
    {
      id: "playdate",
      title: "Playdate",
      words:
        "Where the game began: kubb in black and white, and the crank is your arm. A game of its own.",
      go: `<a class="button" href="/playdate/">The Playdate game</a>`,
    },
  ];
  return `<section class="frame platforms" id="platforms" aria-labelledby="platforms-title">
  <h2 class="display platforms__title" id="platforms-title">Phones, laptops and TVs play together</h2>
  <p class="section__lede">Your iPhone, your cousin’s laptop, the Apple TV in the living room: one match.</p>
  <ul class="platform__list">
    <li class="platform platform--preview" id="on-android">
      ${icon("android")}
      <h3 class="platform__title">Android <span class="platform__tag">${ANDROID_PREVIEW.label}</span></h3>
      <p>Play a Backyard game or practice offline. You’ll need a 64-bit device running Android 10 or newer. ${external(ANDROID_PREVIEW.instructions, "How to install")}</p>
      <p class="platform__go"><a class="button" href="${ANDROID_PREVIEW.apk}" rel="noopener">Download APK (${ANDROID_PREVIEW.size})</a></p>
    </li>
    ${list
      .map(
        (p) => `<li class="platform" id="on-${p.id}">
      ${icon(p.id)}
      <h3 class="platform__title">${esc(p.title)}${p.beta ? ` <span class="platform__tag">In beta</span>` : ""}</h3>
      <p>${esc(p.words)}</p>
      <p class="platform__go">${p.go}</p>
    </li>`,
      )
      .join("\n    ")}
  </ul>
</section>`;
}

// The nine scenes, up front (Jamie, 2026-12-04: "The scenes page is great but it is
// buried in the bottom links"): the pictures /scenes/ shows, each a link to its part
// there, in its order.
export const SCENE_TILES = [
  ["day", "Park"],
  ["beach", "Beach"],
  ["night", "Camping"],
  ["tournament", "Tournament"],
  ["court", "Court"],
  ["snow", "Snow"],
  ["bw", "Black & White"],
  ["neon", "Techno"],
  ["mars", "Mars"],
];
const sceneAnchor = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function scenesSection() {
  return `<section class="band band--wood scenes" aria-labelledby="scenes-title">
  <div class="frame">
    <div class="scenes__head">
      <h2 class="display scenes__title" id="scenes-title">Play in the park, or on Mars</h2>
      <p class="section__lede">Nine places to play, each with its own ground. Sand grabs the wood, snow lets it slide, and on Mars a baton hangs in the air.</p>
    </div>
    <ul class="scene-grid">
      ${SCENE_TILES.map(
        ([file, name]) =>
          `<li><a class="scene-tile" href="/scenes/#${sceneAnchor(name)}">${img(`scene-${file}`, `The ${name} scene`, { cls: "shot scene-tile__shot" })}<span class="scene-tile__name">${esc(name)}</span></a></li>`,
      ).join("\n      ")}
    </ul>
  </div>
</section>`;
}

// For players coming back: what changed, in their words, and the way back in. Only what
// is live (AGENTS.md "Announce nothing that is not live"); What's new has the rest.
function backSection(base) {
  return `<section class="band band--ink back" id="new" aria-labelledby="new-title">
  <div class="frame back__inner">
    <div class="back__head">
      <h2 class="display back__title" id="new-title">New since you last played</h2>
      <p class="back__go"><a class="button" href="${esc(gameHome(base))}">Play</a> <a class="more" href="/changelog/">Everything that’s new</a></p>
    </div>
    <ul class="back__list">
      <li>A new throw: tap THROW, then time the swing.</li>
      <li>Chips for your first ${CHIPS.perDay} eligible matches each day, and emotes to spend them on.</li>
      <li>Badges to earn, at Beginner, Club and Pro.</li>
      <li>Your own name, and a name for your pitch.</li>
    </ul>
  </div>
</section>`;
}

// The ways to start (#play, where the header's Play and /web/ land): a bot, a pitch for
// friends, practice and watching, over the park, then the open games. Its links go to
// the game's host where it is live (config.gameBase). One go button per page, the
// hero's PLAY NOW: these are plain.
function playSection(config = {}) {
  const base = esc(config.gameBase || "");
  return `<section class="ways" id="play" aria-labelledby="ways">
  <div class="ways__park">
    <div class="frame ways__inner">
      <h2 class="display ways__title" id="ways">Who’s up for a game tonight?</h2>
      <ul class="ways__list">
        <li><a class="button" href="${base}/p/?solo=1" data-pitch="?solo=1">Play a bot</a></li>
        <li><a class="button" href="${base}/p/?make=1" data-pitch="?make=1" data-start>Start a pitch</a></li>
        <li><a class="button" href="${base}/practice/">Practice</a></li>
        <li><a class="button" href="${base}/p/?watch=1" data-pitch="?watch=1">Watch the bots</a></li>
      </ul>
    </div>
  </div>
  <div class="frame ways__more">
    ${openGames(config.pitchUrl, base, { quiet: true })}
    <p>Your name, your throw and the sound are in <a href="${base}/settings/">Settings</a>. Matches are recorded to help make the game better; practice is not. The <a href="/privacy/">privacy page</a> says what the game keeps.</p>
    <p>Playing on real grass? <a class="more" href="/pitchside/">Keep score with Kubb: Pitchside</a> on your iPhone.</p>
  </div>
</section>`;
}

// The home of the game, and since the 1.0 design its one landing page: the web game's
// page (/web/) is folded in as #play. Its job is to sell the game to new players and
// bring back the ones who played before (Jamie, 2026-12-15, after the textbook draft:
// "focus on being an amazing marketing professional who's bringing in new users to the
// game and explain to them why it's worth their time and why it's fun to play
// together"). The order: the hero, the facts, playing together, the throw and the bots,
// chips, emotes and badges, the scenes, every screen, what's new, the ways to start, the
// newsletter. The words are short and plain (Jamie, 2026-11-20), batons and kubbs, never
// sticks and blocks (Jamie, 2026-12-04). PLAY NOW is the page's one marigold button.
//
// The newsletter block stays (the owner, 2026-11-21: "Keep the block"), last
// before the footer.
function landing({ tinylytics, config = {} }) {
  const base = esc(config.gameBase || "");
  const body = `${hero(base)}
${facts()}
${together(base)}
${throwSection()}
${rewards(base)}
${scenesSection()}
${platforms(config)}
${backSection(base)}
${playSection(config)}
${signup({ size: "big" })}`;
  return page({
    path: "/",
    title: SITE_TITLE,
    description:
      "Play kubb free in your browser with friends or a bot. Also on iPhone, iPad, Apple TV and Apple Vision Pro. Try the Android preview.",
    body,
    bodyClass: "landing",
    tinylytics,
    app: APP_STORE_URL ? APP_STORE_ID : null,
    ld: homeData(config.gameBase),
    release: config.release?.text,
    scripts: [
      "/js/start.js",
      ...(config.pitchUrl ? ["/js/open-games.js"] : []),
    ],
  });
}

// /ios/: the iPhone and iPad app, in the App Store. The hero's way in comes from
// the switches in src/site/site.mjs: APP_STORE_URL puts Apple's badge there
// (storeLink) and moves the TestFlight to its own section further down (iosBeta);
// without it the hero has TESTFLIGHT_URL's button, and no button if that is
// emptied too.
export function iosJoin(url = TESTFLIGHT_URL, appStore = APP_STORE_URL) {
  if (appStore)
    return `<p class="actions">${storeLink({ appStore })}</p>
<p class="actions__note">Free, for iPhone and iPad.</p>`;
  if (url)
    return `<p class="actions"><a class="button button--start" href="${esc(url)}" rel="noopener" data-test="testflight">Join the TestFlight</a></p>
<p class="actions__note">TestFlight is Apple’s app for trying apps early. Get it, then open the link on your iPhone or iPad.</p>`;
  return `<p class="notice" data-test="testflight-invite">The beta is by invitation for now.</p>
<p class="actions__note">You can play the same game in your browser.</p>
<p><a class="button" href="/#play">Play on the web</a></p>`;
}

// /ios/'s second way in, once the App Store is the first: the TestFlight, for
// people who want to test new versions (the owner, 2026-11-24). A plain button:
// the badge above is the page's highlight. Nothing without both links: with no
// App Store link the hero already carries the TestFlight (iosJoin).
export function iosBeta(url = TESTFLIGHT_URL, appStore = APP_STORE_URL) {
  if (!url || !appStore) return "";
  return `<section class="frame prose" aria-labelledby="beta">
  <h2 class="display" id="beta">Test new versions</h2>
  <p>New versions land in TestFlight first. Join the beta, throw the new stuff early and tell Jamie what feels wobbly.</p>${ONLINE_NOTE ? `\n  <p data-test="online-note">Playing online with friends on the web needs the newest version, which is in TestFlight and not yet on the App Store.</p>` : ""}
  <p><a class="button" href="${esc(url)}" rel="noopener" data-test="testflight">Join the TestFlight</a></p>
  <p class="actions__note">TestFlight is Apple’s app for trying apps early. Get it, then open the link on your iPhone or iPad.</p>
</section>`;
}

// The two sections of /ios/ for someone who came from the App Store listing (the
// 1.0 build list, "The iPhone page for the store"): #support and #privacy. Each
// is a pointer, never a second copy of the words: Support links the support page
// (/support/, the listing's Support URL and the site's one support text), Privacy
// the privacy page.
export function storeSections() {
  return `<section class="band band--baton" aria-label="Support and privacy">
  <div class="frame help">
    <div class="help__one" id="support">
      <h2 class="display">Support</h2>
      <p>Something wobbly, or an idea? The support page says how to reach Jamie, and has a few quick answers.</p>
      <p><a class="more" href="/support/">The support page</a></p>
    </div>
    <div class="help__one" id="privacy">
      <h2 class="display">Privacy</h2>
      <p>Accounts are optional. There are no ads, and nothing is ever sold. The privacy page says what the game keeps, on the web and in the app.</p>
      <p><a class="more" href="/privacy/">The privacy page</a></p>
    </div>
  </div>
</section>`;
}

// /ios/'s Apple TV and Apple Vision Pro, the same App Store record as the iPhone app.
// Their words are their App Store listings' (throwingwood-apple docs/store/LISTING.md,
// tvOS and visionOS 1.9.0). Until App Review releases one (APPLE_TV_IN_STORE,
// VISION_IN_STORE) its section says it is in beta and points at the TestFlight
// section below; once released, at the App Store.
export function appleTvVision(inStore = {}, testflight = TESTFLIGHT_URL) {
  const tv = inStore.tv ?? APPLE_TV_IN_STORE;
  const vision = inStore.vision ?? VISION_IN_STORE;
  const way = (live) =>
    live
      ? `<p class="actions">${storeLink()}</p>`
      : testflight
        ? `<p data-test="beta-note">It is in beta. Join the TestFlight below to try it now.</p>`
        : `<p data-test="beta-note">It is in beta, by invitation for now.</p>`;
  return `<section class="band band--baton" aria-label="Apple TV and Apple Vision Pro">
  <div class="frame screens">
    <div class="screens__one" id="tv">
      <h2 class="display">On Apple TV</h2>
      <p>Put a kubb pitch on the big screen. Start a pitch with the remote, and everyone throws from their own phone, in the app or the browser. The TV shows every throw to the room.</p>
      <p>Left alone, the TV plays a bot against a bot, scene after scene, with a code in the corner. Scan it with a phone, pick a team, and the match starts by itself, with a bot on any empty side.</p>
      ${way(tv)}
    </div>
    <div class="screens__one" id="vision">
      <h2 class="display">On Apple Vision Pro</h2>
      <p>Kubb at life size in your room. A real 5 by 8 metre pitch lies on your floor, with your throwing spot at your feet. Pinch the baton at your hip, swing underhand and open your fingers.</p>
      <p>Play a bot from Beginner to Pro, or practise. Short of floor? Tabletop puts the same match on a table.</p>
      ${way(vision)}
    </div>
  </div>
</section>`;
}

function ios({ tinylytics, config = {} }) {
  const body = `<section class="hero">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      ${APP_STORE_URL ? "" : `<p class="label kicker">In beta on TestFlight</p>`}
      <h1 class="display">On iPhone and iPad</h1>
      <p class="lede">Kubb in the palm of your hand. Wind up with your thumb and feel the meter tick. On an iPad the pitch is just bigger. There is also an app for <a href="#tv">Apple TV</a> and one for <a href="#vision">Apple Vision Pro</a>.</p>
      ${iosJoin()}
    </div>
    <div class="phones">
      ${img("ios-aim", "The iPhone app before a throw. Turn 1, two batons left, and the meter reads WIND BACK.", { eager: true, cls: "shot shot--tall" })}
      ${img("ios-flight", "The iPhone app mid-throw. A baton flies toward the far baseline.", { cls: "shot shot--tall" })}
    </div>
  </div>
</section>
<section class="frame" aria-labelledby="app">
  <h2 class="display" id="app">In the app</h2>
  <ul class="features">
    <li><h3>Play online</h3><p>Join a pitch with a link or a code. Phones and browsers meet in the same lobby.</p></li>
    <li><h3>Play a bot</h3><p>Play a full match against a bot. Stop partway and pick it up later.</p></li>
    <li><h3>Practice</h3><p>Pick a scene, tap a kubb and throw. Nothing counts.</p></li>
    <li><h3>Hear the wood</h3><p>Wood knocks when it hits. The king rings when he falls. Sound and the buzz each have their own switch.</p></li>
    <li><h3>Replays</h3><p>Watch a finished match again, throw by throw. Share its link.</p></li>
    <li><h3>The score sheet</h3><p>Every match is written down in Planet Kubb Notation. Copy it at the end.</p></li>
  </ul>
</section>
<section class="band band--wood" aria-labelledby="same">
  <div class="frame">
    <h2 class="display" id="same">Same throw, both screens</h2>
    <p class="section__lede">A friend in a browser and you on an iPhone can play one match, and every throw lands the same for both of you.</p>
    <p><a class="more" href="/engine/">How the engine keeps them together</a></p>
  </div>
</section>
${appleTvVision()}
${iosBeta()}
<section class="frame prose" aria-labelledby="source">
  <h2 class="display" id="source">Open source</h2>
  <p>The app is open source under the MIT license. Its code is ${external(IOS_REPO, "on GitHub")}. The <a href="/privacy/">privacy page</a> says what the game keeps, on the web and in the app.</p>
</section>
${storeSections()}
${signup()}`;
  return page({
    path: "/ios/",
    title: `iPhone, iPad, Apple TV and Vision Pro · ${SITE_TITLE}`,
    description: `Kubb: Throwing Wood for iPhone and iPad${APP_STORE_URL ? ", free on the App Store" : ", in beta on TestFlight"}. Throw with your thumb and play friends on the web.`,
    body,
    tinylytics,
    ld: iosData(),
    app: APP_STORE_URL ? APP_STORE_ID : null,
    release: config.release?.text,
  });
}

// /playdate/: the Playdate game, watched and installed right here (Jamie,
// 2026-11-20: "do not require people to go to the playdate site to download
// and install… reference the same file on that page… pull the video that we
// are using into the throwing wood.com page so folks can see the game before
// doing the work"). The reel, its poster, the screens and the build are the
// ones the Playdate games site shows (its src/pages.mjs and src/games.mjs),
// by their URLs there: one copy of each. The CSP allows that one origin for
// images and media (src/site/csp.mjs). When the Playdate site moves to a new
// build, change PLAYDATE_BUILD to its URL, size and notes. The version shown
// is read from the file's own name (`make release` in throwingwood-playdate names it
// from the game's pdxinfo), so the page never names another.
export const PLAYDATE_MEDIA = "https://playdate.thingelstad.xyz/throwing-wood";
export const PLAYDATE_REEL = `${PLAYDATE_MEDIA}/reel/throwing-wood-3.2.0`;
export const PLAYDATE_BUILD = {
  url: "https://playdate.thingelstad.xyz/throwing-wood/downloads/ThrowingWood-3.2.0.pdx.zip",
  size: "999 KB", // 1,023,101 bytes
  notes: [
    "The new Throwing Wood logo puts the crowned king and two kubbs on the title screen and launcher.",
    "Easy slows the forward swing. Look for POWER ON when you wind the crank the right distance and ON TIME when you release on the mark.",
    "In pass and play, the handoff shows who throws next and how many throws they have. You can also see how many are left when you resume a match.",
    "When kubbs land close together, the Playdate keeps responding while it looks for room to stand them up.",
  ],
};
export const playdateBuildFile = (url = PLAYDATE_BUILD.url) =>
  new URL(url).pathname.split("/").pop();
export const playdateBuildVersion = (url = PLAYDATE_BUILD.url) =>
  playdateBuildFile(url).match(/^ThrowingWood-(\d+\.\d+\.\d+)\.pdx\.zip$/)[1];

// Simulator captures from the Playdate site (800 x 480).
const PLAYDATE_SCREENS = [
  [
    "wind-up",
    "Aiming at the middle kubb with the prompt PRESS ON THE MARK beside the timing bar.",
  ],
  ["flight", "A baton turns in the air on its way to the far baseline."],
  ["hit", "A burst reading TOK! marks the instant a baton hits a kubb."],
  [
    "result",
    "One kubb down. The throw reads POWER ON, ON TIME, STEADY and STRAIGHT.",
  ],
  [
    "hand-off",
    "Team B takes the Playdate to throw two kubbs followed by four batons.",
  ],
  [
    "winner",
    "Team B wins by toppling the king in eight turns with a 71% baton hit rate.",
  ],
];

const SIDELOAD_HELP = "https://help.play.date/games/sideloading/";

function playdate({ tinylytics, config = {} }) {
  const version = playdateBuildVersion();
  const body = `<section class="hero">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      <p class="label kicker">In development</p>
      <h1 class="display">On Playdate</h1>
      <p class="lede">This is where the game began. Kubb in black and white on the little yellow handheld. The crank is your throwing arm.</p>
      <p>It is not in a store yet, but you can put the test build on your own Playdate today. It is free.</p>
      <p class="actions"><a class="button button--start" href="#get">Get the test build</a></p>
    </div>
    <figure class="hero__shot reel">
      <video class="shot shot--pixel reel__video" data-reel src="${PLAYDATE_REEL}.mp4" poster="${PLAYDATE_REEL}-poster.png" width="800" height="480" controls playsinline preload="metadata" aria-label="Kubb: Throwing Wood on Playdate, 21 seconds with no sound" aria-describedby="reel-about">
        <a href="${PLAYDATE_REEL}.mp4" rel="noopener">Watch the game in play (MP4, 21 seconds)</a>
      </video>
      <p id="reel-about" hidden>Team A takes the Playdate, throws two batons and passes it to Team B.</p>
      <figcaption>The game in the Playdate Simulator. 21 seconds, no sound.</figcaption>
    </figure>
  </div>
</section>
<section class="frame prose" aria-labelledby="what">
  <h2 class="display" id="what">What it is</h2>
  <p>Kubb is a lawn game from Sweden. You throw batons at the other side’s kubbs. Knock them all down, then topple the king to win.</p>
  <p>On Playdate you play offline, against the computer or by passing one handheld between teams. The game fits on the Playdate’s tiny black and white screen. The pitch is 5 meters by 8, seen from behind the thrower. Every baton and kubb is its real size, and real physics decides what falls. A baton can tumble, skid, or knock one kubb into the next. Throw it sideways like a helicopter and it does not count.</p>
  <p>You play by the U.S. National Kubb Championship rules, with a 2-4-6 start. Every finished match is written down in Planet Kubb Notation, and you can read it back as a score sheet.</p>
</section>
<section class="frame prose" aria-labelledby="crank">
  <h2 class="display" id="crank">Crank to throw</h2>
  <p class="section__lede">The crank is your arm, and the throw is all timing.</p>
  <ol class="steps">
    <li><strong>Wind it back.</strong> Turn the crank back. The further back, the further the throw, and the arm stays where you leave it.</li>
    <li><strong>Start the swing.</strong> Press the d-pad, A or B, and the arm swings forward by itself.</li>
    <li><strong>Let it fly.</strong> Press again as it crosses the solid mark. An early release flies low and a late one flies high. If you miss the timing window, try again.</li>
  </ol>
  <p>Just want to throw? The aim circle starts on a kubb and the arc is picked for you. All you do is wind and time the swing. HOW TO PLAY teaches the rules on six short cards, and HOW TO THROW walks you through a throw with the real crank.</p>
  <table class="controls">
    <caption class="label">Before the throw</caption>
    <tbody>
      <tr><th scope="row">D-pad</th><td>Move the aim circle, before you wind. It does not stick to a kubb, so you can aim off one for the wind.</td></tr>
      <tr><th scope="row">Hold A and the d-pad</th><td>Walk along the throwing line, step back, or come up to the advantage line</td></tr>
      <tr><th scope="row">Hold B, up and down</th><td>Plan the arc. You see the pitch over your shoulder.</td></tr>
      <tr><th scope="row">Hold B, left and right</th><td>Tilt the baton, or spin a drilled kubb</td></tr>
      <tr><th scope="row">Crank back</th><td>Wind the arm for distance</td></tr>
      <tr><th scope="row">D-pad, A or B</th><td>Start the swing, then press again on the mark to let go</td></tr>
    </tbody>
  </table>
</section>
<section class="frame" aria-labelledby="modes">
  <h2 class="display" id="modes">What you can play</h2>
  <ul class="features">
    <li><h3>Play the Playdate</h3><p>Choose Beginner, Club or Pro. Watch the computer’s throws from the side.</p></li>
    <li><h3>Pass and play</h3><p>Pass the Playdate around. One to six can play on each side.</p></li>
    <li><h3>Saved players</h3><p>Each player keeps their own throw level, games and drill records. Easy slows the swing. Hard narrows the mark.</p></li>
    <li><h3>Seven drills</h3><p>8 Meters, The House, King Shots, Blast, The Wall, Around the Pitch and Doubles. Or just throw on an open pitch.</p></li>
    <li><h3>Wind</h3><p>Play on grass, and add wind if you dare.</p></li>
    <li><h3>Real wood sounds</h3><p>The knock of wood on wood, recorded from a real set.</p></li>
    <li><h3>Pick it up later</h3><p>Stop a match partway and finish it later.</p></li>
    <li><h3>Score sheets</h3><p>Every finished game is saved as a Planet Kubb score sheet you can read back.</p></li>
  </ul>
</section>
<section class="frame" aria-labelledby="screens">
  <h2 class="display" id="screens">Screens</h2>
  <p class="section__lede">Captured in the Playdate Simulator from build ${esc(version)} at twice the Playdate’s size.</p>
  <ul class="pd-screens">
    ${PLAYDATE_SCREENS.map(
      ([name, alt]) =>
        `<li><img class="shot shot--pixel" src="${PLAYDATE_MEDIA}/screens/${version}/${name}.png" width="800" height="480" alt="${esc(alt)}" loading="lazy" decoding="async"></li>`,
    ).join("\n    ")}
  </ul>
</section>
<section class="band band--wood" aria-labelledby="get">
  <div class="frame prose">
    <h2 class="display" id="get">Put it on your Playdate</h2>
    <p class="section__lede">This is test build ${esc(version)}. It is free. It may still change, and a thing or two may break.</p>
    <p><strong>Finish your match before updating.</strong> You can’t resume a match started in 1.7.1. Your players, histories, finished games and drill records carry over.</p>
    <p class="actions"><a class="button button--start" href="${esc(PLAYDATE_BUILD.url)}" rel="noopener" data-test="playdate-download">Download the game</a></p>
    <p class="actions__note">${esc(playdateBuildFile())}, ${esc(PLAYDATE_BUILD.size)}. A zipped Playdate game.</p>
    <ol class="steps pd-install">
      <li>Download the file and keep it zipped.</li>
      <li>Sign in at ${external("https://play.date/account/sideload/", "play.date")} and open your account’s Sideload page. Upload the file there. Your Playdate must be registered to your account.</li>
      <li>On your Playdate, open the Game Library (Settings, then Games, on older system versions). Refresh the list if it has not, then download Kubb: Throwing Wood.</li>
    </ol>
    <p>A newer build goes on the same way and replaces this one. Panic’s ${external(SIDELOAD_HELP, "sideloading help")} shows other ways, like over USB.</p>
    <h3>New in ${esc(version)}</h3>
    <ul class="pd-notes">
      ${PLAYDATE_BUILD.notes.map((n) => `<li>${esc(n)}</li>`).join("\n      ")}
    </ul>
  </div>
</section>
<section class="frame prose" aria-labelledby="open">
  <h2 class="display" id="open">The same game, in color</h2>
  <p>No Playdate? The same game plays <a href="/#play">in your browser</a> and <a href="/ios/">on iPhone, iPad, Apple TV and Apple Vision Pro</a>, in color. They grew from this one, and all of them run the same <a href="/engine/">Kubb Engine</a>.</p>
  <p>The Playdate game is open source. Its code is ${external(PLAYDATE_REPO, "on GitHub")}.</p>
</section>
${signup()}`;
  return page({
    path: "/playdate/",
    title: `Playdate · ${SITE_TITLE}`,
    description:
      "Kubb: Throwing Wood for Playdate. Watch it play, then put the free test build on your Playdate. The crank is your throwing arm.",
    body,
    tinylytics,
    scripts: ["/js/reel.js"],
    release: config.release?.text,
  });
}

// /engine/'s pieces in 3D (Jamie, 2026-12-05: "put a 3D inspector like this on the Kubb
// Engine page"; the sets only): the build's file of the engine's models
// (tools/pieces.mjs) drawn by public/js/pieces.js. Its words are kubb-engine's
// docs/SESSION.md "Wood": one block of wood each, the chamfer, the rounded baton ends,
// the carved crown, the paint a picture on the wood; the Vision Pro draws these models
// (throwingwood-apple docs/VISIONOS.md). Without a build's file there is no section.
function piecesSection(pieces) {
  if (!pieces?.url || !pieces.sets?.length) return "";
  const sets = pieces.sets
    .map(
      ({ id, name }) =>
        `<button type="button" class="chip" data-set="${esc(id)}" aria-pressed="${id === "usa"}">${esc(name)}</button>`,
    )
    .join("");
  return `<section class="frame pieces" aria-labelledby="pieces" data-pieces="${esc(pieces.url)}">
  <h2 class="display" id="pieces">One block of wood</h2>
  <div class="prose">
    <p>Each kubb, king and baton is one block of wood. The engine holds its shape: the kubb's long edges bevelled, the baton's ends rounded, the king's crown cut into its top. The paint is a picture on the wood.</p>
    <p>These are the engine's own models. The game on Apple Vision Pro draws exactly these. Drag to turn them.</p>
  </div>
  <div class="pieces__stage">
    <canvas class="pieces__canvas" tabindex="0" aria-label="The kubb, king and baton of the set chosen below, in 3D. Drag or use the arrow keys to turn them."></canvas>
    <p class="pieces__status" data-pieces-status>Loading the pieces…</p>
  </div>
  <div class="chips pieces__chips" data-pieces-sets role="group" aria-label="Kubb set"><span class="label">Set</span>${sets}</div>
  <div class="chips pieces__chips" data-pieces-views role="group" aria-label="What to show"><span class="label">Show</span><button type="button" class="chip" data-view="three" aria-pressed="true">Kubb, king, baton</button><button type="button" class="chip" data-view="set" aria-pressed="false">The whole set</button></div>
</section>`;
}

// /engine/ (published 2026-11-19; Jamie, 2026-11-20: "brag about how amazing our
// Kubb engine is"). Every claim is from kubb-engine's docs or the clients':
// docs/notes/real-games.md, docs/reference (REALCLIPS) and reference-engine.md for
// the checks, DETERMINISM.md and VERSIONING.md for the hashes and versions,
// throwingwood-apple docs/ROOMS-CLIENT.md for the cross-play matches.
function engine({ tinylytics, config = {} }) {
  const body = `<section class="hero">
  <div class="frame hero__inner">
    <h1 class="display">The Kubb Engine</h1>
    <p class="lede">A baton clips a corner. One kubb tips into the next. KLAK. The engine is the code that decides where the wood goes.</p>
    <p class="actions">${playNow(config.gameBase)}</p>
  </div>
  ${heroScene()}
</section>
<section class="frame" aria-labelledby="one">
  <h2 class="display" id="one">One engine, every game</h2>
  <div class="cards">
    <article class="card">
      <h3 class="card__title">Written once</h3>
      <p>The rules, the physics and the bots live in one place. Each game adds its own pictures and controls.</p>
    </article>
    <article class="card">
      <h3 class="card__title">Copied exactly</h3>
      <p>Every game carries the very same copy. None of them has rules of its own.</p>
    </article>
    <article class="card">
      <h3 class="card__title">Fixed in one place</h3>
      <p>To change how the game plays, we change the engine. Then every game takes the new version.</p>
    </article>
  </div>
</section>
${piecesSection(config.pieces)}
<section class="frame" aria-labelledby="checks">
  <h2 class="display" id="checks">Checked against real kubb</h2>
  <div class="cards">
    <article class="card">
      <h3 class="card__title">150 tournament games</h3>
      <p>Volunteers scored 150 tournament games by hand, throw by throw. We had the bots play and compared.</p>
      <p>From the 8 meter line, the best bot hits a base kubb 33.5% of the time. Real players hit 32.7%. At the king it is 82.8% to 83.8%.</p>
      <p>Taking two field kubbs with one baton is harder. The bot does it 5.7% of the time. Real players do it 16%.</p>
    </article>
    <article class="card">
      <h3 class="card__title">220 moments on video</h3>
      <p>We marked 220 moments in videos of real games, frame by frame. The painted pitch lines worked as a ruler.</p>
      <p>An inkast is a kubb thrown back over to the other side. In 73 inkasts we saw where the kubb landed and where it stopped. That told us how far a kubb rolls on grass.</p>
    </article>
    <article class="card">
      <h3 class="card__title">1,063 physics tests</h3>
      <p>We built the same pieces in MuJoCo, another physics program. Then we ran 1,063 tests with them.</p>
      <p>One test caught a baton sliding too far after a bounce. We fixed its friction. Now it stops closer to where MuJoCo says.</p>
    </article>
  </div>
</section>
<section class="frame prose" aria-labelledby="hashes">
  <h2 class="display" id="hashes">Phone and browser agree</h2>
  <p>A browser and an iPhone can share a pitch. Each works out every throw by itself. Then each turns the whole game into a short code, called a hash. If the two ever disagreed, the codes would not match.</p>
  <p>They match. The web uses WebAssembly, which does math the same way in every browser. The iPhone uses the same math code, built to round numbers the same way.</p>
  <p>We keep ${GOLDEN_COUNT.hashes.toLocaleString("en-US")} hashes from ${GOLDEN_COUNT.matches} test matches. Every change to the engine must match them all.</p>
  <p>We also played three full matches between a browser and an iPhone, on grass, sand and snow. Every throw matched. The Playdate does its math its own way, so it plays alone.</p>
</section>
<section class="frame prose" aria-labelledby="versions">
  <h2 class="display" id="versions">Every match keeps its engine</h2>
  <p>A change that could move a throw gets a new engine version. A match belongs to the version it started on for its whole life: its play, its replay and its score sheet.</p>
  <p>New matches start on the newest version. When a version is replaced, the site keeps the old one for a while, so matches played on it can still be watched again. Once it is gone, such a match says it was made on an older version and can no longer be replayed.</p>
</section>
<section class="frame prose" aria-labelledby="notation">
  <h2 class="display" id="notation">What the scorekeeper writes</h2>
  <p>Planet Kubb Notation writes each throw in a mark or two. A dash is a miss. <code>2F</code> means one baton took two field kubbs. <code>K</code> means the king fell. Read the marks in order and you can follow a whole turn.</p>
  <p>The engine writes the same marks as you play.</p>
</section>
<section class="frame prose" aria-labelledby="open">
  <h2 class="display" id="open">Open source</h2>
  <p>The engine is open source under the MIT license, on GitHub as ${external(ENGINE_REPO, "kubb-engine")}. So are ${external(WEB_REPO, "the web game")}, ${external(IOS_REPO, "the iPhone app")}, ${external(ANDROID_REPO, "the Android app")} and ${external(PLAYDATE_REPO, "the Playdate game")}.</p>
  <p>Jamie wrote about building the game and its engine in his newsletter: <a href="${ref(WEEKLY_BUILD_ISSUE, "engine")}">Weekly Thing 356, Throwing Wood</a>.</p>
</section>
${signup()}`;
  return page({
    path: "/engine/",
    title: `The Kubb Engine · ${SITE_TITLE}`,
    description:
      "One kubb engine for Playdate, the web and iPhone. Tuned on 150 tournament games and video of real throws. A throw lands the same on a phone and in a browser.",
    body,
    tinylytics,
    release: config.release?.text,
    scripts: ["/js/start.js", "/js/pieces.js"],
  });
}

// /love/: the Kubb sites Jamie named (2026-11-20), in his order, with his names
// and addresses. Each line is from what the site says about itself.
export const LOVE = [
  {
    name: "USA Kubb",
    url: "https://www.usakubb.org",
    text: "Home of the U.S. National Kubb Championship. They call it the oldest and biggest kubb tournament outside Europe. This game plays its rules.",
  },
  {
    name: "Kubb World Championship",
    url: "https://www.kubbvm.com",
    text: "The world championship, on the island of Gotland in Sweden. Its motto says kubb unites people and creates peace on earth.",
  },
  {
    name: "Minnesota Kubb",
    url: "http://minnesotakubb.com",
    text: "Home of the world’s biggest winter kubb tournament. It has leagues too, and a guide to the game.",
  },
  {
    name: "Planet Kubb",
    url: "https://planetkubb.com",
    text: "Home of Planet Kubb Notation, the way this game writes down every match. Our engine learned from 150 games scored with it.",
  },
  {
    name: "JP's Backyard Games",
    url: "https://www.jpsbackyardgames.com/",
    text: "Lawn games for fun with friends, family and neighbors. Buy or rent a set, or get help making your own.",
  },
];

function love({ tinylytics, config = {} }) {
  const body = `<section class="frame intro">
  <h1 class="display">Kubb Creates Peace and Unites People</h1>
  <p class="lede">Throwing Wood is a game about a game. The real one is played on grass, and even in the snow. Go say hi to the people who keep it going.</p>
</section>
<section class="frame" aria-labelledby="sites">
  <h2 class="display visually-hidden" id="sites">Kubb sites</h2>
  <ul class="love">
  ${LOVE.map(
    (s) => `<li class="card love__site">
    <h3 class="card__title"><a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a></h3>
    <p>${esc(s.text)}</p>
    <p class="love__host">${esc(new URL(s.url).hostname.replace(/^www\./, ""))}</p>
  </li>`,
  ).join("\n  ")}
  </ul>
</section>`;
  return page({
    path: "/love/",
    title: `Kubb sites we love · ${SITE_TITLE}`,
    description:
      "Kubb creates peace and unites people. Visit USA Kubb, the Kubb World Championship, Minnesota Kubb, Planet Kubb and JP's Backyard Games.",
    body,
    tinylytics,
    release: config.release?.text,
  });
}

// The game's home (the owner, 2026-12-04: "should we have play.throwingwood.com for the
// game and pwa?", then "it still looks like a website. That should take us directly to
// the game ... like I was loading the game in any other platform"): /play/, which
// play.throwingwood.com serves at its root (infra/viewer-request.js); throwingwood.com/play/
// sends a browser there. It is a game page, the iPhone's home in the browser: the title
// card at the top, PLAY ONLINE, PRACTICE and PLAY THE COMPUTER at the foot (bootHome
// relabels these two with the bot words while the switch `bots` is on, src/ui/bot-words.js), a match of
// the computer against itself behind (src/main.js bootHome). The menu is the page's own
// HTML, so it is up at the first paint and its links work before (or without) the
// client. PLAY ONLINE opens the online card in place (#online, by CSS :target alone):
// START A PITCH with who can join, and the open games; on a wide screen the two cards
// stand side by side (game.css, the Desktop board). The reading pages stay on
// throwingwood.com; nothing here is the website's.
// The filters under the field on Pick a pitch, in the board's order (src/net/pitch-list.js
// FILTERS holds the same; a site test keeps them equal).
// the three in the segmented bar (the Pitches board: All / Playing / Yours), then the
// rest in MORE's card (web 3.1.2)
// (src/net/pitch-list.js FILTERS; tests/net/pitch-list.test.mjs holds them the same)
const PICK_FILTERS = [
  ["all", "All"],
  ["playing", "Playing"],
  ["yours", "Yours"],
];
const PICK_MORE_FILTERS = [
  ["need", "Need players"],
  ["following", "Following"],
  ["played", "Played on"],
  ["house", "House"],
  ["near", "Near me"],
  ["new", "New"],
  ["scene", "By scene"],
];
// Lucide 1.91.0 x (ISC licence), as the new look's close
const CLOSE_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
const SEARCH_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6" stroke-linecap="round"/></svg>`;

// The game's home (play.throwingwood.com): since web 3.1.1 five tabs (src/ui/look/
// shell.jsx; Jamie, 2026-12-14: "Just build it for everyone."), drawn by the script
// around this markup, which is the Pitches tab: Pick a pitch (3.0 polish; Jamie,
// 2026-12-11), the title, one row of the one field (a name, a #tag or a code) and NEW
// PITCH, the filters, the list: your Backyard first, then the api's ranked pitches
// (src/ui/pick-pitch.js fills it), and at the foot YOUR GAMES and the version. Your face,
// Sign in and the gear are in the bars. With no script the list is the page, and the
// Backyard, NEW PITCH and the /settings/ link at its foot still work.
export function homeScreen(config = {}) {
  const release = config.release?.text;
  const filter = ([id, label]) =>
    `<button class="pick-filter" type="button" data-filter="${id}" aria-pressed="${id === "all"}" data-test="pick-filter-${id}">${label}</button>`;
  const filters = PICK_FILTERS.map(filter).join("");
  const more = PICK_MORE_FILTERS.map(filter).join("");
  return `<div class="pick" data-test="home">
  <header class="pick-head">
    <h1 class="pick-title">Pitches</h1>
    <a class="btn pick-new" href="/p/?make=1" data-pitch="?make=1" data-start data-test="pick-new">New pitch</a>
  </header>
  <div class="pick-find-row" data-test="pick-find-row">
    <form class="pick-find" role="search" data-pick-find data-test="pick-find">
      <label class="pick-field">${SEARCH_ICON}<input type="search" name="q" placeholder="Name, code or #tag" aria-label="Name, code or #tag" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" data-test="pick-field"></label>
    </form>
  </div>
  <div class="pick-filters" role="toolbar" aria-label="Filters" data-pick-filters>
    <div class="pick-seg">${filters}</div>
    <button class="pick-filter pick-filter-more" type="button" aria-haspopup="dialog" aria-expanded="false" data-pick-more-open data-test="pick-filters-more">More</button>
    <div class="pick-more-scrim" data-pick-more-card data-test="pick-filters-card" hidden>
      <div class="pick-more-card" role="dialog" aria-modal="true" aria-labelledby="pick-more-title">
        <button class="lk-close" type="button" aria-label="Close" data-pick-more-close data-test="pick-filters-close">${CLOSE_ICON}</button>
        <h2 class="lk-card-title" id="pick-more-title">More filters</h2>
        <div class="pick-more-list">${more}</div>
      </div>
    </div>
  </div>
  <div class="pick-scenes" data-pick-scenes data-test="pick-scenes" hidden></div>
  <ul class="pick-list" data-pick-list data-test="pick-list" aria-live="polite">
    <li class="pick-row pick-backyard" data-backyard data-test="pick-backyard">
      <a class="pick-row-main" href="/p/?solo=1" data-pitch="?solo=1" data-test="pick-backyard-open">
        <span class="pick-pic scene-pic" data-scene="day" data-backyard-pic aria-hidden="true"></span>
        <span class="pick-row-text"><b class="pick-row-name">Backyard</b><span class="pick-row-line" data-backyard-line>Park · you vs a bot</span></span>
      </a>
      <a class="pick-act" href="/p/?solo=1&amp;play=1" data-pitch="?solo=1&amp;play=1" data-test="pick-backyard-play">Play</a>
    </li>
  </ul>
  <div class="pick-status" data-pick-status data-test="pick-status" role="status"></div>
  <button class="btn pick-more" type="button" data-pick-more data-test="pick-more" hidden>Show 20 more</button>
  <div class="pick-foot">
    <a class="pick-games" href="#games" data-test="home-games">Your games</a>
    <noscript><a class="pick-games" href="/settings/">Settings</a></noscript>
    <div class="home-install" data-install hidden>
      <button class="btn quiet" type="button" data-install-button hidden>Install</button>
      <p class="home-ios" data-install-ios hidden>To install the game, tap Share, then Add to Home Screen.</p>
    </div>
    ${release ? `<p class="pick-version" data-test="home-version">Throwing Wood ${esc(release)}</p>` : ""}
  </div>
  <section class="home-games" id="games" aria-labelledby="games-title" tabindex="-1" data-your-games data-test="your-games">
    <a class="games-back" href="#" data-test="games-back">Back</a>
    <h2 class="display games-title" id="games-title">Your games</h2>
  </section>
</div>`;
}

function launcher({ config = {}, assets = {} }) {
  return gamePage({
    path: "/play/",
    title: SITE_TITLE,
    description:
      "Play kubb in your browser: against a bot, with friends on a link, or on the practice pitch.",
    // the client's home (src/main.js bootHome): Pick a pitch; the game's host counts it
    // with the apps as "/home", never with the website's counter
    config: { ...config, mode: "home" },
    script: assets.main,
    styles: ["/game.css", ...(assets.css ? [assets.css] : [])],
    noindex: true,
    tinylytics: false,
    bodyClass: "game home",
    origin: config.gameBase || undefined,
    // the installed game's start (src/site/pwa.mjs)
    pwa: true,
    first: `<script src="/js/opening.js"></script>${homeScreen(config)}`,
    scripts: ["/js/start.js"],
  });
}

export const LANDING_PAGES = [
  { path: "/", file: "index.html", render: landing, sources: ["src/site"] },
  {
    path: "/play/",
    file: "play/index.html",
    render: launcher,
    noindex: true,
    // the game's host: the apps' counts, not the website's (docs/ANALYTICS.md)
    analytics: false,
    counts: true,
    // the game's home, a game page
    game: true,
    sources: ["src/site"],
  },
  { path: "/ios/", file: "ios/index.html", render: ios, sources: ["src/site"] },
  {
    path: "/playdate/",
    file: "playdate/index.html",
    render: playdate,
    sources: ["src/site"],
  },
  {
    path: "/engine/",
    file: "engine/index.html",
    render: engine,
    sources: ["src/site"],
  },
  {
    path: "/love/",
    file: "love/index.html",
    render: love,
    sources: ["src/site"],
  },
];
