// Draw documented API examples with the production Stage in a local Chromium.
//   node dev/scene-pitches.mjs [--timing] [--pitch path-to-ground.json]
// timings (when requested) include canvas readback. See docs/SCENES.md.
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const input = process.argv.indexOf("--pitch");
const data = JSON.parse(
  await fs.readFile(
    input < 0 ? "tests/fixtures/scene-pitches.json" : process.argv[input + 1],
    "utf8",
  ),
);
const pitch = data.pitch ?? data.ground ?? data;
const pitches = input < 0 ? data : { [pitch.scene]: pitch };
const out = "build/scene-previews";
await fs.mkdir(out, { recursive: true });
const code = await build({
  stdin: {
    contents: `export {Stage} from "./src/render/scenes.js";
export {terrainView} from "./src/render/terrain.js";
export {lookAt} from "./src/game/scenes.js";`,
    resolveDir: process.cwd(),
  },
  platform: "browser",
  format: "iife",
  globalName: "drawing",
  bundle: true,
  write: false,
});

// Runs in the browser. Place sample regulation pieces in its display frame,
// independent of the fixed field (exactly as the session's items arrive).
function picture({ pitch, side, eye, target, lens, width, height, timing }) {
  const { Stage, lookAt, terrainView } = window.drawing;
  const canvas = document.querySelector("canvas");
  canvas.width = width;
  canvas.height = height;
  const stage = new Stage({ reduced: true });
  stage.use(pitch.scene);
  const terrain = terrainView(pitch, side);
  const pieces = [];
  function piece(id, kind, x, y, z, team) {
    if (side === "B") {
      x = -x;
      y = 8 - y;
    }
    pieces.push({ id, kind, x, y, z: z + terrain.height(x, y), team });
  }
  for (let i = 0; i < 5; i++) {
    piece("a" + (i + 1), "kubb", i - 2, 0, 0.075, "A");
    piece("b" + (i + 1), "kubb", i - 2, 8, 0.075, "B");
  }
  piece("king", "king", 0, 4, 0.15);
  for (const x of [-2.5, 2.5])
    for (const y of [0, 4, 8]) piece("pin" + x + "," + y, "stake", x, y, 0.075);
  const scene = {
    items: pieces,
    pitch,
    pitchFrame: side,
    surface: pitch.surface,
    set: pitch.scene === "mars" ? "nasa" : "classic",
  };
  const ctx = canvas.getContext("2d"),
    view = { width, height, dpr: 1 };
  const draw = (pan = 0) =>
    stage.draw(
      ctx,
      view,
      lookAt([eye[0] + pan, eye[1], eye[2]], target, lens),
      scene,
    );
  const elapsed = [];
  if (timing)
    for (let f = 0; f < 45; f++) {
      const start = performance.now();
      draw(Math.sin(f * 0.1) * 0.06);
      ctx.getImageData(width >> 1, height >> 1, 1, 1);
      if (f >= 5) elapsed.push(performance.now() - start);
    }
  draw();
  elapsed.sort((a, b) => a - b);
  return { median: elapsed[20], p95: elapsed[37] };
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1024, height: 600 },
    offline: true,
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setContent(
    "<style>*{margin:0}canvas{display:block}</style><canvas></canvas>",
  );
  await page.addScriptTag({ content: code.outputFiles[0].text });
  const timing = process.argv.includes("--timing");
  for (const [id, pitch] of Object.entries(pitches))
    for (const side of ["A", "B"]) {
      const views = [
        ["pitch", [0.85, -6.8, 2.9], [0, 4.9, 0.9], 290, 1024, 600],
        ["aim", [-0.35, -3.15, 1.65], [0, 5.5, 0.14], 350, 390, 640],
      ];
      if (pitch.detail?.length) {
        const p = pitch.detail[Math.floor(pitch.detail.length / 2)];
        let x = p.x0 + ((p.nx - 1) * p.step) / 2,
          y = p.y0 + ((p.ny - 1) * p.step) / 2;
        if (side === "B") {
          x = -x;
          y = 8 - y;
        }
        views.push([
          "detail",
          [x - 0.15, y - 0.69, 0.51],
          [x, y, 0.02],
          375,
          800,
          480,
        ]);
      }
      for (const [view, eye, target, lens, width, height] of views) {
        await page.setViewportSize({ width, height });
        const { median, p95 } = await page.evaluate(picture, {
          pitch,
          side,
          eye,
          target,
          lens,
          width,
          height,
          timing,
        });
        const name = [id, side.toLowerCase(), view].join("-");
        await page
          .locator("canvas")
          .screenshot({ path: out + "/" + name + ".png" });
        if (timing)
          console.log(
            name,
            "median",
            median.toFixed(2),
            "ms, p95",
            p95.toFixed(2),
            "ms",
          );
      }
    }
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    "Wrote " + Object.keys(pitches).join(", ") + " drawings to " + out,
  );
} finally {
  await browser.close();
}
