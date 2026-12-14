// The social release's switches (Throwing Wood 2.1; docs/VERSIONS.md "/versions.json",
// `social`): which of its parts this page shows. Each part is built dark and is on only
// when the site's own /versions.json says exactly `true` for it (SOCIAL in
// src/site/versions.mjs); anything else is off: no answer, not JSON, another schema, a
// value that is not true. The web reads nothing else in that file.
//
//   startSocial()            once, as the page starts: one GET of /versions.json
//                            ({ keep: false } in the embed: the answer is not kept)
//   await socialReady()      the answer (or off), never a rejection
//   socialOn("accounts")     true once the file has said so (or a local test asked
//                            for it); before the answer is in, what this device last
//                            saw (kept with the game's prefs), so an installed game
//                            opened offline keeps its parts; a device never told is off
//
// On 127.0.0.1 and localhost alone, `?social=accounts,pitches` turns the named parts on
// for a test, whatever the file says (the game's other test hooks have the same rule:
// src/main.js `testing`). Only the names in SOCIAL_NAMES count.
import { SOCIAL_NAMES, VERSIONS_SCHEMA } from "../site/versions.mjs";
import { prefs } from "../game/prefs.js";

const KEY = "social";

export const SOCIAL_URL = "/versions.json";
// a slow answer is no answer: a part waits at most this long to show
export const SOCIAL_TIMEOUT_MS = 4000;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

// The parts this device last heard were on: only names in SOCIAL_NAMES, only exact trues.
function remembered() {
  const kept = prefs.get(KEY, null);
  const on = {};
  if (kept && typeof kept === "object" && !Array.isArray(kept))
    for (const name of SOCIAL_NAMES) if (kept[name] === true) on[name] = true;
  return on;
}

let fromFile = remembered();
let forced = new Set();
let ready = null;

// The parts a file turns on: each SOCIAL_NAMES name whose value is exactly true, from a
// file whose schema this page knows. Anything else is {}.
export function readSocial(file) {
  const on = {};
  if (!file || typeof file !== "object" || file.schema !== VERSIONS_SCHEMA)
    return on;
  const s = file.social;
  if (!s || typeof s !== "object" || Array.isArray(s)) return on;
  for (const name of SOCIAL_NAMES) if (s[name] === true) on[name] = true;
  return on;
}

// The parts a local test asks for with ?social=a,b (127.0.0.1 and localhost only).
export function forcedSocial(search = "", hostname = "") {
  if (!LOCAL_HOSTS.has(hostname)) return new Set();
  const asked = new URLSearchParams(search).get("social");
  if (!asked) return new Set();
  return new Set(
    asked
      .split(",")
      .map((s) => s.trim())
      .filter((s) => SOCIAL_NAMES.includes(s)),
  );
}

export function socialOn(name) {
  return forced.has(name) || fromFile[name] === true;
}

// Starts the one ask (again only after resetSocial). Resolves the parts that are on.
export function startSocial({
  fetch = globalThis.fetch,
  url = SOCIAL_URL,
  timeoutMs = SOCIAL_TIMEOUT_MS,
  search = globalThis.location?.search ?? "",
  hostname = globalThis.location?.hostname ?? "",
  // false in the embed, which keeps nothing in another site's frame
  keep = true,
} = {}) {
  if (ready) return ready;
  forced = forcedSocial(search, hostname);
  ready = (async () => {
    if (typeof fetch !== "function") return fromFile;
    const ctl =
      typeof AbortController === "function" ? new AbortController() : null;
    const timer = setTimeout(() => ctl?.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        cache: "no-store",
        credentials: "omit",
        signal: ctl?.signal,
      });
      if (res.ok) {
        fromFile = readSocial(await res.json());
        if (keep) prefs.set(KEY, fromFile);
      }
    } catch {
      // offline, slow or not JSON: what the device last saw stays
    } finally {
      clearTimeout(timer);
    }
    return fromFile;
  })();
  return ready;
}

// The answer, once it is in (or every part off when the page never asked).
export const socialReady = () => ready ?? Promise.resolve(fromFile);

// For tests: forget the answer.
export function resetSocial() {
  fromFile = remembered();
  forced = new Set();
  ready = null;
}
