import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFile as execFileCallback } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { buildBubbleOutlines } from "./bubble-outlines.mjs";
import { recipes, roster, standard } from "../source/motions.mjs";

const execFile = promisify(execFileCallback);
const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../source");
const output = join(here, "../../../public/art/emotes");
const qa = join(here, "../review");
const bubbleShells = {
  opponent: "bubbles/bubble-opponent.png",
  you: "bubbles/bubble-you.png",
  spectator: "bubbles/bubble-spectator.png",
  collection: "bubbles/bubble-collection.png",
};
const runtimeManifest = join(output, "catalog.json");
const namedIds = process.argv.slice(2);
const wanted = new Set(namedIds.length ? namedIds : roster.map(({ id }) => id));
const previously = await readFile(runtimeManifest, "utf8").then(
  JSON.parse,
  (error) => {
    if (error.code !== "ENOENT") throw error;
    return { emotes: [] };
  },
);
const previousRecords = new Map(
  previously.emotes.map((record) => [record.id, record]),
);
const failures = [];
const widths = {
  width: standard.artboard.width * standard.artboard.exportScale,
  height: standard.artboard.height * standard.artboard.exportScale,
};
const fps = standard.playback.fps;
const frames = (standard.playback.durationMs / 1000) * fps;
const writeJSON = (file, value) =>
  writeFile(file, JSON.stringify(value, null, 2) + "\n");
const mime = (file) =>
  file.endsWith(".png") ? "image/png" : "application/octet-stream";
const spriteEntries = (await readdir(join(src, "sprites"))).filter((name) =>
  name.endsWith(".png"),
);
const sprites = Object.fromEntries(
  await Promise.all(
    spriteEntries.map(async (name) => [
      name.slice(0, -4),
      "data:" +
        mime(name) +
        ";base64," +
        (await readFile(join(src, "sprites", name))).toString("base64"),
    ]),
  ),
);
const options = {
  artboard: standard.artboard,
  playback: standard.playback,
  sprites,
};
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ["--no-sandbox"],
});

const digest = (contents) =>
  createHash("sha256").update(contents).digest("hex");
// Use the straight half of each vertical shell. The corners, shadow and
// transparent margins then register exactly with the three match bubbles.
async function buildCollectionBubble() {
  const { width, height } = widths;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const middle = Math.floor(height / 2);
  for (const [file, y, h] of [
    [bubbleShells.you, 0, middle],
    [bubbleShells.opponent, middle, height - middle],
  ]) {
    const layer = await loadImage(join(output, file));
    assert.equal(layer.width, width);
    assert.equal(layer.height, height);
    ctx.drawImage(layer, 0, y, width, h, 0, y, width, h);
  }
  await writeFile(
    join(output, bubbleShells.collection),
    canvas.toBuffer("image/png"),
  );
}
function timing(png) {
  const delays = [];
  let animation;
  for (let at = 8; at < png.length;) {
    const len = png.readUInt32BE(at),
      type = png.toString("ascii", at + 4, at + 8),
      data = at + 8;
    if (type === "acTL")
      animation = {
        count: png.readUInt32BE(data),
        plays: png.readUInt32BE(data + 4),
      };
    if (type === "fcTL")
      delays.push(
        png.readUInt16BE(data + 20) / (png.readUInt16BE(data + 22) || 100),
      );
    at += len + 12;
  }
  assert.deepEqual(animation, {
    count: frames,
    plays: standard.playback.plays,
  });
  assert.equal(delays.length, frames);
  assert.ok(delays.every((delay) => Math.abs(delay - 1 / fps) < 0.000001));
  assert.deepEqual(
    [png.readUInt32BE(16), png.readUInt32BE(20), png[25]],
    [widths.width, widths.height, 6],
  );
  return Math.round(1000 * delays.reduce((a, b) => a + b, 0));
}
async function layerCanvas(page) {
  await page.addScriptTag({ path: join(here, "draw.js") });
  await page.evaluate(async (config) => {
    globalThis.emote = await createEmoteRenderer(config);
  }, options);
}
async function verifyAlpha(file) {
  const result = await execFile(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-vf",
      "select=eq(n\\,0)+eq(n\\," + (frames - 1) + "),format=rgba,alphaextract",
      "-frames:v",
      "2",
      "-fps_mode",
      "passthrough",
      "-pix_fmt",
      "gray",
      "-f",
      "rawvideo",
      "-",
    ],
    { encoding: "buffer", maxBuffer: widths.width * widths.height * 3 },
  );
  const pixels = widths.width * widths.height;
  assert.equal(result.stdout.length, pixels * 2);
  assert.ok(result.stdout.subarray(0, pixels).some((value) => value > 0));
  assert.ok(result.stdout.subarray(pixels).every((value) => value === 0));
}
async function buildOne(page, record) {
  const item = recipes[record.id];
  const temp = await mkdtemp(join(tmpdir(), "tw-emote-"));
  try {
    const moments = Array.from({ length: frames }, (_, i) => (i / fps) * 1000);
    // Capture in small installments so longer catalogs don't pile up large IPC payloads.
    for (let start = 0; start < moments.length; start += 15) {
      const group = await page.evaluate(
        ({ item, times }) => emote.capture(item, times),
        { item, times: moments.slice(start, start + 15) },
      );
      await Promise.all(
        group.map((data, i) =>
          writeFile(
            join(temp, String(start + i).padStart(3, "0") + ".png"),
            Buffer.from(data, "base64"),
          ),
        ),
      );
    }
    const peak = (
      await page.evaluate(({ item }) => emote.capture(item, [item.peakMs]), {
        item,
      })
    )[0];
    const clipped = Buffer.from(peak, "base64");
    const same = join(temp, "animation.png");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-framerate",
      String(fps),
      "-i",
      join(temp, "%03d.png"),
      "-plays",
      String(standard.playback.plays),
      "-compression_level",
      "4",
      "-f",
      "apng",
      same,
    ]);
    const bytes = await readFile(same);
    const durationMs = timing(bytes);
    await verifyAlpha(same);
    const hash = digest(bytes);
    const asset = "animations/" + record.id + "." + hash.slice(0, 12) + ".png";
    const still =
      "stills/" + record.id + "." + digest(clipped).slice(0, 12) + ".png";
    await writeFile(join(output, asset), bytes);
    await writeFile(join(output, still), clipped);
    const prior = previousRecords.get(record.id);
    if (process.env.EMOTE_PRUNE_OLD === "1" && prior) {
      for (const key of ["asset", "still"]) {
        const next = key === "asset" ? asset : still;
        if (prior[key] && prior[key] !== next)
          await rm(join(output, prior[key]), { force: true });
      }
    }
    const metadata = {
      ...record,
      asset,
      still,
      revision: hash.slice(0, 12),
      sha256: hash,
      byteLength: bytes.length,
      durationMs,
      frameCount: frames,
      plays: standard.playback.plays,
      width: widths.width,
      height: widths.height,
      poseTimeMs: item.peakMs,
    };
    previousRecords.set(record.id, metadata);
    console.log("OK", record.id, bytes.length, durationMs);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
try {
  await Promise.all(
    ["animations", "stills", "bubbles"].map((dir) =>
      mkdir(join(output, dir), { recursive: true }),
    ),
  );
  await mkdir(qa, { recursive: true });
  const controlPage = await browser.newPage();
  try {
    await layerCanvas(controlPage);
    const icon = Buffer.from(
      await controlPage.evaluate(() => emote.button()),
      "base64",
    );
    await writeFile(join(output, "button.png"), icon);
  } finally {
    await controlPage.close();
  }
  const missing = [...wanted].filter((id) => !recipes[id]);
  if (missing.length) throw new Error("Unknown emotes: " + missing.join(", "));
  let i = 0;
  const queue = roster.filter((row) => wanted.has(row.id));
  const workerCount = Math.min(5, queue.length);
  async function worker() {
    const page = await browser.newPage();
    try {
      await layerCanvas(page);
      while (i < queue.length) {
        const record = queue[i++];
        try {
          await buildOne(page, record);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          failures.push({ id: record.id, error: message });
          console.error("FAILED", record.id, message);
        }
      }
    } finally {
      await page.close();
    }
  }
  await Promise.all(Array.from({ length: workerCount }, worker));
} finally {
  await browser.close();
}
const emotes = roster.flatMap(({ id }) =>
  previousRecords.has(id) ? [previousRecords.get(id)] : [],
);
await buildCollectionBubble();
const bubbleShellsByTier = await buildBubbleOutlines(output, bubbleShells);
const shells = await Promise.all(
  Object.entries(bubbleShellsByTier).flatMap(([tier, roles]) =>
    Object.entries(roles).map(async ([role, path]) => [
      tier,
      role,
      path,
      digest(await readFile(join(output, path))),
    ]),
  ),
);
const meta = {
  schemaVersion: standard.schemaVersion,
  catalogRevision: digest(
    JSON.stringify({
      shells,
      emotes: emotes.map(({ id, revision }) => [id, revision]),
    }),
  ).slice(0, 12),
  artboard: { ...standard.artboard, raster: widths },
  playback: standard.playback,
  bubbleRect: standard.bubble,
  bubbleShells,
  bubbleShellsByTier,
  button: {
    asset: "button.png",
    accessibleName: "Emotes",
    width: 120,
    height: 108,
    scale: 3,
  },
  emotes,
};
await writeJSON(runtimeManifest, meta);
await writeJSON(join(qa, "render-report.json"), {
  requested: wanted.size,
  rendered: emotes.length,
  expected: roster.length,
  checks: [
    "PNG dimensions and RGBA",
    "native canvas bounds on every sample",
    "60 frames at 24 fps",
    "one play",
    "nonempty opening and transparent final frame",
  ],
  failures,
  status:
    failures.length || emotes.length !== roster.length
      ? "incomplete"
      : "review",
});
if (failures.length || emotes.length !== roster.length) process.exitCode = 1;
