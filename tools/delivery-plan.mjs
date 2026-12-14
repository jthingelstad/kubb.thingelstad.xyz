// How each published file is typed and cached. Pure, so tests can hold it.
import { createHash } from "node:crypto";
import path from "node:path";

export const associationKey = ".well-known/apple-app-site-association";

export function contentType(key) {
  return key === associationKey ? "application/json" : mime[path.extname(key)];
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  // the installed game's manifest (src/site/pwa.mjs)
  ".webmanifest": "application/manifest+json",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  // the gameplay clips on the reading pages (public/landing/video/)
  ".mp4": "video/mp4",
  // Browsers refuse to stream-compile WebAssembly served as anything else.
  ".wasm": "application/wasm",
};

const PAGE = "public, max-age=0, s-maxage=60, must-revalidate";
const HASHED = "public, max-age=31536000, immutable";
// version.json says which release is deployed now (src/net/freshness.js): no
// browser or CloudFront copy (the cache policy's MinTTL is 0, so CloudFront
// keeps nothing an origin marks no-store).
const NEVER = "no-store, max-age=0";

// Published last, after every page, so no browser is told of a release whose
// pages are not up yet (tools/deploy.mjs).
// sw.js (the installed game's worker, src/site/pwa.mjs) goes with them: a browser that
// finds the new worker caches the new pages, and the worker refuses an older one.
export const MARKERS = ["sw.js", "revision.json", "version.json"];

// versions.json says what is current for the apps (docs/VERSIONS.md): briefly, so a
// change reaches them within minutes and a launch rarely waits on the origin.
// names-words.json (the newest engine's name words, docs/VERSIONS.md) the same, so a
// deploy's new words reach an app's checks within minutes, and look.json (the served look)
// so a recolouring reaches them as soon, and hollers.json (the hollers' list) likewise.
const BRIEF = "public, max-age=300, s-maxage=60";

export function cacheControl(key) {
  if (key === "version.json" || key === associationKey) return NEVER;
  if (
    key === "versions.json" ||
    key === "names-words.json" ||
    key === "look.json" ||
    key === "hollers.json" ||
    key === "badges.json"
  )
    return BRIEF;
  // The build puts a content hash in every name under assets/.
  if (key.startsWith("assets/")) return HASHED;
  // The emote catalog changes when an emote is added: clients see it within minutes.
  if (key === "art/emotes/catalog.json") return BRIEF;
  // Emote animations and stills carry their content hash in their names (docs/EMOTES.md).
  if (
    /^art\/emotes\/(animations|stills)\/[a-z0-9-]+\.[0-9a-f]{12}\.png$/.test(
      key,
    )
  )
    return HASHED;
  if (key.startsWith("fonts/") || key.startsWith("shared/fonts/"))
    return "public, max-age=2592000";
  // sw.js (the installed game's worker, src/site/pwa.mjs) is a .js: a page's, so the
  // browser finds a deploy's new worker on its next visit
  if (
    [".html", ".txt", ".xml", ".css", ".js", ".webmanifest"].includes(
      path.extname(key),
    ) ||
    key === "revision.json"
  )
    return PAGE;
  // Art and sounds can be remade under the same name.
  return "public, max-age=86400";
}

export function publicationOrder(files) {
  return [...files].sort(
    (a, b) =>
      Number(a.endsWith(".html")) - Number(b.endsWith(".html")) ||
      a.localeCompare(b),
  );
}

// Stored as built, never pre-compressed: CloudFront compresses per request.
export function prepareObject(key, bytes) {
  if (
    key.startsWith("/") ||
    key.split("/").includes("..") ||
    key.includes("\\")
  )
    throw new Error(`Unsafe public key: ${key}`);
  // reels/ is the reel function's (docs/REEL.md): a deploy never writes there
  if (key.startsWith("reels/"))
    throw new Error(`reels/ belongs to the reel function: ${key}`);
  const type = contentType(key);
  if (!type) throw new Error(`No MIME type for ${key}`);
  return {
    Body: bytes,
    ContentType: type,
    CacheControl: cacheControl(key),
    Metadata: { sha256: createHash("sha256").update(bytes).digest("hex") },
  };
}
