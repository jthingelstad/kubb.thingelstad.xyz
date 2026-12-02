// A tab left open across a deploy (docs/CLIENT.md "Version and freshness", docs/VERSIONS.md):
// a deploy that keeps the engines says "A new version is out"; one that drops or adds an
// engine says to reload to keep playing with friends. /version.json is answered here, so
// nothing reaches the live site.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/update-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// The page as loaded, then a deployed release that differs by `change`.
async function staleNotice(change) {
  const page = await open(env, "/practice/?nohowto=1", "desktop");
  try {
    const loaded = await page.evaluate(() =>
      JSON.parse(document.getElementById("kubb-config").textContent),
    );
    const deployed = change({ ...loaded.release, web: "b".repeat(40) });
    await page.route("**/version.json", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(deployed),
      }),
    );
    assert.equal(
      await page.evaluate(() => window.__kubb.freshness.check(true)),
      true,
    );
    await page.waitForSelector("[data-test=update]");
    return {
      text: await page.textContent("[data-test=update] .update-text"),
      reload: await page.isVisible("[data-test=update-reload]"),
      errors: page.errors,
    };
  } finally {
    await page.context().close();
  }
}

browserTest(
  "a deploy with the same engines: a new version is out",
  async () => {
    const r = await staleNotice((d) => d);
    assert.equal(r.text, "A new version is out");
    assert.equal(r.reload, true);
    assert.deepEqual(r.errors, []);
  },
);

browserTest(
  "a deploy that moves to another engine: reload to keep playing with friends",
  async () => {
    // the site carries the newest engine alone (docs/ENGINES.md), so a deploy that
    // changes what it plays moves that one engine to another minor
    const r = await staleNotice((d) => ({ ...d, engine: "9.0.0", also: [] }));
    assert.equal(
      r.text,
      "A new version is out: reload to keep playing with friends",
    );
    assert.equal(r.reload, true);
    assert.deepEqual(r.errors, []);
  },
);
