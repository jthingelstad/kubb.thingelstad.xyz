// Checks the built site (dist/) after npm run build, and the repository's
// Markdown, for what must never ship.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { contentType } from "./delivery-plan.mjs";
import { loadViewerRequest, cloudfrontRequest } from "./preview.mjs";
import { PAGES } from "../src/site/pages.mjs";
import { LOVE, webpSize } from "../src/site/landing.mjs";
import { NAV } from "../src/site/layout.mjs";
import { NEWSLETTER_PAGES } from "../src/site/newsletter.mjs";
import { robotsTxt } from "../src/site/robots.mjs";
import {
  NEWSLETTER_ACTION,
  ORIGIN,
  SUPPORT_EMAIL,
  SUPPORT_PAGES,
  APP_STORE_URL,
  PITCHSIDE_APP_STORE_URL,
  PITCHSIDE_TESTFLIGHT_URL,
  TESTFLIGHT_URL,
  TINYLYTICS_SITE,
  PLAY_ORIGIN,
  PITCH_URL,
  APPLE_TV_IN_STORE,
  VISION_IN_STORE,
  gameBase,
} from "../src/site/site.mjs";
import { COLLECTOR as COUNTS_COLLECTOR } from "../src/net/counts.js";
import { IOS, PITCH_SERVERS, versionsFile } from "../src/site/versions.mjs";
import { NAMES_WORDS_PATH, WORDS_FILE, wordsText } from "./names-words.mjs";
import { LOOK_MAX, LOOK_PATH, lookText, madeLook } from "./look.mjs";
import { BADGES_PATH, badgesText, engineServed } from "./badges-list.mjs";
import { iconFile, stepsOf } from "../src/badges/served.js";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";

async function walk(dir, skip = () => false) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const name = path.join(dir, entry.name);
    if (skip(name)) continue;
    if (entry.isDirectory()) out.push(...(await walk(name, skip)));
    else out.push(name);
  }
  return out;
}
const files = await walk("dist");
const keys = new Set(
  files.map((f) => path.relative("dist", f).split(path.sep).join("/")),
);
for (const key of keys) assert.ok(contentType(key), `No MIME type for ${key}`);
const read = (name) => fs.readFile(path.join("dist", name), "utf8");

// A local address resolves when CloudFront would serve a built file for it:
// the viewer request function first (so /p/<code> is the game page and /p/
// a redirect to one), then the bucket.
const viewerRequest = await loadViewerRequest();
function resolves(ref, hops = 0) {
  const url = new URL(ref, ORIGIN);
  const result = viewerRequest({ request: cloudfrontRequest(url) });
  if (result.statusCode)
    return (
      hops < 2 &&
      [301, 302].includes(result.statusCode) &&
      resolves(result.headers.location.value, hops + 1)
    );
  return keys.has(result.uri.slice(1));
}

// Analytics only in the deploy build: the website's counter (the marketing site's
// Tinylytics site) on the reading pages once a site id is set, and the game's counts
// (the apps' App analytics, src/net/counts.js) on the game's pages and launcher once
// the game is on its own host (docs/ANALYTICS.md). Never both on one page.
const production = process.env.KUBB_PRODUCTION === "true";
const analytics = production && TINYLYTICS_SITE;
const gameCounts = !!gameBase(production);
for (const page of PAGES) {
  const html = await read(page.file);
  const count = html.split("tinylytics.app").length - 1;
  const counted = analytics && page.analytics !== false;
  const counts = gameCounts && page.counts === true;
  assert.ok(!(page.counts && page.analytics !== false), `${page.file}: both`);
  assert.equal(
    html.includes("/js/analytics.js"),
    !!counted,
    `the website's counter in ${page.file}`,
  );
  assert.equal(
    html.includes(COUNTS_COLLECTOR),
    counts,
    `the game's counts in ${page.file}`,
  );
  assert.equal(
    count,
    counted || counts ? 1 : 0,
    `tinylytics.app in ${page.file}`,
  );

  // Every local file or route a page names is served.
  for (const [, ref] of html.matchAll(/(?:src|href)="(\/[^"#]*)"/g))
    assert.ok(resolves(ref), `${page.file} names ${ref}, which is not served`);
  // Every image has alt text (empty only when it repeats a link's words).
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    assert.match(tag, /\balt="/, `${page.file}: an image without alt`);
    // A picture holds its place: its width and height are the file's own.
    const src = tag.match(/\bsrc="\/([^"]+\.webp)"/)?.[1];
    if (!src) continue;
    const size = webpSize(await fs.readFile(path.join("dist", src)));
    assert.match(
      tag,
      new RegExp(`width="${size.width}" height="${size.height}"`),
      `${page.file}: ${src} size`,
    );
  }
  // External links on reading pages open nothing that can reach back.
  if (!page.game)
    for (const [tag] of html.matchAll(/<a\b[^>]*href="https?:[^"]*"[^>]*>/g))
      if (
        !/rel="me|class="u-url/.test(tag) &&
        !tag.includes("thingelstad") &&
        // the game's own host is this site's
        !tag.includes(`href="${PLAY_ORIGIN}/`)
      )
        assert.match(
          tag,
          /rel="noopener"/,
          `${page.file}: ${tag} without noopener`,
        );
  // No inline script: the CSP allows none. A JSON data block is not script.
  for (const [tag] of html.matchAll(/<script\b[^>]*>/g))
    assert.ok(
      /\bsrc="/.test(tag) || /type="application\/(ld\+)?json"/.test(tag),
      `${page.file}: inline script ${tag}`,
    );
  for (const tag of ["<title>", 'name="description"', 'property="og:image"'])
    assert.ok(html.includes(tag), `${page.file}: no ${tag}`);
  assert.ok(html.includes('rel="me"'), `${page.file}: no rel=me`);

  // where the page is canonical: the game's pages on the game's host once it is live
  let canonicalOrigin = ORIGIN;
  if (page.game) {
    assert.match(html, /<canvas id="pitch"/, `${page.file}: canvas#pitch`);
    assert.match(html, /<div id="ui">/, `${page.file}: div#ui`);
    assert.match(html, /<noscript>/, `${page.file}: noscript`);
    const config = JSON.parse(
      html.match(
        /<script type="application\/json" id="kubb-config">(.*?)<\/script>/s,
      )[1],
    );
    for (const key of [
      "version",
      "commit",
      "mode",
      "pitchUrl",
      "apiUrl",
      "wasmUrl",
      "luaUrl",
      "sounds",
    ])
      assert.ok(key in config, `${page.file}: config has no ${key}`);
    if (config.gameBase) canonicalOrigin = config.gameBase;
    assert.ok(keys.has(config.wasmUrl.slice(1)), `${page.file}: wasm`);
    if (config.luaUrl)
      assert.ok(keys.has(config.luaUrl.slice(1)), `${page.file}: Lua`);
  } else {
    // The h-card every site carries, with its explicit url.
    assert.match(html, /class="h-card"[^>]*>.*class="u-url"/s, "h-card url");
  }

  if (page.noindex) {
    assert.match(html, /name="robots" content="noindex"/);
    continue;
  }
  assert.match(
    html,
    new RegExp(`<link rel="canonical" href="${canonicalOrigin}${page.path}">`),
    `canonical for ${page.path}`,
  );
  const image = html.match(/property="og:image" content="([^"]+)"/)[1];
  assert.ok(keys.has(new URL(image).pathname.slice(1)), `og:image ${image}`);
}

// The site's pages: each served with and without its trailing slash,
// indexed, in llms.txt and in the header every reading page carries. An entry
// that opens a section of a page (Play, /#play) is checked by its page.
const landing = await read("index.html");
for (const { href, page = href } of NAV) {
  assert.ok(resolves(page), `${page} is served`);
  if (page !== "/")
    assert.ok(resolves(page.slice(0, -1)), `${page.slice(0, -1)} redirects`);
  assert.ok(!PAGES.find((p) => p.path === page).noindex, `${page} is indexed`);
  assert.ok(
    (await read("llms.txt")).includes(`${ORIGIN}${page}`),
    `${page} in llms.txt`,
  );
  assert.match(landing, new RegExp(`<a href="${href}"`), `/ links ${href}`);
}
// / is the landing page and, since the 1.0 design, the web game's page too
// (/web/ was folded in and answers 301 to /#play): PLAY NOW in its hero, then
// under #play the three ways to start, watching the computer, settings and the
// open games. It is still a reading page, never the game's own page or its lobby:
// no canvas, no game client.
assert.ok(
  !/<canvas|id="kubb-config"|id="ui"/.test(landing),
  "/ is a reading page, not the game",
);
// The game's links go to its own host where it is live (gameBase: the deploy build with
// "playHost"), else to this one.
const base = gameBase(process.env.KUBB_PRODUCTION === "true");
assert.ok(
  landing
    .slice(0, landing.indexOf("</section>"))
    .includes(
      `<a class="button button--start" href="${base}/p/?solo=1&amp;play=1" data-pitch="?solo=1&amp;play=1"`,
    ),
  "/ plays from its hero: PLAY NOW",
);
assert.equal(
  landing.split("button--start").length - 1,
  1,
  "/ has one go button",
);
// and /play/, the game's home (play.throwingwood.com's root): a game page with its menu
// in the page, the same ways in on the game's own host
const launcher = await read("play/index.html");
for (const mark of [
  'data-pitch="?make=1"',
  'data-pitch="?solo=1"',
  'data-pitch="?watch=1"',
  `href="${base}/practice/"`,
  `href="${base}/settings/"`,
  `data-game="${base}"`,
])
  assert.ok(
    landing.slice(landing.indexOf('id="play"')).includes(mark),
    `/#play has ${mark}`,
  );
// Pick a pitch (web 1.91.0): NEW PITCH, the Backyard row (its lobby, and PLAY at
// once), YOUR GAMES and Install at the foot; the gear to Settings for a guest (1.91.1)
for (const mark of [
  'data-pitch="?make=1"',
  'href="/settings/"',
  'data-pitch="?solo=1"',
  'data-pitch="?solo=1&amp;play=1"',
  'href="#games"',
  'data-test="pick-field"',
  "data-install",
])
  assert.ok(launcher.includes(mark), `/play/ has ${mark}`);
// who can find a pitch is asked when it is made, on the pitch (web 1.74.0), not here
assert.ok(
  !landing.includes("data-access") && !launcher.includes("data-access"),
  "/ and /play/ ask nothing about a new pitch",
);
assert.ok(launcher.includes('src="/js/start.js"'), "/play/ runs start.js");
assert.ok(
  /<canvas id="pitch"/.test(launcher) &&
    /id="kubb-config"/.test(launcher) &&
    /"mode":"home"/.test(launcher),
  "/play/ is the game, opening on its home",
);
assert.ok(
  !/class="rail"|<footer/.test(launcher),
  "/play/ has none of the website's header or footer",
);
assert.ok(landing.includes('src="/js/start.js"'), "/ runs start.js");
assert.ok(!keys.has("web/index.html"), "/web/ is no page of its own");
assert.ok(resolves("/web/"), "/web/ redirects to a page");
// /engine/ plays too
assert.ok(
  (await read("engine/index.html")).includes(
    `<a class="button button--start" href="${base}/p/?solo=1&amp;play=1"`,
  ),
  "/engine/ has PLAY NOW",
);
// /ios/ shows a TestFlight button only when there is a link to put on it, and
// Apple's badge, above it, while the app has a store page.
const iosPage = await read("ios/index.html");
assert.equal(
  iosPage.includes('data-test="app-store"'),
  Boolean(APP_STORE_URL),
  "/ios/ App Store badge",
);
if (APP_STORE_URL && TESTFLIGHT_URL)
  assert.ok(
    iosPage.indexOf('data-test="app-store"') <
      iosPage.indexOf('data-test="testflight"'),
    "/ios/ App Store before the TestFlight",
  );
assert.equal(
  iosPage.includes('data-test="testflight"'),
  Boolean(TESTFLIGHT_URL),
  "/ios/ TestFlight button",
);
assert.equal(
  iosPage.includes('data-test="testflight-invite"'),
  !TESTFLIGHT_URL,
  "/ios/ by invitation",
);
// Pitchside's two Apple destinations belong to the scorekeeper.
const pitchsidePage = await read("pitchside/index.html");
const llms = await read("llms.txt");
for (const url of [PITCHSIDE_APP_STORE_URL, PITCHSIDE_TESTFLIGHT_URL]) {
  assert.ok(
    pitchsidePage.includes(`href="${url}"`),
    `/pitchside/ links ${url}`,
  );
  assert.ok(llms.includes(`](${url})`), `llms.txt links ${url}`);
}
assert.ok(!pitchsidePage.includes("button--start"), "/pitchside/ no go button");
for (const href of ["/pitchside/support/", "/pitchside/privacy/"])
  assert.ok(
    pitchsidePage.includes(`href="${href}"`),
    `/pitchside/ links ${href}`,
  );
assert.ok(
  landing.slice(0, landing.indexOf("<footer")).includes('href="/pitchside/"'),
  "/ links the real-game scorekeeper",
);
// /love/: the heading and the five sites, in order, each a noopener link.
const lovePage = await read("love/index.html");
assert.match(
  lovePage,
  /<h1 class="display">Kubb Creates Peace and Unites People<\/h1>/,
);
const named = [
  ...lovePage.matchAll(
    /<h3 class="card__title"><a href="([^"]+)" rel="noopener">([^<]+)<\/a>/g,
  ),
].map((m) => [m[1], m[2].replace("&#39;", "'")]);
assert.deepEqual(
  named,
  LOVE.map((s) => [s.url, s.name]),
  "/love/ lists the five sites",
);
assert.deepEqual(
  LOVE.map((s) => s.url),
  [
    "https://www.usakubb.org",
    "https://www.kubbvm.com",
    "http://minnesotakubb.com",
    "https://planetkubb.com",
    "https://www.jpsbackyardgames.com/",
  ],
);

// The newsletter sign-up: one plain post to Buttondown on each page that carries
// it, none anywhere else, and no form on the site posts to any other place.
for (const page of PAGES) {
  const html = await read(page.file);
  const forms = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(
    (m) => m[0],
  );
  const news = forms.filter((f) => f.includes(`action="${NEWSLETTER_ACTION}"`));
  const carries = NEWSLETTER_PAGES.includes(page.path);
  assert.equal(news.length, carries ? 1 : 0, `${page.file}: newsletter form`);
  for (const form of forms)
    assert.ok(
      form.includes(`action="${NEWSLETTER_ACTION}"`) ||
        !/\baction="(?!\/)/.test(form),
      `${page.file}: a form posts off the site`,
    );
  for (const form of news) {
    assert.match(form, /method="post"/, `${page.file}: newsletter method`);
    assert.doesNotMatch(form, /\btarget=/, `${page.file}: same tab`);
    assert.match(
      form,
      /<input [^>]*id="news-email" type="email" name="email" autocomplete="email" required/,
      `${page.file}: newsletter field`,
    );
    assert.match(form, /<label [^>]*for="news-email"/, `${page.file}: label`);
    assert.match(form, /<button [^>]*type="submit">Sign me up<\/button>/);
  }
}
assert.match(
  await read("privacy/index.html"),
  /<h2 class="display" id="newsletter">/,
  "/privacy/ says where a sign-up goes",
);

// The pitch page is reached at /p/<code>, never at /pitch/ by a link.
assert.ok(resolves("/p/abcdefgh"), "/p/<code> serves the game page");
assert.ok(!resolves("/p/NOT-A-CODE"), "/p/ with a bad code is not a pitch");
// The embed at /e/<code>, and a pitch's share image at /og/<code>.png, whose
// static fallback is the site's own share image.
assert.ok(resolves("/e/abcdefgh"), "/e/<code> serves the embed page");
assert.ok(
  resolves("/og/abcdefgh.png"),
  "/og/<code>.png falls back to the share image",
);
for (const image of ["share/kubb.png", "favicon.png", "apple-touch-icon.png"])
  assert.ok(keys.has(image), `${image} was not built`);

assert.equal(
  await read("robots.txt"),
  robotsTxt(ORIGIN),
  "robots.txt is src/site/robots.mjs",
);
assert.match(
  await read("robots.txt"),
  new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, "m"),
);
const locs = [
  ...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g),
].map((m) => m[1]);
assert.deepEqual(
  locs,
  // the game's indexed page (practice) leaves it once the game has its own host
  PAGES.filter(
    (p) =>
      !p.noindex &&
      !(p.game && gameBase(process.env.KUBB_PRODUCTION === "true")),
  ).map((p) => `${ORIGIN}${p.path}`),
);
assert.match(
  await read("llms.txt"),
  /^# .+\n\n> .+/,
  "llms.txt opens with a title and a summary",
);

// What must never ship: email addresses and home-directory paths in anything
// published, and the bare AWS account id in the repository's Markdown.
const EMAIL =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
// (/home/web_user is Emscripten's virtual file system in wasmoon's glue, not
// anyone's home.)
const HOME = /\/Users\/[a-z]|\/home\/(?!web_user\b)[a-z]/;
const ACCOUNT = /\b\d{12}\b/;
const TEXT = [".html", ".txt", ".xml", ".css", ".js", ".json", ".map"];
// The one exception: Jamie's public contact address on the two support pages,
// /support/ and /pitchside/support/ (SUPPORT_EMAIL and SUPPORT_PAGES,
// src/site/site.mjs), where it must be.
const SUPPORT_FILES = SUPPORT_PAGES.map((p) =>
  path.join("dist", p.slice(1), "index.html"),
);
for (const file of SUPPORT_FILES)
  assert.ok(
    (await fs.readFile(file, "utf8")).includes(
      `href="mailto:${SUPPORT_EMAIL}"`,
    ),
    `${file} gives the support address`,
  );
for (const file of files.filter((f) => TEXT.includes(path.extname(f)))) {
  let text = await fs.readFile(file, "utf8");
  if (SUPPORT_FILES.includes(path.normalize(file)))
    text = text.split(SUPPORT_EMAIL).join("");
  const email = text.match(EMAIL);
  assert.ok(!email, `${file}: an email address (${email?.[0]})`);
  assert.ok(!HOME.test(text), `${file}: a home-directory path`);
}
// /versions.json (docs/VERSIONS.md): served as itself, the set App Store version, and the
// web's own release and engines as version.json has them.
{
  assert.ok(resolves("/versions.json"), "/versions.json does not resolve");
  const versions = JSON.parse(await read("versions.json"));
  const release = JSON.parse(await read("version.json"));
  assert.deepEqual(versions, versionsFile(release), "versions.json drifted");
  assert.equal(versions.ios.appStore, IOS.appStore);
  assert.equal(versions.web.version, release.version);
  // the apps play where the web plays, and a platform is in the store where the site
  // says it is; the file stays far below the 16 KB an app reads
  assert.equal(versions.pitch.servers[0], PITCH_URL);
  assert.deepEqual(versions.pitch.servers, [...PITCH_SERVERS]);
  assert.equal(versions.tvos.appStore !== null, APPLE_TV_IN_STORE);
  assert.equal(versions.visionos.appStore !== null, VISION_IN_STORE);
  assert.ok((await read("versions.json")).length < 2048, "versions.json grew");
}
// /names-words.json (docs/VERSIONS.md "names-words.json"): served on both hosts as
// itself, the newest vendored engine's own names.words, hash and all, the same words the
// pitch server checks with, and words that engine's names.extend takes.
{
  assert.ok(resolves(NAMES_WORDS_PATH), `${NAMES_WORDS_PATH} does not resolve`);
  const text = await read(NAMES_WORDS_PATH.slice(1));
  const e = await Engine.create({ sources: bundleLua() });
  try {
    const words = e.call("names.words", {});
    assert.equal(
      text,
      wordsText(words),
      "names-words.json is not the engine's",
    );
    assert.equal(JSON.parse(text).hash, words.hash);
    assert.equal(
      text,
      await fs.readFile(WORDS_FILE, "utf8"),
      "names-words.json differs from the pitch server's",
    );
    const taken = e.call("names.extend", { words: text });
    assert.equal(taken.ok, true, `names.extend refused it: ${taken.why}`);
    assert.equal(taken.hash, words.hash);
    assert.ok(text.length < 256 * 1024, "names-words.json is over 256 KB");
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}
// /hollers.json (docs/VERSIONS.md "/hollers.json"): the web's own list, byte for byte
{
  assert.ok(resolves("/hollers.json"), "/hollers.json does not resolve");
  const served = await read("hollers.json");
  const own = await fs.readFile("src/net/hollers.json", "utf8");
  assert.equal(served, own, "hollers.json is not src/net/hollers.json");
}

// /look.json (docs/VERSIONS.md "/look.json"): served on both hosts, the newest vendored
// engine's look.make of the web's recolouring, which that engine's look.apply takes whole.
{
  assert.ok(resolves(LOOK_PATH), `${LOOK_PATH} does not resolve`);
  const text = await read(LOOK_PATH.slice(1));
  const e = await Engine.create({ sources: bundleLua() });
  try {
    const look = madeLook(e);
    assert.equal(text, lookText(look), "look.json is not the engine's look");
    const taken = e.call("look.apply", { look: text });
    assert.equal(taken.ok, true, `look.apply refused it: ${taken.why}`);
    assert.equal(taken.hash, look.hash);
    assert.ok(text.length < LOOK_MAX, "look.json is over the engine's 64 KB");
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}
// /badges.json (docs/VERSIONS.md "/badges.json"): served on both hosts, the newest engine's badges with the
// over file's laid over them, each with its icons in public/art/badges.
{
  assert.ok(resolves(BADGES_PATH), `${BADGES_PATH} does not resolve`);
  const text = await read(BADGES_PATH.slice(1));
  assert.equal(
    text,
    badgesText(await engineServed()),
    "badges.json is not the engine's list with the over file",
  );
  const served = JSON.parse(text);
  for (const b of served.badges)
    for (const level of stepsOf(b))
      for (const size of served.icons.sizes) {
        const file = iconFile(b, level, size);
        assert.ok(resolves(file), `${b.id}: no icon ${file}`);
      }
}
const markdown = (
  await walk(
    ".",
    (name) =>
      /(^|\/)(node_modules|dist|build|vendor|\.git)$/.test(name) ||
      name.endsWith(".DS_Store"),
  )
).filter((f) => f.endsWith(".md"));
for (const file of markdown) {
  const text = await fs.readFile(file, "utf8");
  assert.ok(
    !ACCOUNT.test(text),
    `${file}: an AWS account id (write <account>)`,
  );
  assert.ok(!EMAIL.test(text), `${file}: an email address`);
  assert.ok(!HOME.test(text), `${file}: a home-directory path`);
}
console.log(
  `Site checks passed (${files.length} files, ${markdown.length} Markdown files)`,
);
