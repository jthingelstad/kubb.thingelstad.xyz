// npm run check: everything CI runs before a merge, in order, stopping at the
// first failure.
//
//   1. vendor:check   vendor/engine is kubb-engine's tagged release byte for byte,
//                     and the pitch server's names-words.json is its names.words,
//                     and its emotes.json the emote catalog's (tools/pitch-emotes.mjs)
//   2. shared:check   the vendored shared type and sites.json are current
//   3. infra/site.json carries infra/viewer-request.js and the CSP, and the avatars
//      and badge icons in public/art/ are a fresh drawing (tools/render-art.mjs)
//   4. node --test    every *.test.mjs under tests/. The engine's whole golden
//                     corpus under wasmoon (tests/engine/golden.test.mjs, minutes)
//                     is among them only when the engine, wasmoon or their host
//                     changed, or with --golden (tools/golden-due.mjs)
//   5. the deploy build and validate:site against it (KUBB_PRODUCTION=true, as the
//      Deploy job runs them: the production pitch server's address and analytics on
//      the pages; nothing is deployed or contacted), so a failure only that build has
//      shows before a merge
//   6. build          dist/ again, the default build, so dist/ is left local
//   7. validate:site  the built site and the repository's Markdown
//
// The engine's Lua tests are the engine's (kubb-engine, make test); this
// repository has no Lua of its own.
//
// CI runs the same steps as parts, side by side (.github/workflows/check.yml), and
// its `check` job passes only when every part passed:
//
//   --part=static          1-3, 5-7: everything but node --test
//   --part=tests           4 without the golden corpus; --shard=<i>/<n> runs every
//                          n-th file (node --test-shard), so n jobs run them all
//   --part=golden          the golden corpus alone, when it is due (as 4 decides)
//
// With no --part it is the whole check, in order, as before.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { GOLDEN_TEST, goldenDue } from "./golden-due.mjs";

function run(label, command, args, env = process.env) {
  console.log(`\n> ${label}`);
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    console.error(`\n${label} failed`);
    process.exit(result.status || 1);
  }
}
const node = (label, ...args) => run(label, process.execPath, args);
// node --test with .jsx modules loadable (tools/jsx.mjs); its test files inherit it
const nodeTest = (label, ...args) =>
  node(label, "--import", "./tools/jsx-register.mjs", "--test", ...args);

function testFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".test.mjs"))
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
}
const arg = (name) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const part = arg("part");
const shard = arg("shard");
if (
  (!part || part === "browser") &&
  !fs.existsSync(chromium.executablePath())
) {
  throw new Error(
    "Install the release browser with npx playwright install chromium",
  );
}
if (part === "browser") {
  nodeTest(
    "browser smoke",
    "--test-concurrency=2",
    "tests/game/badges-client.test.mjs",
    "tests/game/home-client.test.mjs",
    "tests/game/browser-smoke.test.mjs",
    "tests/game/share-client.test.mjs",
    "tests/game/offline-client.test.mjs",
  );
  // The two full multiplayer matches belong in the long run.
  nodeTest(
    "lobby browser smoke",
    "--test-name-pattern=^the lobby:",
    "tests/game/computer-seats-client.test.mjs",
  );
  process.exit(0);
}
if (part && !["static", "tests", "golden"].includes(part)) {
  console.error(`unknown --part=${part} (static, tests or golden)`);
  process.exit(2);
}
if (shard && (part !== "tests" || !/^[1-9]\d*\/[1-9]\d*$/.test(shard))) {
  console.error(`--shard=${shard} goes with --part=tests, as <i>/<n>`);
  process.exit(2);
}
const runs = (p) => !part || part === p;

if (runs("static")) {
  node("vendor:check", "tools/vendor.mjs", "check");
  node("names-words", "tools/names-words.mjs", "check");
  node("pitch emotes", "tools/pitch-emotes.mjs", "check");
  node("shared:check", "tools/shared.mjs", "check");
  node("infra/site.json", "tools/site-template.mjs", "check");
  node("art", "tools/render-art.mjs", "--check");
}
if (runs("tests") || runs("golden")) {
  const golden = part === "tests" ? null : goldenDue();
  if (part !== "tests")
    console.log(
      golden
        ? `\ngolden corpus: played (${golden})`
        : "\ngolden corpus: not played, nothing it depends on changed (npm run golden plays it)",
    );
  const isGolden = (f) => f === path.normalize(GOLDEN_TEST);
  const tests = testFiles("tests").filter((f) =>
    part === "golden" ? golden && isGolden(f) : golden || !isGolden(f),
  );
  const sharded = shard ? [`--test-shard=${shard}`] : [];
  if (tests.length)
    nodeTest(
      `node --test (${tests.length} files${shard ? `, shard ${shard}` : ""})`,
      ...sharded,
      ...tests,
    );
}
if (part && part !== "static") {
  console.log(
    `\nAll checks passed (--part=${part}${shard ? ` --shard=${shard}` : ""})`,
  );
  process.exit(0);
}
// The deploy build first, then the default one, so the dist/ a check leaves behind
// (for npm run preview, or anything else that reads it) points at this machine.
const deploy = { ...process.env, KUBB_PRODUCTION: "true" };
run("build (deploy)", process.execPath, ["tools/build.mjs"], deploy);
run(
  "validate:site (deploy)",
  process.execPath,
  ["tools/validate-site.mjs"],
  deploy,
);
const local = { ...process.env };
delete local.KUBB_PRODUCTION;
run("build", process.execPath, ["tools/build.mjs"], local);
run("validate:site", process.execPath, ["tools/validate-site.mjs"], local);
console.log("\nAll checks passed");
