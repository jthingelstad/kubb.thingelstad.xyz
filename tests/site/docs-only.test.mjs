// tools/docs-only.mjs: which pull requests may leave the test parts of CI out.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { READ_BY_TESTS, isDocsOnly } from "../../tools/docs-only.mjs";

test("only Markdown no test reads is docs only", () => {
  assert.equal(isDocsOnly(["docs/ENGINES.md"]), true);
  assert.equal(isDocsOnly(["README.md", "backend/api/API.md"]), true);
  for (const files of [
    [],
    ["docs/MULTIPLAYER.md"],
    ["docs/ENGINES.md", "infra/deployment.json"],
    ["src/site/changelog.json"],
    ["vendor/engine/docs/RULES.md"],
    ["docs/ENGINES.md", "tests/site/site.test.mjs"],
    ["content/faq.md"],
  ])
    assert.equal(isDocsOnly(files), false, files.join(", "));
});

// A test that reads a Markdown file holds its words, so that file is not docs only:
// every Markdown file a test opens by name must be in READ_BY_TESTS.
test("every Markdown file a test reads is in READ_BY_TESTS", () => {
  const read = new Set();
  for (const dir of ["tests", "backend/pitch-server/test"])
    for (const e of fs.readdirSync(dir, {
      withFileTypes: true,
      recursive: true,
    })) {
      if (!e.isFile() || !/\.(mjs|js|ts)$/.test(e.name)) continue;
      const file = path.join(e.parentPath, e.name);
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(
        /(?:readFile(?:Sync)?|new URL|path\.(?:join|resolve))\(\s*["'`]([^"'`]+\.md)["'`]/g,
      )) {
        const rel = path.relative(".", path.resolve(path.dirname(file), m[1]));
        const named = fs.existsSync(rel) ? rel : m[1];
        if (fs.existsSync(named)) read.add(named.split(path.sep).join("/"));
      }
    }
  assert.ok(
    read.has("docs/MULTIPLAYER.md"),
    "the scan finds the holler test's",
  );
  for (const f of read) assert.ok(READ_BY_TESTS.includes(f), f);
});
