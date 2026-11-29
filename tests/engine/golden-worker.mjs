// One carried engine's golden corpus, played in a worker thread of its own
// (tests/engine/golden.test.mjs starts one per engine, so the engines play side by
// side on the machine's cores). Posts the actions played; a failed hash throws, and
// the test sees the worker's error.
import { parentPort, workerData } from "node:worker_threads";
import { playGolden } from "./golden-play.mjs";

parentPort.postMessage(
  await playGolden(workerData.dir, { only: workerData.only ?? null }),
);
