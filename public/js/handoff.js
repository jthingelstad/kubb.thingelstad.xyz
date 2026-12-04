// throwingwood.com/handoff/: the saved settings this browser kept here, for the game's
// own host (src/net/handoff.js, which frames this page once). Posted to that one origin
// and no other, and only when framed. The one thing read back is that origin's answer
// that it kept every key; then the "kubb." keys sent (the member id, the pitches' member
// keys, the blind throw's salts) are removed here, where the game no longer runs. The
// "kubb:" prefs stay.
(function () {
  var GAME = "https://play.throwingwood.com";
  if (window.parent === window) return;
  var keys = {};
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && (k.indexOf("kubb:") === 0 || k.indexOf("kubb.") === 0))
        keys[k] = localStorage.getItem(k);
    }
  } catch (e) {
    keys = {};
  }
  window.addEventListener("message", function (event) {
    if (event.origin !== GAME || event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.kubbHandoff !== 1 || data.taken !== true) return;
    try {
      for (var key in keys)
        if (
          key.indexOf("kubb.") === 0 &&
          localStorage.getItem(key) === keys[key]
        )
          localStorage.removeItem(key);
    } catch (e) {
      // blocked: the copy stays
    }
  });
  window.parent.postMessage({ kubbHandoff: 1, keys: keys }, GAME);
})();
