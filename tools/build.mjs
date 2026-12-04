// Build dist/: the files in public/, the game client bundled from src/main.js,
// wasmoon's WebAssembly Lua VM, the Lua sources (tools/lua-bundle.mjs), the
// pages from src/site/, and the files written from them (sitemap.xml,
// robots.txt, llms.txt, .well-known/security.txt, revision.json, version.json).
//
// version.json is the release (src/site/release.js): the web game's version
// (package.json), the web commit (GITHUB_SHA in CI, else git rev-parse HEAD)
// and the vendored kubb-engine's version. The pages carry the
// same object as config.release; the client asks for version.json to tell a
// player when a newer deploy is out (src/net/freshness.js).
//
//   node tools/build.mjs                          local, preview and CI checks
//   KUBB_PRODUCTION=true node tools/build.mjs     the deploy build
//
// Everything under dist/assets/ carries a content hash in its name and is
// cached for a year; the pages name those files, so a page always loads the
// client it was built with. The deploy build differs in two ways: the pitch
// server's address is the production one (PITCH_URL in src/site/site.mjs) and
// the pages load Tinylytics (once its site id is set, and only on the
// production host).
//
// Sitemap lastmod is the last commit that touched a page's sources, never the
// build time (search-consoles rule, 2026-10-28). CI checks out full history.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PAGES } from "../src/site/pages.mjs";
import { makeRelease } from "../src/site/release.js";
import { versionsFile } from "../src/site/versions.mjs";
import { bundleFile, carriedEngines } from "./lua-bundle.mjs";
import { associationKey } from "./delivery-plan.mjs";
import { robotsTxt, playRobotsTxt, PLAY_ROBOTS } from "../src/site/robots.mjs";
import { SECURITY_TXT_PATH, securityTxt } from "../src/site/security-txt.mjs";
import {
  API_URL,
  APP_STORE_URL,
  PITCHSIDE_APP_STORE_URL,
  PITCHSIDE_TESTFLIGHT_URL,
  LOCAL_PITCH_URL,
  GAME_READY,
  PITCH_URL,
  NEWSLETTER_URL,
  ORIGIN,
  SITE_TITLE,
  gameBase,
} from "../src/site/site.mjs";

const git = (...args) => {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};
const lastCommit = (paths) =>
  (paths.length && git("log", "-1", "--format=%cI", "--", ...paths)) ||
  git("log", "-1", "--format=%cI") ||
  new Date().toISOString();
const hash = (bytes) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 12);

// The pitch server the client is given: PITCH_URL in the deploy build; in every other
// build (local, preview, the browser tests, CI) the pitch server on this machine
// (LOCAL_PITCH_URL, `npm run dev`'s), so a page built here never opens a pitch on a
// server in the cloud. KUBB_PITCH_URL over all. (2026-11-22: the default was the cloud
// dev Worker, which pushed into the live games bucket; a QA run's pages, built by the
// browser tests into the dist/ a running `npm run dev` served, played four pitches
// there. That Worker, and its KUBB_DEV_WORKER switch, were removed on 2026-12-02.)
export function pitchUrl(production, env = process.env) {
  if (env.KUBB_PITCH_URL) return env.KUBB_PITCH_URL;
  return production ? PITCH_URL : LOCAL_PITCH_URL;
}

// A file under dist/assets/, named <name>-<hash><ext>.
async function hashedAsset(from, name) {
  const bytes = await fs.readFile(from);
  const ext = path.extname(from);
  const file = `assets/${name}-${hash(bytes)}${ext}`;
  await fs.writeFile(path.join("dist", file), bytes);
  return `/${file}`;
}

// The release this build is (src/site/release.js): the label "0.8.0 (0.9.0)" is the
// app's version and the newest carried engine's; the older ones are only in its detail
// ("Also plays 0.7.4").
export function releaseOf(version, web, carried) {
  return makeRelease({
    version,
    web,
    engine: carried[0]?.version ?? null,
    also: carried.slice(1).map((e) => e.version),
  });
}

// The page config's engines map (src/site/config.js): every carried engine's bundle
// (build/lua-sources-<mm>.json) as a hashed asset, by major.minor, newest first. The
// newest keeps the asset name it always had; an older one's name carries its minor.
export async function configEngines(carried, asset) {
  const engines = {};
  for (const [i, { mm, version }] of carried.entries())
    engines[mm] = {
      version,
      luaUrl: await asset(
        bundleFile("build", mm),
        i === 0 ? "lua-sources" : `lua-sources-${mm}`,
      ),
    };
  return engines;
}

export async function writeAssociation(root, team) {
  if (!team) return;
  if (!/^[A-Z0-9]{10}$/.test(team))
    throw new Error("APPLE_TEAM_ID must be ten uppercase letters or digits");
  const file = path.join(root, associationKey);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const details = [{ appID: team + ".com.throwingwood.app", paths: ["/p/*"] }];
  await fs.writeFile(
    file,
    JSON.stringify({ applinks: { apps: [], details } }) + "\n",
  );
}

export async function buildSite({
  production = process.env.KUBB_PRODUCTION === "true",
  quiet = false,
} = {}) {
  const pkg = JSON.parse(await fs.readFile("package.json", "utf8"));

  // Each carried engine's Lua sources (vendor/engine, vendor/engines/<mm>), one
  // module map apiece.
  execFileSync(process.execPath, ["tools/lua-bundle.mjs"], {
    stdio: quiet ? "ignore" : "inherit",
  });
  const carried = carriedEngines();

  await fs.rm("dist", { recursive: true, force: true });
  await fs.cp("public", "dist", { recursive: true });
  await fs.mkdir("dist/assets", { recursive: true });
  await fs.copyFile(
    "vendor/pk-kubb-score/LICENSE-Peggy.txt",
    "dist/assets/LICENSE-Peggy.txt",
  );
  await writeAssociation("dist", process.env.APPLE_TEAM_ID);

  // The client. wasmoon's Node-only branches import Node modules it never
  // reaches in a browser; they stay external.
  const entries = {
    main: "src/main.js",
    neighbours: "src/engine/neighbours-worker.js",
    stats: "src/pitchside/view.js",
    statsWorker: "src/pitchside/report-worker.js",
  };
  const result = await build({
    entryPoints: entries,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    minify: true,
    sourcemap: "linked",
    legalComments: "linked",
    external: ["url", "module", "fs", "path", "node:*"],
    outdir: "dist/assets",
    entryNames: "[name]-[hash]",
    assetNames: "[name]-[hash]",
    metafile: true,
    logLevel: quiet ? "silent" : "warning",
  });
  const assets = {};
  for (const [file, meta] of Object.entries(result.metafile.outputs)) {
    const url = `/${path.relative("dist", file).split(path.sep).join("/")}`;
    if (file.endsWith(".css")) assets.css = url;
    if (!file.endsWith(".js")) continue;
    const entry = Object.keys(entries).find(
      (name) => entries[name] === meta.entryPoint,
    );
    if (entry) assets[entry] = url;
  }
  for (const name of Object.keys(entries)) {
    if (!assets[name]) throw new Error(`esbuild wrote no ${name} entry`);
  }

  const commit = process.env.GITHUB_SHA || git("rev-parse", "HEAD") || null;
  const engine = carried[0].version;
  const engines = await configEngines(carried, hashedAsset);
  const newest = carried[0].mm;
  const release = releaseOf(pkg.version, commit, carried);
  const config = {
    version: pkg.version,
    commit,
    pitchUrl: pitchUrl(production),
    apiUrl: API_URL,
    wasmUrl: await hashedAsset("node_modules/wasmoon/dist/glue.wasm", "glue"),
    luaUrl: engines[newest].luaUrl,
    neighboursUrl: assets.neighbours,
    engine,
    engines,
    release,
    sounds: "/sounds/",
    // the game's own host where it is live (play.throwingwood.com, the deploy build
    // with "playHost"), else "": the reading pages' links to the game
    gameBase: gameBase(production),
    // the game's HOME: the launcher at the game's host's root where it is live, else
    // the home page's ways to start
    home: gameBase(production) ? "/" : "/#play",
  };

  for (const page of PAGES) {
    const file = path.join("dist", page.file);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      page.render({ tinylytics: production, config, assets }),
    );
  }

  const indexed = PAGES.filter((page) => !page.noindex);
  await fs.writeFile(
    "dist/sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed
      .map(
        (page) =>
          `  <url>\n    <loc>${ORIGIN}${page.path}</loc>\n    <lastmod>${lastCommit(page.sources)}</lastmod>\n  </url>`,
      )
      .join("\n")}\n</urlset>\n`,
  );
  await fs.writeFile("dist/robots.txt", robotsTxt(ORIGIN));
  await fs.writeFile("dist" + PLAY_ROBOTS, playRobotsTxt());
  await fs.mkdir(path.dirname(path.join("dist", SECURITY_TXT_PATH)), {
    recursive: true,
  });
  await fs.writeFile(path.join("dist", SECURITY_TXT_PATH), securityTxt(ORIGIN));
  await fs.writeFile(
    "dist/llms.txt",
    `# ${SITE_TITLE}

> Kubb is the lawn game where you throw sticks of wood at blocks of wood. Knock them all over, then topple the king. Kubb: Throwing Wood plays by the U.S. National Kubb Championship rules. You can play it in your browser, on iPhone and iPad (free on the App Store) and on Playdate (in development). All three run one engine, the Kubb Engine. ${GAME_READY ? "On the web you can start a pitch and send the link to friends. You can also play or watch the computer, or practice." : "The game is still being built. The pages are up, but a pitch does not play yet."}

## Pages

- [Home](${ORIGIN}/): the game, and the web game itself: play the computer, start a pitch, practice, watch the computer, or join an open game.
- [iPhone and iPad](${ORIGIN}/ios/): the app, free on the [App Store](${APP_STORE_URL}). New versions can be tested early on TestFlight.
- [Playdate](${ORIGIN}/playdate/): the Playdate game, thrown with the crank. Still in development.
- [The Kubb Engine](${ORIGIN}/engine/): the one engine all three run, and how it was checked against real tournament games and video.
- [Kubb sites we love](${ORIGIN}/love/): USA Kubb, the Kubb World Championship, Minnesota Kubb, Planet Kubb and JP's Backyard Games.
- [How to play](${ORIGIN}/rules/): the rules of kubb in five short cards, and how to throw on the web.
- [Practice](${ORIGIN}/practice/): the practice pitch.
- [Kubb: Pitchside](${ORIGIN}/pitchside/): an iPhone app for keeping score of real games of kubb, played on grass. It comes with fourteen real games from the Planet Kubb archive, and keeps each finished game on the phone and in the scorer's own iCloud Drive; nothing is sent to us. On the [App Store](${PITCHSIDE_APP_STORE_URL}), with a [public beta on TestFlight](${PITCHSIDE_TESTFLIGHT_URL}). Its [support](${ORIGIN}/pitchside/support/) and [privacy](${ORIGIN}/pitchside/privacy/) pages are its own.
- [Support](${ORIGIN}/support/): how to reach Jamie, who makes the game, and quick answers.
- [Privacy](${ORIGIN}/privacy/): what the game keeps, on the web and on iPhone.
- [Newsletter](${NEWSLETTER_URL}): news when there is something new to throw, sent by Buttondown. The sign-up form is at the end of the home page.

A pitch at /p/<code> is one group's game, reached by its link; those pages are not indexed.

## Related

- [Kubb: Throwing Wood on Jamie's Playdate games site](https://playdate.thingelstad.xyz/throwing-wood/)
- [The Kubb Engine's source](https://github.com/jthingelstad/kubb-engine)
`,
  );
  await fs.writeFile(
    "dist/revision.json",
    JSON.stringify({
      version: pkg.version,
      commit: config.commit,
      production,
      builtAt: new Date().toISOString(),
    }) + "\n",
  );
  await fs.writeFile("dist/version.json", JSON.stringify(release) + "\n");
  // what is current, for an app to tell its player to update (docs/VERSIONS.md)
  await fs.writeFile(
    "dist/versions.json",
    JSON.stringify(versionsFile(release)) + "\n",
  );
  if (!quiet)
    console.log(
      `Built ${PAGES.length} pages${production ? " (deploy build)" : ""}; pitch server ${config.pitchUrl ?? "none"}; Lua ${config.luaUrl ?? "not bundled yet"}`,
    );
  return { config, assets };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildSite();
