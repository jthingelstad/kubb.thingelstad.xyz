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
  // mode 600, and keeps a copy of the file. Logs each Worker's deploy in order: the
  // owner of the objects (production) with the secret, then `pitch` with none.
  await writeFile(
    path.join(dir, "npx"),
    `#!/bin/sh
set -eu
# --no first: never an unpinned cf fetched from the registry
test "$1" = --no && test "$2" = cf && test "$3" = deploy || exit 1
shift 3
test "$1" = --mode || exit 1
test -z "\${DEV_KEY:-}" || exit 1
if test "$2" = pitch; then
  test "$#" -eq 2 && test -z "\${PUSH_SECRET+set}" && test -z "\${CARD_KEY+set}" || exit 1
  echo pitch >> deploys
  exit 0
fi
test "$2" = production || exit 1
test "$PUSH_SECRET" = "$EXPECT_PUSH" || exit 1
test "$CARD_KEY" = "$EXPECT_CARD" || exit 1
echo production >> deploys
shift 2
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
throwing-wood/card-key) v=mock-fetched-card ;;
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
    await rm(path.join(dir, "deploys"), { force: true });
    await rm(path.join(dir, "aws.log"), { force: true });
  };
  return { dir, run, read, clear };
}

const expected = "PUSH_SECRET=${PUSH_SECRET}\nCARD_KEY=${CARD_KEY}\n";
const quiet = (res) =>
  assert.doesNotMatch(res.stderr + res.stdout, /mock-|\{\{resolve/);

test("Worker deploy passes only the supplied production binding through to cf", async (t) => {
  const { dir, run, read, clear } = await stage(t);
  // A configured cf login needs no token. Supplied values never call aws, and a
  // DEV_KEY in the environment never reaches the deployed Worker.
  const prod = run("production", {
    PUSH_SECRET: "mock-production",
    CARD_KEY: "mock-card",
    DEV_KEY: "unused",
    EXPECT_PUSH: "mock-production",
    EXPECT_CARD: "mock-card",
  });
  assert.equal(prod.status, 0, prod.stderr);
  quiet(prod);
  assert.equal(await read("bindings"), expected);
  assert.equal(await read("deploys"), "production\npitch\n");
  assert.equal(await read("aws.log"), "");
  await clear();
  const token = run("production", {
    PUSH_SECRET: "mock-production",
    CARD_KEY: "mock-card",
    CLOUDFLARE_API_TOKEN: "mock-token",
    EXPECT_PUSH: "mock-production",
    EXPECT_CARD: "mock-card",
  });
  assert.equal(token.status, 0, token.stderr);
  quiet(token);
  await clear();
  for (const env of [
    { PUSH_SECRET: "" },
    { PUSH_SECRET: "{{resolve:mock}}" },
    { PUSH_SECRET: "mock-production", CARD_KEY: "" },
    { PUSH_SECRET: "mock-production", CARD_KEY: "{{resolve:mock}}" },
    {
      PUSH_SECRET: "mock-production",
      CARD_KEY: "mock-card",
      CLOUDFLARE_API_TOKEN: "{{resolve:mock}}",
    },
  ]) {
    const res = run("production", env);
    assert.equal(res.status, 1, JSON.stringify(env));
    assert.match(res.stderr, /^deploy:/);
    quiet(res);
    assert.equal(await read("aws.log"), "");
    assert.equal(await read("deploys"), "");
  }
  // the dev mode, and any other, is refused before anything is read or deployed
  for (const mode of ["dev", "", "staging"]) {
    const res = run(mode, { PUSH_SECRET: "mock-production" });
    assert.equal(res.status, 2, mode);
    assert.match(res.stderr, /usage: deploy.sh production/);
    assert.equal(await read("aws.log"), "");
    assert.equal(await read("bindings"), "");
  }
  assert.deepEqual((await readdir(dir)).sort(), ["aws", "deploy.sh", "npx"]);
});

test("Worker deploy reads an absent binding from Secrets Manager", async (t) => {
  const { dir, run, read, clear } = await stage(t);
  const prod = run("production", {
    EXPECT_PUSH: "mock-fetched-production",
    EXPECT_CARD: "mock-fetched-card",
  });
  assert.equal(prod.status, 0, prod.stderr);
  quiet(prod);
  const bindings = await read("bindings");
  assert.equal(bindings, expected);
  assert.equal(
    await read("aws.log"),
    "cloud-engineer us-east-1 secretsmanager get-secret-value --secret-id " +
      "throwing-wood/push-secret-production --query SecretString --output text\n" +
      "cloud-engineer us-east-1 secretsmanager get-secret-value --secret-id " +
      "throwing-wood/card-key --query SecretString --output text\n",
  );
  await clear();

  const other = run("production", {
    AWS_PROFILE: "mock-profile",
    AWS_REGION: "mock-region",
    EXPECT_PUSH: "mock-fetched-production",
    EXPECT_CARD: "mock-fetched-card",
  });
  assert.equal(other.status, 0, other.stderr);
  quiet(other);
  assert.match(
    await read("aws.log"),
    /^mock-profile mock-region .*push-secret-production/,
  );
  await clear();

  // An empty or failed read is refused before cf runs.
  for (const stub of ["empty", "fail"]) {
    const res = run("production", { STUB_AWS: stub });
    assert.equal(res.status, 1, stub);
    assert.match(res.stderr, /^deploy:/);
    quiet(res);
    assert.equal(await read("bindings"), "");
    await clear();
  }

  assert.deepEqual((await readdir(dir)).sort(), ["aws", "deploy.sh", "npx"]);
});
