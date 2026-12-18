// The clients' error reports (kind "error", kept for good under errors/ in the pitches
// stack's games bucket: backend/api/records.mjs, API.md "An error report"): fetch them
// and read them grouped by fault, the most common first.
//
//   node tools/errors.mjs pull [--since 2026-12-18] [--dir build/errors]
//       copies new error reports to build/errors/<yyyy-mm-dd>/ (never in git), then
//       shows every one pulled, grouped. Run as the cloud-engineer identity.
//   node tools/errors.mjs show [--dir build/errors] [--since <date>] [--client <c>]
//                              [--top <n>] [file ...]
//       groups the reports already pulled (all of them, or the files named) by their
//       fingerprint (`fp`: the client, the message with its numbers taken out and the
//       top three frames), most reports first: how many, first and last seen, and the
//       clients, versions, engines, modes and devices they came from; then the latest
//       report's stack, its web frames mapped to src/ through the deploy's public source
//       maps (tools/sourcemap.mjs, cached in build/sourcemaps; --no-map to skip), and,
//       from version 2 (API.md "An error report"), the moment (context), the last
//       breadcrumbs and the game it happened in. A report that names its match's tags
//       (context.gameTag, context.pitchTag) has them looked up with GET tag/<TAG> on
//       the live api (a read; --no-tags to skip): a game's replay, while the api still
//       serves it (28 days, API.md "The replay window"), is saved to
//       build/errors/tags/<TAG>.json, real names and all, never into git.
//   node tools/errors.mjs replay <file> [--engine <mm>]
//       plays a version 2 report's game on this checkout's engine: its start, then each
//       action to the error, and checks that it reaches the snapshot taken at the
//       error. The names in it are placeholders ("Team A", "Player A1").
//
// What a report says came from a player's device: untrusted text, printed with control
// characters removed and never followed. The pure parts (groupErrors, describeGroup)
// are tested in tests/net/error-reports.test.mjs.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRecord, openGamesBucket } from "./games.mjs";
import { mapStack, mapStore } from "./sourcemap.mjs";
import { printable } from "./reports.mjs";
import { errorFingerprint } from "../backend/api/checks.mjs";
import { tagApi, tagCode } from "../src/net/tags.js";

// The live api, for GET tag/<TAG> (a read, with no Origin: the api takes it as an app's).
export const TAG_API = "https://play.throwingwood.com/api";

const PREFIX = "errors/";
const KEY = /^(\d{4}-\d{2}-\d{2})\/(\d{13}-[2-9a-hjkmnp-z]{4,16}\.json\.gz)$/;

const when = (t) =>
  Number.isFinite(t)
    ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC"
    : "?";

// A kept report's fingerprint: its own `fp`, or (a report kept before it had one) the
// same hash made from it here, its `front` the client.
export const fingerprintOf = (e) =>
  typeof e?.fp === "string" && e.fp
    ? e.fp
    : errorFingerprint({ ...e, client: e?.front });

// Where a report came from, as one tag: the web's version and commit, an app's version
// and build.
const versionOf = (e) =>
  !e.version
    ? "?"
    : e.build
      ? `${e.version} (${e.build})`
      : e.commit
        ? `${e.version} ${String(e.commit).slice(0, 7)}`
        : e.version;

const tally = (map, key) => {
  if (key === undefined || key === null || key === "") return;
  map.set(String(key), (map.get(String(key)) ?? 0) + 1);
};

// Kept reports ({ t, error, file? }) grouped by fingerprint, the most reports first (a
// tie: the most recently seen first). Each group: { fp, count, first, last, message,
// stack, sig, file, clients, versions, engines, modes, devices }, the last five maps
// of a value to how many reports carried it; message and stack are the latest report's.
export function groupErrors(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const e = entry?.error;
    if (!e || typeof e !== "object") continue;
    const t = Number(entry.t);
    const fp = fingerprintOf(e);
    let g = groups.get(fp);
    if (!g) {
      g = {
        fp,
        count: 0,
        first: t,
        last: t,
        message: e.message,
        stack: e.stack,
        sig: e.sig,
        file: entry.file,
        latest: e,
        clients: new Map(),
        versions: new Map(),
        engines: new Map(),
        modes: new Map(),
        devices: new Map(),
      };
      groups.set(fp, g);
    }
    g.count++;
    if (t < g.first) g.first = t;
    if (t >= g.last) {
      g.last = t;
      g.message = e.message;
      g.stack = e.stack;
      g.sig = e.sig;
      g.file = entry.file;
      g.latest = e;
    }
    tally(g.clients, e.front ?? "unknown");
    tally(g.versions, `${e.front ?? "?"} ${versionOf(e)}`);
    tally(g.engines, e.engine);
    tally(g.modes, e.mode);
    tally(
      g.devices,
      [e.os, e.browser, e.installed === true ? "installed" : null]
        .filter(Boolean)
        .join(" "),
    );
  }
  return [...groups.values()].sort(
    (a, b) => b.count - a.count || b.last - a.last,
  );
}

const counts = (map) =>
  [...map]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${k} ×${n}`)
    .join(", ") || "-";

const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const yesNo = (b) => (b ? "yes" : "no");

// Version 2's context as one line: what the player was doing and on what.
export function describeContext(c) {
  if (!c || typeof c !== "object") return null;
  const parts = [];
  const put = (label, v) => {
    if (v !== undefined && v !== null && v !== "") parts.push(`${label} ${v}`);
  };
  put("screen", c.screen);
  put("conn", c.conn);
  put("phase", c.phase);
  put("need", c.need);
  put("side", c.side);
  put("turn", c.turn);
  put("actions", c.actions);
  put("level", c.level);
  put("scene", c.scene);
  if (Number.isFinite(c.since)) put("since start", secs(c.since));
  if (typeof c.hidden === "boolean") put("hidden", yesNo(c.hidden));
  if (typeof c.online === "boolean") put("online", yesNo(c.online));
  put("device", c.device);
  put("os", c.osVersion);
  if (c.viewport) put("viewport", `${c.viewport.w}x${c.viewport.h}`);
  put("dpr", c.dpr);
  if (Number.isFinite(c.memory)) put("memory", `${c.memory} GB`);
  if (Number.isFinite(c.heap)) put("heap", `${c.heap} MB`);
  put("pressure", c.pressure);
  put("pitch", c.pitchTag);
  put("game", c.gameTag);
  if (c.settings && typeof c.settings === "object")
    put(
      "settings",
      Object.entries(c.settings)
        .map(([k, v]) => `${k}=${v}`)
        .join(" "),
    );
  return parts.join(", ");
}

// Version 2's game as one line: what it holds, and how to play it again.
export function describeGame(game, file) {
  if (!game || typeof game !== "object") return null;
  const has = [];
  if (game.start)
    has.push(`the start and ${game.actions?.length ?? 0} actions`);
  if (game.now) has.push("the snapshot at the error");
  if (game.ops) has.push(`${game.ops.length} practice steps`);
  const cut = game.cut?.length ? `; cut: ${game.cut.join(", ")}` : "";
  const replay =
    file && (game.now || game.start)
      ? `; replay: npm run errors:replay -- ${file}`
      : "";
  return `${game.kind ?? "?"} on ${game.engine ?? "?"}: ${has.join(", ") || "nothing"}${cut}${replay}`;
}

// A group as lines to print, every field from a device made printable. `stack`: the
// latest report's stack lines to show (mapped to the source by show), else its own.
export function describeGroup(g, rank = 1, { stack = null } = {}) {
  const lines = [
    `#${rank}  ${g.count} report${g.count === 1 ? "" : "s"}  fp ${g.fp}  first ${when(g.first)}  last ${when(g.last)}`,
    `  Message: ${String(g.message ?? "").replace(/\s*\n\s*/g, " / ")}`,
  ];
  const frames = (
    stack ??
    String(g.stack ?? "")
      .split("\n")
      .slice(0, 12)
  )
    .map((l) => l.trim())
    .filter(Boolean);
  if (frames.length) {
    lines.push("  Stack:");
    for (const f of frames) lines.push(`    ${f}`);
  }
  lines.push(`  Clients: ${counts(g.clients)}`);
  lines.push(`  Versions: ${counts(g.versions)}`);
  lines.push(`  Engines: ${counts(g.engines)}`);
  lines.push(`  Modes: ${counts(g.modes)}`);
  lines.push(`  Devices: ${counts(g.devices)}`);
  if (g.file) lines.push(`  Latest: ${g.file}`);
  const e = g.latest ?? {};
  const context = describeContext(e.context);
  if (context) lines.push(`  Context: ${context}`);
  if (Array.isArray(e.crumbs) && e.crumbs.length) {
    lines.push("  Crumbs (oldest first, seconds before the error):");
    for (const c of e.crumbs)
      lines.push(`    ${secs(c.t).padStart(8)}  ${c.k} ${c.n}`);
  }
  const game = describeGame(e.game, g.file);
  if (game) lines.push(`  Game: ${game}`);
  if (Array.isArray(e.dropped) && e.dropped.length)
    lines.push(`  Dropped by the api: ${e.dropped.join(", ")}`);
  return lines.map(printable);
}

// A report's match tags looked up (`lookup`: src/net/tags.js tagApi's), as lines to
// print. A game's replay, while the api serves it, is written (`save(code, answer)`,
// which returns where); a pitch is named only by its link, never its code or players.
export async function describeTags(context, { lookup, save }) {
  const lines = [];
  for (const [label, tag] of [
    ["Game", context?.gameTag],
    ["Pitch", context?.pitchTag],
  ]) {
    const code = tagCode(tag);
    if (!code) continue;
    const link = `https://play.throwingwood.com/t/${code}`;
    const found = await lookup(tag);
    if (found.kind !== "found") {
      lines.push(
        `  ${label} #${code}: ${found.kind === "none" ? "no such tag (a Quick Pitch's, or gone)" : `not looked up (${found.kind})`}`,
      );
      continue;
    }
    const a = found.answer;
    if (a.kind === "game") {
      const g = a.game ?? {};
      const seats = Array.isArray(g.players) ? g.players.length : 0;
      const head = `  Game #${code}: game ${g.n ?? "?"}${g.pitch ? " of a pitch" : ", a match on one device"}, ${seats} seat${seats === 1 ? "" : "s"}, ${link}`;
      if (a.replay) {
        const file = await save(code, a);
        lines.push(`${head}; replay saved to ${file}`);
      } else
        lines.push(
          `${head}; ${g.pitch ? "no replay: its 28 days are over" : "no replay: a match on one device keeps none"}`,
        );
    } else
      lines.push(
        `  ${label} #${code}: ${a.kind === label.toLowerCase() ? "" : `a ${a.kind}'s tag, `}${link}`,
      );
  }
  return lines.map(printable);
}

// A version 2 report's game played again on this checkout's engine (`engines`:
// tools/engines.mjs): a match from its start through each action, then checked against
// the snapshot taken at the error; one with only that snapshot restored; practice
// started from its options and its steps applied. Returns { ok, lines, engine }, the
// engine left at the moment of the error.
export async function replayError(game, { engines, only = null }) {
  const lines = [];
  if (!game || typeof game !== "object")
    return {
      ok: false,
      lines: ["This report carries no game (version 1, or it was cut)."],
    };
  const { engineForMatch } = await import("./engines.mjs");
  const { engine, own } = await engineForMatch(engines, game.engine, { only });
  lines.push(
    `${game.kind} sent on ${game.engine ?? "?"}, played on ${engine.version}${own ? "" : " (not its own engine: throws may differ)"}`,
  );
  if (game.cut?.length) lines.push(`Cut by the client: ${game.cut.join(", ")}`);
  let ok = true;
  const step = (action, i) => {
    let res;
    try {
      res = engine.apply(action);
    } catch (error) {
      res = { ok: false, why: error.message };
    }
    if (!res || res.ok === false) {
      lines.push(
        `  ${String(i + 1).padStart(4)} ${action?.type ?? "?"} refused${res?.why ? ` (${res.why})` : ""}`,
      );
      ok = false;
      return false;
    }
    return true;
  };
  if (game.kind === "practice") {
    engine.newPractice({ ...(game.opts ?? {}) });
    if (game.opts?.level) engine.setLevel(game.opts.level);
    const ops = game.ops ?? [];
    // a practice's steps go to their own methods, as tools/reports.mjs replays them:
    // `apply` takes a throw alone (Codex on #536)
    const practiceStep = (op, i) => {
      if (op?.type === "throw") return step(op, i);
      try {
        if (op?.type === "reset") engine.reset();
        else if (op?.type === "drill") engine.setDrill(op.on);
        else if (op?.type === "surface") engine.setSurface(op.surface);
        else {
          lines.push(
            `  ${String(i + 1).padStart(4)} ${op?.type ?? "?"} skipped (not a practice step)`,
          );
          return false;
        }
      } catch (error) {
        lines.push(
          `  ${String(i + 1).padStart(4)} ${op.type} refused (${error.message})`,
        );
        ok = false;
        return false;
      }
      return true;
    };
    let n = 0;
    for (const [i, op] of ops.entries())
      if (practiceStep(op, i)) n++;
      else break;
    lines.push(`Practice: ${n} of ${ops.length} steps applied.`);
    if (game.cut?.some((c) => c === "ops-before" || c === "ops-size"))
      lines.push(
        "  (its oldest steps were cut, so the pieces may stand otherwise than at the error)",
      );
  } else if (game.start) {
    engine.restore(game.start);
    const actions = game.actions ?? [];
    let n = 0;
    for (const [i, a] of actions.entries())
      if (step(a, i)) n++;
      else break;
    lines.push(`From the start: ${n} of ${actions.length} actions applied.`);
    if (game.now && n === actions.length) {
      const reached = String(engine.hash().hash);
      const at = engine.snapshot();
      engine.restore(game.now);
      const want = String(engine.hash().hash);
      engine.restore(at);
      const same = reached === want;
      if (!same) ok = false;
      lines.push(
        same
          ? `Reaches the snapshot taken at the error (hash ${want}).`
          : `Ends on hash ${reached}, not the error's snapshot ${want}: the replay differs.`,
      );
    }
  } else if (game.now) {
    engine.restore(game.now);
    lines.push(
      "Restored the snapshot taken at the error (no start to play from).",
    );
  } else {
    return {
      ok: false,
      lines: [...lines, "Nothing to play: the client cut the game."],
      engine,
    };
  }
  const need = engine.need?.();
  if (need)
    lines.push(
      `At the error the game waited for: ${need.kind}${need.side ? ` (side ${need.side})` : ""}.`,
    );
  return { ok, lines, engine };
}

async function listFiles(dir) {
  const files = [];
  let days;
  try {
    days = (await fs.readdir(dir)).sort();
  } catch {
    return files;
  }
  for (const day of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    for (const name of (await fs.readdir(path.join(dir, day))).sort())
      if (name.endsWith(".json.gz")) files.push(path.join(dir, day, name));
  }
  return files;
}

async function readEntries(files) {
  const out = [];
  for (const file of files) {
    try {
      out.push({ ...parseRecord(await fs.readFile(file)), file });
    } catch (error) {
      console.log(printable(`${file}: not readable (${error.message})`));
    }
  }
  return out;
}

async function show(
  files,
  { since, client, top, map = true, tags = true, dir = "build/errors" } = {},
) {
  const after = since ? Date.parse(since) : 0;
  if (Number.isNaN(after)) throw new Error(`--since ${since} is not a date`);
  const entries = (await readEntries(files)).filter(
    (e) =>
      Number(e.t) >= after && (!client || (e.error?.front ?? "") === client),
  );
  const groups = groupErrors(entries);
  console.log(
    `${entries.length} error report${entries.length === 1 ? "" : "s"}, ${groups.length} distinct${client ? ` from ${client}` : ""}${since ? ` since ${since}` : ""}.`,
  );
  console.log(
    "(Sent by players' devices: untrusted text, shown with control characters removed.)\n",
  );
  const shown = top ? groups.slice(0, top) : groups;
  const mapFor = map ? mapStore() : null;
  const tagTools = {
    lookup: tagApi({ base: TAG_API }).lookup,
    async save(code, answer) {
      const file = path.join(dir, "tags", `${code}.json`);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(answer, null, 2));
      return file;
    },
  };
  for (const [i, g] of shown.entries()) {
    const lines = String(g.stack ?? "")
      .split("\n")
      .slice(0, 12);
    const stack = mapFor ? await mapStack(lines.join("\n"), mapFor) : lines;
    const out = describeGroup(g, i + 1, { stack });
    const context = g.latest?.context;
    if (tags && (context?.gameTag || context?.pitchTag))
      out.push(...(await describeTags(context, tagTools)));
    console.log(out.join("\n") + "\n");
  }
  if (shown.length < groups.length)
    console.log(`${groups.length - shown.length} more; --top to see them.`);
}

async function pull({ since, dir }) {
  const { s3, bucket, ListObjectsV2Command, GetObjectCommand } =
    await openGamesBucket();
  const after = since ? Date.parse(since) : 0;
  if (Number.isNaN(after)) throw new Error(`--since ${since} is not a date`);
  let token;
  const got = [];
  let had = 0;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: PREFIX,
        ContinuationToken: token,
      }),
    );
    for (const { Key } of page.Contents ?? []) {
      const m = KEY.exec(Key.slice(PREFIX.length));
      if (!m) continue;
      if (Number(m[2].slice(0, 13)) < after) continue;
      const file = path.join(dir, m[1], m[2]);
      try {
        await fs.access(file);
        had++;
        continue;
      } catch {
        // not here yet
      }
      const object = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key }),
      );
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, await object.Body.transformToByteArray());
      got.push(file);
    }
    token = page.NextContinuationToken;
  } while (token);
  console.log(
    `${got.length} new error reports in ${dir} (${had} already here)\n`,
  );
  await show(await listFiles(dir), { since });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...rest] = process.argv.slice(2);
  const flag = (name) => {
    const i = rest.indexOf(`--${name}`);
    return i < 0 ? undefined : rest[i + 1];
  };
  const dir = flag("dir") ?? "build/errors";
  // A switch (--no-map, --no-tags) takes no value; every other option takes the next word.
  const SWITCHES = new Set(["--no-map", "--no-tags"]);
  const files = rest.filter(
    (x, i) =>
      !x.startsWith("--") &&
      !(rest[i - 1]?.startsWith("--") && !SWITCHES.has(rest[i - 1])),
  );
  const top = flag("top") ? Number(flag("top")) : undefined;
  if (mode === "pull") await pull({ since: flag("since"), dir });
  else if (mode === "show")
    await show(files.length ? files : await listFiles(dir), {
      since: flag("since"),
      client: flag("client"),
      top,
      map: !rest.includes("--no-map"),
      tags: !rest.includes("--no-tags"),
      dir,
    });
  else if (mode === "replay" && files.length === 1) {
    const [entry] = await readEntries(files);
    if (!entry) process.exit(1);
    const { checkoutEngines } = await import("./engines.mjs");
    const r = await replayError(entry.error?.game, {
      engines: checkoutEngines(),
      only: flag("engine") ?? null,
    });
    for (const line of r.lines) console.log(printable(line));
    if (!r.ok) process.exitCode = 1;
  } else
    throw new Error(
      "Usage: node tools/errors.mjs pull [--since <date>] | show [--since <date>] [--client <c>] [--top <n>] [--no-map] [--no-tags] [file ...] | replay <file> [--engine <mm>]",
    );
}
