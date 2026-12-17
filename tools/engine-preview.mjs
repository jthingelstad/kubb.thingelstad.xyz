// Run the full game on a local engine. No release files, saved matches on
// the live site or client vendors change. Use a fresh origin for each build.
// Run npm run build, then npm run candidate. For a different checkout use
// node tools/engine-preview.mjs <directory with engine.json and sources.json>.
// Stop with Control-C. This removes the temporary local distribution.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRelease } from "../src/site/release.js";
import { startPreview } from "./preview.mjs";

const solo = "/p/backyard?solo=1";
const read = async (dir, name) =>
  JSON.parse(await fs.readFile(path.join(dir, name), "utf8"));

export async function startEnginePreview(directory, port = 0) {
  const manifest = await read(directory, "engine.json");
  const bytes = await fs.readFile(path.join(directory, "sources.json"));
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== manifest.bundle.sha256)
    throw Error("Engine bundle and manifest disagree");
  const { version } = manifest;
  const mm = version.split(".").slice(0, 2).join(".");
  const url = "/assets/local-" + hash + ".json";
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wood-preview-"));
  const clean = () => fs.rm(root, { recursive: true, force: true });
  try {
    await fs.cp("dist", root, { recursive: true });
    const html = await fs.readFile(path.join(root, "pitch/index.html"), "utf8");
    const config =
      /(<script type="application\/json" id="kubb-config">)([^<]+)(<\/script>)/;
    const pitch = JSON.parse(html.match(config)?.[2] ?? "null");
    if (
      !pitch ||
      pitch.gameBase ||
      pitch.counts ||
      pitch.errors ||
      pitch.pitchUrl !== "ws://127.0.0.1:8797" ||
      pitch.apiUrl !== "/api"
    )
      throw Error(
        "Run npm run build locally before starting the engine preview",
      );

    const release = makeRelease({
      ...pitch.release,
      engine: version,
      also: [],
    });
    const versions = await read(root, "versions.json");
    versions.web.engines = [version];
    versions.social = {};
    versions.pitch.servers = [];
    await fs.writeFile(
      path.join(root, "version.json"),
      JSON.stringify(release),
    );
    await fs.writeFile(
      path.join(root, "versions.json"),
      JSON.stringify(versions),
    );
    await fs.writeFile(path.join(root, url), bytes);
    const server = await startPreview({
      root,
      port,
      offlineHome: solo,
      page: (html) =>
        html.replace(config, (_, start, text, end) => {
          const c = JSON.parse(text);
          c.engine = version;
          c.release = release;
          c.luaUrl = url;
          c.engines = { [mm]: { version, luaUrl: url } };
          c.home = "/play/";
          c.pitchUrl = c.apiUrl = c.turnstile = null;
          c.counts = c.errors = null;
          return start + JSON.stringify(c).replaceAll("<", "\\u003c") + end;
        }),
    });
    return {
      version,
      hash,
      base: "http://127.0.0.1:" + server.address().port,
      async close() {
        await new Promise((resolve) => server.close(resolve));
        await clean();
      },
    };
  } catch (error) {
    await clean();
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2];
  if (!directory)
    throw Error(
      "Run npm run build, then node tools/engine-preview.mjs <development directory> [--play]",
    );
  const { base, version, hash, close } = await startEnginePreview(
    directory,
    Number(process.env.PORT ?? 0),
  );
  const play = process.argv.includes("--play");
  if (play && !version.startsWith("3.2.")) {
    await close();
    throw Error("Expected a 3.2 candidate, got " + version);
  }
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, close);
  console.log("Local engine", version, hash, base + "/practice/");
  console.log("Play a match", base + "/");
  console.log("Press Control-C to stop the offline preview.");
  if (play && process.platform === "darwin") {
    execFile("/usr/bin/open", [base + "/"], (err) => {
      if (err) console.warn("Open the match link in a browser on this Mac.");
    });
  }
}
