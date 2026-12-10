// Whether a pull request changes only words no test reads, so CI may leave out the
// test parts of its check (.github/workflows/check.yml: the node tests, the golden
// corpus and the pitch server's tests). The static part still runs on every pull
// request: Prettier and validate:site read every Markdown file, and the builds run.
// A push to main never asks: it always runs the whole check before it deploys.
//
// Docs only means every changed path is a Markdown file outside vendor/ and content/
// (the reading pages' words) that no test
// reads (READ_BY_TESTS; tests/site/docs-only.test.mjs finds a test that reads one
// not listed). Anything else, a JSON record, a page, a deletion of a test, is not.
//
//   node tools/docs-only.mjs <base> <head>   prints true or false
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Markdown a test reads (its words are checked), so a change to it runs the tests.
export const READ_BY_TESTS = [
  "docs/MULTIPLAYER.md",
  "docs/ANALYTICS.md",
  "docs/VERSIONS.md",
];

export const isDocsOnly = (files) =>
  files.length > 0 &&
  files.every(
    (f) =>
      f.endsWith(".md") &&
      !f.startsWith("vendor/") &&
      // the reading pages' words (src/site/markdown.mjs): pages, never docs
      !f.startsWith("content/") &&
      !READ_BY_TESTS.includes(f),
  );

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  const r = spawnSync(
    "git",
    ["diff", "--name-only", "--no-renames", base, head],
    { encoding: "utf8" },
  );
  // git failing, or no list, is not docs only: in doubt every part runs
  const files = r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
  const docs = isDocsOnly(files);
  console.error(
    `${files.length} changed file(s): ${docs ? "docs only" : "not docs only"}`,
  );
  for (const f of files) console.error(`  ${f}`);
  console.log(docs ? "true" : "false");
}
