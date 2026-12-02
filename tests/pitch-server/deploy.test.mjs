import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// deploy.sh runs here against stubs: `npx` stands in for `cf deploy` and `aws` for
// Secrets Manager. Nothing reaches AWS or Cloudflare.
async function stage(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "push-deploy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    path.join(dir, "deploy.sh"),
    await readFile("backend/pitch-server/deploy.sh"),
  );
  // Checks the bindings in its environment against EXPECT_*, that the secrets file is
  // mode 600, and keeps a copy of the file.
  await writeFile(
    path.join(dir, "npx"),
    `#!/bin/sh
set -eu
test "$1" = cf && test "$2" = deploy || exit 1
shift 2
if [ "$1" = --mode ]; then
  test "$2" = production && test "$PUSH_SECRET" = "$EXPECT_PUSH" && test -z "\${DEV_KEY:-}" || exit 1
  shift 2
else
  test "$PUSH_SECRET" = "$EXPECT_PUSH" && test "$DEV_KEY" = "$EXPECT_DEV" || exit 1
fi
test "$1" = --secrets-file && test "$#" -eq 2 || exit 1
case "$(ls -l "$2")" in -rw-------*) ;; *) exit 1 ;; esac
cat "$2" > bindings
`,
    { mode: 0o700 },
  );
  // Secrets Manager: logs each call, answers per STUB_AWS (ok, empty, fail), and puts
  // the value on stderr too, which the script must discard.
  await writeFile(
    path.join(dir, "aws"),
    `#!/bin/sh
set -eu
echo "$AWS_PROFILE $AWS_REGION $*" >> aws.log
test "$1 $2 $3" = "secretsmanager get-secret-value --secret-id" || exit 1
test "$5 $6 $7 $8" = "--query SecretString --output text" || exit 1
case "$4" in
throwing-wood/push-secret-production) v=mock-fetched-production ;;
throwing-wood/push-secret-dev) v=mock-fetched-dev ;;
throwing-wood/pitch-dev-key) v=mock-fetched-bearer ;;
*) exit 1 ;;
esac
case "\${STUB_AWS:-ok}" in
ok) echo "stub stderr $v" >&2; printf '%s\\n' "$v" ;;
empty) echo "stub stderr $v" >&2; printf '\\n' ;;
fail) echo "An error occurred (mock-denied) reading $v" >&2; exit 254 ;;
esac
`,
    { mode: 0o700 },
  );
  const run = (mode, env) =>
    spawnSync("/bin/sh", ["deploy.sh", mode], {
      cwd: dir,
      env: { PATH: dir + ":/bin:/usr/bin", ...env },
      encoding: "utf8",
    });
  const read = async (name) => {
    try {
      return await readFile(path.join(dir, name), "utf8");
    } catch {
      return "";
    }
  };
  const clear = async () => {
    await rm(path.join(dir, "bindings"), { force: true });
    await rm(path.join(dir, "aws.log"), { force: true });
  };
  return { dir, run, read, clear };
}

const expected = "PUSH_SECRET=${PUSH_SECRET}\n";
const quiet = (res) =>
  assert.doesNotMatch(res.stderr + res.stdout, /mock-|\{\{resolve/);

test("Worker deploy passes only supplied mode-specific bindings through to cf", async (t) => {
  const { dir, run, read, clear } = await stage(t);
  // A configured cf login needs no token. Supplied values never call aws.
  const prod = run("production", {
    PUSH_SECRET: "mock-production",
    DEV_KEY: "unused",
    EXPECT_PUSH: "mock-production",
  });
  assert.equal(prod.status, 0, prod.stderr);
  quiet(prod);
  assert.equal(await read("bindings"), expected);
  assert.equal(await read("aws.log"), "");
  await clear();
  const dev = run("dev", {
    PUSH_SECRET: "mock-dev",
    DEV_KEY: "mock-bearer",
    CLOUDFLARE_API_TOKEN: "mock-token",
    EXPECT_PUSH: "mock-dev",
    EXPECT_DEV: "mock-bearer",
  });
  assert.equal(dev.status, 0, dev.stderr);
  quiet(dev);
  assert.equal(await read("bindings"), expected + "DEV_KEY=${DEV_KEY}\n");
  assert.equal(await read("aws.log"), "");
  await clear();
  for (const env of [
    { PUSH_SECRET: "" },
    { PUSH_SECRET: "mock-dev", DEV_KEY: "" },
    { PUSH_SECRET: "{{resolve:mock}}", DEV_KEY: "mock-bearer" },
    { PUSH_SECRET: "mock-dev", DEV_KEY: "{{resolve:mock}}" },
    {
      PUSH_SECRET: "mock-dev",
      DEV_KEY: "mock-bearer",
      CLOUDFLARE_API_TOKEN: "{{resolve:mock}}",
    },
  ]) {
    const res = run("dev", env);
    assert.equal(res.status, 1, JSON.stringify(env));
    assert.match(res.stderr, /^deploy:/);
    quiet(res);
    assert.equal(await read("aws.log"), "");
  }
  assert.deepEqual((await readdir(dir)).sort(), ["aws", "deploy.sh", "npx"]);
});

test("Worker deploy reads an absent binding from Secrets Manager", async (t) => {
  const { dir, run, read, clear } = await stage(t);
  const prod = run("production", { EXPECT_PUSH: "mock-fetched-production" });
  assert.equal(prod.status, 0, prod.stderr);
  quiet(prod);
  const bindings = await read("bindings");
  assert.equal(bindings, expected);
  assert.equal(
    await read("aws.log"),
    "cloud-engineer us-east-1 secretsmanager get-secret-value --secret-id " +
      "throwing-wood/push-secret-production --query SecretString --output text\n",
  );
  await clear();

  const dev = run("dev", {
    AWS_PROFILE: "mock-profile",
    AWS_REGION: "mock-region",
    EXPECT_PUSH: "mock-fetched-dev",
    EXPECT_DEV: "mock-fetched-bearer",
  });
  assert.equal(dev.status, 0, dev.stderr);
  quiet(dev);
  assert.equal(await read("bindings"), expected + "DEV_KEY=${DEV_KEY}\n");
  assert.deepEqual(
    (await read("aws.log"))
      .trim()
      .split("\n")
      .map((l) => l.split(" ").slice(0, 2).join(" ") + " " + l.split(" ")[5]),
    [
      "mock-profile mock-region throwing-wood/push-secret-dev",
      "mock-profile mock-region throwing-wood/pitch-dev-key",
    ],
  );
  await clear();

  // One supplied, the other read.
  const mixed = run("dev", {
    PUSH_SECRET: "mock-dev",
    EXPECT_PUSH: "mock-dev",
    EXPECT_DEV: "mock-fetched-bearer",
  });
  assert.equal(mixed.status, 0, mixed.stderr);
  quiet(mixed);
  assert.match(await read("aws.log"), /pitch-dev-key/);
  assert.doesNotMatch(await read("aws.log"), /push-secret/);
  await clear();

  // An empty or failed read is refused before cf runs.
  for (const [mode, stub] of [
    ["production", "empty"],
    ["production", "fail"],
    ["dev", "empty"],
    ["dev", "fail"],
  ]) {
    const res = run(mode, { STUB_AWS: stub });
    assert.equal(res.status, 1, `${mode} ${stub}`);
    assert.match(res.stderr, /^deploy:/);
    quiet(res);
    assert.equal(await read("bindings"), "");
    await clear();
  }
  // A supplied PUSH_SECRET with a failed dev key read is refused too.
  const noKey = run("dev", { PUSH_SECRET: "mock-dev", STUB_AWS: "fail" });
  assert.equal(noKey.status, 1);
  quiet(noKey);
  await clear();

  assert.deepEqual((await readdir(dir)).sort(), ["aws", "deploy.sh", "npx"]);
});
