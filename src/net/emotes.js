// Emotes on the web (Throwing Wood 3.0; Jamie, 2026-12-14; docs/EMOTES.md): short
// animated reactions a signed-in player or watcher sends from the pitch, bought with
// chips in the shop on the profile. They replace the Holler. This file is the part with
// no drawing: the catalog and its art, the account's calls, the switch, and the rules
// the picker, the shop, the pitch and the replay share. src/ui/emotes.js draws them.
//
//   emotesOn()                 the switch (socialOn("emotes")), or an account the chips
//                              answer said may see them first (`preview`, remembered)
//   notePreview(chipsAnswer)   remember what the chips answer said (null: signed out)
//   onEmotesGate(fn)           fn() when emotesOn() changes; returns the unsubscribe
//   emotesBought(id)           the shop bought one: onEmotesBought(fn) hears it (a pitch
//                              in this page then asks for a new card and joins again)
//   emotesFavSaved(mine)       the shop saved favorites: onEmotesFavSaved(fn) hears the
//                              answer (a pitch in this page updates its picker)
//   readCatalog(json, url)     a served catalog as the client uses it, or null
//   readSoundIndex(json, cat, url)  the catalog's sound index, checked: Map id -> sound
//   emoteCatalog()             the page's one catalog: load(), current(), art(emote),
//                              soundOf(emote), prefetch(ids, { sounds })
//   emotesApi({ base })        mine(), buy(id), setFav(ids): API.md "Emotes"
//   quickEight(cat, mine)      the favorites: the picker's eight, the collection's top
//   collectionOrder(cat, mine) { fav, rest }: the collection's two grids
//   marketOrder(cat, mine)     [{ tier, ids }]: the market's groups, not owned
//   toggleFav(fav, id, owned)  a tap in the collection: { fav, full }
//   placeOf(by, near)          "near", "far" or "crowd" for a sender's side
//   replayEmoteDelayMs(d, x)   an emote's wait in a replay at speed x
//   topUsed(list, cat)         Most used: at most three { emote, count }
import { apiCall, ApiError } from "./api.js";
import { reads } from "./read-cache.js";
import { socialOn } from "./social.js";
import { chipsApi } from "./chips.js";
import { prefs } from "../game/prefs.js";

export const EMOTES_URL = "/art/emotes/catalog.json";
export const EMOTES_SCHEMA = 1;
// the sounds (art/emotes/README.md "Emote sound standard"): an index beside the catalog,
// at this address relative to it, whose WAVs are content-addressed like the animations
export const SOUNDS_INDEX = "sound-index.json";
export const SOUNDS_SCHEMA = 1;

export const emoteTune = {
  playMs: 2500, // an emote plays this long, once (the catalog's playback says the same)
  cooldownMs: 2000, // the button rests after a send: the pitch takes one every 2 s
  replayCapMs: 3000, // a replay waits at most this long for an emote
  kept: 300, // a match keeps at most this many (the pitch's emotesKept)
  quick: 8, // the picker: the favorites, 4 by 2
  favMax: 8, // favorites, at most
  top: 3, // Most used
};

const ID = /^[a-z0-9-]{1,40}$/;
const TIERS = new Set(["beginner", "club", "pro"]);
const REVISION = /^[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

// An asset's path on this site, resolved against the file that names it (the catalog,
// the sound index), or null for anything that is not a plain relative path.
const assetPath = (path, url) =>
  typeof path === "string" && path && !/^[a-z]+:|^\/\/|\.\./i.test(path)
    ? new URL(path, new URL(url, "http://x/")).pathname
    : null;

// ---------- the switch ----------

const PREVIEW_KEY = "emotesPreview";
const gate = new Set();
let wasOn = null;

export function emotesOn() {
  return socialOn("emotes") || prefs.get(PREVIEW_KEY, false) === true;
}

function told() {
  const on = emotesOn();
  if (on === wasOn) return;
  wasOn = on;
  for (const fn of gate) {
    try {
      fn(on);
    } catch (err) {
      console.error(err);
    }
  }
}

// The chips answer (src/net/chips.js mine()) says whether this account sees chips, and
// so emotes, before the switch is on. null is signed out: no preview.
export function notePreview(answer) {
  if (answer === undefined) return;
  const on = !!answer && typeof answer === "object" && answer.preview === true;
  if ((prefs.get(PREVIEW_KEY, false) === true) !== on)
    prefs.set(PREVIEW_KEY, on);
  told();
}

export function onEmotesGate(fn) {
  if (wasOn === null) wasOn = emotesOn();
  gate.add(fn);
  return () => gate.delete(fn);
}

// An emote bought in the shop: a pitch open in this page asks for a new card (the card
// carries what the player owns) and joins again.
const boughtHeard = new Set();
export function emotesBought(id = null) {
  for (const fn of boughtHeard) {
    try {
      fn(id);
    } catch (err) {
      console.error(err);
    }
  }
}
export function onEmotesBought(fn) {
  boughtHeard.add(fn);
  return () => boughtHeard.delete(fn);
}

// The favorites saved in the shop: a pitch open in this page takes the answer for its
// picker (the quick eight), with no new card (favorites are not on it).
const favHeard = new Set();
export function emotesFavSaved(mine) {
  for (const fn of favHeard) {
    try {
      fn(mine);
    } catch (err) {
      console.error(err);
    }
  }
}
export function onEmotesFavSaved(fn) {
  favHeard.add(fn);
  return () => favHeard.delete(fn);
}

// Ask the chips answer once, for the preview (a page in a match: the pitch learns
// whether to show emotes before the switch is on). Never rejects.
export async function learnPreview({ base, fetch = globalThis.fetch } = {}) {
  if (!base) return emotesOn();
  try {
    notePreview(await chipsApi({ base, fetch }).mine());
  } catch {
    // no answer: what was remembered stays
  }
  return emotesOn();
}

// ---------- the catalog ----------

// The served catalog as this page uses it: each emote with its art's full addresses,
// the bubbles and the button. shells.list is the tail-free bubble every list of emotes
// draws under each still (`bubbleShells.collection`); a catalog without it gives the
// crowd's, so a still is never shown on nothing. tierShells holds the same four for each
// tier the catalog's `bubbleShellsByTier` names (Club and Pro have their own outline),
// each missing one taken from the plain set. null for anything this page cannot read
// (another schemaVersion, no emotes). An emote whose fields are not right is left out.
export function readCatalog(json, url = EMOTES_URL) {
  if (!json || typeof json !== "object" || json.schemaVersion !== EMOTES_SCHEMA)
    return null;
  if (!Array.isArray(json.emotes)) return null;
  const at = (path) => assetPath(path, url);
  const list = [];
  const byId = new Map();
  for (const e of json.emotes) {
    if (!e || typeof e !== "object" || !ID.test(e.id ?? "")) continue;
    if (byId.has(e.id) || !Number.isSafeInteger(e.n) || e.n < 1) continue;
    const still = at(e.still);
    const anim = at(e.asset);
    if (!still || !anim) continue;
    const flag = e.collection === "country-flags";
    const emote = Object.freeze({
      id: e.id,
      n: e.n,
      name: typeof e.name === "string" && e.name ? e.name : e.id,
      tier: TIERS.has(e.tier) ? e.tier : null,
      flag,
      free: e.defaultAvailable === true,
      still,
      anim,
      // the animation's revision, which its sound must have been made for
      revision: REVISION.test(e.revision ?? "") ? e.revision : null,
      ms:
        Number.isFinite(e.durationMs) && e.durationMs > 0
          ? Math.min(e.durationMs, 10000)
          : emoteTune.playMs,
    });
    list.push(emote);
    byId.set(e.id, emote);
  }
  if (!list.length) return null;
  const shells = json.bubbleShells ?? {};
  const shellsOf = (set, base = {}) => {
    const crowd = at(set?.spectator) ?? base.crowd ?? null;
    return {
      far: at(set?.opponent) ?? base.far ?? null,
      near: at(set?.you) ?? base.near ?? null,
      crowd,
      list: at(set?.collection) ?? base.list ?? crowd,
    };
  };
  const plain = shellsOf(shells);
  const byTier = json.bubbleShellsByTier ?? {};
  const tierShells = {};
  for (const tier of TIERS)
    if (byTier[tier] && typeof byTier[tier] === "object")
      tierShells[tier] = Object.freeze(shellsOf(byTier[tier], plain));
  const rect = json.bubbleRect ?? {};
  const board = json.artboard ?? {};
  return Object.freeze({
    revision:
      typeof json.catalogRevision === "string" ? json.catalogRevision : "",
    // the sound index's address (SOUNDS_INDEX, relative to the catalog)
    soundIndex: at(SOUNDS_INDEX),
    list,
    byId,
    free: list.filter((e) => e.free).map((e) => e.id),
    shells: plain,
    tierShells: Object.freeze(tierShells),
    board: {
      width: Number(board.width) || 164,
      height: Number(board.height) || 124,
    },
    rect: {
      x: Number(rect.x) || 0,
      y: Number(rect.y) || 0,
      width: Number(rect.width) || 0,
      height: Number(rect.height) || 0,
    },
    button: {
      url: at(json.button?.asset),
      name:
        typeof json.button?.accessibleName === "string"
          ? json.button.accessibleName
          : "Emotes",
      width: (Number(json.button?.width) || 120) / (json.button?.scale || 3),
      height: (Number(json.button?.height) || 108) / (json.button?.scale || 3),
    },
    playMs:
      Number.isFinite(json.playback?.durationMs) && json.playback.durationMs > 0
        ? json.playback.durationMs
        : emoteTune.playMs,
  });
}

// The catalog's sound index as this page uses it (art/emotes/README.md "Emote sound
// standard", docs/EMOTES.md "Sound"): Map id -> { id, url, sha256, bytes, revision },
// only for sounds made for this catalog revision (catalogRevision) and for the animation
// the catalog names now (animationRevision against the emote's revision), each a
// content-addressed WAV. null when the index is for another catalog revision, another
// schemaVersion or another format: every emote is then silent. An entry that is not
// right is left out (that emote is silent); an id the catalog does not have is ignored.
export function readSoundIndex(json, cat, url = null) {
  if (!cat || !json || typeof json !== "object") return null;
  if (json.schemaVersion !== SOUNDS_SCHEMA) return null;
  if (typeof json.catalogRevision !== "string" || !cat.revision) return null;
  if (json.catalogRevision !== cat.revision) return null;
  if (json.format !== undefined && json.format !== "wav") return null;
  if (!json.emotes || typeof json.emotes !== "object") return null;
  const base = url ?? cat.soundIndex ?? EMOTES_URL;
  const map = new Map();
  for (const [id, s] of Object.entries(json.emotes)) {
    const e = cat.byId?.get(id);
    if (!e || !s || typeof s !== "object") continue;
    if (!e.revision || s.animationRevision !== e.revision) continue;
    const path = assetPath(s.asset, base);
    if (!path || !/\/[a-z0-9-]+\.[0-9a-f]{12}\.wav$/.test(path)) continue;
    if (!SHA256.test(s.sha256 ?? "")) continue;
    if (!s.sha256.startsWith(path.split(".").at(-2))) continue;
    if (!Number.isSafeInteger(s.byteLength) || s.byteLength <= 44) continue;
    if (s.byteLength > 4_000_000) continue;
    map.set(
      id,
      Object.freeze({
        id,
        url: path,
        sha256: s.sha256,
        bytes: s.byteLength,
        revision: e.revision,
      }),
    );
  }
  return map;
}

// The SHA-256 of bytes as hex (Web Crypto; rejects where there is none, so the sound is
// not played unchecked)
async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// The page's catalog: fetched on first need, the last good one kept when a later ask
// fails or says something this page cannot read. Art: the still is shown at once by
// its address; the animation is fetched once and kept as a Blob, and each play gets an
// address of its own (an APNG plays once from its first frame each time it is a new
// image), so a second play never fetches it again. Sounds: the index is fetched on the
// first sound asked for (again for a newer catalog), and each sound's bytes once,
// checked against it (length and sha256) and kept, as the animation is.
export function createEmoteCatalog({
  url = EMOTES_URL,
  fetch = globalThis.fetch,
  makeUrl = (blob) => URL.createObjectURL(blob),
} = {}) {
  let good = null;
  let asking = null;
  const kept = new Map(); // animation URL -> Promise<Blob|null>
  const heard = new Map(); // id -> Promise<ArrayBuffer|null>, a sound's checked bytes
  let index = null; // { revision, map }: the sound index read for that catalog
  let indexAsk = null;

  function load({ again = false } = {}) {
    if (good && !again) return Promise.resolve(good);
    if (asking) return asking;
    asking = (async () => {
      try {
        if (typeof fetch !== "function") return good;
        const res = await fetch(url, { credentials: "omit" });
        if (!res.ok) return good;
        const next = readCatalog(await res.json(), url);
        if (next) {
          if (
            good &&
            (good.revision !== next.revision ||
              good.soundIndex !== next.soundIndex)
          ) {
            kept.clear();
            heard.clear();
            index = null;
            indexAsk = null;
          }
          good = next;
        }
      } catch {
        // offline or not JSON: the last good one stays
      } finally {
        asking = null;
      }
      return good;
    })();
    return asking;
  }

  // The animation's Blob, fetched once (null when it cannot be had: the still stays)
  function blobOf(emote) {
    if (!emote) return Promise.resolve(null);
    let p = kept.get(emote.anim);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(emote.anim, { credentials: "omit" });
          if (!res.ok) throw new Error(String(res.status));
          return await res.blob();
        } catch {
          if (kept.get(emote.anim) === p) kept.delete(emote.anim); // asked again next time
          return null;
        }
      })();
      kept.set(emote.anim, p);
    }
    return p;
  }

  // The sound index for the catalog in hand: its Map, or null when it does not fit the
  // catalog (remembered for that revision). Rejects when it could not be fetched, so a
  // later sound asks again.
  function soundIndex() {
    const cat = good;
    if (!cat?.soundIndex) return Promise.resolve(null);
    if (index?.revision === cat.revision) return Promise.resolve(index.map);
    if (indexAsk) return indexAsk;
    indexAsk = (async () => {
      try {
        const res = await fetch(cat.soundIndex, { credentials: "omit" });
        if (!res.ok) throw new Error(String(res.status));
        const map = readSoundIndex(await res.json(), cat, cat.soundIndex);
        if (good === cat) index = { revision: cat.revision, map };
        return map;
      } finally {
        if (
          good?.revision === cat.revision &&
          good?.soundIndex === cat.soundIndex
        )
          indexAsk = null;
      }
    })();
    return indexAsk;
  }

  // A sound's bytes, fetched once and checked against the index (null: no sound for it,
  // or it failed, and the emote is silent; a failed fetch is asked again next time)
  function soundOf(emote) {
    if (!emote) return Promise.resolve(null);
    // kept by the animation it was made for: a newer catalog's redraw asks again
    const key = `${emote.id}.${emote.revision}`;
    let p = heard.get(key);
    if (!p) {
      p = (async () => {
        const s = (await soundIndex())?.get(emote.id);
        if (!s || s.revision !== emote.revision) return null;
        const res = await fetch(s.url, { credentials: "omit" });
        if (!res.ok) throw new Error(String(res.status));
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength !== s.bytes) throw new Error("length");
        if ((await sha256Hex(bytes)) !== s.sha256) throw new Error("sha256");
        return bytes;
      })().catch(() => {
        if (heard.get(key) === p) heard.delete(key); // asked again next time
        return null;
      });
      heard.set(key, p);
    }
    return p;
  }

  return {
    load,
    current: () => good,
    // Promise<Blob|null>: the animation, fetched once (the preload, src/net/preload.js)
    blob: blobOf,
    // Promise<Map|null>: the sound index read against the catalog held now
    sounds: soundIndex,
    // Promise<ArrayBuffer|null>: the sound's checked bytes (decoded by the player)
    soundOf,
    // { still, anim: Promise<url|null> }: a fresh address for this play
    art(emote) {
      return {
        still: emote.still,
        anim: blobOf(emote).then((b) => (b ? makeUrl(b) : null)),
      };
    },
    // the player's own quick eight, fetched ahead (only these: each is large), with
    // their sounds while the game's sound is on
    prefetch(ids, { sounds = false } = {}) {
      if (!good) return;
      for (const id of ids ?? []) {
        const e = good.byId.get(id);
        if (!e) continue;
        blobOf(e);
        if (sounds) soundOf(e);
      }
    },
    has: (id) => kept.has(good?.byId.get(id)?.anim),
  };
}

let shared = null;
export function emoteCatalog() {
  shared ??= createEmoteCatalog();
  return shared;
}

// ---------- the account's calls (backend/api/API.md "Emotes") ----------

export function emotesApi({ base, fetch = globalThis.fetch }) {
  const call = (path, opts = {}) =>
    apiCall({
      base,
      call: path,
      fetch,
      credentials: "same-origin",
      ...opts,
    });
  return {
    // { catalogRevision, owned, fav, prices, balance, used }, or null signed out
    // { cached: true, onFresh }: the kept answer at once (src/net/read-cache.js)
    async mine({ cached = false, onFresh = null, cache = reads() } = {}) {
      const ask = async () => {
        try {
          return await call("account/emotes");
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account/emotes", ask, { onFresh, wait: !cached });
    },
    // { bought, ...mine }; rejects chips (409), chips-off (403), bad-emote (400)
    buy: (id) => call("account/emotes/buy", { method: "POST", body: { id } }),
    // the mine answer; rejects bad-fav (400)
    setFav: (fav) =>
      call("account/emotes/fav", { method: "PUT", body: { fav } }),
  };
}

// ---------- the rules ----------

// What the account answer says, read against this catalog: only ids it knows.
export function mineOf(cat, mine) {
  const known = (id) => !!cat?.byId.has(id);
  const owned = new Set(
    (Array.isArray(mine?.owned) ? mine.owned : []).filter(known),
  );
  // the free eight are every account's, whatever the answer says
  for (const id of cat?.free ?? []) owned.add(id);
  const fav = [];
  for (const id of Array.isArray(mine?.fav) ? mine.fav : [])
    if (owned.has(id) && !fav.includes(id) && fav.length < emoteTune.favMax)
      fav.push(id);
  const used = {};
  const u = mine?.used && typeof mine.used === "object" ? mine.used : {};
  for (const [id, n] of Object.entries(u))
    if (known(id) && Number.isSafeInteger(n) && n > 0) used[id] = n;
  return { owned, fav, used };
}

// The favorites: what the picker shows in a match and the collection's top grid, in
// their order. Until the player chooses any they are the free eight, so the picker
// is never empty and the collection starts from what the picker shows.
export function quickEight(cat, mine) {
  const m = mineOf(cat, mine);
  return (m.fav.length ? m.fav : (cat?.free ?? [])).slice(0, emoteTune.quick);
}

// The collection: the favorites, then every other emote the player owns in the
// catalog's order (the favorites are not repeated).
export function collectionOrder(cat, mine) {
  if (!cat) return { fav: [], rest: [] };
  const m = mineOf(cat, mine);
  const fav = quickEight(cat, mine);
  const rest = cat.list
    .filter((e) => m.owned.has(e.id) && !fav.includes(e.id))
    .map((e) => e.id);
  return { fav, rest };
}

export const MARKET_TIERS = ["beginner", "club", "pro", "flags"];

// The market: every emote the player does not own, in groups by price (Beginner,
// Club, Pro, then Flags), each in the catalog's order; a group with none is left out.
export function marketOrder(cat, mine) {
  if (!cat) return [];
  const m = mineOf(cat, mine);
  const tierOf = (e) => (e.flag ? "flags" : e.tier);
  return MARKET_TIERS.map((tier) => ({
    tier,
    ids: cat.list
      .filter((e) => !m.owned.has(e.id) && tierOf(e) === tier)
      .map((e) => e.id),
  })).filter((g) => g.ids.length);
}

// A tap in the collection: on adds the emote at the end (at most eight), off takes it
// out. full: it was not added, eight are chosen already. fav is quickEight's list, so
// the first tap starts from the free eight the picker showed.
export function toggleFav(fav, id, owned) {
  const list = (Array.isArray(fav) ? fav : []).slice(0, emoteTune.favMax);
  if (list.includes(id))
    return { fav: list.filter((x) => x !== id), full: false };
  if (!owned?.has?.(id)) return { fav: list, full: false };
  if (list.length >= emoteTune.favMax) return { fav: list, full: true };
  return { fav: [...list, id], full: false };
}

// Where an emote plays: a watcher's ("w") in the crowd's bubble; a player's on the near
// side when it is the side at the bottom of this view, else the far.
export function placeOf(by, near) {
  if (by !== "A" && by !== "B") return "crowd";
  return by === near ? "near" : "far";
}

// A kept emote's wait in a replay, from when its action has played: its own delay at
// the replay's speed, never more than 3 seconds.
export function replayEmoteDelayMs(d, speed = 1) {
  const ms = Number.isFinite(d) && d > 0 ? d : 0;
  const x = Number.isFinite(speed) && speed > 0 ? speed : 1;
  return Math.min(ms / x, emoteTune.replayCapMs);
}

// A replay answer's emotes, checked: known ids, in the order they were sent.
export function replayEmotes(list, cat) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    if (!Number.isSafeInteger(e.s) || e.s < 0) continue;
    if (cat && !cat.byId.has(e.id)) continue;
    if (!cat && !ID.test(e.id ?? "")) continue;
    out.push({
      s: e.s,
      d: Number.isFinite(e.d) && e.d > 0 ? e.d : 0,
      by: e.by === "A" || e.by === "B" ? e.by : "w",
      id: e.id,
    });
  }
  return out;
}

// Most used: [{ id, count }] from the api (a profile, a pitch), known ids with a count,
// at most three, most first.
export function topUsed(list, cat) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (x) =>
        x &&
        Number.isSafeInteger(x.count) &&
        x.count > 0 &&
        (cat ? cat.byId.has(x.id) : ID.test(x.id ?? "")),
    )
    .sort((a, b) => b.count - a.count)
    .slice(0, emoteTune.top)
    .map((x) => ({
      id: x.id,
      count: x.count,
      emote: cat?.byId.get(x.id) ?? null,
    }));
}
