// The engine's golden corpus, whole: every engine the site carries (docs/ENGINES.md)
// plays its own golden/ under this repository's wasmoon, hash for hash.
//
// It takes minutes, and it can only come out differently when the engine, wasmoon or
// the host that loads them changes. So `npm run check` plays it only then
// (tools/golden-due.mjs names what counts), and otherwise it is played when asked for:
//
//   npm run golden              this file alone
//   npm run check -- --golden   the whole check, the corpus with it
//
// The engine's own CI plays the same corpus on every change to the engine.
//
// Each carried engine plays in a worker thread of its own (golden-worker.mjs), so the
// engines' corpora play side by side, one core each, instead of one after another.
//
// KUBB_GOLDEN_SHARD=<i>/<n> (CI's golden jobs) plays shard i of n: each engine's
// matches dealt across the n shards by their recorded action counts (longest first, to
// the shard with the fewest so far), so the n shards together play every match once,
// and each still checks that the corpora on disk are the pinned ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { carriedEngines } from "../../tools/lua-bundle.mjs";
import { dealShard } from "./golden-play.mjs";

const manifest = JSON.parse(
  fs.readFileSync(new URL("../../vendor/engine/engine.json", import.meta.url)),
);

// The actions an engine folder's corpus played, from a worker; its failure, if any.
const playInWorker = (dir, only = null) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./golden-worker.mjs", import.meta.url), {
      workerData: { dir, only },
    });
    let actions;
    worker.once("message", (n) => (actions = n));
    worker.once("error", reject);
    worker.once("exit", (code) =>
      code === 0 && actions !== undefined
        ? resolve(actions)
        : reject(
            new Error(`${dir}: the worker stopped (${code}) without a result`),
          ),
    );
  });

// Each match's recorded actions in an engine folder's corpus.
const corpusOf = (dir) =>
  JSON.parse(fs.readFileSync(path.join(dir, "golden/hashes.json"))).matches.map(
    (m) => m.actions.length,
  );

const shard = process.env.KUBB_GOLDEN_SHARD;

test("the engine's golden corpus, every hash, under this wasmoon", async () => {
  const carried = carriedEngines();
  assert.equal(carried[0].version, manifest.version);
  let played;
  if (shard) {
    const [i, n] = shard.split("/").map(Number);
    assert.ok(n >= 1 && i >= 1 && i <= n, `KUBB_GOLDEN_SHARD=${shard}`);
    const sum = (xs) => xs.reduce((a, b) => a + b, 0);
    // every corpus on disk is the pinned one, whichever matches this shard plays
    played = carried.map(({ dir, version }) => [version, sum(corpusOf(dir))]);
    await Promise.all(
      carried.map(async ({ dir, version }) => {
        const lengths = corpusOf(dir);
        const only = dealShard(lengths, i, n);
        if (!only.length) return;
        const actions = await playInWorker(dir, only);
        assert.equal(
          actions,
          sum(only.map((j) => lengths[j])),
          `${version}: shard ${shard}`,
        );
      }),
    );
  } else
    played = await Promise.all(
      carried.map(async ({ dir, version }) => [
        version,
        await playInWorker(dir),
      ]),
    );
  // 3.2 alone (1150 actions): web 3.2.0 dropped 3.1, 3.0, 2.1 and 1.13 together (Jamie,
  // 2026-12-17; docs/ENGINES.md). Earlier engines' counts are in this file's git log.
  assert.deepEqual(
    played,
    carried.map(({ version }) => [version, 1150]),
  );
  assert.deepEqual(
    carried.map(({ version }) => version.split(".").slice(0, 2).join(".")),
    ["3.2"],
  );
});
