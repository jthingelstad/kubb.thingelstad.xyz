// The embed's response headers, /e/* (Jamie, 2026-11-16: "I would like an embed
// option that allows me to put a Kubb game played as an embed on another
// website"): a CloudFront Function on the viewer response, written into
// infra/site.json (EmbedResponseFunction) by tools/site-template.mjs.
//
// The site's response headers policy (Headers) with its frame options left out
// and frame-ancestors * in the Content-Security-Policy (src/site/csp.mjs). A
// function and not a second policy: the account's response headers policies are
// all in use (a quota of 20), and a function sets the same headers whichever
// origin answers, the pages function or the bucket behind it.
//
// It also answers /handoff/ (the one page play.throwingwood.com frames, to take a
// browser's saved settings from throwingwood.com once: src/site/handoff.mjs): the same
// headers, with frame-ancestors the game's host alone.
import {
  embedSecurityPolicy,
  handoffSecurityPolicy,
} from "../src/site/csp.mjs";

// The powerful browser features no page of the site uses, turned off for it and for
// anything it frames (the security review of 2026-12-02). The game uses sound, the
// clipboard (COPY) and the share sheet, which no entry here touches. The site's response
// headers policy (Headers in infra/site.json) carries the same value but for location
// (SITE_PERMISSIONS_POLICY); tests/site holds the two together.
export const PERMISSIONS_POLICY =
  "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()";
// The site's own pages may ask for the device's location, and only themselves, never a
// frame (Jamie, 2026-12-09: a pitch's place is a point; USE MY LOCATION in a pitch's
// place and Pitches near me, src/net/where.js). The embed keeps it off.
export const SITE_PERMISSIONS_POLICY = PERMISSIONS_POLICY.replace(
  "geolocation=()",
  "geolocation=(self)",
);

export const HANDOFF_PATH = "/handoff/";

export function embedHeaders(policy = embedSecurityPolicy()) {
  return {
    "content-security-policy": policy,
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": PERMISSIONS_POLICY,
  };
}

export function embedResponseCode() {
  return `// The embed's response headers (/e/*, and /handoff/*, viewer response). Written by
// tools/site-template.mjs from infra/embed-response.mjs and src/site/csp.mjs:
// edit those, never this copy.
var HEADERS = ${JSON.stringify(embedHeaders(), null, 2)};
var HANDOFF_PATH = ${JSON.stringify(HANDOFF_PATH)};
var HANDOFF_POLICY = ${JSON.stringify(handoffSecurityPolicy())};

function handler(event) {
  var headers = event.response.headers;
  var uri = (event.request && event.request.uri) || "";
  delete headers["x-frame-options"];
  for (var name in HEADERS) headers[name] = { value: HEADERS[name] };
  if (uri.indexOf(HANDOFF_PATH) === 0)
    headers["content-security-policy"] = { value: HANDOFF_POLICY };
  return event.response;
}
`;
}
