// The launcher's one count (play.throwingwood.com/, docs/ANALYTICS.md): the screen
// "/home" to Tinylytics App analytics, as src/net/counts.js sends the game's, with the
// platform "Web". Only the deploy build adds this script, and it sends only on the host
// it names. The page's address is never read or sent; the day's random key is made here
// and forgotten with the page.
(function () {
  var me = document.currentScript;
  if (!me || location.hostname !== me.dataset.host) return;
  var key =
    (window.crypto && crypto.randomUUID && crypto.randomUUID()) ||
    String(Math.random()).slice(2);
  var body = JSON.stringify({
    platform: "Web",
    client_key: key,
    events: [{ kind: "screen", name: "/home", count: 1 }],
  });
  var url = me.dataset.collector;
  if (navigator.sendBeacon && navigator.sendBeacon(url, body)) return;
  if (window.fetch)
    fetch(url, {
      method: "POST",
      body: body,
      keepalive: true,
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
    }).catch(function () {});
})();
