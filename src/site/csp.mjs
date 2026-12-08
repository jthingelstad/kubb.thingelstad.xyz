// The Content-Security-Policy the site is served with. The one copy that
// counts is the response headers policy in infra/site.json; this is the same
// policy for the preview server, and tests/site fails when the two differ.
//
// What the game needs beyond a static site: 'wasm-unsafe-eval' to compile
// the Lua VM (WebAssembly), the pitch server (its WebSocket, and its https
// origin for the open games list; PITCH_URL in src/site/site.mjs), blob: for
// sounds and workers the client may make, and Tinylytics. The api function is
// /api/* on this origin, so 'self' covers it. No inline scripts: pages carry
// their settings as a JSON data block, which is not script.
import {
  ORIGIN,
  PITCH_URL,
  PLAY_ORIGIN,
  TURNSTILE_ORIGIN,
  httpOrigin,
} from "./site.mjs";

export const PITCH_ORIGINS = [new URL(PITCH_URL).origin, httpOrigin(PITCH_URL)];

export const PRODUCTION_CONNECT = [
  "'self'",
  ...PITCH_ORIGINS,
  "https://tinylytics.app",
];

// The embed, /e/<code> (Jamie, 2026-11-16: "I would like an embed option that
// allows me to put a Kubb game played as an embed on another website"), is the
// one route any site may frame: the same policy with frame-ancestors *, sent
// by its own viewer response function (infra/embed-response.mjs) and by the
// preview for /embed/index.html. Every other route is never framed.
export const FRAME_NEVER = "'none'";
export const FRAME_ANYONE = "*";

// The game's own host (PLAY_ORIGIN in src/site/site.mjs) frames one page of
// throwingwood.com, /handoff/, once a browser, to take the settings it kept there
// (src/site/handoff.mjs, src/net/handoff.js): frame-src allows that origin on every
// page, and /handoff/'s own policy lets only the game's host frame it.
export const FRAME_SOURCES = ["'self'", ORIGIN];

// The /playdate/ page shows the Playdate game's reel, its poster and a few
// screens straight from the Playdate games site, where they are kept (the
// one copy; Jamie, 2026-11-20: "reference the same file on that page"). That
// one origin, for images and media only. The embed shows none of it and its
// policy leaves the origin out.
export const PLAYDATE_SITE = "https://playdate.thingelstad.xyz";

// Cloudflare Turnstile, the check on the sign-in sheet (accounts; src/net/turnstile.js,
// TURNSTILE_ORIGIN in src/site/site.mjs): its script and its frame come from that one
// origin, which the site's policy allows for scripts and frames only. The site sends one
// policy for every page (CloudFront's response headers policy), so it is on every page
// of the site, and the page loads the script only when the sign-in sheet opens. The
// embed and /handoff/ sign nobody in and leave it out.
export const TURNSTILE = [TURNSTILE_ORIGIN];

// Where a form may post. The newsletter sign-up on the landing pages
// (src/site/newsletter.mjs) is a plain post to Buttondown, so the site's policy
// allows that one origin (NEWSLETTER_ORIGIN in src/site/site.mjs) beside
// 'self'. The embed carries no form and keeps 'self' alone.
export const FORM_SITE = ["'self'", "https://buttondown.com"];
export const FORM_SELF = ["'self'"];

export function contentSecurityPolicy(
  connect = PRODUCTION_CONNECT,
  {
    frameAncestors = FRAME_NEVER,
    formAction = FORM_SITE,
    mediaSites = [PLAYDATE_SITE],
    checks = TURNSTILE,
  } = {},
) {
  const media = mediaSites.map((site) => ` ${site}`).join("");
  const check = checks.map((site) => ` ${site}`).join("");
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' https://tinylytics.app${check}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://avatars.micro.blog https://tinylytics.app${media}`,
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    `media-src 'self' data: blob:${media}`,
    "worker-src 'self' blob:",
    `frame-src ${FRAME_SOURCES.join(" ")}${check}`,
    "object-src 'none'",
    "base-uri 'self'",
    `form-action ${formAction.join(" ")}`,
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");
}

export function embedSecurityPolicy(connect = PRODUCTION_CONNECT) {
  return contentSecurityPolicy(connect, {
    frameAncestors: FRAME_ANYONE,
    formAction: FORM_SELF,
    mediaSites: [],
    checks: [],
  });
}

// /handoff/: the embed's policy with frame-ancestors the game's host alone.
export function handoffSecurityPolicy(connect = PRODUCTION_CONNECT) {
  return contentSecurityPolicy(connect, {
    frameAncestors: PLAY_ORIGIN,
    formAction: FORM_SELF,
    mediaSites: [],
    checks: [],
  });
}
