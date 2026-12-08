// The Beach scene (engine id `beach`, sand; docs/SCENES.md): a sand pitch by the sea.
// A hot clear sky with the sun low over the water, the sea from a line of foam past
// the far baseline to the horizon, wet sand where the waves reach, umbrellas, towels
// and dune grass round the pitch, a sail far out. The pieces and the controls are the
// day's; a hard strike throws up a puff of sand (src/render/impacts.js).
//
// The sea and beach furniture stand in the permanent pitch frame. The shore is
// beyond Team B whether the camera faces the sea or faces inland.
import { project, projectPoly } from "./camera.js";
import { BEACH, PAINTS, setOf as daySetOf } from "./palette.js";
import { DAYLIGHT } from "./world.js";
import { Impacts } from "./impacts.js";
import {
  farToNear,
  groundRect,
  hash,
  horizon,
  inked,
  inkFor,
  middleDepth,
  polyPath,
  skyGradient,
  skyPoint,
  standAt,
} from "./scenery.js";

export const tune = {
  sunAz: -18, // degrees from +y toward -x: the sun over the water, left of the pitch
  sunEl: 7, // degrees up
  sunR: 0.02, // radians
  waves: [0.0, 1.5, 3.8, 8], // m past the shore: the lines of foam
  waveAmp: 0.18, // m
  waveLen: 3.1, // m
  // near the pitch: the cameras look down at it, so the far baseline's few metres
  // and the sidelines' are what most views show of the world round it
  umbrellas: [
    { x: -4.6, y: 9.7, h: 2.1, r: 1.0, c: 0 },
    { x: 5.0, y: 10.1, h: 2.2, r: 1.05, c: 2 },
    { x: -6.4, y: 3.2, h: 2.0, r: 1.0, c: 2 },
    { x: 6.8, y: 1.0, h: 2.0, r: 1.0, c: 0 },
  ],
  towels: [
    { x: -3.7, y: 9.1, w: 0.8, l: 1.6, c: 0 },
    { x: 4.1, y: 9.4, w: 0.8, l: 1.6, c: 2 },
    { x: -5.4, y: 2.6, w: 0.8, l: 1.6, c: 2 },
  ],
  sail: { x: -14, y: 42, h: 4 },
  // since web 1.40.0: a lifeguard's chair past the far left corner, a sandcastle by
  // the right sideline, and gulls wheeling over the water (still with reduced motion)
  lifeguard: { x: -7.4, y: 10.3, h: 2.6 },
  castle: { x: 4.3, y: 5.4 },
  gulls: 4,
  grassFrom: 3.4, // m from the middle, either side: the dune grass
};

// m: where the sand meets the sea, 3 m past the far baseline (the aim view sees about
// 6 m past it on a wide screen, the sea a band at its top)
export const SHORE = 11.2;

const deg = Math.PI / 180;

function drawSky(ctx, cam, kx, B) {
  skyGradient(ctx, cam, B, BEACH.sky.top, BEACH.sky.low);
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
  ctx.fillStyle = BEACH.sun.halo;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r * 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BEACH.sun.face;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
  ctx.fill();
  void kx;
}

// The sea, the wet sand and the foam: on the ground past the shore, before the rough's
// texture and the pitch.
function drawSea(ctx, cam, kx, B) {
  const S = SHORE;
  groundRect(ctx, cam, -400, S - 1.6, 400, S + 0.3, BEACH.wet);
  groundRect(ctx, cam, -400, S, 400, S + 30, BEACH.sea.near);
  groundRect(ctx, cam, -400, S + 30, 400, 2000, BEACH.sea.far);
  const hz = horizon(cam);
  if (hz && hz.y > B.top && hz.y < B.bottom) {
    const band = (B.bottom - B.top) * 0.05;
    const g = ctx.createLinearGradient(0, hz.y, 0, hz.y + band);
    g.addColorStop(0, BEACH.sea.haze);
    g.addColorStop(1, "rgba(191, 230, 241, 0)");
    const water = projectPoly(
      cam,
      [-400, 400, 400, -400],
      [S, S, 2000, 2000],
      null,
      4,
    );
    if (water.length >= 6) {
      ctx.save();
      ctx.beginPath();
      polyPath(ctx, water);
      ctx.clip();
      ctx.fillStyle = g;
      ctx.fillRect(B.left - 2, hz.y - 0.5, B.right - B.left + 4, band);
      ctx.restore();
    }
  }
  // the foam: wavy lines across, each a little out to sea
  ctx.strokeStyle = BEACH.sea.foam;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let w = 0; w < tune.waves.length; w++) {
    const y0 = S + tune.waves[w];
    ctx.lineWidth = (w === 0 ? 2.6 : 1.6) / kx;
    ctx.beginPath();
    let pen = false;
    for (let x = -60; x <= 60; x += 0.5) {
      const y =
        y0 +
        Math.sin((x / tune.waveLen) * Math.PI * 2 + w * 1.7) *
          tune.waveAmp *
          (w === 0 ? 1 : 0.6);
      const p = project(cam, x, y, 0);
      if (!p) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(p[0], p[1]);
      else ctx.moveTo(p[0], p[1]);
      pen = true;
    }
    ctx.stroke();
  }
}

// An umbrella: a pole and a canopy in gores of two colours.
function umbrella(ctx, at, u, kx) {
  const s = at.s;
  const h = u.h * s,
    r = u.r * s;
  if (h * kx < 4) return;
  const w = inkFor(h, kx);
  const { x, y } = at;
  inked(
    ctx,
    () => ctx.rect(x - s * 0.025, y - h, s * 0.05, h),
    BEACH.pole,
    "#16130f",
    w,
  );
  const top = y - h - r * 0.42,
    rim = y - h + r * 0.06;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = x - r + (2 * r * i) / n,
      b = x - r + (2 * r * (i + 1)) / n;
    ctx.fillStyle = BEACH.umbrella[(u.c + (i % 2)) % BEACH.umbrella.length];
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(a, rim);
    ctx.quadraticCurveTo((a + b) / 2, rim + r * 0.1, b, rim);
    ctx.closePath();
    ctx.fill();
  }
  inked(
    ctx,
    () => {
      ctx.moveTo(x - r, rim);
      ctx.quadraticCurveTo(x - r * 0.75, top - r * 0.05, x, top);
      ctx.quadraticCurveTo(x + r * 0.75, top - r * 0.05, x + r, rim);
      for (let i = n; i > 0; i--) {
        const a = x - r + (2 * r * i) / n,
          b = x - r + (2 * r * (i - 1)) / n;
        ctx.quadraticCurveTo((a + b) / 2, rim + r * 0.1, b, rim);
      }
      ctx.closePath();
    },
    null,
    "#16130f",
    w,
  );
}

function towel(ctx, cam, t) {
  const n = 4;
  for (let i = 0; i < n; i++) {
    const y0 = t.y - t.l / 2 + (t.l * i) / n,
      y1 = y0 + t.l / n;
    groundRect(
      ctx,
      cam,
      t.x - t.w / 2,
      y0,
      t.x + t.w / 2,
      y1,
      BEACH.towel[(t.c + (i % 2)) % BEACH.towel.length],
    );
  }
}

// Dune grass: a few blades in tufts beside the pitch.
function tufts(ctx, cam, kx, B, nearest) {
  ctx.strokeStyle = BEACH.grass;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (tune.grassFrom + hash(i * 17 + 3) * 6);
    const y = -6 + hash(i * 29 + 7) * 15;
    if (y > SHORE - 2.4) continue;
    const at = standAt(cam, x, y, B, nearest, 0.5);
    if (!at) continue;
    const h = at.s * (0.28 + hash(i * 41) * 0.2);
    if (h * kx < 2) continue;
    ctx.lineWidth = Math.max(1, h * kx * 0.08) / kx;
    for (let b = -2; b <= 2; b++) {
      ctx.moveTo(at.x + b * h * 0.05, at.y);
      ctx.lineTo(at.x + b * h * 0.32, at.y - h * (1 - Math.abs(b) * 0.15));
    }
  }
  ctx.stroke();
}

function sail(ctx, cam, kx, B) {
  const t = tune.sail;
  const at = standAt(cam, t.x, t.y, B, 0, 8);
  if (!at) return;
  const s = at.s * t.h;
  if (s * kx < 4) return;
  const w = inkFor(s, kx) * 0.7;
  inked(
    ctx,
    () => {
      ctx.moveTo(at.x - s * 0.35, at.y - s * 0.1);
      ctx.lineTo(at.x + s * 0.35, at.y - s * 0.1);
      ctx.lineTo(at.x + s * 0.25, at.y + s * 0.02);
      ctx.lineTo(at.x - s * 0.25, at.y + s * 0.02);
      ctx.closePath();
    },
    BEACH.hull,
    "#16130f",
    w,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(at.x, at.y - s * 0.12);
      ctx.lineTo(at.x, at.y - s);
      ctx.lineTo(at.x + s * 0.32, at.y - s * 0.16);
      ctx.closePath();
    },
    BEACH.sail,
    "#16130f",
    w,
  );
}

// The lifeguard's chair: four splayed white legs, a seat high up with a red back, and
// a striped shade over it.
function lifeguard(ctx, at, kx) {
  const s = at.s,
    H = tune.lifeguard.h * s;
  if (H * kx < 6) return;
  const w = inkFor(H, kx);
  const { x, y } = at;
  const seat = y - H * 0.62;
  inked(
    ctx,
    () => {
      for (const [a, b] of [
        [-0.55, -0.32],
        [0.55, 0.32],
        [-0.3, -0.2],
        [0.3, 0.2],
      ]) {
        ctx.moveTo(x + a * s, y);
        ctx.lineTo(x + b * s, seat);
      }
      // the rungs
      for (const v of [0.25, 0.45]) {
        const yy = y - H * 0.62 * v;
        const half = (0.55 - (0.55 - 0.32) * v) * s;
        ctx.moveTo(x - half, yy);
        ctx.lineTo(x + half, yy);
      }
    },
    null,
    "#16130f",
    w * 1.9,
  );
  inked(
    ctx,
    () => {
      for (const [a, b] of [
        [-0.55, -0.32],
        [0.55, 0.32],
        [-0.3, -0.2],
        [0.3, 0.2],
      ]) {
        ctx.moveTo(x + a * s, y);
        ctx.lineTo(x + b * s, seat);
      }
    },
    null,
    BEACH.pole,
    w * 0.9,
  );
  inked(
    ctx,
    () => ctx.rect(x - s * 0.42, seat - s * 0.06, s * 0.84, s * 0.1),
    BEACH.pole,
    "#16130f",
    w,
  );
  inked(
    ctx,
    () => ctx.rect(x - s * 0.3, seat - s * 0.6, s * 0.6, s * 0.52),
    BEACH.hull,
    "#16130f",
    w,
  );
  // the shade, on a pole behind the seat
  inked(
    ctx,
    () => ctx.rect(x - s * 0.02, seat - s * 1.05, s * 0.04, s * 0.45),
    BEACH.pole,
    "#16130f",
    w * 0.6,
  );
  const top = seat - s * 1.05;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? "#ffffff" : BEACH.hull;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.55 + i * s * 0.275, top + s * 0.12);
    ctx.lineTo(x - s * 0.55 + (i + 1) * s * 0.275, top + s * 0.12);
    ctx.lineTo(x, top - s * 0.16);
    ctx.closePath();
    ctx.fill();
  }
  inked(
    ctx,
    () => {
      ctx.moveTo(x - s * 0.55, top + s * 0.12);
      ctx.lineTo(x + s * 0.55, top + s * 0.12);
      ctx.lineTo(x, top - s * 0.16);
      ctx.closePath();
    },
    null,
    "#16130f",
    w,
  );
}

// A sandcastle: a keep and two towers with battlements and a little flag.
function castle(ctx, at, kx) {
  const s = at.s;
  if (s * 0.5 * kx < 5) return;
  const w = inkFor(s * 0.5, kx);
  const { x, y } = at;
  const sand = BEACH.puff[0],
    shade = BEACH.puff[1];
  const tower = (cx, wide, tall) =>
    inked(
      ctx,
      () => {
        const l = x + cx * s - (wide / 2) * s,
          r = l + wide * s,
          t = y - tall * s;
        ctx.moveTo(l, y);
        ctx.lineTo(l, t);
        const n = 3;
        for (let i = 0; i < n; i++) {
          const a = l + ((r - l) * i) / n,
            b = l + ((r - l) * (i + 0.5)) / n,
            c = l + ((r - l) * (i + 1)) / n;
          ctx.lineTo(a, t - s * 0.05);
          ctx.lineTo(b, t - s * 0.05);
          ctx.lineTo(b, t);
          ctx.lineTo(c, t);
        }
        ctx.lineTo(r, y);
        ctx.closePath();
      },
      sand,
      "#16130f",
      w,
    );
  inked(
    ctx,
    () => ctx.ellipse(x, y, s * 0.45, s * 0.08, 0, 0, Math.PI * 2),
    shade,
    null,
    0,
  );
  tower(-0.24, 0.16, 0.32);
  tower(0.24, 0.16, 0.32);
  tower(0, 0.3, 0.22);
  ctx.strokeStyle = "#16130f";
  ctx.lineWidth = w * 0.6;
  ctx.beginPath();
  ctx.moveTo(x - 0.24 * s, y - 0.37 * s);
  ctx.lineTo(x - 0.24 * s, y - 0.55 * s);
  ctx.stroke();
  ctx.fillStyle = BEACH.hull;
  ctx.beginPath();
  ctx.moveTo(x - 0.24 * s, y - 0.55 * s);
  ctx.lineTo(x - 0.1 * s, y - 0.5 * s);
  ctx.lineTo(x - 0.24 * s, y - 0.45 * s);
  ctx.closePath();
  ctx.fill();
}

// Gulls wheeling slowly over the water past the far end: each a white M with an ink
// edge, on a wide circle of its own.
function gulls(ctx, cam, kx, t) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < tune.gulls; i++) {
    const speed = 0.05 + hash(i * 7 + 1) * 0.04;
    const a = t * speed + hash(i * 3 + 2) * 6.28;
    const az = -40 + hash(i * 5 + 3) * 70 + Math.cos(a) * 9;
    const el = 5 + hash(i * 11 + 4) * 5 + Math.sin(a) * 1.4;
    const p = skyPoint(cam, az, el);
    if (!p) continue;
    const r = 0.42 * deg * cam.f;
    const flap = Math.sin(t * 5 + i * 2) * 0.25;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(p[0] - r, p[1] - r * (0.15 + flap));
      ctx.quadraticCurveTo(p[0] - r * 0.5, p[1] - r * 0.55, p[0], p[1]);
      ctx.quadraticCurveTo(
        p[0] + r * 0.5,
        p[1] - r * 0.55,
        p[0] + r,
        p[1] - r * (0.15 + flap),
      );
    };
    path();
    ctx.strokeStyle = "#4b5a63";
    ctx.lineWidth = Math.max(2.2, r * kx * 0.35) / kx;
    ctx.stroke();
    path();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, r * kx * 0.18) / kx;
    ctx.stroke();
  }
}

function drawThings(ctx, cam, kx, B, G, scene, reduced) {
  const nearest = middleDepth(cam);
  gulls(ctx, cam, kx, reduced ? 0 : scene?.time || 0);
  sail(ctx, cam, kx, B);
  for (const t of tune.towels) towel(ctx, cam, t);
  tufts(ctx, cam, kx, B, nearest);
  const L = tune.lifeguard,
    C = tune.castle;
  for (const u of farToNear(cam, [
    ...tune.umbrellas,
    { ...L, kind: "lifeguard" },
    { ...C, kind: "castle" },
  ])) {
    const at = standAt(cam, u.x, u.y, B, nearest, 3);
    if (!at) continue;
    if (u.kind === "lifeguard") lifeguard(ctx, at, kx);
    else if (u.kind === "castle") castle(ctx, at, kx);
    else umbrella(ctx, at, u, kx);
  }
}

const GROUNDS = { sand: BEACH.ground };

export function makeBeach({ reduced = false } = {}) {
  return {
    id: "beach",
    skin: null, // the day's controls
    reduced,
    // the engine decides the ground (sand); another one (a match from before 0.14)
    // keeps the day's paint for it under this sky
    shore: SHORE,
    groundOf: (surface) => GROUNDS[surface] || GROUNDS.sand,
    setOf: daySetOf,
    light: DAYLIGHT,
    paint: PAINTS.beach.paint,
    clearing: null,
    cone: BEACH.cone,
    sky: drawSky,
    beyond: drawSea,
    scenery: (ctx, cam, kx, B, G, scene) =>
      drawThings(ctx, cam, kx, B, G, scene, reduced),
    makeFx: () =>
      new Impacts({ style: "puff", reduced, colors: { puff: BEACH.puff } }),
    afterPieces: (ctx, cam, kx, B, scene) => scene.fx?.draw(ctx, cam, kx),
  };
}
