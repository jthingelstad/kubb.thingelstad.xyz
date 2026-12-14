// The reel function's code (docs/CHECKS.md). The function's name is from the highlight
// reels it once rendered; since web 3.0.24 it only checks: a shared match, a pitch's
// result, badges and score sheets, each played again on the match's own engine.
//
//   node tools/reels-bundle.mjs   write build/reels.zip and print the key it would be
//                                 uploaded as
//
// The package: backend/reels/handler.mjs bundled by esbuild to one ESM file, index.mjs
// (the AWS SDK left out: the runtime has it), and beside it package.json (type: module),
// one Lua bundle per engine the site carries with its version (engines/<major.minor>.json,
// { engine, sources }: tools/lua-bundle.mjs carriedEngines, newest first;
// docs/ENGINES.md) and wasmoon (its JavaScript and glue.wasm: it finds the wasm beside
// itself). No fonts, sounds, canvas or ffmpeg: nothing here draws. Named by a hash of its
// contents like the pages package: reels/<sha256>.zip in the code bucket. tools/infra.mjs
// uploads it when it applies the site stack; this tool only builds it.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleLua, carriedEngines } from "./lua-bundle.mjs";
import { contentHash, zipFiles } from "./pages-bundle.mjs";

export const REELS_ENTRY = "backend/reels/handler.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const read = (p) => fs.readFileSync(path.join(root, p));

// REEL_ENGINES for the package bundleReels makes: the carried major.minors, newest
// first, "0.7" or "0.8,0.7" (tools/infra.mjs passes it to both stacks).
export const reelEngines = (vendorDir) =>
  carriedEngines(vendorDir)
    .map((e) => e.mm)
    .join(",");

// The package's engines: engines/<mm>.json per carried engine, { engine, sources }.
// The same bytes for the same vendored engines (bundleLua sorts its keys).
export function engineEntries(vendorDir) {
  return carriedEngines(vendorDir).map(({ mm, version, dir }) => ({
    name: `engines/${mm}.json`,
    data: Buffer.from(
      JSON.stringify({ engine: version, sources: bundleLua(dir) }),
    ),
  }));
}

// The function's package. `vendorDir` another vendor/ folder (the tests' two engines).
export async function bundleReels({ vendorDir } = {}) {
  const result = await build({
    entryPoints: [path.join(root, REELS_ENTRY)],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    minify: false,
    legalComments: "none",
    write: false,
    logLevel: "silent",
    external: ["@aws-sdk/*", "wasmoon"],
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  });
  const entries = [
    { name: "index.mjs", data: Buffer.from(result.outputFiles[0].contents) },
    { name: "package.json", data: Buffer.from('{"type":"module"}\n') },
    ...engineEntries(vendorDir),
    ...["package.json", "dist/index.js", "dist/glue.wasm", "LICENSE"].map(
      (f) => ({
        name: `node_modules/wasmoon/${f}`,
        data: read(`node_modules/wasmoon/${f}`),
      }),
    ),
  ];
  return {
    zip: zipFiles(entries),
    key: `reels/${contentHash(entries)}.zip`,
    unzipped: entries.reduce((n, e) => n + e.data.length, 0),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fn = await bundleReels();
  fs.mkdirSync(path.join(root, "build"), { recursive: true });
  fs.writeFileSync(path.join(root, "build/reels.zip"), fn.zip);
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  console.log(
    `build/reels.zip ${mb(fn.zip.length)} (${mb(fn.unzipped)} unzipped), key ${fn.key}`,
  );
}
