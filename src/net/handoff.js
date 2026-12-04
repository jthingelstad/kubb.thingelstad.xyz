// The browser's saved settings, brought from throwingwood.com to the game's own host
// once (the owner, 2026-12-04: "should we have play.throwingwood.com for the game and
// pwa?"). A browser keeps localStorage per origin, so a player who played on
// throwingwood.com would meet play.throwingwood.com with a new name, no settings, no
// kept match and no seat on a pitch in progress. On the game's host, the first time,
// the page frames throwingwood.com/handoff/ out of sight (src/site/handoff.mjs,
// public/js/handoff.js); it posts its own "kubb:" and "kubb." keys to this origin alone,
// and every key this browser does not have here yet is copied in. Both hosts are one
// site, so no browser partitions that frame's storage.
//
// It runs before anything reads prefs (src/main.js), waits at most `waitMs`, and marks
// the browser done whatever the answer, so it never runs again: a browser that has
// played here since, or never played there, loses nothing.
//
// Once every key came across (none refused for a full storage), the page tells the frame
// so ({ kubbHandoff: 1, taken: true }, to throwingwood.com alone), and the frame removes
// its "kubb." keys there: the member id, each pitch's member key and the blind throw's
// salts are this host's now, and throwingwood.com, which no longer runs the game, does not
// keep a second copy beside a third-party script (the security scan of 2026-12-04). Its
// "kubb:" prefs stay. The frame is removed a moment later, so the answer is delivered.

export const HANDOFF_FROM = "https://throwingwood.com";
export const HANDOFF_PATH = "/handoff/";
export const HANDOFF_HOST = "play.throwingwood.com";
// The mark, a prefs key (src/game/prefs.js: "kubb:" and JSON).
export const HANDOFF_DONE = "kubb:handoff";
// The second mark: the old copy on throwingwood.com was told to go. A browser that took
// its keys before that answer existed (web 1.27.0) has the first mark alone, and is
// framed once more, in the background, only to clear the old copy.
export const HANDOFF_CLEARED = "kubb:handoff-cleared";
export const HANDOFF_WAIT_MS = 1500;
// How long the frame stays after the answer, for the page's reply to reach it.
export const HANDOFF_LINGER_MS = 2000;

// The keys a page here keeps: prefs ("kubb:"), the member id, each pitch's member key
// and the blind throw's salt ("kubb.").
export const handedKey = (key) =>
  typeof key === "string" &&
  (key.startsWith("kubb:") || key.startsWith("kubb.")) &&
  key !== HANDOFF_DONE &&
  key !== HANDOFF_CLEARED;

// Copy every handed key `storage` does not have yet; returns how many were copied.
export function takeKeys(storage, keys) {
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return 0;
  let n = 0;
  for (const [key, value] of Object.entries(keys)) {
    if (!handedKey(key) || typeof value !== "string") continue;
    if (storage.getItem(key) !== null) continue;
    try {
      storage.setItem(key, value);
      n++;
    } catch {
      // full: what was copied stays
    }
  }
  return n;
}

// Whether every handed key in `keys` is in `storage` now: only then may the old copy go.
export function tookAll(storage, keys) {
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return false;
  try {
    return Object.entries(keys).every(
      ([key, value]) =>
        !handedKey(key) ||
        typeof value !== "string" ||
        storage.getItem(key) !== null,
    );
  } catch {
    return false;
  }
}

// The browser's localStorage, or null where reading it throws (storage blocked).
function localStore() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// The hand-off itself. Resolves to "elsewhere" (not the game's host), "done" (already
// taken), "offline" (no network: not asked, not marked), "taken" (an answer came) or
// "none" (no answer in time).
export function takeOldStorage({
  host = globalThis.location?.hostname,
  storage,
  doc = globalThis.document,
  win = globalThis.window,
  waitMs = HANDOFF_WAIT_MS,
  lingerMs = HANDOFF_LINGER_MS,
  offline = globalThis.navigator?.onLine === false,
} = {}) {
  if (host !== HANDOFF_HOST || !doc || !win)
    return Promise.resolve("elsewhere");
  // read only here, on the game's host: blocked storage throws on the getter itself
  // offline (the installed game opened with no network): the frame cannot answer, and
  // the mark waits for a visit that can ask
  if (offline) return Promise.resolve("offline");
  if (storage === undefined) storage = localStore();
  if (!storage) return Promise.resolve("elsewhere");
  let done, cleared;
  try {
    done = storage.getItem(HANDOFF_DONE) !== null;
    cleared = storage.getItem(HANDOFF_CLEARED) !== null;
  } catch {
    return Promise.resolve("elsewhere");
  }
  if (done && cleared) return Promise.resolve("done");
  const asking = new Promise((resolve) => {
    const frame = doc.createElement("iframe");
    let timer = null;
    const finish = (how, linger = 0) => {
      win.removeEventListener("message", onMessage);
      clearTimeout(timer);
      if (linger > 0) setTimeout(() => frame.remove(), linger);
      else frame.remove();
      try {
        storage.setItem(HANDOFF_DONE, JSON.stringify(Date.now()));
      } catch {
        // nothing kept: it is asked again next time
      }
      resolve(how);
    };
    const onMessage = (event) => {
      if (event.origin !== HANDOFF_FROM || event.source !== frame.contentWindow)
        return;
      const data = event.data;
      if (!data || data.kubbHandoff !== 1) return;
      takeKeys(storage, data.keys);
      if (tookAll(storage, data.keys)) {
        try {
          event.source.postMessage(
            { kubbHandoff: 1, taken: true },
            HANDOFF_FROM,
          );
          storage.setItem(HANDOFF_CLEARED, JSON.stringify(Date.now()));
        } catch {
          // the old copy stays, and is asked about again next time
        }
        finish("taken", lingerMs);
      } else finish("taken");
    };
    win.addEventListener("message", onMessage);
    frame.src = HANDOFF_FROM + HANDOFF_PATH;
    frame.title = "Settings from throwingwood.com";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText =
      "position:absolute;width:0;height:0;border:0;visibility:hidden";
    timer = setTimeout(() => finish("none"), waitMs);
    doc.body.append(frame);
  });
  // already taken: only the old copy is left to clear, and the page does not wait for it
  return done ? Promise.resolve("done") : asking;
}
