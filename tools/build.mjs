// Build dist/: the files in public/, the game client bundled from src/main.js,
// wasmoon's WebAssembly Lua VM, the Lua sources (tools/lua-bundle.mjs), the
// pages from src/site/, and the files written from them (sitemap.xml,
// robots.txt, llms.txt, .well-known/security.txt, revision.json, version.json, versions.json,
// names-words.json, look.json, badges.json, and the installed game's manifest.webmanifest and sw.js:
// src/site/pwa.mjs).
//
// names-words.json is the newest vendored engine's own names.words answer (its hash is
// the engine's), for the Apple apps to give their engines (names.extend, docs/VERSIONS.md
// "names-words.json"); written from the engine here, never by hand. look.json is the same
// engine's look.make of the web's recolouring (tools/look.mjs, docs/VERSIONS.md "/look.json").
// badges.json is that engine's badges.list with src/badges/badges-over.json laid over it
// (tools/badges-list.mjs, docs/VERSIONS.md "/badges.json").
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
import { piecesData } from "./pieces.mjs";
import { makeRelease } from "../src/site/release.js";
import { versionsFile } from "../src/site/versions.mjs";
import { bundleFile, carriedEngines } from "./lua-bundle.mjs";
import { JSX } from "./jsx.mjs";
import { liveEngines } from "./vendor.mjs";
import { NAMES_WORDS_PATH, engineWords, wordsText } from "./names-words.mjs";
import { LOOK_PATH, engineLook, lookText } from "./look.mjs";
import { BADGES_PATH, badgesText, engineServed } from "./badges-list.mjs";
import {
  MANIFEST_PATH,
  SW_PATH,
  manifest,
  precacheFiles,
  swSource,
} from "../src/site/pwa.mjs";
import { associationKey } from "./delivery-plan.mjs";
import { robotsTxt, playRobotsTxt, PLAY_ROBOTS } from "../src/site/robots.mjs";
import { SECURITY_TXT_PATH, securityTxt } from "../src/site/security-txt.mjs";
import { llmsTxt } from "../src/site/llms.mjs";
import {
  API_URL,
  LOCAL_PITCH_URL,
  PITCH_URL,
  ORIGIN,
  gameBase,
  PLAY_HOST,
  TURNSTILE_SCRIPT,
  turnstileKey,
} from "../src/site/site.mjs";
import { COLLECTOR as COUNTS_COLLECTOR } from "../src/net/counts.js";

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
// An older engine pinned live (vendor/engine.json, docs/ENGINES.md) is marked
// `live: true`: a pitch still plays on it.
export async function configEngines(carried, asset, live = []) {
  const engines = {};
  for (const [i, { mm, version }] of carried.entries())
    engines[mm] = {
      version,
      luaUrl: await asset(
        bundleFile("build", mm),
        i === 0 ? "lua-sources" : `lua-sources-${mm}`,
      ),
      ...(i > 0 && live.includes(mm) ? { live: true } : {}),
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

// The GitHub Preview APK's signing certificate (throwingwood-android
// docs/PREVIEW.md; every Preview release names it). Public, like any APK's.
export const ANDROID_PREVIEW_CERT =
  "D1:63:D9:5D:CF:3B:9C:B2:25:48:2C:19:A8:75:6A:FB:5E:10:49:55:FD:28:43:13:73:EF:AE:CF:6B:AE:74:67";

function androidTarget(pkg, fingerprint) {
  if (!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint))
    throw new Error("Invalid Android signing fingerprint");
  return {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: pkg,
      sha256_cert_fingerprints: [fingerprint],
    },
  };
}

// The Play app's entry waits for its signing fingerprint
// (ANDROID_CERT_SHA256); the Preview's is always published.
export function androidLinks(fingerprint, preview = ANDROID_PREVIEW_CERT) {
  const links = [];
  if (fingerprint)
    links.push(androidTarget("com.throwingwood.app", fingerprint));
  if (preview)
    links.push(androidTarget("com.throwingwood.app.preview", preview));
  return links;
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
  await fs.mkdir("dist/.well-known", { recursive: true });
  await fs.writeFile(
    "dist/.well-known/assetlinks.json",
    JSON.stringify(androidLinks(process.env.ANDROID_CERT_SHA256)) + "\n",
  );

  // The client. wasmoon's Node-only branches import Node modules it never
  // reaches in a browser; they stay external.
  const entries = {
    main: "src/main.js",
    neighbours: "src/engine/neighbours-worker.js",
    badges: "src/engine/badges-worker.js",
    stats: "src/pitchside/view.js",
    statsWorker: "src/pitchside/report-worker.js",
  };
  const result = await build({
    entryPoints: entries,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    ...JSX,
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
  const engines = await configEngines(carried, hashedAsset, liveEngines());
  const newest = carried[0].mm;
  const release = releaseOf(pkg.version, commit, carried);
  // /engine/'s pieces in 3D (tools/pieces.mjs, public/js/pieces.js): the newest carried
  // engine's models of each set, a hashed file the page names
  const piecesJson = JSON.stringify(await piecesData());
  const piecesFile = `assets/pieces-${hash(Buffer.from(piecesJson))}.json`;
  await fs.writeFile(path.join("dist", piecesFile), piecesJson);
  const config = {
    pieces: {
      url: `/${piecesFile}`,
      sets: JSON.parse(piecesJson).sets,
    },
    version: pkg.version,
    commit,
    pitchUrl: pitchUrl(production),
    apiUrl: API_URL,
    wasmUrl: await hashedAsset("node_modules/wasmoon/dist/glue.wasm", "glue"),
    luaUrl: engines[newest].luaUrl,
    neighboursUrl: assets.neighbours,
    // the badge moment's engine, off the page (src/engine/badges-host.js)
    badgesUrl: assets.badges,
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
    // the game's anonymous counts (src/net/counts.js, docs/ANALYTICS.md): the deploy
    // build on the game's own host only, else null (every local build and test)
    counts: gameBase(production)
      ? { collector: COUNTS_COLLECTOR, host: PLAY_HOST }
      : null,
    // the game's error reports (src/net/errors.js, API.md "report"): the deploy build
    // on the game's own host only, else null (every local build and test)
    errors: gameBase(production) ? { host: PLAY_HOST } : null,
    // the sign-in sheet's Turnstile check (accounts, src/net/turnstile.js): the real
    // site key in the deploy build, Cloudflare's always-pass test key in every other
    turnstile: { sitekey: turnstileKey(production), script: TURNSTILE_SCRIPT },
  };

  for (const page of PAGES) {
    const file = path.join("dist", page.file);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      page.render({ tinylytics: production, config, assets }),
    );
  }

  // The installed game (src/site/pwa.mjs): its manifest, then the service worker,
  // whose version hashes the pages and every file it caches, so it is written last.
  await fs.writeFile(
    `dist${MANIFEST_PATH}`,
    JSON.stringify(manifest({ gameBase: config.gameBase }), null, 2) + "\n",
  );
  await fs.writeFile(
    `dist${SW_PATH}`,
    swSource({
      gameBase: config.gameBase,
      files: precacheFiles({ config, assets }),
      main: assets.main,
    }),
  );

  // The game's indexed page (practice) leaves the sitemap once the game has its own
  // host: throwingwood.com/practice/ answers 301, and play.throwingwood.com's robots.txt
  // keeps every crawler off (robots.mjs PLAY_ROBOTS).
  const indexed = PAGES.filter(
    (page) => !page.noindex && !(page.game && config.gameBase),
  );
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
    llmsTxt({ gameOrigin: config.gameBase || ORIGIN }),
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
  // /hollers.json: the hollers' fixed list as the web plays it (src/net/hollers.json),
  // read by the apps (docs/VERSIONS.md "/hollers.json")
  await fs.copyFile("src/net/hollers.json", "dist/hollers.json");
  // what is current, for an app to tell its player to update (docs/VERSIONS.md)
  await fs.writeFile(
    "dist/versions.json",
    JSON.stringify(versionsFile(release)) + "\n",
  );
  // the newest engine's name words, for the apps' older engines (docs/VERSIONS.md)
  await fs.writeFile("dist" + NAMES_WORDS_PATH, wordsText(await engineWords()));
  // the newest engine's look with the web's recolouring, for every client (docs/VERSIONS.md)
  await fs.writeFile("dist" + LOOK_PATH, lookText(await engineLook()));
  // every badge, the engine's and the served ones, for every client (docs/VERSIONS.md "/badges.json")
  await fs.writeFile("dist" + BADGES_PATH, badgesText(await engineServed()));
  if (!quiet)
    console.log(
      `Built ${PAGES.length} pages${production ? " (deploy build)" : ""}; pitch server ${config.pitchUrl ?? "none"}; Lua ${config.luaUrl ?? "not bundled yet"}`,
    );
  return { config, assets };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildSite();
