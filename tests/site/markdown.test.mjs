// The reading pages in Markdown (content/*.md) and their renderer, src/site/markdown.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  CONTENT_FILES,
  MARKDOWN_PAGES,
  fragment,
  inline,
  parse,
  render,
  wordsFor,
} from "../../src/site/markdown.mjs";
import { PAGES } from "../../src/site/pages.mjs";
import { PLAY_ORIGIN } from "../../src/site/site.mjs";
import { contentType } from "../../tools/delivery-plan.mjs";

test("markdown: the blocks the site uses", () => {
  const html = render(
    [
      "## A heading",
      "### Small one",
      "A **bold** [link](/rules/) and [away](https://usakubb.org/).",
      "- one\n- two",
      "1. first\n2. second",
      "| A | B |\n| --- | --- |\n| x | y |",
      "| | |\n| --- | --- |\n| k | v |",
      "Term\n: its meaning",
      "Other\n: another",
    ].join("\n\n"),
  );
  assert.match(html, /<h2 id="a-heading" class="display">A heading<\/h2>/);
  assert.match(html, /<h3 id="small-one">Small one<\/h3>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<a href="\/rules\/">link<\/a>/);
  assert.match(
    html,
    /<a href="https:\/\/usakubb.org\/" rel="noopener">away<\/a>/,
  );
  assert.match(html, /<ul>\n<li>one<\/li>\n<li>two<\/li>\n<\/ul>/);
  assert.match(html, /<ol>\n<li>first<\/li>/);
  assert.match(html, /<thead><tr><th scope="col">A<\/th>/);
  assert.match(html, /<tbody>\n<tr><th scope="row">k<\/th><td>v<\/td><\/tr>/);
  assert.equal(html.split("<thead>").length, 2, "an empty header row is none");
  // two terms in a row are one list
  assert.equal(html.split("<dl>").length, 2);
  assert.match(html, /<dt>Term<\/dt>\n<dd>its meaning<\/dd>\n<dt>Other<\/dt>/);
});

test("markdown: HTML in the words is escaped, never passed through", () => {
  assert.equal(inline("<script>x</script>"), "&lt;script&gt;x&lt;/script&gt;");
  assert.doesNotMatch(render("Hi <b>there</b>"), /<b>/);
  assert.doesNotMatch(inline('[x](/a"onclick=y)'), /"onclick/);
});

test("markdown: the game's host in {{play}}, and nothing unknown", () => {
  assert.equal(wordsFor({ gameBase: PLAY_ORIGIN }).play, `${PLAY_ORIGIN}/`);
  assert.equal(wordsFor({}).play, "/#play");
  assert.match(render("[Go]({{play}})", wordsFor({})), /href="\/#play"/);
  assert.match(
    render("[Go]({{play}})", wordsFor({ gameBase: PLAY_ORIGIN })),
    new RegExp(`href="${PLAY_ORIGIN}/">Go</a>`),
  );
  assert.throws(() => render("{{nope}}"), /no value/);
  assert.throws(
    () => render("text\n- a list line inside a paragraph"),
    /does not read/,
  );
});

test("content: every file has its front matter, and each page is in the site", () => {
  assert.ok(CONTENT_FILES.length >= 7);
  for (const f of MARKDOWN_PAGES) {
    const page = PAGES.find((p) => p.path === f.path);
    assert.ok(page && !page.noindex, `${f.path} is an indexed page`);
    assert.deepEqual(page.sources, [`content/${f.path.slice(1, -1)}.md`]);
  }
  assert.throws(() => parse("no fences"), /front matter/);
  assert.match(fragment("rules-in-full"), /id="the-rules-in-full"/);
});

test("content: each page renders with its title, words and links", () => {
  for (const f of MARKDOWN_PAGES) {
    const html = f.render({ config: { gameBase: PLAY_ORIGIN } });
    assert.match(html, /<h1 class="display">/, f.path);
    assert.match(html, /<meta name="description" content="[^"]{60,}">/, f.path);
    assert.doesNotMatch(html, /\{\{|\*\*|\]\(/, `${f.path}: raw Markdown left`);
    // every link inside the site names a page or a file the site serves
    for (const [, href] of html.matchAll(
      /<a href="(\/[a-z-]*\/?)(?:#[^"]*)?"/g,
    ))
      if (href.endsWith("/"))
        assert.ok(
          PAGES.some((p) => p.path === href) || href === "/",
          `${f.path} links ${href}`,
        );
  }
});

test("rules: the cards, then the rules in full and a pointer to the throw", () => {
  const html = PAGES.find((p) => p.path === "/rules/").render({ config: {} });
  assert.match(html, /aria-labelledby="the-rules-in-full"/);
  assert.match(html, /Every game opens 2, 4, 6/);
  assert.match(html, /href="\/throw\/"/);
});

// Gameplay clips (2026-12-04): an MP4 under /landing/video/ on its own line is a player
// with its poster, loading nothing but the poster until it is played; every scene on
// /scenes/ has one, and its file and poster are in public/.
test("a clip line is a video that loads only its poster until played", () => {
  const html = render("![Highlights in the Park.](/landing/video/day.mp4)");
  assert.match(
    html,
    /^<figure class="clip"><video class="shot clip__video" src="\/landing\/video\/day\.mp4" poster="\/landing\/video\/day\.webp" width="\d+" height="\d+" controls playsinline preload="none" aria-label="Highlights in the Park\.">/,
  );
  assert.doesNotMatch(html, /autoplay/);
  assert.match(
    html,
    /<a href="\/landing\/video\/day\.mp4">Highlights in the Park\. \(MP4\)<\/a>/,
  );
});

test("/scenes/: a clip for each of the nine scenes, file and poster present", () => {
  const html = PAGES.find((p) => p.path === "/scenes/").render({ config: {} });
  const clips = [
    ...html.matchAll(/<video [^>]*src="(\/landing\/video\/[a-z]+)\.mp4"/g),
  ].map((m) => m[1]);
  assert.equal(clips.length, 9);
  for (const c of clips)
    for (const ext of [".mp4", ".webp"])
      assert.ok(
        fs.existsSync(new URL(`../../public${c}${ext}`, import.meta.url)),
        `${c}${ext}`,
      );
  assert.equal(contentType("landing/video/day.mp4"), "video/mp4");
});
