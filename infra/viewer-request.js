// The site's viewer request function (CloudFront Functions, JavaScript
// runtime 2.0). infra/site.json carries this file as its FunctionCode
// (tools/infra.mjs copies it in before every plan; tests/site fails when the
// two differ), and the preview server runs this same file.
//
//   /p/<code>        any code serves the one game page, /pitch/index.html
//   /e/<code>        the embed of that pitch, /embed/index.html
//   /og/<code>.png   that pitch's share image; the static one, /share/kubb.png,
//                    is what it falls back to
//   /p, /p/          302 to a pitch with a new code (for a browser without scripts)
//   /t/<TAG>         what a tag names (3.0): any tag, 8 characters of the tag alphabet
//                    in any case, serves the one tag page, /tag/index.html, which
//                    reads the tag from its address (src/net/tags.js tagInPath)
//   /web, /web/      301 to /#play, keeping the query: the web game's page was
//                    folded into the landing page (the 1.0 design, 2026-11-21)
//   /x/         /x/index.html
//   /x          301 to /x/, keeping the query
//
// The game on its own host (play.throwingwood.com, the owner, 2026-12-04: "should we
// have play.throwingwood.com for the game and pwa?"). PLAY names that host; it is
// empty in this file, which the preview runs, and tools/site-template.mjs writes the
// function twice into infra/site.json, with PLAY set and without, chosen by the site
// stack's PlayHost parameter ("playHost" in infra/deployment.json). With PLAY set:
//   on throwingwood.com, the game's pages (GAME_PAGE below: /p/, /e/, /t/, /practice/,
//   /settings/, /signin/, /tag/, /pitch/, /embed/, /play/) answer 301 to the same path and query on
//   PLAY, /play/ to its root;
//   on PLAY, / is the launcher (/play/index.html), the game's pages and every file
//   are served as they are, and any other page answers 301 to throwingwood.com.
// Files (a last segment with a dot: assets, /og/<code>.png, versions.json, the app
// association) and /pitchside/stats/ (the game's score sheet opens it on its own
// origin, src/pitchside/handoff.js) are served on both, but for play.'s /robots.txt,
// which is /robots-play.txt (src/site/robots.mjs). A pitch's link is
// https://play.throwingwood.com/p/<code> (the owner, 2026-12-04); one made before, on
// throwingwood.com, takes the 301 above.
//
// The site's address is https://throwingwood.com (since 2026-11-17). The
// old address and www answer every route here with a 301 to the same path
// and query there, so links and embeds already shared keep working. Any
// other host (the preview on 127.0.0.1) is served as it is.
var HOME = "https://throwingwood.com";
var MOVED_HOSTS = {
  "kubb.thingelstad.xyz": true,
  "www.throwingwood.com": true,
};
var SITE_HOST = "throwingwood.com";
var PLAY = "";
var GAME_PAGE =
  /^\/(p|e|t|practice|settings|signin|tag|tv|pitch|embed|play)(\/|$)/;
var BOTH_PAGE = /^\/pitchside\/stats(\/|$)/;

// A code is 8 to 24 characters from the alphabet below, the pitch code's
// own rule (PITCH_CODE in backend/api/checks.mjs); the pages and this function make 12
// (CODE_LENGTH in src/site/site.mjs: the pitch protocol's revision 2). Any other
// /p/ address is not a pitch and ends at the 404.
//
// The three pitch routes also carry the code as the query string `pitch`.
// Their behaviours send them to the pages function (backend/pages, which
// reads the pitch's records and writes its share tags and image) with the
// static file as the failover origin, so the rewritten address is what the
// bucket serves when the function cannot answer. Only `pitch` and `v` reach
// the function or the cache key; the page's own query (?solo=1) stays in the
// browser's address.
var TAG_PAGE = "/tag/index.html";
var PITCH_ROUTES = [
  [/^\/p\/([2-9a-hjkmnp-z]{8,24})\/?$/, "/pitch/index.html"],
  [/^\/e\/([2-9a-hjkmnp-z]{8,24})\/?$/, "/embed/index.html"],
  [/^\/og\/([2-9a-hjkmnp-z]{8,24})\.png$/, "/share/kubb.png"],
];

function handler(event) {
  var request = event.request;
  var uri = request.uri;
  // A path opening with two slashes, or a slash and a backslash (a browser reads it as
  // two), is never ours, and the slash redirect below would answer //example.com/x with
  // a link to another site: one slash, before any rule reads it.
  if (/^\/[\/\\\t\n\r]/.test(uri)) {
    uri = "/" + uri.replace(/^[\/\\\t\n\r]+/, "");
    request.uri = uri;
  }
  var query = Object.keys(request.querystring)
    .map(function (k) {
      var v = request.querystring[k];
      return v.multiValue
        ? v.multiValue
            .map(function (m) {
              return k + "=" + m.value;
            })
            .join("&")
        : k + "=" + v.value;
    })
    .join("&");
  var host =
    request.headers && request.headers.host && request.headers.host.value;
  if (MOVED_HOSTS[host])
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: { location: { value: HOME + uri + (query ? "?" + query : "") } },
    };
  if (uri === "/.well-known/apple-app-site-association") return request;
  if (PLAY && (host === SITE_HOST || host === PLAY)) {
    var isFile = uri.split("/").pop().indexOf(".") !== -1;
    var page = !isFile && !BOTH_PAGE.test(uri);
    var gamePage = page && GAME_PAGE.test(uri);
    var moveTo = null;
    if (host === SITE_HOST && gamePage)
      moveTo = "https://" + PLAY + (/^\/play(\/|$)/.test(uri) ? "/" : uri);
    else if (host === PLAY && page && uri !== "/" && !gamePage)
      moveTo = HOME + uri;
    else if (host === PLAY && /^\/play(\/|$)/.test(uri)) moveTo = "/";
    if (moveTo)
      return {
        statusCode: 301,
        statusDescription: "Moved Permanently",
        headers: {
          location: { value: moveTo + (query ? "?" + query : "") },
        },
      };
    if (host === PLAY && uri === "/robots.txt") {
      request.uri = "/robots-play.txt";
      return request;
    }
    if (host === PLAY && uri === "/") {
      request.uri = "/play/index.html";
      return request;
    }
  }
  if (uri === "/web" || uri === "/web/" || uri === "/web/index.html")
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: {
        location: { value: "/" + (query ? "?" + query : "") + "#play" },
      },
    };
  if (uri === "/p" || uri === "/p/") {
    // A new code for a browser without scripts: 12 characters, as the pages make
    // (CODE_LENGTH). The cloudfront-js-2.0 runtime has no crypto.getRandomValues (its
    // crypto module is createHash and createHmac only); its Math.random is OpenBSD's
    // arc4random, the best source it has.
    var alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
    var code = "";
    for (var i = 0; i < 12; i++)
      code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return {
      statusCode: 302,
      statusDescription: "Found",
      headers: {
        location: { value: "/p/" + code + (query ? "?" + query : "") },
        "cache-control": { value: "no-store" },
      },
    };
  }
  // A tag (src/net/tags.js TAG_RULES), "#" left out of the address, in any case
  if (/^\/t\/[2-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{8}\/?$/.test(uri)) {
    request.uri = TAG_PAGE;
    return request;
  }
  for (var r = 0; r < PITCH_ROUTES.length; r++) {
    var m = uri.match(PITCH_ROUTES[r][0]);
    if (m) {
      request.uri = PITCH_ROUTES[r][1];
      request.querystring.pitch = { value: m[1] };
      return request;
    }
  }
  if (uri.endsWith("/")) request.uri = uri + "index.html";
  else if (uri.split("/").pop().indexOf(".") === -1)
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: { location: { value: uri + "/" + (query ? "?" + query : "") } },
    };
  return request;
}
