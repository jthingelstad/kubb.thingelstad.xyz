// Run just before the home markup, independently of the game bundle. The list
// still loads underneath. If this script is unavailable the list is the page.
// The home opens on its PLAY tab (src/ui/look/shell.jsx): Pick a pitch, the markup
// under this, waits hidden until the game's script moves it into its Pitches tab, so it
// does not flash first (#pitches and #games open on it). Shown anyway after a few
// seconds when that script never comes (public/game.css .lk-first-play).
if (!/^#(pitches|games)$/.test(location.hash))
  document.documentElement.classList.add("lk-first-play");

(() => {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  try {
    const key = "kubb:opened";
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // No session storage: avoid replaying on every trip home.
    return;
  }
  if (
    motion.matches ||
    document.hidden ||
    location.hash ||
    new URLSearchParams(location.search).has("nohowto") ||
    performance.getEntriesByType("navigation")[0]?.type === "back_forward"
  )
    return;

  const cover = document.createElement("dialog");
  cover.className = "opening";
  cover.setAttribute("aria-label", "Throwing Wood");
  cover.innerHTML = `<button type="button" aria-label="Skip intro">
    <canvas aria-hidden="true"></canvas>
    <img alt="" width="1200" height="600">
    <span>Setting out the pitch...</span>
    <i aria-hidden="true"><b></b></i>
  </button>`;
  const logo = cover.querySelector("img");
  const bar = cover.querySelector("i b");
  let timer;
  // The game's preload (src/net/preload.js): its progress fills the line, and the
  // opening holds on its last frame until it is in, at most HOLD_MS more. A tap skips.
  const HOLD_MS = 6000;
  let ready = false;
  let waiting = false;
  function progress(state) {
    if (!state) return;
    const part = state.total > 0 ? Math.min(1, state.done / state.total) : 0;
    bar.style.transform = `scaleX(${part})`;
    if (state.finished) {
      ready = true;
      if (waiting) leave();
    }
  }
  function heard(e) {
    progress(e.detail);
  }
  progress(window.__kubbPreload);
  window.addEventListener("kubb:preload", heard);
  // the 300 ms fade takes the whole scene away in place
  function leave() {
    waiting = false;
    clearTimeout(timer);
    cover.classList.add("leaving");
    timer = setTimeout(finish, 400);
  }
  function finish() {
    clearTimeout(timer);
    window.removeEventListener("kubb:preload", heard);
    motion.removeEventListener("change", finish);
    document.removeEventListener("visibilitychange", finish);
    window.removeEventListener("pagehide", finish);
    cover.close();
    cover.remove();
  }
  cover.addEventListener("click", finish);
  cover.addEventListener("cancel", finish);
  motion.addEventListener("change", finish);
  document.addEventListener("visibilitychange", finish);
  window.addEventListener("pagehide", finish);
  document.body.append(cover);
  cover.showModal();

  // Never hold up play for the opening's own art. Bound even a stalled download or a
  // missing animationend.
  timer = setTimeout(finish, 1500);
  logo.onerror = finish;
  cover.addEventListener("animationend", (e) => {
    if (e.target === cover) finish();
  });
  logo.onload = () => {
    if (!cover.isConnected) return;
    clearTimeout(timer);
    cover.classList.add("playing");
    timer = setTimeout(() => {
      // no preload heard of (the game's script is late or missing): go as before
      if (ready || !window.__kubbPreload) return leave();
      waiting = true;
      timer = setTimeout(leave, HOLD_MS);
    }, 2650);
  };
  logo.src = "/art/opening.png";
})();
