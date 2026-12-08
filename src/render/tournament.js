// The Tournament scene (engine id `tournament`, grass, the USA set's colouring;
// docs/SCENES.md): a kubb tournament. The player's pitch is one of several side by
// side on mown grass. Each pitch has one low number card at its far-right corner
// in Team A's frame. The neighbouring pitches play their own matches beyond it.
//
// The neighbours are drawn by one function from data, drawNeighbours(ctx, cam, kx, B,
// pitches). Since engine 0.15.1 they are live in the game (the engine's
// docs/notes/tournament.md: "a grid of pitches that are all live"): src/game/neighbours.js
// runs their matches in a worker and passes each pitch's pieces as they stand, posed,
// as scene.neighbours. Without that (reduced motion, the worker not open or failed,
// the reel and its stills on the server) they are NEIGHBOURS below, still.
import { project } from "./camera.js";
import {
  TOURNAMENT,
  INK,
  PAINTS,
  groundOf,
  setOf as daySetOf,
} from "./palette.js";
import { DAYLIGHT } from "./world.js";
import {
  farToNear,
  groundLines,
  groundRect,
  hash,
  inked,
  inkFor,
  middleDepth,
  skyGradient,
  standAt,
} from "./scenery.js";

// ---------- the neighbours, as data ----------

// A neighbouring pitch: { x, y } its near baseline's middle in the drawn frame (the
// pitch runs from y to y + 8, x - 2.5 to x + 2.5, like the player's), `pieces` in its
// own frame (x across from its middle, y from its near baseline): { kind: "kubb" |
// "king" | "baton", x, y, down, team }, or posed, { kind, x, y, z, axis, team } (a live
// pitch's: its centre and its long axis, a unit vector). A live pitch also brings its
// `stakes` (the six, from its near baseline).
export function standardPieces(seed, downs = []) {
  const pieces = [];
  for (let i = 0; i < 5; i++) {
    const x = -2 + i;
    pieces.push({
      kind: "kubb",
      x,
      y: 0,
      team: "A",
      down: downs.includes(`a${i}`),
    });
    pieces.push({
      kind: "kubb",
      x,
      y: 8,
      team: "B",
      down: downs.includes(`b${i}`),
    });
  }
  pieces.push({ kind: "king", x: 0, y: 4 });
  // a field kubb or two, and a baton lying past the far line
  pieces.push({ kind: "kubb", x: -1.2 + hash(seed) * 2.4, y: 5.3, team: "A" });
  if (hash(seed * 3) > 0.4)
    pieces.push({ kind: "kubb", x: 1 - hash(seed * 5) * 2, y: 2.6, team: "B" });
  pieces.push({
    kind: "baton",
    x: 1.4 - hash(seed * 7) * 2.8,
    y: 8.6,
    down: true,
  });
  return pieces;
}

// The same ring and numbering as the live engine grid, even before its worker opens.
export const NEIGHBOURS = [
  [-8, 0, ["b1", "b3"]],
  [8, 0, ["a2"]],
  [0, -12, ["b0", "b2", "b4"]],
  [0, 12, []],
  [-8, -12, ["a1"]],
  [-8, 12, ["b2", "b4"]],
  [8, -12, ["a4"]],
  [8, 12, ["a2", "b3"]],
].map(([x, y, downs], i) => ({
  id: i + 1,
  x,
  y,
  pieces: standardPieces(i + 1, downs),
}));

const turnedNeighbours = NEIGHBOURS.map((p) => ({
  ...p,
  x: -p.x,
  y: -p.y,
  pieces: p.pieces.map((q) => ({ ...q, x: -q.x, y: 8 - q.y })),
}));

// A neighbour's piece seen from far: its long axis drawn as a thick line in the wood's
// colour over a thin ink one, a kubb's head and the king's crown at its top end. No
// shadow, no faces: three strokes at most, whatever way it lies or flies.
export const SIZES = {
  kubb: { len: 0.15, wide: 0.07 },
  king: { len: 0.3, wide: 0.09 },
  baton: { len: 0.3, wide: 0.044 },
};
function posedPiece(ctx, cam, kx, nearest, p, set, wood = TOURNAMENT.wood) {
  const size = SIZES[p.kind] || SIZES.kubb;
  const h = size.len / 2;
  const [ax, ay, az] = p.axis;
  const a = project(cam, p.x - ax * h, p.y - ay * h, p.z - az * h);
  const b = project(cam, p.x + ax * h, p.y + ay * h, p.z + az * h);
  if (!a || !b || (a[2] < nearest && b[2] < nearest)) return;
  const s = (2 * cam.f) / (a[2] + b[2]);
  if (size.len * s * kx < 2) return;
  const wide = Math.max(1 / kx, size.wide * s);
  const ink = inkFor(size.len * s * 4, kx) * 0.6;
  // a piece seen end on is a square of its width, not a dot
  let dx = b[0] - a[0],
    dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l < wide) {
    const k = l > 1e-6 ? wide / l : 0;
    dx = l > 1e-6 ? dx * k : 0;
    dy = l > 1e-6 ? dy * k : wide;
  }
  const x0 = (a[0] + b[0]) / 2 - dx / 2,
    y0 = (a[1] + b[1]) / 2 - dy / 2;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(
    x0 - (dx / Math.max(l, wide)) * ink,
    y0 - (dy / Math.max(l, wide)) * ink,
  );
  ctx.lineTo(
    x0 + dx + (dx / Math.max(l, wide)) * ink,
    y0 + dy + (dy / Math.max(l, wide)) * ink,
  );
  ctx.strokeStyle = INK;
  ctx.lineWidth = wide + 2 * ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + dx, y0 + dy);
  ctx.strokeStyle = wood;
  ctx.lineWidth = wide;
  ctx.stroke();
  const top =
    p.kind === "kubb"
      ? [set?.bands?.[0]?.paint || wood, 0.22]
      : p.kind === "king"
        ? [set?.crown || INK, 0.3]
        : null;
  if (top) {
    ctx.beginPath();
    ctx.moveTo(x0 + dx * (1 - top[1]), y0 + dy * (1 - top[1]));
    ctx.lineTo(x0 + dx, y0 + dy);
    ctx.strokeStyle = top[0];
    ctx.stroke();
  }
}

// A neighbour's piece, a small flat picture of it: a kubb's wood with its set's head,
// the king with his crown, a baton (a posed one: posedPiece).
function piece(ctx, cam, kx, B, nearest, p, set, wood = TOURNAMENT.wood) {
  if (p.axis) return posedPiece(ctx, cam, kx, nearest, p, set, wood);
  const at = standAt(cam, p.x, p.y, B, nearest, 0.5);
  if (!at) return;
  const s = at.s;
  const tall = (p.kind === "king" ? 0.3 : p.kind === "baton" ? 0.3 : 0.15) * s;
  if (tall * kx < 2) return;
  const w = inkFor(tall * 4, kx) * 0.6;
  const wide =
    (p.kind === "king" ? 0.09 : p.kind === "baton" ? 0.044 : 0.07) * s;
  const head = set?.bands?.[0]?.paint || wood;
  const stripe = set?.bands?.[1]?.paint || null;
  if (p.down) {
    const len = tall,
      th = wide;
    inked(
      ctx,
      () => ctx.rect(at.x - len / 2, at.y - th, len, th),
      wood,
      INK,
      w,
    );
    if (p.kind === "kubb") {
      ctx.fillStyle = head;
      ctx.fillRect(at.x + len * 0.3, at.y - th, len * 0.2, th);
    }
    return;
  }
  inked(
    ctx,
    () => ctx.rect(at.x - wide / 2, at.y - tall, wide, tall),
    wood,
    INK,
    w,
  );
  if (p.kind === "kubb") {
    ctx.fillStyle = head;
    ctx.fillRect(at.x - wide / 2, at.y - tall, wide, tall * 0.22);
    if (stripe) {
      ctx.fillStyle = stripe;
      ctx.fillRect(at.x - wide / 2, at.y - tall * 0.72, wide, tall * 0.05);
    }
  } else if (p.kind === "king") {
    ctx.fillStyle = set?.crown || INK;
    ctx.fillRect(at.x - wide / 2, at.y - tall, wide, tall * 0.3);
  }
}

// A Tournament neighbour's ground: mown stripes, its lines and its number card.
function mownPitch(ctx, cam, kx, B, p, turned) {
  const N = TOURNAMENT.neighbour;
  groundRect(ctx, cam, p.x - 2.5, p.y, p.x + 2.5, p.y + 8, N.pitch);
  for (let i = 0; i < 5; i += 2)
    groundRect(ctx, cam, p.x - 2.5 + i, p.y, p.x - 1.5 + i, p.y + 8, N.stripe);
  const segs = [
    [p.x - 2.5, p.y, p.x - 2.5, p.y + 8],
    [p.x + 2.5, p.y, p.x + 2.5, p.y + 8],
    [p.x - 2.5, p.y, p.x + 2.5, p.y],
    [p.x - 2.5, p.y + 8, p.x + 2.5, p.y + 8],
  ];
  for (let x = -2.5; x < 2.5; x += 0.4)
    segs.push([p.x + x, p.y + 4, p.x + Math.min(2.5, x + 0.24), p.y + 4]);
  groundLines(ctx, cam, segs, N.line, 0.9 / kx);
  pitchNumber(ctx, cam, kx, B, p.x, p.y, p.id + 1, turned);
}

// Every neighbouring pitch: its ground (a Tournament's mown pitch, or `style.ground`:
// the Court's mat and boards), its stakes and its pieces, the farthest first. pitches:
// NEIGHBOURS' shape. style: { ground(ctx, cam, kx, B, p, turned), wood, reach } (reach:
// m past either baseline the pitch's ground runs, for leaving it out).
export function drawNeighbours(
  ctx,
  cam,
  kx,
  B,
  pitches,
  set = daySetOf("usa"),
  turned = false,
  style = null,
) {
  const drawGround = style?.ground || mownPitch;
  const wood = style?.wood || TOURNAMENT.wood;
  const nearest = middleDepth(cam);
  const sorted = farToNear(
    cam,
    pitches.map((p) => ({ ...p, x: p.x, y: p.y + 4, base: p })),
  );
  for (const e of sorted) {
    const p = e.base;
    // a pitch wholly nearer the camera than the player's middle is left out
    const far =
      (p.x - cam.px) * cam.fx + (p.y + 8 - cam.py) * cam.fy - cam.pz * cam.fz;
    if (far < nearest) continue;
    // a pitch wholly off the frame is left out (its middle in front of the camera,
    // and nothing within 5 m of it on the frame)
    if (
      project(cam, p.x, p.y + 4, 0) &&
      !standAt(cam, p.x, p.y + 4, B, 0, style?.size || 5)
    )
      continue;
    drawGround(ctx, cam, kx, B, p, turned);
    const things = [
      ...p.pieces.map((q) => ({
        ...q,
        x: p.x + q.x,
        y: p.y + q.y,
        what: "piece",
      })),
      ...(
        p.stakes?.map((q) => [q.x, q.y]) || [
          [-2.5, 0],
          [2.5, 0],
          [-2.5, 8],
          [2.5, 8],
        ]
      ).map(([x, y]) => ({
        x: p.x + x,
        y: p.y + y,
        kind: "stake",
        what: "piece",
      })),
    ];
    for (const t of farToNear(cam, things)) {
      if (t.kind === "stake") {
        const at = standAt(cam, t.x, t.y, B, nearest, 0.4);
        if (at) {
          const h = at.s * 0.15;
          if (h * kx >= 2) {
            ctx.fillStyle = INK;
            ctx.fillRect(
              at.x - Math.max(0.5 / kx, at.s * 0.01),
              at.y - h,
              Math.max(1 / kx, at.s * 0.02),
              h,
            );
          }
        }
      } else piece(ctx, cam, kx, B, nearest, t, set, wood);
    }
    style?.after?.(ctx, cam, kx, B, p, turned);
  }
}

// The number card sits on the grass outside the same physical corner from either end.
function pitchNumber(ctx, cam, kx, B, x, y, number, turned) {
  const at = standAt(
    cam,
    x + (turned ? -2.85 : 2.85),
    y + (turned ? -0.35 : 8.35),
    B,
    0,
    0.42,
  );
  if (!at || at.s * 0.3 * kx < 2) return;
  const w = at.s * 0.42,
    h = at.s * 0.3;
  ctx.fillStyle = TOURNAMENT.card.face;
  ctx.fillRect(at.x - w / 2, at.y - h, w, h);
  ctx.fillStyle = TOURNAMENT.card.digit;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${at.s * 0.21}px sans-serif`;
  ctx.fillText(String(number), at.x, at.y - h / 2);
}

export const tune = {
  // The canopy stands beyond the grid's far row in the gap between two columns of
  // pitches (x = 12), not straight behind the pitch ahead, where its legs stood over
  // the far kubbs at the top of an upright phone (it was at x = 0 until web 0.17.0).
  tent: { x: 12, y: 26, w: 6, d: 3.4, h: 2.6 },
  // Since web 1.40.0 the brief's "shade tents and flags for their clubs along the
  // perimeter": three more canopies in club colours outside the grid (its pitches reach
  // x ±10.5 and y -12 to 20), and a line of club flags past the far row, clear of the
  // sightline over the play. No people.
  tents: [
    { x: -13, y: 25.5, w: 5, h: 2.5, roof: ["#ffffff", "#b8322a"] },
    { x: -18.5, y: 4, w: 5, h: 2.5, roof: ["#ffffff", "#2f7a3f"] },
    { x: 18.5, y: 10, w: 5, h: 2.5, roof: ["#f2c230", "#1f3a7a"] },
  ],
  flagsY: 30, // m: the line of flags, past the far row and the canopies
  flags: [-26, -21, -16, -8, -3, 2, 7, 18, 23, 28],
  flagH: 4.2, // m, the pole
};

// Club colours for the flags: two each, no words or emblems of any real club.
const CLUBS = [
  ["#b8322a", "#ffffff"],
  ["#1f3a7a", "#f2c230"],
  ["#2f7a3f", "#ffffff"],
  ["#f2c230", "#16130f"],
  ["#6b3fa0", "#ffffff"],
  ["#e2702b", "#1f3a7a"],
];

// A club flag on its pole, waving (still with reduced motion).
function flag(ctx, at, kx, i, t) {
  const s = at.s;
  const H = tune.flagH * s;
  if (H * kx < 6) return;
  const w = inkFor(H, kx) * 0.7;
  const { x, y } = at;
  inked(
    ctx,
    () => ctx.rect(x - s * 0.03, y - H, s * 0.06, H),
    TOURNAMENT.tent.leg,
    INK,
    w * 0.6,
  );
  const fw = 1.3 * s,
    fh = 0.8 * s;
  const top = y - H + s * 0.05;
  const wave = (u) => Math.sin(t * 2.2 + i * 1.3 - u * 3) * s * 0.07 * u;
  const [a, b] = CLUBS[i % CLUBS.length];
  const cloth = (v0, v1) => {
    ctx.moveTo(x, top + fh * v0);
    ctx.quadraticCurveTo(
      x + fw * 0.5,
      top + fh * v0 + wave(0.5) * 2,
      x + fw,
      top + fh * v0 + wave(1),
    );
    ctx.lineTo(x + fw, top + fh * v1 + wave(1));
    ctx.quadraticCurveTo(
      x + fw * 0.5,
      top + fh * v1 + wave(0.5) * 2,
      x,
      top + fh * v1,
    );
    ctx.closePath();
  };
  inked(ctx, () => cloth(0, 1), a, null, 0);
  ctx.fillStyle = b;
  ctx.beginPath();
  cloth(0.38, 0.62);
  ctx.fill();
  inked(ctx, () => cloth(0, 1), null, INK, w);
}

// A canopy: a striped roof on four legs, past the far pitches.
function tent(ctx, cam, kx, B, t = tune.tent, nearest = 0) {
  const roof = t.roof || TOURNAMENT.tent.roof;
  const at = standAt(cam, t.x, t.y, B, nearest, 8);
  if (!at) return;
  const s = at.s;
  const W = t.w * s,
    H = t.h * s;
  if (W * kx < 8) return;
  const w = inkFor(H, kx);
  const { x, y } = at;
  inked(
    ctx,
    () => {
      ctx.rect(x - W / 2, y - H, s * 0.08, H);
      ctx.rect(x + W / 2 - s * 0.08, y - H, s * 0.08, H);
    },
    TOURNAMENT.tent.leg,
    INK,
    w,
  );
  const n = 8;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = roof[i % 2];
    ctx.beginPath();
    ctx.moveTo(x - W / 2 + (W * i) / n, y - H);
    ctx.lineTo(x - W / 2 + (W * (i + 1)) / n, y - H);
    ctx.lineTo(x - W * 0.3 + (W * 0.6 * (i + 1)) / n, y - H - s * 0.9);
    ctx.lineTo(x - W * 0.3 + (W * 0.6 * i) / n, y - H - s * 0.9);
    ctx.closePath();
    ctx.fill();
  }
  inked(
    ctx,
    () => {
      ctx.moveTo(x - W / 2, y - H);
      ctx.lineTo(x + W / 2, y - H);
      ctx.lineTo(x + W * 0.3, y - H - s * 0.9);
      ctx.lineTo(x - W * 0.3, y - H - s * 0.9);
      ctx.closePath();
    },
    null,
    INK,
    w,
  );
  // the valance's scallops
  ctx.fillStyle = roof[1];
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.arc(x - W / 2 + (W * (i + 0.5)) / n, y - H, W / n / 2, 0, Math.PI);
    ctx.fill();
  }
}

function drawSky(ctx, cam, kx, B) {
  skyGradient(ctx, cam, B, TOURNAMENT.sky.top, TOURNAMENT.sky.low);
}

function drawThings(ctx, cam, kx, B, G, scene, reduced) {
  const nearest = middleDepth(cam);
  const t = reduced ? 0 : scene.time || 0;
  const far = [
    ...tune.flags.map((x, i) => ({ x, y: tune.flagsY, flag: i })),
    ...tune.tents.map((e) => ({ ...e, tent: true })),
  ];
  for (const e of farToNear(cam, far)) {
    if (e.tent) tent(ctx, cam, kx, B, e, nearest);
    else {
      const at = standAt(cam, e.x, e.y, B, nearest, 5);
      if (at) flag(ctx, at, kx, e.flag, t);
    }
  }
  tent(ctx, cam, kx, B);
  const turned = scene.pitchFrame === "B";
  drawNeighbours(
    ctx,
    cam,
    kx,
    B,
    scene.neighbours || (turned ? turnedNeighbours : NEIGHBOURS),
    daySetOf(scene.set || "usa"),
    turned,
  );
  pitchNumber(ctx, cam, kx, B, 0, 0, 1, turned);
}

export function makeTournament({ reduced = false } = {}) {
  return {
    id: "tournament",
    skin: null, // the day's controls
    reduced,
    groundOf: (surface = "grass") =>
      surface === "grass" ? TOURNAMENT.ground : groundOf(surface),
    setOf: daySetOf,
    light: DAYLIGHT,
    paint: PAINTS.tournament.paint,
    clearing: null,
    cone: TOURNAMENT.cone,
    sky: drawSky,
    scenery: (ctx, cam, kx, B, G, scene) =>
      drawThings(ctx, cam, kx, B, G, scene, reduced),
  };
}
