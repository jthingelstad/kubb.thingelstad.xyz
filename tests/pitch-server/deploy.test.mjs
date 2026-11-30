import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("Worker deploy passes only resolved mode-specific bindings through to cf", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "push-deploy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    path.join(dir, "deploy.sh"),
    await readFile("backend/pitch-server/deploy.sh"),
  );
  await writeFile(
    path.join(dir, "npx"),
    `#!/bin/sh
set -eu
test "$1" = cf && test "$2" = deploy || exit 1
shift 2
if [ "$1" = --mode ]; then
  test "$2" = production && test "$PUSH_SECRET" = mock-production && test -z "\${DEV_KEY:-}" || exit 1
  shift 2
else
  test "$PUSH_SECRET" = mock-dev && test "$DEV_KEY" = mock-bearer || exit 1
fi
test "$1" = --secrets-file && test "$#" -eq 2 || exit 1
cat "$2" > bindings
`,
    { mode: 0o700 },
  );
  const run = (mode, env) =>
    spawnSync("/bin/sh", ["deploy.sh", mode], {
      cwd: dir,
      env: { PATH: dir + ":/bin:/usr/bin", ...env },
      encoding: "utf8",
    });
  const expected = "PUSH_SECRET=${PUSH_SECRET}\n";
  // A configured cf login needs no token. No credentials or SDK are available here.
  const prod = run("production", {
    PUSH_SECRET: "mock-production",
    DEV_KEY: "unused",
  });
  assert.equal(prod.status, 0, prod.stderr);
  assert.equal(await readFile(path.join(dir, "bindings"), "utf8"), expected);
  const dev = run("dev", {
    PUSH_SECRET: "mock-dev",
    DEV_KEY: "mock-bearer",
    CLOUDFLARE_API_TOKEN: "mock-token",
  });
  assert.equal(dev.status, 0, dev.stderr);
  assert.equal(
    await readFile(path.join(dir, "bindings"), "utf8"),
    expected + "DEV_KEY=${DEV_KEY}\n",
  );
  for (const env of [
    {},
    { PUSH_SECRET: "mock-dev" },
    { PUSH_SECRET: "{{resolve:mock}}", DEV_KEY: "mock-bearer" },
    { PUSH_SECRET: "mock-dev", DEV_KEY: "{{resolve:mock}}" },
    {
      PUSH_SECRET: "mock-dev",
      DEV_KEY: "mock-bearer",
      CLOUDFLARE_API_TOKEN: "{{resolve:mock}}",
    },
  ]) {
    const res = run("dev", env);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^deploy:/);
    assert.doesNotMatch(res.stderr + res.stdout, /mock-|\{\{resolve/);
  }
  assert.deepEqual((await readdir(dir)).sort(), [
    "bindings",
    "deploy.sh",
    "npx",
  ]);
});
