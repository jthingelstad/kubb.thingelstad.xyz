// The page shells: the reading pages (home, rules, 404) and the game page
// (a full-window canvas and a root for the client's UI).
//
// No inline scripts anywhere: the Content-Security-Policy (src/site/csp.mjs)
// allows none. The game page carries its settings as a JSON data block, which
// is data, not script; small helpers live in public/js/.
import {
  ANDROID_PREVIEW,
  HOST,
  ORIGIN,
  OWNER,
  WEEKLY,
  SITE_NAME,
  TINYLYTICS_SCRIPT,
  TINYLYTICS_SITE,
  NEWSLETTER_URL,
  ref,
} from "./site.mjs";
import { pwaHead } from "./pwa.mjs";

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// Analytics: only in the deploy build, only on the production host (checked
// in the browser by public/js/analytics.js), and only once a Tinylytics site
// id is set in src/site/site.mjs.
export function analytics(enabled) {
  if (!enabled || !TINYLYTICS_SITE) return "";
  return `<script src="/js/analytics.js" data-host="${HOST}" data-src="${TINYLYTICS_SCRIPT}" data-site="${esc(TINYLYTICS_SITE)}" defer></script>`;
}

// Safari's Smart App Banner (Apple's "Promoting apps with Smart App Banners"): a meta
// tag Safari on iPhone and iPad reads and draws itself, offering the app, or opening it
// when it is installed. No script, no request by the page and nothing for the CSP.
// `id` is an App Store id (APP_STORE_ID, PITCHSIDE_APP_STORE_ID); `argument` the URL
// Safari hands the app when it opens it (a pitch's link, backend/pages/pitch.mjs).
export function appBanner(id, argument = null) {
  if (!id) return "";
  return `<meta name="apple-itunes-app" content="app-id=${esc(id)}${argument ? `, app-argument=${esc(argument)}` : ""}">`;
}

// Structured data (schema.org JSON-LD): a data block like the game page's config, not
// script, so the CSP's no-inline-script rule holds. "<" is escaped so no value can
// close the element.
export function jsonLd(data) {
  if (!data) return "";
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${json}</script>\n`;
}

// origin: the host the page is canonical on (the game's pages: the game's host once it
// is live, config.gameBase); ld: the page's structured data, or none.
function head({
  title,
  description,
  path,
  noindex,
  image,
  imageAlt,
  app,
  origin = ORIGIN,
  ld = null,
  pwa = false,
}) {
  const url = `${origin}${path}`;
  const imageUrl = `${ORIGIN}${image}`;
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ""}${app ? `${appBanner(app)}\n` : ""}<meta name="color-scheme" content="light">
<meta name="theme-color" content="#4f9a3b">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${pwa ? `${pwaHead()}\n` : ""}<link rel="stylesheet" href="/shared/tokens.css">
<link rel="stylesheet" href="/style.css">
<link rel="preload" href="/fonts/LondrinaSolid-Black.woff2" as="font" type="font/woff2" crossorigin>
${noindex ? "" : `<link rel="canonical" href="${url}">\n`}<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${noindex ? "" : `<meta property="og:url" content="${url}">\n`}<meta property="og:image" content="${imageUrl}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${imageUrl}">
${jsonLd(ld)}${OWNER.relMe.map((href) => `<link rel="me" href="${href}">`).join("\n")}`;
}

// The share card every page has, unless it names its own (/pitchside/'s, PITCHSIDE_SHARE).
export const SHARE = {
  image: "/share/kubb.png",
  imageAlt:
    "KUBB in cut wood letters over THROWING WOOD, a baton flying at a kubb and the king on green grass",
};

// The site's header and footer (the Throwing Wood 1.0 design's build list,
// "Navigation"): the header names the ways in, the footer the rest, with the
// version. Play is the landing page's own section (the web game's page, /web/,
// was folded into / and answers 301 to /#play). `page` is the page an entry
// opens, for validate:site and aria-current.
// Since 2026-12-04 the header sells the game (Jamie: show the platforms, bring the
// scenes out of the footer, highlight the engine, more ways to sign up): the ways to
// start, every platform (/'s #platforms, which links each one's page), the scenes, the
// rules, the engine and the newsletter's block on /.
export const NAV = [
  { href: "/#play", page: "/", label: "Play" },
  { href: "/#platforms", page: "/", label: "Platforms" },
  { href: "/scenes/", label: "Scenes" },
  { href: "/rules/", label: "How to play" },
  { href: "/engine/", label: "Engine" },
  { href: "/#news", page: "/", label: "Newsletter" },
];
// Pitchside is the scorekeeper's page, /pitchside/ (src/site/pitchside.mjs):
// in the footer only, not on the home page, while the app is not in the store.
// What’s new is the changelog, /changelog/ (src/site/changelog.mjs).
// Support is the support page, /support/ (src/site/pages.mjs): the site's one
// support text, where the App Store listing's Support URL points too.
export const footNav = () => [
  { href: "/ios/", label: "iPhone, iPad, TV and Vision Pro" },
  { href: "/#on-android", label: `Android ${ANDROID_PREVIEW.label}` },
  { href: "/playdate/", label: "Playdate" },
  { href: "/kubb/", label: "What is kubb" },
  { href: "/rules/", label: "Rules" },
  { href: "/throw/", label: "The throw" },
  { href: "/play-together/", label: "Play together" },
  { href: "/scenes/", label: "Scenes" },
  { href: "/engine/", label: "The engine" },
  { href: "/changelog/", label: "What’s new" },
  { href: "/love/", label: "Kubb sites we love" },
  { href: "/pitchside/", label: "Pitchside" },
  { href: NEWSLETTER_URL, label: "Newsletter", external: true },
  { href: "/faq/", label: "Questions" },
  { href: "/support/", label: "Support" },
  { href: "/privacy/", label: "Privacy" },
  { href: "/press/", label: "Press kit" },
];
// an entry is the current page only when it opens the page itself, not a section
const current = (href, path) => (href === path ? ' aria-current="page"' : "");

// release: the release label ("0.2.0 (0.8.1)": the app's version and the newest engine's,
// src/site/release.js), small at the foot; none in a build without one.
export function footer(release = null, path = "") {
  return `<footer class="foot">
  <div class="frame">
    <nav class="foot__nav" aria-label="Throwing Wood"><ul>${footNav()
      .map(
        ({ href, label, external }) =>
          `<li><a href="${href}"${external ? ' rel="noopener"' : current(href, path)}>${esc(label)}</a></li>`,
      )
      .join(
        "",
      )}</ul>${release ? `<p class="foot__release" data-release>Version ${esc(release)}</p>` : ""}</nav>
    <p>Made by
      <a class="h-card" href="${OWNER.url}" rel="me author"><img class="u-photo" src="${OWNER.avatar}" alt="" width="28" height="28"><span class="p-name">${esc(OWNER.name)}</span><data class="u-url" value="${OWNER.url}"></data><data class="p-note" value="${esc(OWNER.note)}"></data></a>.
      Throw wood in your browser, on iPhone, iPad, Android (preview), Apple TV and Apple Vision Pro, or on <a href="/playdate/">Playdate</a>. Jamie’s other projects are on <a href="${ref("https://thingelstad.xyz/", "footer")}">Things I’ve built</a>. He also writes the <a href="${ref(WEEKLY.url, "footer")}">${esc(WEEKLY.name)}</a>, a weekly email of links and ideas.
    </p>
    <p class="foot__small">Playdate is a trademark of Panic Inc. This game is not made by Panic. iPhone, iPad, Apple TV and Apple Vision Pro are trademarks of Apple Inc., and App Store is its service mark.</p>
  </div>
</footer>`;
}

// A reading page: the landing pages, the web game's page, rules, privacy, 404.
export function page({
  path,
  title,
  description,
  body,
  bodyClass = "",
  noindex = false,
  tinylytics = false,
  scripts = [],
  release = null,
  share = SHARE,
  // an App Store id for Safari's Smart App Banner (appBanner), or none
  app = null,
  // a page of the installed game (src/site/pwa.mjs)
  pwa = false,
  // schema.org structured data for the page (jsonLd), or none
  ld = null,
}) {
  return `<!doctype html>
<html lang="en">
<head>
${head({ title, description, path, noindex, app, ld, pwa, ...share })}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
<a class="skip" href="#main">Skip to the page</a>
<header class="rail">
  <div class="frame rail__inner">
    <a class="rail__brand" href="/"${current("/", path)}>Kubb: Throwing Wood</a>
    <nav class="rail__nav" aria-label="Site"><ul>${NAV.map(
      ({ href, label }) =>
        `<li><a href="${href}"${current(href, path)}>${esc(label)}</a></li>`,
    ).join("")}</ul></nav>
  </div>
</header>
<main id="main">
${body}
</main>
${footer(release, path)}
${scripts.map((src) => `<script src="${src}" defer></script>`).join("\n")}
${analytics(tinylytics)}
</body>
</html>
`;
}

// The loading card, in the page itself so the first paint shows it: on a slow phone the
// client's bundle takes seconds to arrive, and until then the page was a bare green
// field. src/main.js takes this one (its words are the same) and removes it once the
// game is up; with no script the noscript block hides it.
export const LOADING = `<div class="loading" data-test="loading" role="status"><h1 class="display loading-title">Kubb<span>Throwing Wood</span></h1><p class="loading-text">Setting out the pitch...</p></div>`;

// The game page: /p/<code> (a pitch; CloudFront serves /pitch/index.html for
// every code) and /practice/. The client fills #pitch and #ui.
export function gamePage({
  path,
  title,
  description,
  config,
  script,
  styles = [],
  noindex = false,
  tinylytics = false,
  bodyClass = "game",
  origin = ORIGIN,
  // a page of the installed game (src/site/pwa.mjs); never the embed, which is in
  // another site's frame
  pwa = false,
  // what #ui holds from the first paint: the loading card, or the game's home screen
  // (src/site/landing.mjs homeScreen), which is up before the client has loaded
  first = LOADING,
  // classic scripts beside the client (the home screen's start.js and open-games.js)
  scripts = [],
}) {
  // A JSON data block: "<" is escaped so no value can close the element.
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en" class="game-html">
<head>
${head({ title, description, path, noindex, origin, pwa, ...SHARE })}
${styles.map((href) => `<link rel="stylesheet" href="${href}">`).join("\n")}
<script type="application/json" id="kubb-config">${json}</script>
<script type="module" src="${script}"></script>
</head>
<body class="${bodyClass}">
<canvas id="pitch" aria-label="The pitch"></canvas>
<div id="ui">${first}</div>
<noscript>
  <style>.loading { display: none; }</style>
  <div class="noscript">
    <h1 class="display">Kubb needs JavaScript</h1>
    <p>The game runs in your browser: the pitch is drawn by a script and the Kubb is the Playdate game’s own code. Turn JavaScript on for this site to play.</p>
    <p>Meanwhile, <a href="/rules/">read the rules</a> or go <a href="/">back to the start</a>.</p>
  </div>
</noscript>
${scripts.map((src) => `<script src="${src}" defer></script>`).join("\n")}${scripts.length ? "\n" : ""}${analytics(tinylytics)}
</body>
</html>
`;
}
