// The built court, one of a row in a sports hall. Its floor is a foam mat (engine 1.10.0's `foam`, shown as Foam: a
// soft 25 mm EVA mat laid over the hall's floor): matte, in the court's two colours,
// laid as metre tiles whose seams show, and nothing on it shines. All playing marks are
// actual shapes printed on the mat. Pins are engine items, boards are engine
// obstacles; neither is part of this paint.
//
// Since web 1.40.0 (the owner, 2026-12-04: a court "on either side… both live just like
// in tournament… it has the feel of an indoor Kubb court then") a court stands either
// side of the player's, x -8 and +8, playing real computer matches as the Tournament's
// neighbours do (engine 1.13.3: each plays inside its own boards; src/game/neighbours.js
// opens them with the engine's "row" of 2). Without the live field (reduced motion, the
// worker not open, the reel) they are COURT_NEIGHBOURS, still. A low net stands between
// courts, benches with kit bags line the side walls and club banners hang on the end
// walls. All of it is drawing only, outside the player's boards, and symmetric about the
// pitch's centre (0, 4), so it reads the same from either end.
import { projectPoly } from "./camera.js";
import {
  farToNear,
  groundLines,
  groundRect,
  hash,
  inked,
  inkFor,
  middleDepth,
  polyPath,
  standAt,
} from "./scenery.js";
import { drawNeighbours, standardPieces } from "./tournament.js";
import { INK, setOf } from "./palette.js";
import { DAYLIGHT, DAY_PAINT } from "./world.js";

export const COURT_GROUND = {
  sky: "#eceddb",
  haze: "#e0dfcc",
  rough: "#a4bcb3",
  pitch: "#25827f",
  line: "#fff8dc",
  noSpeck: true,
};
const BLUE = "#2d6383";
const LINE = COURT_GROUND.line;
// the mat's tiles: a metre square, their seams a shade darker than either colour
// and 12 mm across, so they fade out with distance rather than stay a hard line
const TILE = 1;
const SEAM = 0.012;
const SEAM_INK = "rgba(14,34,40,.22)";

function fill(ctx, cam, points, colour) {
  const p = projectPoly(
    cam,
    points.map((v) => v[0]),
    points.map((v) => v[1]),
    points.map((v) => v[2]),
  );
  if (p.length < 6) return;
  ctx.fillStyle = colour;
  ctx.beginPath();
  polyPath(ctx, p);
  ctx.fill();
}

// The hall: wide enough for three courts side by side (the neighbours' outer boards
// stand at x ±11.5), with room for the benches along the side walls.
export const HALL = { x: 15.5, y0: -11, y1: 19 };

// Clerestory lights, roof trusses and a quiet lower wall put the low boards in
// a hall. Keep the architecture outside the engine's playing enclosure.
function hall(ctx, cam) {
  const walls = [
    [
      [-HALL.x, HALL.y0],
      [HALL.x, HALL.y0],
    ],
    [
      [HALL.x, HALL.y0],
      [HALL.x, HALL.y1],
    ],
    [
      [HALL.x, HALL.y1],
      [-HALL.x, HALL.y1],
    ],
    [
      [-HALL.x, HALL.y1],
      [-HALL.x, HALL.y0],
    ],
  ];
  for (const [a, b] of walls) {
    const p = (t, z) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];
    const rect = (l, r, lo, hi, color) =>
      fill(ctx, cam, [p(l, lo), p(r, lo), p(r, hi), p(l, hi)], color);
    rect(0, 1, 0, 7.1, "#d7d9cb");
    rect(0, 1, 0, 0.85, "#919f9b");
    rect(0, 1, 0.78, 0.87, "#587477");
    rect(0, 1, 4.2, 6.15, "#8ca6a8");
    for (let i = 0; i < 10; i++)
      rect(
        (i + 0.07) / 10,
        (i + 0.93) / 10,
        4.34,
        5.99,
        i % 3 === 0 ? "#eaf0de" : "#dae7df",
      );
    rect(0, 1, 6.85, 7.1, "#687e80");
    for (let i = 0; i <= 10; i++)
      rect(i / 10 - 0.002, i / 10 + 0.002, 0.87, 4.2, "#bdc6bc");
  }
  for (let y = -10; y <= 19; y += 4) {
    fill(
      ctx,
      cam,
      [
        [-HALL.x, y, 7.05],
        [HALL.x, y, 7.05],
        [HALL.x, y, 7.25],
        [-HALL.x, y, 7.25],
      ],
      "#778a88",
    );
    for (const x of [-8, 0, 8])
      fill(
        ctx,
        cam,
        [
          [x - 1.5, y - 0.07, 6.92],
          [x + 1.5, y - 0.07, 6.92],
          [x + 1.5, y + 0.07, 6.92],
          [x - 1.5, y + 0.07, 6.92],
        ],
        "#fffdeb",
      );
  }
}

// A stencilled 01 at each end. Turn the second copy toward its own baseline.
function number(ctx, cam, y, sign) {
  const rect = (a, b, c, d) =>
    fill(
      ctx,
      cam,
      [
        [a, b],
        [c, b],
        [c, d],
        [a, d],
      ].map(([x, v]) => [x * sign, y + v * sign, 0]),
      "#d5dec8",
    );
  rect(-0.36, 0, -0.28, 0.58);
  rect(-0.13, 0, -0.05, 0.58);
  rect(-0.28, 0, -0.13, 0.09);
  rect(-0.28, 0.49, -0.13, 0.58);
  rect(0.13, 0, 0.22, 0.58);
  rect(0.04, 0.48, 0.13, 0.55);
}

// The mat's seams over the whole enclosure, laid from the pitch's centre so a tile's
// edge runs down each sideline and across each baseline.
function seams(ctx, cam) {
  for (let x = -3.5; x <= 3.5 + 1e-9; x += TILE)
    groundRect(ctx, cam, x - SEAM / 2, -3.5, x + SEAM / 2, 11.5, SEAM_INK);
  for (let y = -3; y <= 11 + 1e-9; y += TILE)
    groundRect(ctx, cam, -3.5, y - SEAM / 2, 3.5, y + SEAM / 2, SEAM_INK);
}

function floor(ctx, cam, k, B, G, scene) {
  const turned = scene.pitchFrame === "B";
  groundRect(ctx, cam, -3.5, -3.5, 3.5, 11.5, "#6e9e94");
  groundRect(ctx, cam, -2.5, 0, 2.5, 4, turned ? BLUE : COURT_GROUND.pitch);
  groundRect(ctx, cam, -2.5, 4, 2.5, 8, turned ? COURT_GROUND.pitch : BLUE);
  // the centre grouping bands, printed on the mat a shade deeper: matte, never a
  // sheen
  for (const y of [3.45, 4.09])
    groundRect(ctx, cam, -2.5, y, 2.5, y + 0.46, "rgba(14,34,40,.10)");
  for (const [a, b] of [
    [-1.1, 0],
    [8, 9.1],
  ]) {
    groundRect(ctx, cam, -2.5, a, 2.5, b, "#548b83");
    groundRect(ctx, cam, -2.52, a, -2.48, b, LINE);
    groundRect(ctx, cam, 2.48, a, 2.52, b, LINE);
    const far = a < 0 ? a : b;
    groundRect(ctx, cam, -2.52, far - 0.02, 2.52, far + 0.02, LINE);
  }
  seams(ctx, cam);
  number(ctx, cam, -2.32, 1);
  number(ctx, cam, 10.32, -1);
  ctx.fillStyle = LINE;
  ctx.beginPath();
  for (const r of [0.3, 0.333]) {
    const xs = [],
      ys = [];
    for (let i = 0; i < 48; i++) {
      const a = (2 * Math.PI * i) / 48;
      xs.push(r * Math.cos(a));
      ys.push(4 + r * Math.sin(a));
    }
    const p = projectPoly(cam, xs, ys, null);
    if (p.length >= 6) polyPath(ctx, p);
  }
  ctx.fill("evenodd");
}

function lines(ctx, cam, k, segs, G, paint) {
  const marks = segs.filter((s) => s[1] !== 4 || s[3] !== 4);
  marks.push([-2.5, 4, 2.5, 4]);
  for (let y = 1; y < 8; y++)
    marks.push([-2.68, y, -2.5, y], [2.5, y, 2.68, y]);
  paint(ctx, cam, marks, G.line, 0.034, 0.68);
}

// ---------- the neighbouring courts ----------

// The engine's boards (core/scenes "court"): their inside faces 1 m beside the
// sidelines and 3.5 m behind either baseline, 0.3 m tall. The player's are engine
// obstacles drawn with the pieces; a neighbour's are drawn here at its offset.
export const BOARDS = [
  { x: -3.525, y: 4, hx: 0.025, hy: 7.55, hz: 0.15 },
  { x: 3.525, y: 4, hx: 0.025, hy: 7.55, hz: 0.15 },
  { x: 0, y: -3.525, hx: 3.5, hy: 0.025, hz: 0.15 },
  { x: 0, y: 11.525, hx: 3.5, hy: 0.025, hz: 0.15 },
];
const BOARD_PAINT = ["#a8bbbe", "#c2d0cc", "#f7eedb"]; // x faces, y faces, top (world.js)

// The still courts, where the engine's row puts the live ones: pitch 1 at x -8, 2 at +8.
export const COURT_NEIGHBOURS = [
  [-8, ["b1", "b3"]],
  [8, ["a2"]],
].map(([x, downs], i) => ({
  id: i + 1,
  x,
  y: 0,
  pieces: standardPieces(i + 21, downs),
}));
const TURNED_NEIGHBOURS = COURT_NEIGHBOURS.map((p) => ({
  ...p,
  x: -p.x,
  y: -p.y,
  pieces: p.pieces.map((q) => ({ ...q, x: -q.x, y: 8 - q.y })),
}));

// A board seen from the camera at its place: its top and the faces toward the camera.
function board(ctx, cam, b, ox, oy) {
  const x = ox + b.x,
    y = oy + b.y,
    h = b.hz * 2;
  const sx = cam.px > x ? 1 : -1,
    sy = cam.py > y ? 1 : -1;
  const fx = x + sx * b.hx,
    fy = y + sy * b.hy;
  fill(
    ctx,
    cam,
    [
      [fx, y - b.hy, 0],
      [fx, y + b.hy, 0],
      [fx, y + b.hy, h],
      [fx, y - b.hy, h],
    ],
    BOARD_PAINT[0],
  );
  fill(
    ctx,
    cam,
    [
      [x - b.hx, fy, 0],
      [x + b.hx, fy, 0],
      [x + b.hx, fy, h],
      [x - b.hx, fy, h],
    ],
    BOARD_PAINT[1],
  );
  fill(
    ctx,
    cam,
    [
      [x - b.hx, y - b.hy, h],
      [x + b.hx, y - b.hy, h],
      [x + b.hx, y + b.hy, h],
      [x - b.hx, y + b.hy, h],
    ],
    BOARD_PAINT[2],
  );
}

// Is a neighbour's board between the camera and its court (the camera outside it)?
// Those are drawn after the court's pieces, the rest before.
function nearBoard(cam, b, ox, oy) {
  const nx = Math.sign(b.x),
    ny = b.y < 0 ? -1 : b.y > 8 ? 1 : 0;
  return (
    (cam.px - (ox + b.x)) * nx + (cam.py - (oy + b.y)) * ny > 0 &&
    (nx !== 0 || ny !== 0)
  );
}

// A neighbouring court's mat: its enclosure, the two halves (turned with the frame, as
// the player's), the baseline boxes and the lines, then its far boards.
function courtGround(ctx, cam, kx, B, p, turned) {
  const { x, y } = p;
  groundRect(ctx, cam, x - 3.5, y - 3.5, x + 3.5, y + 11.5, "#6e9e94");
  groundRect(
    ctx,
    cam,
    x - 2.5,
    y,
    x + 2.5,
    y + 4,
    turned ? BLUE : COURT_GROUND.pitch,
  );
  groundRect(
    ctx,
    cam,
    x - 2.5,
    y + 4,
    x + 2.5,
    y + 8,
    turned ? COURT_GROUND.pitch : BLUE,
  );
  groundRect(ctx, cam, x - 2.5, y - 1.1, x + 2.5, y, "#548b83");
  groundRect(ctx, cam, x - 2.5, y + 8, x + 2.5, y + 9.1, "#548b83");
  groundLines(
    ctx,
    cam,
    [
      [x - 2.5, y - 1.1, x - 2.5, y + 9.1],
      [x + 2.5, y - 1.1, x + 2.5, y + 9.1],
      [x - 2.5, y, x + 2.5, y],
      [x - 2.5, y + 8, x + 2.5, y + 8],
      [x - 2.5, y + 4, x + 2.5, y + 4],
      [x - 2.5, y - 1.1, x + 2.5, y - 1.1],
      [x - 2.5, y + 9.1, x + 2.5, y + 9.1],
    ],
    LINE,
    1.1 / kx,
  );
  for (const b of BOARDS)
    if (!nearBoard(cam, b, x, y)) board(ctx, cam, b, x, y);
}

function courtNearBoards(ctx, cam, kx, B, p) {
  for (const b of BOARDS)
    if (nearBoard(cam, b, p.x, p.y)) board(ctx, cam, b, p.x, p.y);
}

const COURT_STYLE = {
  ground: courtGround,
  after: courtNearBoards,
  wood: "#e6c48e",
  size: 9,
};

// ---------- between the courts and along the walls ----------

// A low net between the player's boards and each neighbour's (x ±4), 1.1 m tall: a
// faint mesh, a cord along its top and three posts. One on the camera's own side,
// outside it, would stand between the camera and the pitch: left out.
function nets(ctx, cam, kx) {
  for (const x of [-4, 4]) {
    if (Math.abs(cam.px) > 4 && Math.sign(cam.px) === Math.sign(x)) continue;
    fill(
      ctx,
      cam,
      [
        [x, -3.5, 0],
        [x, 11.5, 0],
        [x, 11.5, 1.1],
        [x, -3.5, 1.1],
      ],
      "rgba(28,52,54,.13)",
    );
    const top = projectPoly(cam, [x, x], [-3.5, 11.5], [1.1, 1.1], 2);
    ctx.strokeStyle = "#3e5658";
    ctx.lineCap = "round";
    if (top.length >= 4) {
      ctx.lineWidth = 1.4 / kx;
      ctx.beginPath();
      ctx.moveTo(top[0], top[1]);
      for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
      ctx.stroke();
    }
    for (const y of [-3.5, 4, 11.5]) {
      const post = projectPoly(cam, [x, x], [y, y], [0, 1.15], 2);
      if (post.length < 4) continue;
      ctx.lineWidth = 2.2 / kx;
      ctx.beginPath();
      ctx.moveTo(post[0], post[1]);
      ctx.lineTo(post[2], post[3]);
      ctx.stroke();
    }
  }
}

// Benches against the side walls, each with a kit bag or two and a water bottle;
// symmetric about the pitch's centre.
export const BENCHES = [
  [13.9, -1.5],
  [13.9, 7],
  [13.9, 13.5],
].flatMap(([x, y], i) => [
  { kind: "bench", x, y, seed: i * 2 + 1 },
  { kind: "bench", x: -x, y: 8 - y, seed: i * 2 + 2 },
]);
const KIT = ["#c8553d", "#2d6383", "#e0b34a", "#3e7c4f", "#5b4a7a"];

function bench(ctx, cam, kx, B, t, nearest) {
  // the bench runs along the wall (y): drawn as its seat and legs between two ends
  const a = standAt(cam, t.x, t.y - 1, B, nearest, 3);
  const b = standAt(cam, t.x, t.y + 1, B, nearest, 3);
  if (!a || !b) return;
  const s = (a.s + b.s) / 2;
  if (s * 0.45 * kx < 3) return;
  const w = inkFor(s * 0.5, kx);
  inked(
    ctx,
    () => {
      ctx.moveTo(a.x, a.y - a.s * 0.45);
      ctx.lineTo(b.x, b.y - b.s * 0.45);
      ctx.lineTo(b.x, b.y - b.s * 0.38);
      ctx.lineTo(a.x, a.y - a.s * 0.38);
      ctx.closePath();
    },
    "#c99a5e",
    INK,
    w,
  );
  for (const e of [a, b])
    inked(
      ctx,
      () =>
        ctx.rect(e.x - e.s * 0.03, e.y - e.s * 0.38, e.s * 0.06, e.s * 0.38),
      "#5c6466",
      INK,
      w * 0.7,
    );
  // kit: a bag on the bench, one at its foot, a bottle
  const r = (k) => hash(t.seed * 13 + k);
  const bag = (e, u, onSeat, colour) => {
    const bx = e.x + (u - 0.5) * 0.001,
      sy = e.s;
    const by = onSeat ? e.y - sy * 0.45 : e.y;
    inked(
      ctx,
      () => {
        ctx.moveTo(bx - sy * 0.3, by);
        ctx.lineTo(bx - sy * 0.27, by - sy * 0.22);
        ctx.quadraticCurveTo(bx, by - sy * 0.3, bx + sy * 0.27, by - sy * 0.22);
        ctx.lineTo(bx + sy * 0.3, by);
        ctx.closePath();
      },
      colour,
      INK,
      w * 0.8,
    );
  };
  const mid = (u) => ({
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    s: a.s + (b.s - a.s) * u,
  });
  bag(mid(0.25 + r(1) * 0.2), 0, true, KIT[Math.floor(r(2) * KIT.length)]);
  if (r(3) > 0.35)
    bag(mid(0.7 + r(4) * 0.2), 0, false, KIT[Math.floor(r(5) * KIT.length)]);
  const m = mid(0.55);
  inked(
    ctx,
    () => ctx.rect(m.x - m.s * 0.035, m.y - m.s * 0.67, m.s * 0.07, m.s * 0.22),
    "#9fd0e6",
    INK,
    w * 0.6,
  );
}

// Club banners on the end walls: tall cloths in a club's two colours with a plain
// mark (a band and a diamond), no words or emblems of any real club.
export const BANNERS = [-11, -6.5, 6.5, 11].map((x, i) => ({
  x,
  c: [KIT[i % KIT.length], KIT[(i + 2) % KIT.length]],
}));
function banners(ctx, cam) {
  for (const wallY of [HALL.y0, HALL.y1]) {
    const inY = wallY < 0 ? wallY + 0.05 : wallY - 0.05;
    for (const b of BANNERS) {
      const x = wallY < 0 ? -b.x : b.x;
      const quad = (x0, x1, z0, z1, colour) =>
        fill(
          ctx,
          cam,
          [
            [x0, inY, z0],
            [x1, inY, z0],
            [x1, inY, z1],
            [x0, inY, z1],
          ],
          colour,
        );
      quad(x - 0.7, x + 0.7, 1.4, 3.9, b.c[0]);
      quad(x - 0.7, x + 0.7, 2.9, 3.25, b.c[1]);
      quad(x - 0.75, x + 0.75, 3.85, 3.98, "#5c6466");
      fill(
        ctx,
        cam,
        [
          [x, inY, 1.75],
          [x + 0.32, inY, 2.15],
          [x, inY, 2.55],
          [x - 0.32, inY, 2.15],
        ],
        b.c[1],
      );
      // the swallowtail
      fill(
        ctx,
        cam,
        [
          [x - 0.7, inY, 1.4],
          [x, inY, 1.75],
          [x + 0.7, inY, 1.4],
          [x + 0.7, inY, 1.3],
          [x - 0.7, inY, 1.3],
        ],
        "#d7d9cb",
      );
    }
  }
}

function hallAndBanners(ctx, cam, k, B, G, scene) {
  hall(ctx, cam);
  banners(ctx, cam);
}

function courtThings(ctx, cam, kx, B, G, scene) {
  const nearest = middleDepth(cam);
  const turned = scene.pitchFrame === "B";
  for (const t of farToNear(cam, BENCHES)) bench(ctx, cam, kx, B, t, nearest);
  drawNeighbours(
    ctx,
    cam,
    kx,
    B,
    scene.neighbours || (turned ? TURNED_NEIGHBOURS : COURT_NEIGHBOURS),
    null,
    turned,
    COURT_STYLE,
  );
  nets(ctx, cam, kx);
}

export function makeCourt() {
  return {
    id: "court",
    groundOf: () => COURT_GROUND,
    mapPaint: { ...COURT_GROUND, otherHalf: BLUE, fixture: "#718484" },
    setOf,
    light: {
      ...DAYLIGHT,
      shadowX: 0.23,
      shadowY: -0.13,
      shadowFill: "rgba(35,55,51,.48)",
    },
    paint: {
      ...DAY_PAINT,
      stake: {
        top: "#fcf4db",
        light: "#f3c163",
        shade: "#b78144",
        end: "#ffdda1",
        endShade: "#b78144",
      },
    },
    beyond: hallAndBanners,
    lightGround: floor,
    lines,
    scenery: courtThings,
  };
}
