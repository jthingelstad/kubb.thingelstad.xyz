// What every page of the site shares. Edit here, never in a page.
import fs from "node:fs";

export const ORIGIN = "https://throwingwood.com";
export const HOST = new URL(ORIGIN).hostname;

// The game's own host (the owner, 2026-12-04: "should we have play.throwingwood.com
// for the game and pwa?"): the game's pages, its launcher at / and later the PWA. The
// reading pages stay on ORIGIN, and the public pitch link stays ORIGIN/p/<code>
// (infra/viewer-request.js sends a browser on). PLAY_LIVE is "playHost" in
// infra/deployment.json, the one switch: the site stack's PlayHost (the host's
// certificate, alias, DNS records and redirects) and the deploy build's links to it.
export const PLAY_ORIGIN = "https://play.throwingwood.com";
export const PLAY_HOST = new URL(PLAY_ORIGIN).hostname;
export const PLAY_LIVE =
  JSON.parse(
    fs.readFileSync(
      new URL("../../infra/deployment.json", import.meta.url),
      "utf8",
    ),
  ).playHost === true;
// Where the game's links on the reading pages point: the game's host in the deploy
// build once it is live, else this host (every local build, the preview, the tests).
export const gameBase = (production) =>
  production && PLAY_LIVE ? PLAY_ORIGIN : "";
export const SITE_NAME = "Kubb: Throwing Wood";
export const SITE_TITLE = "Kubb: Throwing Wood";

// Whether the game client is in place: practice, a match against the
// computer and a pitch shared on a link are playable. While false, the home
// page says the game is still being built.
export const GAME_READY = true;

// Tinylytics' shared script, keyed by data-site, loaded only by the deploy
// build (KUBB_PRODUCTION=true) and only on the production host. The id is the
// embed id of this site in Tinylytics; null until the site is made there.
export const TINYLYTICS_SCRIPT = "https://tinylytics.app/js/script.js";
export const TINYLYTICS_SITE = "gXy1ayRzgXUVfn_G3nvb";

// The pitch server (backend/pitch-server, docs/PITCH-SERVER.md): live play on a link.
// Its production address is the Worker `pitch` on workers.dev,
// pitch.throwingwood.workers.dev (the owner, 2026-12-04; before it,
// throwingwood-pitches.throwingwood.workers.dev, which still answers for the apps that
// carry it and reaches the same pitches: backend/pitch-server/README.md "Two
// addresses"), kept as this one value: the deploy build gives it to the page and the
// CSP allows it (src/site/csp.mjs).
export const PITCH_URL = "wss://pitch.throwingwood.workers.dev";
// Every other build talks to the server on this machine (LOCAL_PITCH_URL), which
// `npm run dev` runs (tools/build.mjs pitchUrl). There is no cloud dev Worker since
// 2026-12-02.
export const LOCAL_PITCH_URL = "ws://127.0.0.1:8797"; // wrangler dev, backend/pitch-server
// The api function (backend/api/API.md): on the site's own origin, where CloudFront
// sends /api/* to it, so the page's `connect-src 'self'` covers it. `npm run dev`'s
// preview hands /api/* to the local stand-in (tools/pitch-dev.mjs).
export const API_URL = "/api";

// Cloudflare Turnstile, the check before any sign-in mail is sent (accounts, behind
// socialOn("accounts"); the plan's "Making an account", Jamie, 2026-12-08). The widget
// "Throwing Wood sign-in" is for play.throwingwood.com alone; its site key is public.
// Every other build uses Cloudflare's documented test key that always passes, so no
// local host is ever registered with Cloudflare (tools/build.mjs). The page loads the
// widget's script only when the sign-in sheet opens (src/net/turnstile.js), and the CSP
// allows the origin for scripts and frames on the site, never on the embed.
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const TURNSTILE_SCRIPT = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
export const TURNSTILE_SITE_KEY = "0x4AAAAAAGmVeO0s1WPMrcf5";
export const TURNSTILE_TEST_KEY = "1x00000000000000000000AA";
export const turnstileKey = (production) =>
  production ? TURNSTILE_SITE_KEY : TURNSTILE_TEST_KEY;

// The pitch server's https origin, for GET /open: the same host as its socket.
export const httpOrigin = (wsUrl) =>
  wsUrl ? new URL(String(wsUrl).replace(/^ws/, "http")).origin : null;

// A pitch's code: 12 characters from an alphabet with no look-alikes (no i, l,
// o, 0 or 1), as public/js/start.js and src/net/pitch-client.js make them (12 since
// the pitch protocol's revision 2: about 59 bits, so no one finds a live pitch by
// trying codes; the pitch server takes 8 to 24). The same alphabet is in
// infra/viewer-request.js, whose no-script fallback makes 12 too (since web 1.8.0;
// live once the site stack is applied); tests/site holds the three together.
export const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const CODE_LENGTH = 12;

// owner in thingelstad.com/shared/sites.json, vendored by tools/shared.mjs
// (the h-card every site carries).
const shared = JSON.parse(
  fs.readFileSync(new URL("./sites.json", import.meta.url), "utf8"),
);
export const OWNER = {
  name: shared.owner.name,
  url: shared.owner.url,
  avatar: shared.owner.avatar,
  note: shared.owner.note,
  relMe: shared.owner.rel_me,
};
// The Weekly Thing, Jamie's newsletter, from the same list: the footer names it and
// /engine/ points at the issue that tells how the game was built (WEEKLY_BUILD_ISSUE).
const weekly = shared.sites.find((site) => site.id === "weekly");
export const WEEKLY = { name: weekly.name, url: weekly.url };
export const WEEKLY_BUILD_ISSUE = `${weekly.url}archive/356/`;

// Links to Jamie's other sites carry ?ref=kubb-<placement>, so Tinylytics'
// Sources report on the far side shows where a click came from. Identity
// links (the h-card, rel=me) stay clean.
export const ref = (url, placement) =>
  `${url}${url.includes("?") ? "&" : "?"}ref=kubb-${placement}`;

// The other places the game lives (the /ios/ and /playdate/ pages).
export const ENGINE_REPO = "https://github.com/jthingelstad/kubb-engine";
export const WEB_REPO = "https://github.com/jthingelstad/throwingwood-web";
export const IOS_REPO = "https://github.com/jthingelstad/throwingwood-apple";
export const ANDROID_REPO =
  "https://github.com/jthingelstad/throwingwood-kotlin";
export const PLAYDATE_REPO =
  "https://github.com/jthingelstad/throwingwood-playdate";

// Pin the APK and its installation instructions to the same GitHub prerelease.
const androidBuild = "3.2.0-preview.3";
export const ANDROID_PREVIEW = {
  label: `${androidBuild.split(".").slice(0, 2).join(".")} PREVIEW`,
  apk: `${ANDROID_REPO}/releases/download/v${androidBuild}/Throwing-Wood-${androidBuild}.apk`,
  instructions: `${ANDROID_REPO}/releases/tag/v${androidBuild}`,
  size: "35 MB",
};

// The iPhone app's public TestFlight link (Jamie, 2026-11-20). With the app in
// the App Store it is the second way in: /ios/ has a section for testing new
// versions early, with JOIN THE TESTFLIGHT pointing here (the owner, 2026-11-24:
// "I still want to allow people into the test flight to be part of testing new
// versions but the primary highlight should be the App Store version."). Cleared
// to "", that section goes (src/site/landing.mjs iosBeta).
export const TESTFLIGHT_URL = "https://testflight.apple.com/join/rTx8uTn1";

// The iPhone app's App Store page (live since 2026-11-24, version 1.0.0): the one
// switch for the store badge (src/site/landing.mjs storeLink). Set, / and /ios/
// show Apple's "Download on the App Store" badge, from APP_STORE_BADGE (Apple's
// own artwork, unchanged, in public/landing/). Emptied, every page falls back to
// the TestFlight wording.
export const APP_STORE_URL =
  "https://apps.apple.com/us/app/kubb-throwing-wood/id6836326990";
// Apple TV and Apple Vision Pro are platforms of the same App Store record as the
// iPhone app (APP_STORE_URL), but App Review releases each on its own. false: the
// platform is in beta, and the home page's card points at its section on /ios/; true:
// it is in the App Store, and the card carries Apple's badge. Flip each the day Apple
// releases it. Vision Pro 2.0.0 was released on 2026-12-07, Apple TV 2.0.0 on 2026-12-09.
export const APPLE_TV_IN_STORE = true;
export const VISION_IN_STORE = true;
export const APP_STORE_BADGE = "/landing/app-store-badge.svg";
// The app's App Store id (public; the number in APP_STORE_URL): Safari's Smart App
// Banner on /, /ios/ and /rules/ (`appBanner` in src/site/layout.mjs), and on a pitch's
// page with the pitch's link as its argument (backend/pages/pitch.mjs, which keeps its
// own copy; tests/pages holds the two equal).
export const APP_STORE_ID = "6836326990";

// Pitchside's public channels. Throwing Wood's App Store and beta links are separate.
export const PITCHSIDE_APP_STORE_URL =
  "https://apps.apple.com/us/app/kubb-pitchside/id6838913656";
// Pitchside's App Store id (the number in PITCHSIDE_APP_STORE_URL): its own banner,
// on /pitchside/ alone.
export const PITCHSIDE_APP_STORE_ID = "6838913656";
export const PITCHSIDE_TESTFLIGHT_URL =
  "https://testflight.apple.com/join/AeRahDVe";
export const PITCHSIDE_REPO = "https://github.com/jthingelstad/pitchside";

// The address on /support/ (the owner, 2026-11-22: "Approved: build
// throwingwood.com/support/"), where the App Store listing's Support URL points.
// It is the game's own address (the owner, 2026-11-22: "use
// hello@throwingwood.com"), and the one email address this public repository
// and the built site carry (AGENTS.md "Rules"): written here and nowhere else in the repository,
// and validate:site allows it on the two support pages alone, /support/ and
// /pitchside/support/ (SUPPORT_PAGES).
export const SUPPORT_EMAIL = "hello@throwingwood.com";
export const SUPPORT_PAGES = ["/support/", "/pitchside/support/"];

// The newsletter: a Buttondown list (Jamie, 2026-11-20: "Here is mailing list
// subscribe information for the website. Use the link or modify the embed
// however you wish."). The list's name is the one switch: its page, the form's
// target and the "Powered by Buttondown" referral link all follow from it. The
// form is a plain post that opens Buttondown's own page in the same tab, so
// form-action in src/site/csp.mjs allows NEWSLETTER_ORIGIN and nothing else.
export const NEWSLETTER_LIST = "throwing-wood";
export const NEWSLETTER_ORIGIN = "https://buttondown.com";
export const NEWSLETTER_URL = `${NEWSLETTER_ORIGIN}/${NEWSLETTER_LIST}`;
export const NEWSLETTER_ACTION = `${NEWSLETTER_ORIGIN}/api/emails/embed-subscribe/${NEWSLETTER_LIST}`;
export const NEWSLETTER_REFER = `${NEWSLETTER_ORIGIN}/refer/${NEWSLETTER_LIST}`;
