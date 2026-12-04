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

export const HANDOFF_FROM = "https://throwingwood.com";
export const HANDOFF_PATH = "/handoff/";
export const HANDOFF_HOST = "play.throwingwood.com";
// The mark, a prefs key (src/game/prefs.js: "kubb:" and JSON).
export const HANDOFF_DONE = "kubb:handoff";
export const HANDOFF_WAIT_MS = 1500;

// The keys a page here keeps: prefs ("kubb:"), the member id, each pitch's member key
// and the blind throw's salt ("kubb.").
export const handedKey = (key) =>
  typeof key === "string" &&
  (key.startsWith("kubb:") || key.startsWith("kubb.")) &&
  key !== HANDOFF_DONE;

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

// The browser's localStorage, or null where reading it throws (storage blocked).
function localStore() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// The hand-off itself. Resolves to "elsewhere" (not the game's host), "done" (already
// taken), "taken" (an answer came) or "none" (no answer in time).
export function takeOldStorage({
  host = globalThis.location?.hostname,
  storage,
  doc = globalThis.document,
  win = globalThis.window,
  waitMs = HANDOFF_WAIT_MS,
} = {}) {
  if (host !== HANDOFF_HOST || !doc || !win)
    return Promise.resolve("elsewhere");
  // read only here, on the game's host: blocked storage throws on the getter itself
  if (storage === undefined) storage = localStore();
  if (!storage) return Promise.resolve("elsewhere");
  try {
    if (storage.getItem(HANDOFF_DONE) !== null) return Promise.resolve("done");
  } catch {
    return Promise.resolve("elsewhere");
  }
  return new Promise((resolve) => {
    const frame = doc.createElement("iframe");
    let timer = null;
    const finish = (how) => {
      win.removeEventListener("message", onMessage);
      clearTimeout(timer);
      frame.remove();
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
      finish("taken");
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
}
