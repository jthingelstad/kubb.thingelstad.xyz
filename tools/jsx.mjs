// JSX, one setting for every place that reads it: Preact's automatic runtime
// (docs/CLIENT.md "Preact"). tools/build.mjs bundles .jsx with JSX; Node has no JSX of
// its own, so the tests run with tools/jsx-register.mjs (`node --import`), which turns a
// .jsx module into JavaScript with esbuild as Node loads it, with the same settings.
import fs from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

export const JSX = { jsx: "automatic", jsxImportSource: "preact" };

export function registerJsx() {
  registerHooks({
    load(url, context, nextLoad) {
      if (!url.startsWith("file:") || !url.endsWith(".jsx"))
        return nextLoad(url, context);
      const file = fileURLToPath(url);
      const { code } = transformSync(fs.readFileSync(file, "utf8"), {
        ...JSX,
        loader: "jsx",
        format: "esm",
        target: "es2022",
        sourcefile: file,
        sourcemap: "inline",
      });
      return { format: "module", source: code, shortCircuit: true };
    },
  });
}
