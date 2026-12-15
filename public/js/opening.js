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
  </button>`;
  const logo = cover.querySelector("img");
  let timer;
  function finish() {
    clearTimeout(timer);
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

  // Never hold up play for art. Bound even a stalled download or a missing
  // animationend. The 300 ms fade takes the whole scene away in place.
  timer = setTimeout(finish, 1500);
  logo.onerror = finish;
  logo.onload = () => {
    if (!cover.isConnected) return;
    clearTimeout(timer);
    cover.classList.add("playing");
    timer = setTimeout(finish, 3150);
    cover.addEventListener("animationend", (e) => {
      if (e.target === cover) finish();
    });
  };
  logo.src = "/art/opening.png";
})();
