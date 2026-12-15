// The installed game (src/site/pwa.mjs): its manifest, which pages name it, how its
// files are served, and the service worker's build. The worker's behaviour in a
// browser is tests/game/offline-client.test.mjs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { cloudfrontRequest } from "../../tools/preview.mjs";
import { cacheControl, contentType } from "../../tools/delivery-plan.mjs";
import { withPlayHost } from "../../tools/site-template.mjs";
import { PAGES } from "../../src/site/pages.mjs";
import {
  ICONS,
  MANIFEST_PATH,
  REGISTER_SCRIPT,
  SW_PATH,
  launcherPath,
  manifest,
  precachePages,
} from "../../src/site/pwa.mjs";
import { PLAY_ORIGIN, PLAY_HOST } from "../../src/site/site.mjs";

test("the manifest: the game's host is the app, from the launcher", () => {
  const live = manifest({ gameBase: PLAY_ORIGIN });
  assert.equal(live.start_url, "/");
  assert.equal(live.scope, "/");
  assert.equal(live.id, "/");
  assert.equal(live.display, "standalone");
  assert.equal(manifest().start_url, "/play/");
  // what an installer and a Trusted Web Activity need: 192 and 512, and a maskable 512
  for (const size of ["192x192", "512x512"])
    assert.ok(
      live.icons.some((i) => i.sizes === size && !i.purpose),
      size,
    );
  assert.ok(
    live.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"),
  );
  for (const icon of ICONS) {
    const png = fs.readFileSync(`public${icon.src}`);
    const [w, h] = icon.sizes.split("x").map(Number);
    assert.equal(png.readUInt32BE(16), w, icon.src);
    assert.equal(png.readUInt32BE(20), h, icon.src);
  }
  assert.match(live.theme_color, /^#[0-9a-f]{6}$/);
  assert.match(live.background_color, /^#[0-9a-f]{6}$/);
});

test("only the launcher and the game's pages are the app; never the embed or a reading page", () => {
  const config = {
    release: null,
    engines: {},
    gameBase: "",
  };
  const assets = { main: "/assets/main.js", css: "/assets/main.css" };
  const app = new Set(["/play/", "/practice/", "/pitch/", "/settings/"]);
  for (const page of PAGES) {
    const html = page.render({ tinylytics: false, config, assets });
    const named = html.includes(
      `<link rel="manifest" href="${MANIFEST_PATH}">`,
    );
    assert.equal(named, app.has(page.path), page.path);
    assert.equal(html.includes(REGISTER_SCRIPT), app.has(page.path), page.path);
    if (named) {
      assert.match(
        html,
        /<meta name="apple-mobile-web-app-title" content="Throwing Wood">/,
      );
      assert.match(
        html,
        /<meta name="apple-mobile-web-app-capable" content="yes">/,
      );
    }
  }
  // the game's home: its way to install starts hidden, one install box holding the
  // button and the iPhone's words; with no network the list says "No signal." itself
  // (src/ui/pick-pitch.js) and the Backyard row needs none
  const launcher = PAGES.find((p) => p.path === "/play/").render({
    config,
    assets,
  });
  assert.match(launcher, /data-test="pick-backyard"/);
  assert.equal(launcher.split("data-install ").length - 1, 1);
  assert.match(
    launcher,
    /data-install hidden>\s*<button[^>]*data-install-button hidden>Install<\/button>\s*<p[^>]*data-install-ios hidden>/,
  );
});

// public/js/pwa.js's world: the launcher's install box, a browser's agent and events.
function sandbox({
  hostname = PLAY_HOST,
  stored = null,
  registered = [],
  ua = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140",
  standalone = false,
} = {}) {
  const el = (hidden = true) => ({ hidden });
  const button = el();
  const words = el();
  const box = {
    hidden: true,
    querySelector: (q) =>
      q === "[data-install-button]"
        ? button
        : q === "[data-install-ios]"
          ? words
          : null,
  };
  const listeners = {};
  const docListeners = {};
  return {
    box,
    button,
    words,
    listeners,
    docListeners,
    location: { hostname },
    localStorage: { getItem: (k) => (k === "kubb:testSw" ? stored : null) },
    navigator: {
      onLine: true,
      userAgent: ua,
      maxTouchPoints: 0,
      serviceWorker: {
        register: (url) => (registered.push(url), Promise.resolve()),
      },
    },
    window: {
      addEventListener: (k, fn) => (listeners[k] = fn),
      matchMedia: () => ({ matches: standalone }),
    },
    document: {
      readyState: "complete",
      querySelectorAll: () => [],
      querySelector: (q) => (q === "[data-install]" ? box : null),
      addEventListener: (k, fn) => (docListeners[k] = fn),
    },
  };
}

test("the launcher's install: a button where the browser offers, words on an iPhone, nothing once installed", async () => {
  const code = fs.readFileSync(`public${REGISTER_SCRIPT}`, "utf8");
  // a browser that has not offered (yet): nothing shows
  const chrome = sandbox();
  vm.runInNewContext(code, chrome);
  assert.equal(chrome.box.hidden, true);
  // it offers: the button, which asks the browser once
  let prompted = 0;
  let prevented = 0;
  chrome.listeners.beforeinstallprompt({
    preventDefault: () => prevented++,
    prompt: () => prompted++,
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  assert.equal(prevented, 1);
  assert.equal(chrome.box.hidden, false);
  assert.equal(chrome.button.hidden, false);
  assert.equal(chrome.words.hidden, true);
  const click = () =>
    chrome.docListeners.click({ target: { closest: () => chrome.button } });
  click();
  click();
  assert.equal(prompted, 1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(chrome.box.hidden, true);
  // Safari on an iPhone never offers: the words
  const iphone = sandbox({
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
  });
  vm.runInNewContext(code, iphone);
  assert.equal(iphone.box.hidden, false);
  assert.equal(iphone.button.hidden, true);
  assert.equal(iphone.words.hidden, false);
  // opened from the Home Screen: nothing
  const home = sandbox({
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    standalone: true,
  });
  vm.runInNewContext(code, home);
  assert.equal(home.box.hidden, true);
});

test("the worker registers on the game's host alone, or locally when a test asks", () => {
  const code = fs.readFileSync(`public${REGISTER_SCRIPT}`, "utf8");
  const run = (hostname, stored = null) => {
    const registered = [];
    vm.runInNewContext(code, sandbox({ hostname, stored, registered }));
    return registered;
  };
  assert.deepEqual(run(PLAY_HOST), [SW_PATH]);
  assert.deepEqual(run("throwingwood.com"), []);
  assert.deepEqual(run("127.0.0.1"), []);
  assert.deepEqual(run("127.0.0.1", '"on"'), [SW_PATH]);
  assert.deepEqual(run("throwingwood.com", '"on"'), []);
});

test("the worker, the manifest and the icons are served on the game's host as files", () => {
  const fn = vm.runInNewContext(
    `${withPlayHost(fs.readFileSync("infra/viewer-request.js", "utf8"))}\nhandler;`,
    {},
  );
  for (const file of [SW_PATH, MANIFEST_PATH, ...ICONS.map((i) => i.src)]) {
    const r = fn({
      request: cloudfrontRequest(new URL(`${PLAY_ORIGIN}${file}`)),
    });
    assert.equal(r.statusCode, undefined, file);
    assert.equal(r.uri, file);
  }
  // the pages it caches are served on the game's host as they are, without a move
  for (const page of precachePages(PLAY_ORIGIN)) {
    const r = fn({
      request: cloudfrontRequest(new URL(`${PLAY_ORIGIN}${page}`)),
    });
    assert.equal(r.statusCode, undefined, page);
  }
  assert.equal(
    contentType("manifest.webmanifest"),
    "application/manifest+json",
  );
  // the browser looks for a deploy's new worker on each visit
  assert.match(cacheControl("sw.js"), /max-age=0/);
  assert.match(cacheControl("manifest.webmanifest"), /max-age=0/);
  assert.equal(launcherPath(PLAY_ORIGIN), "/");
  assert.equal(launcherPath(""), "/play/");
});

test("the built worker caches one build, named by what it caches", () => {
  if (!fs.existsSync("dist/sw.js")) return; // the build tests and check build it
  const sw = fs.readFileSync("dist/sw.js", "utf8");
  const build = JSON.parse(sw.match(/const BUILD = (\{.*\});/)[1]);
  assert.match(build.version, /^[0-9a-f]{16}$/);
  for (const file of build.files) assert.ok(fs.existsSync(`dist${file}`), file);
  for (const want of ["/game.css", "/sounds/knock-1.wav", MANIFEST_PATH])
    assert.ok(build.files.includes(want), want);
  assert.ok(build.files.some((f) => /^\/assets\/glue-.*\.wasm$/.test(f)));
  assert.ok(
    build.files.some((f) => /^\/assets\/lua-sources-.*\.json$/.test(f)),
  );
  assert.ok(build.files.some((f) => /^\/assets\/main-.*\.js$/.test(f)));
  // nothing a page must ask the network for: version.json, the api, the worker
  for (const never of ["/version.json", "/versions.json", SW_PATH])
    assert.ok(!build.files.includes(never), never);
  assert.ok(!build.files.some((f) => f.endsWith(".map")));
  // a file named without a hash is checked byte for byte at install (web 3.1.12)
  const sum = (f) =>
    createHash("sha256")
      .update(fs.readFileSync(`dist${f}`))
      .digest("hex");
  assert.equal(build.sums["/game.css"], sum("/game.css").slice(0, 16));
  for (const f of build.files)
    if (f.startsWith("/assets/")) assert.equal(build.sums[f], undefined, f);
    else assert.equal(build.sums[f], sum(f).slice(0, 16), f);
});
