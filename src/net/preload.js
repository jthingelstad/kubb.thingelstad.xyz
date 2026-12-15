// The game's preload (Jamie, 2026-12-15: a progress bar on the loading screen, the
// assets kept on the device and "only re-download when there's a change in art or a new
// emote added"). docs/EMOTES.md "Kept on the device".
//
// At start every game page fetches what a match needs of the emotes, about 15 MB the
// first time: the catalog, the sound index (while the game's sound is on), every still,
// every bubble, the button and the chip icons, and the free eight's animations (and
// their sounds). Progress goes out by bytes as a `kubb:preload` event, which the opening
// (public/js/opening.js) draws as a thin line under its words. Every failure counts as
// done: the game never waits on art.
//
// Then, on Wi-Fi only (`mayFill`), the rest of the animations (and sounds) one at a time,
// so every emote ends up on the device before it is first seen. The service worker keeps
// them all in a cache that outlives deploys (src/sw/service-worker.js ART_CACHE): each
// file is content-addressed, so it is fetched once, and again only when its art changes.
// A new catalog prunes what it no longer names (`pruneArt`).

export const PRELOAD_EVENT = "kubb:preload";
// What the opening reads when it starts after the first events (the latest one).
export const PRELOAD_STATE = "__kubbPreload";
// The bytes a still or a bubble counts before it is fetched (3.6 MB over 72 stills).
export const GUESS_BYTES = 50_000;
// How many files are asked at once while preloading (be kind to our own servers).
export const AT_ONCE = 4;
// The service worker's lasting cache for the emotes' art (src/sw/service-worker.js).
export const ART_CACHE = "emotes-v1";
// A content-addressed emote file: kept for good once fetched.
export const KEPT_ART =
  /^\/art\/emotes\/(animations|sounds|stills)\/[a-z0-9-]+\.[0-9a-f]{12}\.(png|wav)$/;

const uniq = (list) => [...new Set(list.filter(Boolean))];

// What the progress line waits for, as [{ url, bytes, kind }]: every still and bubble,
// the button and chip icons, and the quick ids' animations (with their sounds when
// `sounds` is a Map from the index).
export function readySet(cat, { quick = cat?.free ?? [], sounds = null } = {}) {
  if (!cat) return [];
  const pictures = uniq([
    ...cat.list.map((e) => e.still),
    ...Object.values(cat.shells ?? {}),
    ...Object.values(cat.tierShells ?? {}).flatMap((s) => Object.values(s)),
    cat.button?.url,
    "/art/emotes/chips/inline.png",
    "/art/emotes/chips/counter.png",
  ]);
  const items = pictures.map((url) => ({
    url,
    bytes: GUESS_BYTES,
    kind: "picture",
  }));
  for (const id of quick) {
    const e = cat.byId.get(id);
    if (!e) continue;
    items.push({ id, url: e.anim, bytes: e.bytes || 1_000_000, kind: "anim" });
    const s = sounds?.get(id);
    if (s && s.revision === e.revision)
      items.push({ id, url: s.url, bytes: s.bytes, kind: "sound" });
  }
  return items;
}

// The rest, for the Wi-Fi fill: every other animation, and its sound with `sounds`.
export function restSet(cat, { quick = cat?.free ?? [], sounds = null } = {}) {
  if (!cat) return [];
  const skip = new Set(quick);
  const items = [];
  for (const e of cat.list) {
    if (skip.has(e.id)) continue;
    items.push({ id: e.id, url: e.anim, bytes: e.bytes || 0, kind: "anim" });
    const s = sounds?.get(e.id);
    if (s && s.revision === e.revision)
      items.push({ id: e.id, url: s.url, bytes: s.bytes, kind: "sound" });
  }
  return items;
}

// The Wi-Fi fill may run: Wi-Fi or a cable as the browser says, never with Save-Data;
// where the browser does not say (Safari), only off a phone or tablet. And only with the
// service worker keeping what is fetched, or it is fetched for nothing.
export function mayFill({
  connection = globalThis.navigator?.connection,
  coarse = !!globalThis.matchMedia?.("(pointer: coarse)")?.matches,
  kept = !!globalThis.navigator?.serviceWorker?.controller,
} = {}) {
  if (!kept || connection?.saveData) return false;
  const type = connection?.type;
  if (type) return type === "wifi" || type === "ethernet";
  return !coarse;
}

// Run `items` through `get`, AT_ONCE at a time, calling `progress(done, total)` in bytes
// after each; never rejects.
export async function fetchAll(
  items,
  get,
  progress = () => {},
  atOnce = AT_ONCE,
) {
  const total = items.reduce((n, i) => n + i.bytes, 0);
  let done = 0;
  let next = 0;
  progress(done, total);
  async function worker() {
    while (next < items.length) {
      const item = items[next++];
      try {
        await get(item);
      } catch {
        // counted as done: a missing picture never holds up the game
      }
      done += item.bytes;
      progress(done, total);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, worker),
  );
  return { done, total };
}

// Every kept emote file the catalog and the index no longer name goes (the sounds only
// with an index in hand).
export async function pruneArt(cat, sounds, cacheStorage = globalThis.caches) {
  if (!cat || !cacheStorage) return 0;
  const named = new Set(
    [
      ...cat.list.flatMap((e) => [e.still, e.anim]),
      ...[...(sounds?.values() ?? [])].map((s) => s.url),
    ].map((u) => new URL(u, "https://x").pathname),
  );
  let gone = 0;
  try {
    const cache = await cacheStorage.open(ART_CACHE);
    for (const req of await cache.keys()) {
      const path = new URL(req.url).pathname;
      // with no index (sound off) the kept sounds stay for when it is on
      if (!sounds && path.endsWith(".wav")) continue;
      if (KEPT_ART.test(path) && !named.has(path)) {
        await cache.delete(req);
        gone++;
      }
    }
  } catch {
    // no cache here: nothing kept to prune
  }
  return gone;
}

// The whole preload: `catalog` from src/net/emotes.js. Tells `emit` its progress as
// { done, total, finished }, then fills the rest when `fill` allows. Resolves when the
// ready set is in (the fill goes on behind).
export async function preloadGame({
  catalog,
  sound = true,
  fill = mayFill,
  emit = announce,
  get = plainGet,
  cacheStorage = globalThis.caches,
} = {}) {
  // a small first step for the catalog itself, so the line moves at once
  const head = 60_000;
  emit({ done: 0, total: head, finished: false });
  const cat = await catalog.load();
  const sounds = sound && cat ? await catalog.sounds().catch(() => null) : null;
  const quick = cat?.free ?? [];
  const ready = readySet(cat, { quick, sounds });
  const get1 = (item) =>
    item.kind === "anim"
      ? catalog.blob(cat.byId.get(item.id))
      : item.kind === "sound"
        ? catalog.soundOf(cat.byId.get(item.id))
        : get(item.url);
  const { total } = await fetchAll(ready, get1, (done, all) =>
    emit({ done: head + done, total: head + all, finished: false }),
  );
  emit({ done: head + total, total: head + total, finished: true });
  if (cat) {
    pruneArt(cat, sounds, cacheStorage);
    if (fill())
      fetchAll(
        restSet(cat, { quick, sounds }),
        (i) => get(i.url),
        undefined,
        1,
      );
  }
  return cat;
}

async function plainGet(url) {
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) throw new Error(String(res.status));
  await res.arrayBuffer();
}

function announce(state) {
  globalThis[PRELOAD_STATE] = state;
  globalThis.dispatchEvent?.(new CustomEvent(PRELOAD_EVENT, { detail: state }));
}
