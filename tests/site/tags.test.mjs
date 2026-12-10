// /t/<TAG> on the site (Throwing Wood 3.0, the plan's "Tags"): the viewer request
// function serves every tag the one tag page, throwingwood.com sends it to the game's
// host, the page is a game page that no crawler takes, and the apps are not told to
// open it (they do not handle it yet).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { loadViewerRequest, cloudfrontRequest } from "../../tools/preview.mjs";
import { withPlayHost } from "../../tools/site-template.mjs";
import { PAGES } from "../../src/site/pages.mjs";
import { CRAWL_BLOCKED, PREVIEW_AGENTS } from "../../src/site/robots.mjs";
import { TAG_RULES } from "../../src/net/tags.js";

const viewer = await loadViewerRequest();
const request = (address) =>
  viewer({ request: cloudfrontRequest(new URL(address, "https://x")) });

test("/t/<TAG> serves the tag page for any tag, in any case", () => {
  for (const address of [
    "/t/K7QM3RXT",
    "/t/K7QM3RXT/",
    "/t/k7qm3rxt",
    "/t/k7Qm3RxT/",
    `/t/${TAG_RULES.alphabet.slice(0, 8)}`,
    `/t/${TAG_RULES.alphabet.slice(-8)}`,
    "/t/K7QM3RXT?social=accounts",
  ]) {
    const r = request(address);
    assert.equal(r.statusCode, undefined, address);
    assert.equal(r.uri, "/tag/index.html", address);
  }
  // not a tag: not the tag page (0, 1, I, L, O and U are not in the alphabet; 8 only)
  for (const address of [
    "/t/K7QM3RX0",
    "/t/K7QM3RXI",
    "/t/K7QM3RXL",
    "/t/K7QM3RXO",
    "/t/K7QM3RXU",
    "/t/K7QM3RX",
    "/t/K7QM3RXTA",
    "/t/%23K7QM3RXT",
  ]) {
    const r = request(address);
    assert.notEqual(r.uri, "/tag/index.html", address);
  }
  // the page itself, as /signin/ is
  assert.equal(request("/tag/").uri, "/tag/index.html");
});

test("with the game's own host: /t/ and /tag/ are play.'s, and throwingwood.com sends them there", async () => {
  const fn = vm.runInNewContext(
    `${withPlayHost(await fs.readFile("infra/viewer-request.js", "utf8"))}\nhandler;`,
    {},
  );
  const at = (address) => fn({ request: cloudfrontRequest(new URL(address)) });
  const SITE = "https://throwingwood.com";
  const PLAY = "https://play.throwingwood.com";
  for (const [from, to] of [
    [`${SITE}/t/K7QM3RXT`, `${PLAY}/t/K7QM3RXT`],
    [`${SITE}/t/k7qm3rxt/`, `${PLAY}/t/k7qm3rxt/`],
    [`${SITE}/tag/`, `${PLAY}/tag/`],
  ]) {
    const r = at(from);
    assert.equal(r.statusCode, 301, from);
    assert.equal(r.headers.location.value, to, from);
  }
  for (const address of [`${PLAY}/t/K7QM3RXT`, `${PLAY}/t/k7qm3rxt/`]) {
    const r = at(address);
    assert.equal(r.statusCode, undefined, address);
    assert.equal(r.uri, "/tag/index.html", address);
  }
  assert.equal(at(`${PLAY}/tag/`).uri, "/tag/index.html");
  // a page whose name only starts with t is not a game page
  assert.equal(at(`${PLAY}/throw/`).statusCode, 301);
  assert.equal(at(`${PLAY}/throw/`).headers.location.value, `${SITE}/throw/`);
});

test("the tag page is a game page: noindex, no website counter, the game's counts", () => {
  const page = PAGES.find((p) => p.path === "/tag/");
  assert.ok(page, "/tag/ is built");
  assert.equal(page.file, "tag/index.html");
  assert.equal(page.game, true);
  assert.equal(page.noindex, true);
  assert.equal(page.analytics, false);
  assert.equal(page.counts, true);
  const html = page.render({
    tinylytics: null,
    config: {},
    assets: { main: "/assets/main.js" },
  });
  assert.match(html, /"mode":"tag"/);
  assert.match(html, /<meta name="robots" content="noindex/);
});

test("robots: no crawler takes a tag's page; link previews may", () => {
  for (const path of ["/t/K7QM3RXT", "/tag/"])
    assert.ok(
      CRAWL_BLOCKED.some((b) => path.startsWith(b)),
      path,
    );
  for (const path of ["/throw/", "/terms/"])
    assert.ok(!CRAWL_BLOCKED.some((b) => path.startsWith(b)), path);
  assert.ok(PREVIEW_AGENTS.length > 0);
});

test("the apps are not sent /t/ links yet", async () => {
  const build = await fs.readFile("tools/build.mjs", "utf8");
  const paths = build.match(/paths: \[([^\]]*)\]/)?.[1] ?? "";
  assert.ok(!paths.includes("/t/"), paths);
});
