// What search engines and assistants read: llms.txt, the structured data, and the
// practice page's canonical on the game's host.
import assert from "node:assert/strict";
import test from "node:test";
import { llmsTxt } from "../../src/site/llms.mjs";
import { homeData, iosData } from "../../src/site/structured.mjs";
import { jsonLd } from "../../src/site/layout.mjs";
import { PAGES, RULES } from "../../src/site/pages.mjs";
import { MARKDOWN_PAGES } from "../../src/site/markdown.mjs";
import { APP_STORE_URL, ORIGIN, PLAY_ORIGIN } from "../../src/site/site.mjs";

const render = (path, config = {}) =>
  PAGES.find((p) => p.path === path).render({ config, assets: {} });

test("llms.txt: the game's host where it is live, this site where it is not", () => {
  const live = llmsTxt({ gameOrigin: PLAY_ORIGIN });
  assert.match(live, /^# Kubb: Throwing Wood\n\n> /);
  assert.ok(live.includes(`[Play in your browser](${PLAY_ORIGIN}/)`));
  assert.ok(live.includes(`(${PLAY_ORIGIN}/practice/)`));
  assert.ok(
    !live.includes(`${ORIGIN}/practice/`),
    "no practice on the old host",
  );
  const local = llmsTxt();
  assert.ok(local.includes(`[Play in your browser](${ORIGIN}/#play)`));
  assert.ok(local.includes(`(${ORIGIN}/practice/)`));
});

test("llms.txt: the rules in brief are /rules/'s own cards", () => {
  const txt = llmsTxt();
  for (const card of RULES)
    assert.ok(
      txt.includes(`**${card.title}.** ${card.text.join(" ")}`),
      card.title,
    );
});

test("llms.txt: every page it links is a page of the site, and indexed", () => {
  const txt = llmsTxt();
  for (const [, path] of txt.matchAll(
    /\]\(https:\/\/throwingwood\.com(\/[^)#]*)\)/g,
  )) {
    const page = PAGES.find((p) => p.path === path);
    assert.ok(page, `${path} is a page`);
    assert.ok(!page.noindex || page.game, `${path} is indexed`);
  }
});

test("llms.txt: names every Markdown page", () => {
  const txt = llmsTxt();
  for (const { path } of MARKDOWN_PAGES)
    assert.ok(txt.includes(`](${ORIGIN}${path})`), path);
});

test("structured data: the home page's game and the iPhone app", () => {
  const home = homeData(PLAY_ORIGIN);
  const types = home["@graph"].map((n) => n["@type"]);
  assert.deepEqual(
    types,
    APP_STORE_URL
      ? ["WebSite", "VideoGame", "MobileApplication"]
      : ["WebSite", "VideoGame"],
  );
  const game = home["@graph"][1];
  assert.equal(game.installUrl, `${PLAY_ORIGIN}/`);
  assert.equal(game.offers.price, "0");
  assert.equal(homeData("")["@graph"][1].installUrl, `${ORIGIN}/#play`);
  if (APP_STORE_URL) assert.equal(iosData().installUrl, APP_STORE_URL);
});

test("structured data: a data block on the page, with < escaped", () => {
  assert.equal(jsonLd(null), "");
  const block = jsonLd({ name: "</script><b>" });
  assert.ok(block.startsWith('<script type="application/ld+json">'));
  assert.ok(!block.includes("</script><b>"));
  assert.deepEqual(
    JSON.parse(block.replace(/^<script[^>]*>|<\/script>\n$/g, "")),
    { name: "</script><b>" },
  );
  const home = render("/", {});
  const [, json] = home.match(
    /<script type="application\/ld\+json">(.*?)<\/script>/s,
  );
  assert.equal(JSON.parse(json)["@graph"][1]["@type"], "VideoGame");
  assert.match(render("/ios/"), /application\/ld\+json/);
});

test("practice: canonical on the game's host once it is live", () => {
  const canonical = (html) =>
    html.match(/<link rel="canonical" href="([^"]+)">/)[1];
  assert.equal(
    canonical(render("/practice/", { gameBase: PLAY_ORIGIN })),
    `${PLAY_ORIGIN}/practice/`,
  );
  assert.equal(canonical(render("/practice/", {})), `${ORIGIN}/practice/`);
  // the reading pages stay on this site
  assert.equal(
    canonical(render("/rules/", { gameBase: PLAY_ORIGIN })),
    `${ORIGIN}/rules/`,
  );
});
