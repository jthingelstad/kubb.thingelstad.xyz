// One engine folder's golden corpus (its golden/, docs/DETERMINISM.md in the engine)
// played by that engine under this repository's wasmoon, each hash held to the corpus.
// Returns the actions played. `matches` plays only that many from the front: the whole
// corpus takes minutes, and a test of which folder an engine plays from needs one match.
// `only` plays just the matches at those indices (from 0), for a shard of the corpus.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { clientLabel } from "../../src/net/sync.js";

const pkg = JSON.parse(
  fs.readFileSync(new URL("../../package.json", import.meta.url)),
);

export async function playGolden(
  dir,
  { matches = Infinity, only = null } = {},
) {
  const at = (f) => fs.readFileSync(path.join(dir, f));
  const engineJson = JSON.parse(at("engine.json"));
  const corpus = JSON.parse(at("golden/hashes.json"));
  // the engine that wrote the corpus: a hash-neutral release keeps the one before it
  // (0.3.0 plays 0.2.0's corpus), so it is never newer than the engine
  const num = (v) => v.split(".").map(Number);
  const [a, b] = [num(corpus.version), num(engineJson.version)];
  assert.ok(
    a[0] < b[0] ||
      (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] <= b[2]))),
    `corpus ${corpus.version}, engine ${engineJson.version}`,
  );
  const e = await Engine.create({
    sources: {
      ...bundleLua(dir),
      "golden/drive": at("golden/drive.lua").toString("utf8"),
    },
    client: clientLabel(pkg.version),
  });
  assert.equal(e.version, engineJson.version);
  await e.lua.doString(`import "golden/drive"`);
  const count = Math.min(matches, corpus.matches.length);
  const picked = only
    ? [...only].sort((x, y) => x - y)
    : [...Array(count).keys()];
  assert.ok(
    picked.every(
      (i) => Number.isInteger(i) && i >= 0 && i < corpus.matches.length,
    ),
    `matches ${picked} of ${corpus.matches.length}`,
  );
  const want = `{${picked.map((i) => `[${i + 1}] = true`).join(", ")}}`;
  const played = JSON.parse(
    await e.lua.doString(`
      local want, out = ${want}, {}
      for i, m in ipairs(tw.golden.matches()) do
        if want[i] then out[#out + 1] = tw.golden.play(m) end
      end
      return tw.web.json.encode(out)`),
  );
  assert.equal(played.length, picked.length);
  let actions = 0;
  played.forEach((m, k) => {
    const want = corpus.matches[picked[k]];
    assert.equal(m.name, want.name);
    assert.equal(m.start, want.start, `${m.name}: the starting hash`);
    assert.deepEqual(m.actions, want.actions, `${m.name}: the actions`);
    assert.deepEqual(m.winner, want.winner, `${m.name}: the winner`);
    assert.equal(m.turns, want.turns, `${m.name}: the turn count`);
    actions += m.actions.length;
  });
  return actions;
}

// The match indices of shard i (from 1) of n: dealt by recorded actions, longest first.
export function dealShard(lengths, i, n) {
  const load = Array(n).fill(0);
  const mine = [];
  [...lengths.keys()]
    .sort((x, y) => lengths[y] - lengths[x] || x - y)
    .forEach((j) => {
      const to = load.indexOf(Math.min(...load));
      load[to] += lengths[j];
      if (to === i - 1) mine.push(j);
    });
  return mine.sort((x, y) => x - y);
}
