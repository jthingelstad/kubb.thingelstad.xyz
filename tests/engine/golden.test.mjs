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
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Worker } from "node:worker_threads";
import { carriedEngines } from "../../tools/lua-bundle.mjs";

const manifest = JSON.parse(
  fs.readFileSync(new URL("../../vendor/engine/engine.json", import.meta.url)),
);

// The actions an engine folder's corpus played, from a worker; its failure, if any.
const playInWorker = (dir) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./golden-worker.mjs", import.meta.url), {
      workerData: { dir },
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

test("the engine's golden corpus, every hash, under this wasmoon", async () => {
  const carried = carriedEngines();
  assert.equal(carried[0].version, manifest.version);
  const played = await Promise.all(
    carried.map(async ({ dir, version }) => [version, await playInWorker(dir)]),
  );
  // 1.7.0's own corpus (its golden hashes moved: the faithful pieces and the computer's
  // hand): 29 matches, 1162 actions; 1.5.0's: 29 matches, 1173 actions, a match applied
  // again through applyFrom with the live check and rebuilt (m28) and the blind throw to go
  // (m29) among them; 1.4.2 keeps 1.4.1's and 1.4.0's (1.3.0's): 21 matches, 886 actions;
  // 1.5 and 1.4 are carried for the iPhone builds on them (docs/ENGINES.md; 1.0 was
  // dropped 2026-11-28).
  assert.deepEqual(played, [
    [manifest.version, 1162],
    ["1.5.0", 1173],
    ["1.4.2", 886],
  ]);
});
