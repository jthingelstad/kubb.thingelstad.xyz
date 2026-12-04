// The game as an installed app (src/site/pwa.mjs, docs/CLIENT.md "Installed and
// offline"): registers the service worker (/sw.js) on the game's own host,
// play.throwingwood.com, and nowhere else: throwingwood.com's reading pages are not
// the app. On this machine (127.0.0.1, localhost) only when a test asks, with the
// pref `kubb:testSw` set to "on", so a local build being worked on is never served
// from a cache.
//
// It also shows the launcher's offline line (`[data-offline]`) while the browser
// says it has no network, and the launcher's way to install the game
// (`[data-install]`; the owner, 2026-12-04, "Quiet install button on launcher"): an
// INSTALL button where the browser offers to install (its beforeinstallprompt, which
// then takes the place of the browser's own banner), or on iPhone and iPad, which
// never offer, the words for Share, Add to Home Screen. Nothing once installed.
(function () {
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var asked = false;
  try {
    asked = local && localStorage.getItem("kubb:testSw") === '"on"';
  } catch (e) {
    asked = false;
  }
  if (
    "serviceWorker" in navigator &&
    (location.hostname === "play.throwingwood.com" || asked)
  )
    navigator.serviceWorker.register("/sw.js").catch(function () {
      // no worker: the game still plays online
    });

  var installer = null;
  function installed() {
    try {
      return (
        navigator.standalone === true ||
        (window.matchMedia &&
          window.matchMedia("(display-mode: standalone)").matches)
      );
    } catch (e) {
      return false;
    }
  }
  function ios() {
    var ua = navigator.userAgent || "";
    return (
      /iPhone|iPad|iPod/.test(ua) ||
      (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
    );
  }
  function offer() {
    var box = document.querySelector("[data-install]");
    if (!box) return;
    var button = box.querySelector("[data-install-button]");
    var words = box.querySelector("[data-install-ios]");
    var can = !installed() && (!!installer || ios());
    box.hidden = !can;
    if (button) button.hidden = !installer;
    if (words) words.hidden = !!installer || !ios();
  }
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    installer = event;
    offer();
  });
  window.addEventListener("appinstalled", function () {
    installer = null;
    offer();
  });
  document.addEventListener("click", function (event) {
    var button =
      event.target && event.target.closest
        ? event.target.closest("[data-install-button]")
        : null;
    if (!button || !installer) return;
    var asked = installer;
    installer = null;
    asked.prompt();
    if (asked.userChoice) asked.userChoice.then(offer, offer);
    else offer();
  });

  function mark() {
    var off = navigator.onLine === false;
    var notes = document.querySelectorAll("[data-offline]");
    for (var i = 0; i < notes.length; i++) notes[i].hidden = !off;
  }
  window.addEventListener("online", mark);
  window.addEventListener("offline", mark);
  function ready() {
    mark();
    offer();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
