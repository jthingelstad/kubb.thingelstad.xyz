// The Minnesota scene (engine id `minnesota`, snow, the Minnesota set; docs/SCENES.md):
// a winter park. A pale cold sky with a low sun, snow to the horizon, banks of it round
// the park, dark pines with snow on their tiers and bare white birches, snow falling.
// The light is low and cold: long shadows of slate blue. The Minnesota set is the
// engine's (navy heads, an ice-blue wave, the north star on the king: palette.js
// SETS.minnesota). A hard strike sprays snow (src/render/impacts.js).
//
// With prefers-reduced-motion no snow falls.
import { project } from "./camera.js";
import { INK, MINNESOTA, PAINTS, setOf as daySetOf } from "./palette.js";
import { drawGlow } from "./glow.js";
import { terrainView } from "./terrain.js";
import { Impacts } from "./impacts.js";
import {
  birch,
  farToNear,
  hash,
  inked,
  inkFor,
  middleDepth,
  pine,
  skyGradient,
  standAt,
} from "./scenery.js";

export const tune = {
  sunAz: 32, // degrees from +y toward -x
  sunEl: 6,
  sunR: 0.018,
  // the low sun: shadows fall long, right and toward the thrower (m per m of height)
  shadowX: -0.78,
  shadowY: -0.52,
  trees: 64, // round the park
  // since web 1.40.0: a warming hut with smoke from its chimney and an ice-fishing house
  // far off, and a sled leaning on the right sideline's bank
  hut: { x: -15, y: 29 },
  fishHouse: { x: 19, y: 36 },
  sled: { x: 4.7, y: 7.3 },
  flakes: 90, // falling at once, on the screen
  flakeFall: 0.09, // of the frame's height a second
};

const deg = Math.PI / 180;

// The trees: a ring of pines and birches past the rough, made once.
const TREES = (() => {
  const out = [];
  for (let i = 0; i < tune.trees; i++) {
    const a = hash(i * 11 + 5);
    let x, y;
    if (i % 3 === 0) {
      // behind the far end, past the snowbanks (a tall screen's aim view and the
      // wide view see them; a wide screen's aim view sees about 6 m past the far
      // baseline, the banks)
      // (web 1.40.0: 3 m farther back, so the whole-pitch view on a laptop shows their
      // tops)
      x = -10 + a * 20;
      y = 17 + hash(i * 7 + 1) * 9;
    } else {
      const side = i % 2 ? 1 : -1;
      x = side * (5.5 + hash(i * 5 + 2) * 8);
      y = -8 + a * 26;
    }
    out.push({
      x,
      y,
      kind: hash(i * 23 + 9) < 0.62 ? "pine" : "birch",
      h: 4.2 + hash(i * 31 + 4) * 3.4,
      seed: i + 1,
    });
  }
  return out;
})();

// Snowbanks: along each sideline, a metre off it, and across past the far baseline.
const BANKS = (() => {
  const out = [];
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    out.push({
      x: side * (3.7 + hash(i * 3) * 0.5),
      y: -3 + (i >> 1) * 1.25,
      r: 0.55 + hash(i * 19) * 0.5,
    });
  }
  for (let i = 0; i < 9; i++)
    out.push({
      x: -4 + i * 1.0,
      y: 9.9 + hash(i * 5) * 0.4,
      r: 0.6 + hash(i) * 0.4,
    });
  return out;
})();

function drawSky(ctx, cam, kx, B) {
  skyGradient(ctx, cam, B, MINNESOTA.sky.top, MINNESOTA.sky.low);
  const az = tune.sunAz * deg,
    el = tune.sunEl * deg;
  const far = 5000;
  const p = project(
    cam,
    cam.px - Math.sin(az) * Math.cos(el) * far,
    cam.py + Math.cos(az) * Math.cos(el) * far,
    cam.pz + Math.sin(el) * far,
  );
  if (!p) return;
  const r = tune.sunR * cam.f;
  ctx.fillStyle = MINNESOTA.sun.halo;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = MINNESOTA.sun.face;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
  ctx.fill();
  void kx;
}

// A snowbank: a low white mound, its shaded underside.
function bank(ctx, at, r, kx) {
  const w = r * at.s,
    h = w * 0.32;
  if (w * kx < 3) return;
  ctx.fillStyle = MINNESOTA.bankShade;
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, w, h * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = MINNESOTA.bank;
  ctx.beginPath();
  ctx.ellipse(at.x, at.y - h * 0.25, w * 0.96, h * 0.7, 0, Math.PI, 0);
  ctx.fill();
}

// A small wooden house in the snow: plank walls, a roof heavy with snow, a lit window,
// and for the warming hut a chimney with smoke drifting up (still with reduced motion).
function house(ctx, at, kx, c, t) {
  const s = at.s;
  const W = c.w * s,
    H = c.h * s;
  if (W * kx < 6) return;
  const w = inkFor(H * 1.6, kx);
  const { x, y } = at;
  if (c.chimney) {
    inked(
      ctx,
      () => ctx.rect(x + W * 0.18, y - H - s * 1.1, s * 0.35, s * 0.9),
      "#7a4b38",
      INK,
      w,
    );
    // smoke: four puffs rising and fading
    for (let i = 0; i < 4; i++) {
      const u = (t * 0.12 + i / 4) % 1;
      const r = s * (0.18 + u * 0.4);
      ctx.fillStyle = `rgba(236,241,246,${(0.75 * (1 - u)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(
        x + W * 0.18 + s * 0.17 + u * s * 1.2,
        y - H - s * 1.2 - u * s * 3,
        r,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  inked(ctx, () => ctx.rect(x - W / 2, y - H, W, H), c.wall, INK, w);
  ctx.strokeStyle = "rgba(22,19,15,.25)";
  ctx.lineWidth = w * 0.4;
  ctx.beginPath();
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(x - W / 2, y - (H * i) / 4);
    ctx.lineTo(x + W / 2, y - (H * i) / 4);
  }
  ctx.stroke();
  inked(
    ctx,
    () => ctx.rect(x - W * 0.12, y - H * 0.7, W * 0.24, H * 0.32),
    "#ffd98a",
    INK,
    w * 0.7,
  );
  // the roof, its snow
  inked(
    ctx,
    () => {
      ctx.moveTo(x - W * 0.62, y - H);
      ctx.lineTo(x, y - H - W * c.pitch);
      ctx.lineTo(x + W * 0.62, y - H);
      ctx.closePath();
    },
    c.roof,
    INK,
    w,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(x - W * 0.62, y - H);
      ctx.lineTo(x, y - H - W * c.pitch);
      ctx.lineTo(x + W * 0.62, y - H);
      ctx.lineTo(x + W * 0.5, y - H + s * 0.12);
      ctx.lineTo(x, y - H - W * c.pitch + s * 0.18);
      ctx.lineTo(x - W * 0.5, y - H + s * 0.12);
      ctx.closePath();
    },
    MINNESOTA.bank,
    null,
    0,
  );
}
const HUT = {
  w: 4,
  h: 2.4,
  pitch: 0.42,
  wall: "#8a5a3c",
  roof: "#5d3b2a",
  chimney: true,
};
const FISH_HOUSE = {
  w: 2.2,
  h: 1.9,
  pitch: 0.3,
  wall: "#c3412f",
  roof: "#7b2a20",
  chimney: false,
};

// A red sled left by the bank: a low deck on two runners that curl up at its front.
function sled(ctx, at, kx) {
  const s = at.s;
  if (s * kx < 8) return;
  const w = inkFor(s * 0.6, kx);
  const { x, y } = at;
  const L = 0.55 * s,
    D = 0.12 * s;
  inked(
    ctx,
    () => {
      ctx.moveTo(x - L, y);
      ctx.lineTo(x + L * 0.75, y);
      ctx.quadraticCurveTo(x + L * 1.05, y, x + L * 0.95, y - D * 1.6);
    },
    null,
    INK,
    w * 1.5,
  );
  inked(
    ctx,
    () => ctx.rect(x - L * 0.95, y - D * 1.5, L * 1.75, D),
    "#c3412f",
    INK,
    w,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(x - L * 0.7, y - D * 0.5);
      ctx.lineTo(x - L * 0.7, y);
      ctx.moveTo(x + L * 0.5, y - D * 0.5);
      ctx.lineTo(x + L * 0.5, y);
    },
    null,
    INK,
    w,
  );
}

function drawThings(ctx, cam, kx, B, G, scene, reduced) {
  const nearest = middleDepth(cam);
  const t = reduced ? 0 : scene?.time || 0;
  for (const e of farToNear(cam, [
    { ...tune.hut, kind: "hut" },
    { ...tune.fishHouse, kind: "fish" },
  ])) {
    const at = standAt(cam, e.x, e.y, B, nearest, 6);
    if (at) house(ctx, at, kx, e.kind === "hut" ? HUT : FISH_HOUSE, t);
  }
  for (const t of farToNear(cam, [
    ...TREES,
    ...BANKS.map((b) => ({ ...b, kind: "bank" })),
    { ...tune.sled, kind: "sled" },
  ])) {
    const at = standAt(cam, t.x, t.y, B, nearest, t.kind === "bank" ? 2 : 4);
    if (!at) continue;
    if (t.kind === "pine") pine(ctx, at, t.h, kx, MINNESOTA.pine);
    else if (t.kind === "birch")
      birch(ctx, at, t.h * 0.95, kx, MINNESOTA.birch, t.seed);
    else if (t.kind === "sled") sled(ctx, at, kx);
    else bank(ctx, at, t.r, kx);
  }
}

// Condensation leaves the thrower's mouth in three wisps, rising and spreading
// as it drifts down the pitch. It disappears when the stance leaves the view.
function breath(ctx, cam, scene) {
  const { x, y, facing } = scene.thrower;
  const phase = scene.time % 4;
  if (phase >= 1.56) return;
  const floor = terrainView(scene.pitch, scene.pitchFrame)?.height(x, y) ?? 0;
  const forward = facing === -1 ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    const age = (phase - 0.18 * i) / 1.2;
    if (age <= 0 || age >= 1) continue;
    const drift = 0.2 * age * age;
    const p = project(
      cam,
      x +
        forward * age * (0.05 + 0.035 * i) +
        (scene.weatherWind?.x ?? 0) * drift,
      y + forward * (0.14 + 0.55 * age) + (scene.weatherWind?.y ?? 0) * drift,
      floor + 1.58 + age * (0.21 + 0.035 * i),
    );
    if (!p) continue;
    const scale = cam.f / p[2];
    drawGlow(
      ctx,
      p[0],
      p[1],
      scale * (0.065 + 0.19 * age),
      scale * (0.045 + 0.12 * age),
      "#edf3f7",
      0.44 * Math.sin(Math.PI * age),
    );
  }
}

// Falling snow: flakes on the screen, drifting down, over everything in the world.
class Snowfall {
  constructor(reduced) {
    this.reduced = reduced;
    this.t = 0;
    this.drift = 0;
    this.lastDraw = 0;
  }
  advance(dt) {
    if (dt > 0 && dt < 0.5) this.t += dt;
  }
  draw(ctx, B, kx, cam, wind) {
    if (this.reduced) return;
    const dt = Math.min(0.25, this.t - this.lastDraw);
    this.lastDraw = this.t;
    const cross = wind ? wind.x * cam.rx + wind.y * cam.ry : 0;
    this.drift = (1 + ((this.drift + 0.032 * cross * dt) % 1)) % 1;
    const W = B.right - B.left,
      H = B.bottom - B.top;
    ctx.fillStyle = MINNESOTA.flake;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i < tune.flakes; i++) {
      const sp = 0.6 + hash(i * 13) * 0.8;
      const y = (hash(i * 7 + 3) + this.t * tune.flakeFall * sp) % 1;
      const x =
        (hash(i * 3 + 1) + Math.sin(this.t * 0.9 + i) * 0.01 + this.drift + 1) %
        1;
      const r = (0.9 + sp * 1.1) / kx;
      const px = B.left + x * W,
        py = B.top + y * H;
      ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

class MinnesotaFx {
  constructor(reduced) {
    this.spray = new Impacts({
      style: "puff",
      reduced,
      colors: { puff: MINNESOTA.puff },
    });
    this.snow = new Snowfall(reduced);
    this.lastT = null;
  }
  clear() {
    this.spray.clear();
  }
  watch(rec) {
    this.spray.watch(rec);
    this.lastT = null;
  }
  observe(items, t) {
    this.spray.observe(items, t);
    // the snow keeps falling in real time while a throw plays
    this.snow.advance(1 / 60);
    this.lastT = t;
  }
  tick(dt) {
    this.spray.tick(dt);
    this.snow.advance(dt);
  }
  draw(ctx, cam, kx, B, wind) {
    this.spray.draw(ctx, cam, kx);
    if (B) this.snow.draw(ctx, B, kx, cam, wind);
  }
}

const GROUNDS = { snow: MINNESOTA.ground };
const L = (() => {
  const lx = -tune.shadowX,
    ly = -tune.shadowY,
    lz = 1;
  const n = Math.hypot(lx, ly, lz);
  return [lx / n, ly / n, lz / n];
})();

export function makeMinnesota({ reduced = false } = {}) {
  return {
    id: "minnesota",
    skin: null, // the day's controls
    reduced,
    groundOf: (surface) => GROUNDS[surface] || GROUNDS.snow,
    setOf: daySetOf,
    light: {
      shadowX: tune.shadowX,
      shadowY: tune.shadowY,
      L,
      awayBelow: -0.35,
      topAbove: 0.75,
      get shadowFill() {
        return MINNESOTA.shadow;
      },
    },
    paint: PAINTS.snow.paint,
    clearing: null,
    cone: MINNESOTA.cone,
    sky: drawSky,
    scenery: (ctx, cam, kx, B, G, scene) =>
      drawThings(ctx, cam, kx, B, G, scene, reduced),
    makeFx: () => new MinnesotaFx(reduced),
    afterPieces: (ctx, cam, kx, B, scene) => {
      if (!reduced && scene.thrower) breath(ctx, cam, scene);
      scene.fx?.draw(ctx, cam, kx, B, scene.weatherWind);
    },
  };
}
