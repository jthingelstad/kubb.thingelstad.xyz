// The game as an installed app (a Progressive Web App) that plays offline: its web app
// manifest, the head tags that name it, and its service worker's build (docs/CLIENT.md
// "Installed and offline"). The owner, 2026-12-04: "Now we can setup the PWA including
// for offline play." Only the game's host (play.throwingwood.com) is the app: the
// manifest's scope is that origin's root, and public/js/pwa.js registers the worker
// there alone (and on this machine when a test asks), never on throwingwood.com.
//
// The manifest is also what a Trusted Web Activity for Google Play would be built from
// later (an id, a maskable icon at 512 px, a start_url in scope); nothing here is
// Play's yet.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { SITE_NAME } from "./site.mjs";

export const MANIFEST_PATH = "/manifest.webmanifest";
export const SW_PATH = "/sw.js";
export const REGISTER_SCRIPT = "/js/pwa.js";
// The icons `npm run images` draws (tools/render-images.mjs, src/site/art.mjs).
export const ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  {
    src: "/icons/maskable-512.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];
// The game's green (the pages' theme-color) and the loading card's paper.
export const THEME = "#4f9a3b";
export const PAPER = "#f7f0de";
// How long a page waits for the network before the cached copy answers.
export const NETWORK_MS = 4000;

// The launcher's address: the game's host's root where it is live, else /play/ (every
// local build, the preview, the tests).
export const launcherPath = (gameBase) => (gameBase ? "/" : "/play/");

export function manifest({ gameBase = "" } = {}) {
  const start = launcherPath(gameBase);
  return {
    id: "/",
    name: SITE_NAME,
    short_name: "Throwing Wood",
    description:
      "Kubb, the lawn game, in your browser. Play a bot and practice with no connection; start a pitch and send friends the link.",
    lang: "en",
    start_url: start,
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: THEME,
    background_color: PAPER,
    categories: ["games", "sports"],
    icons: ICONS,
  };
}

// The head tags of a page on the game's host: the manifest, and what Safari on iPhone
// and iPad reads when the page is added to the Home Screen (the title under the icon,
// standalone, the status bar over the page's own colour). The register script is
// deferred and does nothing off the game's host.
export function pwaHead() {
  return `<link rel="manifest" href="${MANIFEST_PATH}">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Throwing Wood">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<script src="${REGISTER_SCRIPT}" defer></script>`;
}

// What the worker caches beside the pages: the game page's client, engine and wasm,
// the styles and fonts, the sounds, the home screen's scripts, the icons and manifest.
// Every name is a file in dist/ (the build checks).
export function precacheFiles({ config, assets, dist = "dist" }) {
  const files = new Set([
    assets.main,
    assets.css,
    assets.neighbours,
    config.wasmUrl,
    ...Object.values(config.engines ?? {}).map((e) => e.luaUrl),
    "/game.css",
    "/style.css",
    "/shared/tokens.css",
    "/fonts/LondrinaSolid-Black.woff2",
    "/favicon.png",
    "/apple-touch-icon.png",
    MANIFEST_PATH,
    REGISTER_SCRIPT,
    "/js/start.js",
    "/js/opening.js",
    "/art/opening.png",
    // the tabs' own art (src/ui/look/bars.jsx, shell.jsx): the King, the chip, the
    // Badges tab's badge and the Backyard's bots
    "/art/avatars/day-king-256.png",
    "/art/emotes/chips/counter.png",
    "/art/badges/winner-club-128.png",
    "/art/bots/bot-beginner-128.png",
    "/art/bots/bot-club-128.png",
    "/art/bots/bot-pro-128.png",
    "/js/open-games.js",
    ...ICONS.map((i) => i.src),
  ]);
  for (const name of fs.readdirSync(`${dist}/shared/fonts`))
    if (name.endsWith(".woff2")) files.add(`/shared/fonts/${name}`);
  for (const name of fs.readdirSync(`${dist}/sounds`))
    files.add(`/sounds/${name}`);
  // the 28 avatars at 128 px (src/ui/art.js), about 350 KB, so anyone's avatar shows
  // offline; badge icons are kept the first time each is shown (the worker's artFile)
  for (const name of fs.readdirSync(`${dist}/art/avatars`))
    if (name.endsWith("-128.png")) files.add(`/art/avatars/${name}`);
  files.delete(undefined);
  files.delete(null);
  const list = [...files].sort();
  for (const file of list)
    if (!fs.existsSync(`${dist}${file}`))
      throw new Error(`precache names ${file}, which is not in ${dist}`);
  return list;
}

// The pages the worker caches, by the address each is fetched at.
export const precachePages = (gameBase) => [
  launcherPath(gameBase),
  "/practice/",
  "/pitch/",
  "/settings/",
];

// dist/sw.js: src/sw/service-worker.js with BUILD written in. The version is a hash
// of every cached file's bytes (the pages carry the commit), so each build that
// changes anything is a new worker and a new cache.
export function swSource({ gameBase = "", files, main, dist = "dist" }) {
  const pages = precachePages(gameBase);
  const pageFile = (p) =>
    p === "/" || p === "/play/" ? "play/index.html" : `${p.slice(1)}index.html`;
  const h = createHash("sha256");
  for (const p of pages)
    h.update(p).update(fs.readFileSync(`${dist}/${pageFile(p)}`));
  for (const f of files) h.update(f).update(fs.readFileSync(`${dist}${f}`));
  // what each file without a content hash in its name must hash to: CloudFront keeps
  // a copy up to a minute, so during a deploy /game.css could answer from the older
  // build beside this build's client (web 3.1.12: the Shop came up unstyled)
  const sums = {};
  for (const f of files)
    if (!f.startsWith("/assets/"))
      sums[f] = createHash("sha256")
        .update(fs.readFileSync(`${dist}${f}`))
        .digest("hex")
        .slice(0, 16);
  const build = {
    version: h.digest("hex").slice(0, 16),
    launcher: launcherPath(gameBase),
    pages,
    files,
    sums,
    // the client the game pages load: a page that names another is an older build's
    main,
    networkMs: NETWORK_MS,
  };
  const template = fs.readFileSync(
    new URL("../sw/service-worker.js", import.meta.url),
    "utf8",
  );
  if (!main || !files.includes(main))
    throw new Error("the worker needs the game's client among its files");
  if (!template.includes("/* BUILD */ null"))
    throw new Error("src/sw/service-worker.js has lost its BUILD mark");
  return template.replace("/* BUILD */ null", JSON.stringify(build));
}
