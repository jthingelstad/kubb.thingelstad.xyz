// Run at the web repo root. Set PK_KUBB_SCORE to use a different local clone.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const tag = "v2-2026.11.1";
const vendor = "vendor/pk-kubb-score";
const source = process.env.PK_KUBB_SCORE || "../pk-kubb-score";
const archive =
  "2011-07-09-us-nationals-2011-knockerheads-v-kubbsicles-july-9-2011-game-1.txt";
const files = {
  [vendor + "/kubb.js"]: "site/assets/kubb.js",
  [vendor + "/notation-parser.js"]: "site/assets/notation-parser.js",
  "tests/fixtures/pitchside/us-nationals-2011.txt": "games/" + archive,
};
const git = (...args) => execFileSync("git", ["-C", source, ...args]);
const hash = (data) => createHash("sha256").update(data).digest("hex");
const manifest = vendor + "/SOURCE.json";

if (process.argv[2] === "sync") {
  const commit = git("rev-parse", tag + "^{commit}")
    .toString()
    .trim();
  const sha256 = {};
  for (const [file, path] of Object.entries(files)) {
    const bytes = git("cat-file", "blob", commit + ":" + path);
    writeFileSync(file, bytes);
    sha256[file] = hash(bytes);
  }
  writeFileSync(
    manifest,
    JSON.stringify(
      { repository: "Planet-Kubb/pk-kubb-score", tag, commit, sha256 },
      null,
      2,
    ) + "\n",
  );
} else if (process.argv[2] !== "check") {
  throw new Error("Use sync or check.");
}

const pin = JSON.parse(readFileSync(manifest, "utf8"));
assert.equal(pin.tag, tag);
const withSource = existsSync(source + "/.git");
if (withSource)
  assert.equal(
    pin.commit,
    git("rev-parse", tag + "^{commit}")
      .toString()
      .trim(),
  );
for (const [file, path] of Object.entries(files)) {
  const bytes = readFileSync(file);
  assert.equal(
    hash(bytes),
    pin.sha256[file],
    file + " differs from the pinned release",
  );
  if (withSource)
    assert.deepEqual(bytes, git("cat-file", "blob", pin.commit + ":" + path));
}
console.log(
  "Pitchside notation reader, grammar and archive fixture match " + tag,
);
