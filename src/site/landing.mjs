// The landing pages: the game as a whole at /, the iPhone app at /ios/, the
// Playdate game at /playdate/, the Kubb Engine at /engine/ and the Kubb sites we
// love at /love/ (Jamie, 2026-11-20: "We need to separately land the
// throwingwood.com website as a real landing page for the game, not just the
// game."). The web game's own page, /web/, is part of / since the 1.0 design.
//
// Every picture is a real capture: the web game in Playwright, the iPhone app's
// App Store screenshots (throwingwood-ios docs/store), the Playdate game's
// launcher card (playdate-kubb source/launcher/card.png) and a frame of a
// highlight reel rendered by backend/reels from tests/fixtures. They live in
// public/landing/ as WebP; img() reads each one's size from the file, so the
// page holds its place before it loads.
import fs from "node:fs";
import { esc, gamePage, page } from "./layout.mjs";
import { heroScene } from "./art.mjs";
import { signup } from "./newsletter.mjs";
import { homeData, iosData } from "./structured.mjs";
import { ONLINE_NOTE } from "./versions.mjs";
import {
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
// GET /open): only when this build has a pitch server.
function openGames(pitchUrl, base = "") {
  if (!pitchUrl) return "";
  return `<div class="open-games" aria-labelledby="open-games" role="region" data-pitchserver="${esc(pitchUrl)}" data-game="${esc(base)}" hidden>
      <h3 class="display" id="open-games">Open games</h3>
      <p>These pitches are open to anyone. Join one and pick a side, or watch a match.</p>
      <ul class="open-list" data-open-list></ul>
      <p class="open-status" data-open-status role="status">Looking for open games...</p>
    </div>`;
}

// The ways to start (the 1.0 design's "Three ways to start" and the open games): the
// home page's #play, and the whole of the game's launcher (/play/, play.throwingwood.com's
// root). Its links go to the game's host where it is live (config.gameBase).
function playSection(config = {}) {
  const base = esc(config.gameBase || "");
  return `<section class="band band--baton" id="play" aria-labelledby="ways">
  <div class="frame">
    <h2 class="display" id="ways">Three ways to start</h2>
    <ul class="ways__list">
      <li class="way card">
        <h3 class="way__title">Against the computer</h3>
        <p>Play a full match against the computer, from Kid to Pro, in nine scenes. Try the beach, the campsite or the park, take on a tournament, play on a foam court or in the snow, or choose Black &amp; White, Techno or Mars.</p>
        <p class="way__go"><a class="button" href="${base}/p/?solo=1" data-pitch="?solo=1">Play the computer</a></p>
      </li>
      <li class="way card">
        <h3 class="way__title">With friends</h3>
        <p>Start a pitch and send its link. Friends pick a name and a side, up to six a side. Each plays on their own screen. The computer plays any empty side.</p>
        <fieldset class="access" data-access hidden>
          <legend class="label">Who can join</legend>
          <div class="access__bar">
            <label><input type="radio" name="access" value="invite" checked><span>Invite only</span></label>
            <label><input type="radio" name="access" value="open"><span>Open</span></label>
          </div>
          <p class="access__note">Invite only is for people with the link. Open puts it in the list below for anyone.</p>
        </fieldset>
        <p class="way__go"><a class="button" href="${base}/p/" data-pitch="" data-start>Start a pitch</a></p>
      </li>
      <li class="way card">
        <h3 class="way__title">Just throw</h3>
        <p>Throw batons on the practice pitch. Nothing counts.</p>
        <p class="way__go"><a class="button" href="${base}/practice/">Practice</a></p>
      </li>
    </ul>
    <p class="ways__more">Or sit back and <a href="${base}/p/?watch=1" data-pitch="?watch=1">watch the computer</a> play itself, match after match. Your name, your throw and the sound are in <a href="${base}/settings/">Settings</a>.</p>
    ${openGames(config.pitchUrl, base)}
    <p class="ways__more">Matches are recorded to help make the game better. Practice is not recorded. The <a href="/privacy/">privacy page</a> says what the game keeps.</p>
  </div>
</section>`;
}

// The three things that make it kubb and not a dice game (Jamie, 2026-12-04: "The Kubb
// engine needs to be highlighted with 'Real Physics, Real Throws, Real Pitch' as primary
// value props"). Every claim is one the engine's pages already make: /engine/ for the
// checks, /throw/ for the throw, /rules/ and /scenes/ for the pitch.
export const REAL = [
  {
    id: "physics",
    title: "Real physics",
    words: [
      "Every baton and kubb is a solid piece of wood at its real size. The Kubb Engine works out how each one flies, lands, tumbles and knocks into the next.",
      "It was checked against 150 tournament games scored throw by throw, and against video of real throws.",
    ],
    more: ["/engine/", "The Kubb Engine"],
  },
  {
    id: "throws",
    title: "Real throws",
    words: [
      "No dice and no hidden misses. Pull back for distance, let go, and tap on time. What your hand does is what the baton does.",
      "Easy, Standard or Hard only changes how wide the timing marks are. A good throw is all yours.",
    ],
    more: ["/throw/", "How the throw works"],
  },
  {
    id: "pitch",
    title: "Real pitch",
    words: [
      "A full 5 by 8 metre pitch and the U.S. National Kubb Championship rules, from the 2-4-6 opening to the king shot.",
      "The ground matters too. Sand grabs the wood, snow lets it slide, and on Mars it hangs in the air.",
    ],
    more: ["/rules/", "How to play"],
  },
];

function realSection() {
  return `<section class="band band--wood real" aria-labelledby="real">
  <div class="frame">
    <h2 class="display" id="real">Real physics. Real throws. Real pitch.</h2>
    <p class="section__lede">This is kubb the way it is played on grass, not a game of chance with kubb painted on.</p>
    <ul class="cards real__list">
      ${REAL.map(
        (r) => `<li class="card real__one" id="real-${r.id}">
        <h3 class="card__title">${esc(r.title)}</h3>
        ${r.words.map((w) => `<p>${esc(w)}</p>`).join("\n        ")}
        <p><a class="more" href="${r.more[0]}">${esc(r.more[1])}</a></p>
      </li>`,
      ).join("\n      ")}
    </ul>
  </div>
</section>`;
}

// See it play (Jamie, 2026-12-04: "the marketing site would be really better with some
// of videos of the game"): the highlights of a match against the computer at the
// Tournament, rendered by the reel renderer (tools/reel/render.mjs) from a match played
// in that scene, title and end cards cut. Only its poster loads until it is played.
function watchSection() {
  return `<section class="frame watch" aria-labelledby="watch">
  <h2 class="display" id="watch">See it play</h2>
  <p class="section__lede">Half a minute of a match against the computer, every throw worked out by the engine. Each of the nine scenes has its own clip.</p>
  ${clip("Highlights of a match against the computer in the Tournament scene, about half a minute.", "/landing/video/tournament.mp4")}
  <p><a class="more" href="/scenes/">Watch all nine scenes</a></p>
</section>`;
}

// Line drawings of each device, in the ink of the page: drawn here, not pictures of
// Apple's or Panic's hardware. Decorative (aria-hidden): the card's heading names it.
const ICON = {
  web: '<rect x="6" y="10" width="52" height="38" rx="4"/><path d="M6 19h52"/><circle cx="12" cy="14.5" r="1.4"/><circle cx="17" cy="14.5" r="1.4"/><path d="M24 54h16M32 48v6"/>',
  iphone:
    '<rect x="20" y="6" width="24" height="52" rx="6"/><path d="M29 11h6"/>',
  ipad: '<rect x="12" y="6" width="40" height="52" rx="5"/><circle cx="32" cy="53" r="1.6"/>',
  tv: '<rect x="4" y="10" width="56" height="34" rx="3"/><path d="M22 54h20M32 44v10"/>',
  vision:
    '<path d="M8 26c0-6 5-9 12-9h24c7 0 12 3 12 9v6c0 6-5 10-11 10-4 0-6-2-8-4-2-2-3-3-5-3s-3 1-5 3c-2 2-4 4-8 4-6 0-11-4-11-10z"/>',
  playdate:
    '<rect x="10" y="10" width="40" height="44" rx="5"/><rect x="16" y="16" width="28" height="18" rx="1"/><path d="M50 26h6v8h-6"/><circle cx="22" cy="44" r="3"/><circle cx="38" cy="44" r="2"/><circle cx="44" cy="40" r="2"/>',
};
const icon = (name) =>
  `<svg class="platform__icon" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

// Every screen the game is on (Jamie, 2026-12-04: the site "doesn't do an adequate job
// of showing the different 'platforms' (Web, iPhone, iPad, TV, Vision Pro, Playdate)").
// Each card says what is true of the build people can get today: the TV's and the
// headset's words are their App Store listings' (throwingwood-ios docs/store/LISTING.md),
// and until App Review releases them they say "In beta" and point at /ios/, where the
// TestFlight is (the TestFlight link itself stays on /ios/ alone).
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
        "Any up-to-date browser on a computer, a phone or a tablet, with a mouse, a finger or the keyboard. Install it from the game's page and it plays offline.",
      go: `<a class="button" href="${esc(config.gameBase || "")}/p/?solo=1" data-pitch="?solo=1">Play in your browser</a>`,
    },
    {
      id: "iphone",
      title: "iPhone",
      words:
        "Throw with your thumb. The app joins the same pitches as a browser, so a phone and a laptop can play one match.",
      go: storeLink(),
    },
    {
      id: "ipad",
      title: "iPad",
      words:
        "The same free app, with more room for the pitch. Play the computer, practice, or play friends online.",
      go: storeLink(),
    },
    {
      id: "tv",
      title: "Apple TV",
      words:
        "The room's screen for a match. Start a pitch on the TV, everyone throws from their own phone, and the TV shows every throw.",
      go: status(tv, "/ios/#tv"),
      beta: !tv,
    },
    {
      id: "vision",
      title: "Apple Vision Pro",
      words:
        "A life-size pitch on your floor, your throwing spot at your feet. Swing underhand and let go. Or play the same match on a table.",
      go: status(vision, "/ios/#vision"),
      beta: !vision,
    },
    {
      id: "playdate",
      title: "Playdate",
      words:
        "Where the game began: kubb in black and white on the little yellow handheld, and the crank is your arm. A free test build.",
      go: `<a class="button" href="/playdate/">The Playdate game</a>`,
    },
  ];
  return `<section class="frame platforms" id="platforms" aria-labelledby="platforms-title">
  <h2 class="display" id="platforms-title">Play on every screen you have</h2>
  <p class="section__lede">One game and one engine on six kinds of screen. A throw lands in the same place on a phone and in a browser, so they can share a match.</p>
  <ul class="platform__list">
    ${list
      .map(
        (p) => `<li class="card platform" id="on-${p.id}">
      ${icon(p.id)}
      <h3 class="card__title">${esc(p.title)}${p.beta ? ` <span class="platform__tag">In beta</span>` : ""}</h3>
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
  return `<section class="band band--baton" aria-labelledby="scenes-title">
  <div class="frame">
    <h2 class="display" id="scenes-title">Nine places to throw</h2>
    <p class="section__lede">A park, a beach, a campsite at night, a tournament, an indoor court, the snow, and three that could never be real. Each has its own ground, its own kubb set and its own sounds.</p>
    <ul class="scene-grid">
      ${SCENE_TILES.map(
        ([file, name]) =>
          `<li><a class="scene-tile" href="/scenes/#${sceneAnchor(name)}">${img(`scene-${file}`, `The ${name} scene`, { cls: "shot scene-tile__shot" })}<span class="scene-tile__name">${esc(name)}</span></a></li>`,
      ).join("\n      ")}
    </ul>
    <p><a class="more" href="/scenes/">See all nine scenes</a></p>
  </div>
</section>`;
}

function togetherSection() {
  return `<section class="frame together" aria-labelledby="together">
  <h2 class="display" id="together">Better with friends</h2>
  <ul class="features">
    <li><h3>A pitch on a link</h3><p>Start a pitch and send the link. Friends open it and pick a side. No accounts and nothing to install.</p></li>
    <li><h3>Up to six a side</h3><p>Everyone throws on their own screen, wherever they are. The computer can fill any seat, at its own level.</p></li>
    <li><h3>Watch and holler</h3><p>See every throw as it happens, send a cheer or a groan with one tap, or just watch.</p></li>
    <li><h3>Replays and reels</h3><p>Every match on a pitch can be watched again for 28 days, and its best throws made into a short video.</p></li>
  </ul>
  <p><a class="more" href="/play-together/">Playing with friends</a></p>
</section>`;
}

// What kubb is and where it comes from, short (Jamie, 2026-12-04: "do some research on
// Kubb to fill out the context"). Each fact is on /kubb/ with its source.
function kubbSection() {
  return `<section class="frame prose kubb-about" aria-labelledby="about-kubb">
  <h2 class="display" id="about-kubb">The game behind the game</h2>
  <p>Kubb is a lawn game from Sweden. Two teams throw wooden batons at each other’s kubbs, then at the king in the middle. It is simple enough for a family picnic and deep enough for a tournament.</p>
  <p>People like to call it Viking chess, and the story goes that the Vikings played it on the island of Gotland. Nobody has found proof of that, but Gotland has held the Kubb World Championship every summer since 1995. In the U.S. the national championship began in Eau Claire, Wisconsin, in 2007 with 15 teams. In 2024 it had 144.</p>
  <p><a class="more" href="/kubb/">What is kubb?</a> <a class="more" href="/love/">Kubb sites we love</a></p>
  <p>Playing on real grass? <a class="more" href="/pitchside/">Keep score with Kubb: Pitchside</a> on your iPhone.</p>
</section>`;
}

// The home of the game, and since the 1.0 design its one landing page: the web
// game's page (/web/) is folded in as "Three ways to start" and the open games,
// under the id `play` that /web/ now redirects to (infra/viewer-request.js). Its job
// is to sell the game (Jamie, 2026-12-04: "it's job is to sell the game and get people
// to try it and/or install it"): the hero, then what makes it real, the ways to start,
// every platform, the scenes, friends, kubb itself and the newsletter. The words are
// short and plain (Jamie, 2026-11-20: "Keep the language simple and short"), batons and
// kubbs, never sticks and blocks (Jamie, 2026-12-04). PLAY NOW is the page's one
// marigold button; every other button is plain.
//
// The newsletter block stays (the owner, 2026-11-21: "Keep the block"), last
// before the footer, its button plain; the hero points at it too.
function landing({ tinylytics, config = {} }) {
  const body = `<section class="hero hero--landing">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      <h1 class="hero__title"><span class="hero__kubb">Kubb</span> <span class="hero__band">Throwing Wood</span></h1>
      <p class="lede">Throw batons at the other team’s kubbs. Knock them all down, then topple the king. The lawn game from Sweden that some call Viking chess, with real physics, on every screen you have.</p>
      <div class="actions">
        <div class="actions__row">
          ${playNow(config.gameBase)}
          ${storeLink()}
        </div>
        <p class="actions__note">Free. It runs in your browser, with no sign-up and nothing to download. Also on <a href="#platforms">iPad, Apple TV, Vision Pro and Playdate</a>.</p>
        <p class="actions__note"><a href="#news">Get the news</a> when there is something new to throw.</p>
      </div>
      ${BUILDING}
    </div>
    <figure class="hero__shot">
      ${img("web-hit", "A baton hits a kubb on the far baseline with a TOK! burst and the kubb tips over. The timing bar at the right reads RIGHT ON TIME.", { eager: true })}
    </figure>
  </div>
</section>
${realSection()}
${watchSection()}
${playSection(config)}
${platforms(config)}
${scenesSection()}
${togetherSection()}
${kubbSection()}
${signup({ size: "big" })}`;
  return page({
    path: "/",
    title: SITE_TITLE,
    description:
      "Kubb, the lawn game, with real physics. Free in your browser, on iPhone and iPad, Apple TV, Apple Vision Pro and Playdate. Play the computer or send friends a link.",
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
      <p>There are no accounts and no ads, and nothing is ever sold. The privacy page says what the game keeps, on the web and in the app.</p>
      <p><a class="more" href="/privacy/">The privacy page</a></p>
    </div>
  </div>
</section>`;
}

// /ios/'s Apple TV and Apple Vision Pro, the same App Store record as the iPhone app.
// Their words are their App Store listings' (throwingwood-ios docs/store/LISTING.md,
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
      <p>Left alone, the TV plays the computer against the computer, scene after scene, with a code in the corner. Scan it with a phone, pick a team, and the match starts by itself, with the computer on any empty side.</p>
      ${way(tv)}
    </div>
    <div class="screens__one" id="vision">
      <h2 class="display">On Apple Vision Pro</h2>
      <p>Kubb at life size in your room. A real 5 by 8 metre pitch lies on your floor, with your throwing spot at your feet. Pinch the baton at your hip, swing underhand and open your fingers.</p>
      <p>Play the computer from Kid to Pro, or practise. Short of floor? Tabletop puts the same match on a table.</p>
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
    <li><h3>Play the computer</h3><p>Play a full match against the computer. Stop partway and pick it up later.</p></li>
    <li><h3>Practice</h3><p>Pick a scene, tap a kubb and throw. Nothing counts.</p></li>
    <li><h3>Hear the wood</h3><p>Wood knocks when it hits. The king rings when he falls. Sound and the buzz each have their own switch.</p></li>
    <li><h3>Highlight reels</h3><p>Make a short video of a match’s best throws.</p></li>
    <li><h3>The score sheet</h3><p>Every match is written down in Planet Kubb Notation. Copy it at the end.</p></li>
  </ul>
</section>
<section class="band band--wood" aria-labelledby="same">
  <div class="frame">
    <h2 class="display" id="same">Same throw, both screens</h2>
    <p class="section__lede">The app and the web run the same engine and the same math. A throw on an iPhone lands right where it lands in a browser. That is how the two can share one match.</p>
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
// is read from the file's own name (`make release` in playdate-kubb names it
// from the game's pdxinfo), so the page never names another.
export const PLAYDATE_MEDIA = "https://playdate.thingelstad.xyz/throwing-wood";
export const PLAYDATE_REEL = `${PLAYDATE_MEDIA}/reel/throwing-wood-0.9.5`;
export const PLAYDATE_BUILD = {
  url: "https://files.thingelstad.com/playdate/throwing-wood/ThrowingWood-1.1.1.pdx.zip",
  size: "769 KB", // its Content-Length, 768,738 bytes
  notes: [
    "THROW TO GO: each side throws one baton at the king. The closest, without knocking the king over, throws first.",
    "Each person throws on EASY, STANDARD or HARD, set on TEAMS. No hidden misses: what you do with the crank is what the baton does.",
    "Against the Playdate, the screen stays on your side, with the king, the thrower and the target in view. Speed its turn up to 2X or 4X, or skip it.",
    "Raise kubbs in any order, from one view of the whole group.",
  ],
};
export const playdateBuildFile = (url = PLAYDATE_BUILD.url) =>
  new URL(url).pathname.split("/").pop();
export const playdateBuildVersion = (url = PLAYDATE_BUILD.url) =>
  playdateBuildFile(url).match(/^ThrowingWood-(\d+\.\d+\.\d+)\.pdx\.zip$/)[1];

// Simulator captures from the Playdate site (800 x 480). They are from before
// the clock throw, so the page says the meter looks different now.
const PLAYDATE_SCREENS = [
  [
    "flight",
    "A baton in the air over the pitch, flying toward the far baseline and its kubbs.",
  ],
  [
    "hit",
    "A baton strikes a kubb, which starts to tip. Its shadow is on the ground.",
  ],
  [
    "three-kubbs",
    "A low baton heads into three kubbs standing close together.",
  ],
  [
    "hand-off",
    "A black card between turns: pass the Playdate to Team A, with a small map of the pitch.",
  ],
  [
    "winner",
    "A black card at the end: Team A wins, with the turns, the hit rate and a broken king.",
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
      <video class="shot shot--pixel reel__video" data-reel src="${PLAYDATE_REEL}.mp4" poster="${PLAYDATE_REEL}-poster.png" width="800" height="480" controls playsinline preload="metadata" aria-label="Kubb: Throwing Wood on Playdate, 26 seconds with no sound" aria-describedby="reel-about">
        <a href="${PLAYDATE_REEL}.mp4" rel="noopener">Watch the game in play (MP4, 26 seconds)</a>
      </video>
      <figcaption id="reel-about">The game in the Playdate Simulator. The title screen, the first HOW TO PLAY card, the Playdate passed to the next team, a first baton, two field kubbs down with one baton, a kubb thrown in with a little spin, a shot at the king and the winner card. 26 seconds, no sound.</figcaption>
    </figure>
  </div>
</section>
<section class="frame prose" aria-labelledby="what">
  <h2 class="display" id="what">What it is</h2>
  <p>Kubb is a lawn game from Sweden. You throw batons at the other side’s kubbs. Knock them all down, then topple the king to win.</p>
  <p>Here it plays on the Playdate’s tiny black and white screen. The pitch is 5 meters by 8, seen from behind the thrower. Every baton and kubb is its real size, and real physics decides what falls. A baton can tumble, skid, or knock one kubb into the next. Throw it sideways like a helicopter and it does not count.</p>
  <p>You play by the U.S. National Kubb Championship rules, with a 2-4-6 start. Every finished match is written down in Planet Kubb Notation, and you can read it back as a score sheet.</p>
</section>
<section class="frame prose" aria-labelledby="crank">
  <h2 class="display" id="crank">Crank to throw</h2>
  <p class="section__lede">Think of the crank as a clock. Hanging straight down is 6. That is your arm.</p>
  <ol class="steps">
    <li><strong>Wind it back.</strong> Pull it up the left side for power. 9 o’clock throws about 4 meters. 10 o’clock throws about 8.</li>
    <li><strong>Swing it forward.</strong> Bring it through 6 and up the right side, then stop. Where you stop sets the arc: 3 for a base kubb, 4 for a field kubb, half past 3 for the king. Crank all the way to 12 and it is a sky ball.</li>
    <li><strong>Let it fly.</strong> TOK! The game tells you in a word how your power, your release and your aim went. Stop before 6 and you drop the wind-up with no throw.</li>
  </ol>
  <p>Just want to throw? The aim circle starts on a kubb and the arc is picked for you. All you do is crank. HOW TO PLAY teaches the rules on six short cards, and HOW TO THROW walks you through a throw with the real crank.</p>
  <table class="controls">
    <caption class="label">Before the throw</caption>
    <tbody>
      <tr><th scope="row">D-pad</th><td>Move the aim circle. It does not stick to a kubb, so you can aim off one for the wind.</td></tr>
      <tr><th scope="row">Hold A and the d-pad</th><td>Walk along the throwing line, step back, or come up to the advantage line</td></tr>
      <tr><th scope="row">Hold B, up and down</th><td>Plan the arc. You see the pitch over your shoulder.</td></tr>
      <tr><th scope="row">Hold B, left and right</th><td>Tilt the baton, or spin a drilled kubb</td></tr>
      <tr><th scope="row">Crank back, forward, stop</th><td>Power, throw, and the arc</td></tr>
    </tbody>
  </table>
</section>
<section class="frame" aria-labelledby="modes">
  <h2 class="display" id="modes">What you can play</h2>
  <ul class="features">
    <li><h3>Play the Playdate</h3><p>A whole match against the computer. It throws like you do, and you see its swing on the clock.</p></li>
    <li><h3>Pass and play</h3><p>Pass the Playdate around. One to six can play on each side.</p></li>
    <li><h3>Saved players</h3><p>Each player keeps their own level (Beginner, Club or Pro), their games and their drill records.</p></li>
    <li><h3>Seven drills</h3><p>8 Meters, The House, King Shots, Blast, The Wall, Around the Pitch and Doubles. Or just throw on an open pitch.</p></li>
    <li><h3>Grass, sand or snow</h3><p>Pick the ground, add wind if you dare, and choose from five kubb sets.</p></li>
    <li><h3>Real wood sounds</h3><p>The knock of wood on wood, recorded from a real set.</p></li>
    <li><h3>Pick it up later</h3><p>Stop a match partway and finish it later.</p></li>
    <li><h3>Score sheets</h3><p>Every finished game is saved as a Planet Kubb score sheet you can read back.</p></li>
  </ul>
</section>
<section class="frame" aria-labelledby="screens">
  <h2 class="display" id="screens">Screens</h2>
  <p class="section__lede">From an earlier build, at twice the Playdate’s size. The throwing meter looks different now.</p>
  <ul class="pd-screens">
    ${PLAYDATE_SCREENS.map(
      ([name, alt]) =>
        `<li><img class="shot shot--pixel" src="${PLAYDATE_MEDIA}/screens/${name}.png" width="800" height="480" alt="${esc(alt)}" loading="lazy" decoding="async"></li>`,
    ).join("\n    ")}
  </ul>
</section>
<section class="band band--wood" aria-labelledby="get">
  <div class="frame prose">
    <h2 class="display" id="get">Put it on your Playdate</h2>
    <p class="section__lede">This is test build ${esc(version)}. It is free. It may still change, and a thing or two may break.</p>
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
  <h2 class="display" id="open">One game, three screens</h2>
  <p>No Playdate? The same game plays <a href="/#play">in your browser</a> and <a href="/ios/">on iPhone and iPad</a>, in color. They grew from this one, and all three run the same <a href="/engine/">Kubb Engine</a>.</p>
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
// (throwingwood-ios docs/VISIONOS.md). Without a build's file there is no section.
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
// throwingwood-ios docs/ROOMS-CLIENT.md for the cross-play matches.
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
  <h2 class="display" id="one">One engine, three games</h2>
  <div class="cards">
    <article class="card">
      <h3 class="card__title">Written once</h3>
      <p>The rules, the physics and the computer player live in one place. Each game adds its own pictures and controls.</p>
    </article>
    <article class="card">
      <h3 class="card__title">Copied exactly</h3>
      <p>Each game carries an exact copy. If one tiny piece is different, the game will not build.</p>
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
      <p>Volunteers scored 150 tournament games by hand, throw by throw. We had the computer play and compared.</p>
      <p>From the 8 meter line, the computer at its best hits a base kubb 33.5% of the time. Real players hit 32.7%. At the king it is 82.8% to 83.8%.</p>
      <p>Taking two field kubbs with one baton is harder. The computer does it 5.7% of the time. Real players do it 16%.</p>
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
  <p>We keep ${GOLDEN_COUNT.hashes} hashes from ${GOLDEN_COUNT.matches} test matches. Every change to the engine must match them all.</p>
  <p>We also played three full matches between a browser and an iPhone, on grass, sand and snow. Every throw matched. The Playdate does its math its own way, so it plays alone.</p>
</section>
<section class="frame prose" aria-labelledby="versions">
  <h2 class="display" id="versions">Every match keeps its engine</h2>
  <p>A change that could move a throw gets a new engine version. A match belongs to the version it started on for its whole life: its play, its replay, its reel and its score sheet.</p>
  <p>The site plays the newest version only. A match made on an older one says so, and that it can no longer be replayed. A highlight reel already made is a video, so it still plays.</p>
</section>
<section class="frame prose" aria-labelledby="notation">
  <h2 class="display" id="notation">What the scorekeeper writes</h2>
  <p>Planet Kubb Notation writes each throw in a mark or two. A dash is a miss. <code>2F</code> means one baton took two field kubbs. <code>K</code> means the king fell. Read the marks in order and you can follow a whole turn.</p>
  <p>The engine writes the same marks as you play.</p>
</section>
<section class="frame prose" aria-labelledby="open">
  <h2 class="display" id="open">Open source</h2>
  <p>The engine is open source under the MIT license, on GitHub as ${external(ENGINE_REPO, "kubb-engine")}. So are ${external(WEB_REPO, "the web game")}, ${external(IOS_REPO, "the iPhone app")} and ${external(PLAYDATE_REPO, "the Playdate game")}.</p>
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
// card at the top, PLAY ONLINE, PRACTICE and PLAY THE COMPUTER at the foot, a match of
// the computer against itself behind (src/main.js bootHome). The menu is the page's own
// HTML, so it is up at the first paint and its links work before (or without) the
// client. PLAY ONLINE opens the online card in place (#online, by CSS :target alone):
// START A PITCH with who can join, and the open games. The reading pages stay on
// throwingwood.com; nothing here is the website's.
const GEAR = `<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1c.5.4 1.1.7 1.7 1l.4 2.6c0 .3.2.5.5.5h4c.3 0 .5-.2.5-.4l.4-2.7c.6-.3 1.2-.6 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/></svg>`;

export function homeScreen(config = {}) {
  const release = config.release?.text;
  return `<div class="home-screen" data-test="home">
  <header class="home-title">
    <h1 class="home-name"><span class="home-kubb">Kubb</span><span class="home-wood">Throwing Wood</span></h1>
    <a class="home-gear" href="/settings/" aria-label="Settings" data-test="home-settings">${GEAR}</a>
  </header>
  <div class="home-foot">
    <p class="home-offline" data-offline hidden>You are offline. You can still play the computer, watch it or practice. A pitch with friends needs the internet.</p>
    <section class="home-panel home-main" aria-label="Play">
      <div class="home-pair">
        <a class="btn" href="#online" data-test="home-online">Play online</a>
        <a class="btn" href="/practice/" data-test="home-practice">Practice</a>
      </div>
      <a class="btn go home-go" href="/p/?solo=1" data-pitch="?solo=1" data-test="home-solo">Play the computer</a>
      <div class="home-more">
        <a class="btn quiet" href="/p/?watch=1" data-pitch="?watch=1" data-test="home-watch">Watch the computer</a>
        <div class="home-install" data-install hidden>
          <button class="btn quiet" type="button" data-install-button hidden>Install</button>
          <p class="home-ios" data-install-ios hidden>To install the game, tap Share, then Add to Home Screen.</p>
        </div>
      </div>
      ${release ? `<p class="home-version">Throwing Wood ${esc(release)}</p>` : ""}
    </section>
    <section class="home-panel home-online" id="online" aria-labelledby="online-title" tabindex="-1">
      <h2 class="home-panel__title" id="online-title">Play online</h2>
      <p>Start a pitch and send its link. Friends pick a name and a side, up to six a side. The computer plays any empty side.</p>
      <fieldset class="access" data-access hidden>
        <legend class="label">Who can join</legend>
        <div class="access__bar">
          <label><input type="radio" name="access" value="invite" checked><span>Invite only</span></label>
          <label><input type="radio" name="access" value="open"><span>Open</span></label>
        </div>
      </fieldset>
      <div class="home-row">
        <a class="btn quiet" href="#" data-test="home-back">Back</a>
        <a class="btn go" href="/p/" data-pitch="" data-start data-test="home-start">Start a pitch</a>
      </div>
      <a class="btn quiet" href="#games" data-test="home-games">Your online games</a>
      ${openGames(config.pitchUrl, "")}
    </section>
    <section class="home-panel home-online home-games" id="games" aria-labelledby="games-title" tabindex="-1" data-your-games>
      <h2 class="home-panel__title" id="games-title">Your online games</h2>
      <p>The games you played on a pitch in this browser, newest first. Each has its own link to watch it again or share it. The list stays on this device.</p>
      <ol class="your-games" data-your-games-list data-test="your-games"></ol>
      <p class="your-games-status" data-your-games-status role="status">No online games yet.</p>
      <div class="home-row">
        <a class="btn quiet" href="#online" data-test="games-back">Back</a>
      </div>
    </section>
  </div>
</div>`;
}

function launcher({ config = {}, assets = {} }) {
  return gamePage({
    path: "/play/",
    title: SITE_TITLE,
    description:
      "Play kubb in your browser: against the computer, with friends on a link, or on the practice pitch.",
    // the client's home (src/main.js bootHome): the match behind the menu; the game's
    // host counts it with the apps as "/home", never with the website's counter
    config: { ...config, mode: "home" },
    script: assets.main,
    styles: ["/game.css", ...(assets.css ? [assets.css] : [])],
    noindex: true,
    tinylytics: false,
    bodyClass: "game home",
    origin: config.gameBase || undefined,
    // the installed game's start (src/site/pwa.mjs)
    pwa: true,
    first: homeScreen(config),
    scripts: [
      "/js/start.js",
      ...(config.pitchUrl ? ["/js/open-games.js"] : []),
    ],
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
