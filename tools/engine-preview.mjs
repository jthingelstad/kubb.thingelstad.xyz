// Serve a development build on loopback only. The distribution and vendor
// stay intact. A fresh origin isolates saves from released clients.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startPreview } from "./preview.mjs";

const directory = process.argv[2];
if (!directory)
  throw Error(
    "Run npm run build, then node tools/engine-preview.mjs <development directory>",
  );
const manifest = JSON.parse(
  await fs.readFile(path.join(directory, "engine.json"), "utf8"),
);
const bytes = await fs.readFile(path.join(directory, "sources.json"));
const hash = createHash("sha256").update(bytes).digest("hex");
if (hash !== manifest.bundle.sha256)
  throw Error("Engine bundle and manifest disagree");
const { version } = manifest;
const mm = version.split(".").slice(0, 2).join(".");
const root = await fs.mkdtemp(path.join(os.tmpdir(), "wood-preview-"));
const url = "/assets/local-" + hash + ".json";
async function clean() {
  await fs.rm(root, { recursive: true, force: true });
}
try {
  await fs.cp("dist", root, { recursive: true });
  await fs.writeFile(path.join(root, url), bytes);
  const server = await startPreview({
    root,
    port: Number(process.env.PORT ?? 0),
    page: (html) =>
      html.replace(
        /(<script type="application\/json" id="kubb-config">)([^<]+)(<\/script>)/,
        (_, start, text, end) => {
          const c = JSON.parse(text);
          c.engine = version;
          c.luaUrl = url;
          c.engines = { [mm]: { version, luaUrl: url } };
          c.pitchUrl = null;
          c.counts = c.errors = null;
          return start + JSON.stringify(c).replaceAll("<", "\\u003c") + end;
        },
      ),
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close(clean));
  console.log(
    "Local engine",
    version,
    hash,
    "http://127.0.0.1:" + server.address().port + "/practice/",
  );
} catch (error) {
  await clean();
  throw error;
}
