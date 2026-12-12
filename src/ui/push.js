// Push navigation (Jamie, 2026-12-11: "The ui naturally feels like you should tap a pitch
// and it would slide left revealing the thing you tapped"): a page off Pick a pitch (a
// pitch's card, Your profile, Settings, Your games) slides in from the right while what
// was there moves left, as an iPhone's navigation does; going back slides it out to the
// right. The View Transitions API where the browser has it, about 250 ms, ease-out
// (public/game.css "push navigation"); a plain swap where it does not, and always when
// the player asks for reduced motion. Sheets (short pickers and confirms) never slide.
//
//   slide(update, { back })  runs update() (which changes the page) as one slide;
//                            update may return a promise (the slide waits for it)
//   -> a promise, settled once the page has changed
//
// Browser tests run with a plain swap, so a tap never lands mid-slide; a test that wants
// the slide sets the `testSlide` pref ("on"), on this machine only. Each slide that runs
// is counted in window.__kubbSlides there.

const SLIDE_PREF = "kubb:testSlide";

function local() {
  const host = globalThis.location?.hostname ?? "";
  return host === "127.0.0.1" || host === "localhost";
}

function wanted() {
  const doc = globalThis.document;
  if (typeof doc?.startViewTransition !== "function") return false;
  if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)
    return false;
  if (globalThis.navigator?.webdriver) {
    try {
      return local() && localStorage.getItem(SLIDE_PREF) === '"on"';
    } catch {
      return false;
    }
  }
  return true;
}

export function slide(update, { back = false } = {}) {
  if (!wanted()) return Promise.resolve(update());
  const root = document.documentElement;
  root.dataset.nav = back ? "back" : "push";
  if (local()) globalThis.__kubbSlides = (globalThis.__kubbSlides ?? 0) + 1;
  let t;
  try {
    t = document.startViewTransition(update);
  } catch {
    delete root.dataset.nav;
    return Promise.resolve(update());
  }
  t.finished
    .catch(() => {})
    .then(() => {
      if (root.dataset.nav === (back ? "back" : "push"))
        delete root.dataset.nav;
    });
  return t.updateCallbackDone.catch(() => {});
}
