// throwingwood.com/handoff/: the saved settings this browser kept here, for the game's
// own host (src/net/handoff.js, which frames this page once). Posted to that one origin
// and no other, and only when framed; nothing is read from the frame's parent, and
// nothing here changes.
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
  window.parent.postMessage({ kubbHandoff: 1, keys: keys }, GAME);
})();
