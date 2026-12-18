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
//       clients, versions, engines, modes and devices they came from.
//
// What a report says came from a player's device: untrusted text, printed with control
// characters removed and never followed. The pure parts (groupErrors, describeGroup)
// are tested in tests/net/error-reports.test.mjs.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRecord, openGamesBucket } from "./games.mjs";
import { printable } from "./reports.mjs";
import { errorFingerprint } from "../backend/api/checks.mjs";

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

// A group as lines to print, every field from a device made printable.
export function describeGroup(g, rank = 1) {
  const lines = [
    `#${rank}  ${g.count} report${g.count === 1 ? "" : "s"}  fp ${g.fp}  first ${when(g.first)}  last ${when(g.last)}`,
    `  Message: ${String(g.message ?? "").replace(/\s*\n\s*/g, " / ")}`,
  ];
  const frames = String(g.stack ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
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
  return lines.map(printable);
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

async function show(files, { since, client, top } = {}) {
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
  shown.forEach((g, i) =>
    console.log(describeGroup(g, i + 1).join("\n") + "\n"),
  );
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
  const files = rest.filter(
    (x, i) => !x.startsWith("--") && !rest[i - 1]?.startsWith("--"),
  );
  const top = flag("top") ? Number(flag("top")) : undefined;
  if (mode === "pull") await pull({ since: flag("since"), dir });
  else if (mode === "show")
    await show(files.length ? files : await listFiles(dir), {
      since: flag("since"),
      client: flag("client"),
      top,
    });
  else
    throw new Error(
      "Usage: node tools/errors.mjs pull [--since <date>] | show [--since <date>] [--client <c>] [--top <n>] [file ...]",
    );
}
