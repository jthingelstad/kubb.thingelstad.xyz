// The game's service worker (docs/CLIENT.md "Installed and offline"): what lets
// play.throwingwood.com be installed and play with no network. tools/build.mjs writes
// it to dist/sw.js with BUILD filled in (src/site/pwa.mjs swSource); public/js/pwa.js
// registers it, on the game's host only.
//
// One cache per build, "kubb-<version>", filled whole at install with the game's
// pages and every file they load (BUILD.pages, BUILD.files), so a device offline
// always has one build's pages beside that build's own client, engine and sounds.
// Every deploy writes a new sw.js (its version is a hash of what it caches); the
// browser installs it on the next visit, it takes over at once, and the older
// caches are deleted. An old hashed asset stays published (tools/deploy.mjs), so a
// page still open on the older build keeps loading what it asks for.
//
//   a page (a navigation)   the network first, so a device online always gets the
//                           deployed game; the cached page when the network fails or
//                           is slower than BUILD.networkMs. /p/<code> is the pitch
//                           page; solo and watch play offline, a shared pitch says
//                           it needs the internet (src/main.js).
//   a cached file           from the cache
//   an emote's art          from ART_CACHE, kept across deploys
//   anything else           the network (the api, the pitch server,
//                           version.json for src/net/freshness.js, this file)
const BUILD = /* BUILD */ null;
const CACHE = `kubb-${BUILD.version}`;
const PITCH = /^\/p\/[2-9a-hjkmnp-z]{8,24}\/?$/;
// The emotes' art (docs/EMOTES.md "Kept on the device"): a content-addressed animation,
// sound or still is kept in a cache of its own that outlives deploys, fetched once and
// again only when its art changes (a new name). The page prunes it to what the catalog
// names (src/net/preload.js pruneArt).
const ART_CACHE = "emotes-v1";
const KEPT_ART =
  /^\/art\/emotes\/(animations|sounds|stills)\/[a-z0-9-]+\.[0-9a-f]{12}\.(png|wav)$/;
const NETWORK_ONLY = new Set([
  "/sw.js",
  "/version.json",
  "/versions.json",
  "/revision.json",
]);

// The cached page a navigation falls back to, or null (not one of the game's pages).
function shellFor(path) {
  if (PITCH.test(path) || path === "/pitch/") return "/pitch/";
  if (path === BUILD.launcher || (path === "/play/" && BUILD.launcher === "/"))
    return BUILD.launcher;
  return BUILD.pages.includes(path) ? path : null;
}

// A response a navigation may be answered with: a redirected one may not.
async function plain(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

// The first 16 hex digits of a file's SHA-256, as src/site/pwa.mjs writes them.
async function sum(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(
          [...BUILD.pages, ...BUILD.files].map(async (url) => {
            const response = await fetch(new Request(url, { cache: "reload" }));
            if (!response.ok) throw new Error(`${url}: ${response.status}`);
            // a game page must be this build's (it loads BUILD.main): during a deploy,
            // or before CloudFront's copies are invalidated, an older page can answer,
            // and caching it beside this build's files would break offline play. The
            // install fails and the browser tries again on a later visit. The launcher
            // loads no build's files and may be either.
            if (
              BUILD.pages.includes(url) &&
              url !== BUILD.launcher &&
              !(await response.clone().text()).includes(BUILD.main)
            )
              throw new Error(`${url} is not this build's page`);
            // a file named without a hash must be this build's bytes, or the install
            // fails the same way
            if (
              BUILD.sums?.[url] &&
              (await sum(await response.clone().arrayBuffer())) !==
                BUILD.sums[url]
            )
              throw new Error(`${url} is not this build's file`);
            await cache.put(url, await plain(response));
          }),
        );
      } catch (err) {
        // half a build is no build: the next visit installs it whole
        await caches.delete(CACHE);
        throw err;
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("kubb-") && key !== CACHE) await caches.delete(key);
      if (self.registration.navigationPreload)
        await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

// The words a page outside the cache gets with no network. No script.
const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · Kubb: Throwing Wood</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f0de;color:#16130f;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}a{color:#16130f;font-weight:700}</style></head><body><main><h1>You are offline</h1><p>This page needs the internet.</p><p><a href="/">Play kubb</a></p></main></body></html>`;
const offline = () =>
  new Response(OFFLINE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

async function navigate(event) {
  const url = new URL(event.request.url);
  const shell = shellFor(url.pathname);
  const network = (async () =>
    (await event.preloadResponse) || fetch(event.request))();
  network.catch(() => {}); // a late failure, after the cache answered
  if (!shell) return network.catch(offline);
  let timer;
  const slow = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("slow")), BUILD.networkMs);
  });
  try {
    return await Promise.race([network, slow]);
  } catch {
    const cached = await caches.match(shell, { cacheName: CACHE });
    return cached || network.catch(offline);
  } finally {
    clearTimeout(timer);
  }
}

async function keptArt(request) {
  const cache = await caches.open(ART_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const response = await fetch(request);
  // keeping it is best effort: a full disk or quota still gives the player the art
  if (response.ok && response.type === "basic")
    await cache.put(request, response.clone()).catch(() => {});
  return response;
}

async function cachedFile(request) {
  if (KEPT_ART.test(new URL(request.url).pathname)) return keptArt(request);
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const path = new URL(request.url).pathname;
  if (path.startsWith("/art/")) return artFile(cache, request, path);
  const response = await fetch(request);
  // a hashed asset never changes: kept for this build
  if (response.ok && path.startsWith("/assets/"))
    await cache.put(request, response.clone());
  return response;
}

// An avatar or badge icon (src/ui/art.js) not in the cache: from the network, kept for
// this build (so cache first from then on); with no network, the same picture at any
// size already kept, the install's 128 px avatars first (src/site/pwa.mjs precacheFiles).
const ART_SIZES = ["128", "64", "256", "512"];

async function artFile(cache, request, path) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      return response;
    }
  } catch {
    // offline: the same picture at a size already kept, below
  }
  for (const size of ART_SIZES) {
    const kept = await cache.match(path.replace(/-\d+\.png$/, `-${size}.png`));
    if (kept) return kept;
  }
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || NETWORK_ONLY.has(url.pathname))
    return;
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    return;
  }
  if (request.headers.has("range")) return;
  event.respondWith(cachedFile(request));
});
