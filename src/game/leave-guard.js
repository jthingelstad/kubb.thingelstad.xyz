// Closing the tab, or reloading it, in the middle of a match asks first (the owner,
// 2026-12-05): the browser's own "Leave site?" dialog, in its own words, through
// `beforeunload`. Only while this page's person plays a match that is not over: a solo
// match against the computer or a seat on a shared pitch. Never on home, practice, the
// lobby, a finished match, watching the computer, a watcher's seat or a replay.
//
// A way out the player chose in the game (HOME, RELOAD, the other role's link) goes
// through `leave`, `reload` or `goTo` here and is never asked twice.

let chosen = false;

// The match this page's person plays is under way. `game` is src/game/game.js's Game.
export function inPlay(game) {
  if (!game || game.mode !== "match" || game.scenery || game.driver)
    return false;
  if (game.observing || game.unattended) return false;
  if (!(game.seat?.sides?.length > 0)) return false;
  const n = game.need;
  return !!n && n.kind !== "over";
}

// Ask before the page goes while `live()` holds. The listener is on the page only while
// it holds (checked each frame, and each second while the tab is hidden): a page with a
// `beforeunload` listener loses the back-forward cache, and a page going away mid-send
// keeps a record's request alive, which then lands twice (tests/game/client.test.mjs "a
// record still on its way"). Returns a function that stops asking.
export function guardLeave(live, target = globalThis.window) {
  if (!target?.addEventListener) return () => {};
  let on = false;
  let stopped = false;
  const onLeave = (e) => {
    if (chosen || !live()) return;
    e.preventDefault();
    // older Chromium and Safari ask only when returnValue is set
    e.returnValue = "";
  };
  const sync = () => {
    const want = !stopped && live();
    if (want === on) return;
    on = want;
    if (on) target.addEventListener("beforeunload", onLeave);
    else target.removeEventListener("beforeunload", onLeave);
  };
  const raf = target.requestAnimationFrame?.bind(target);
  const frame = () => {
    if (stopped) return;
    sync();
    raf(frame);
  };
  if (raf) raf(frame);
  const timer = target.setInterval?.(sync, 1000);
  // back from the back-forward cache: the page is live again
  const onShow = () => {
    chosen = false;
    sync();
  };
  target.addEventListener("pageshow", onShow);
  sync();
  return () => {
    stopped = true;
    sync();
    if (timer != null) target.clearInterval(timer);
    target.removeEventListener("pageshow", onShow);
  };
}

// The player chose to go: the next unload is not asked about.
export function leave() {
  chosen = true;
}

export function reload() {
  leave();
  location.reload();
}

export function goTo(url) {
  leave();
  location.href = url;
}

// tests
export function resetLeave() {
  chosen = false;
}
