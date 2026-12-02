// The built court. Its floor is a foam mat (engine 1.10.0's `foam`, shown as Foam: a
// soft 25 mm EVA mat laid over the hall's floor): matte, in the court's two colours,
// laid as metre tiles whose seams show, and nothing on it shines. All playing marks are
// actual shapes printed on the mat. Pins are engine items, boards are engine
// obstacles; neither is part of this paint.
import { projectPoly } from "./camera.js";
import { groundRect, polyPath } from "./scenery.js";
import { setOf } from "./palette.js";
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

// Clerestory lights, roof trusses and a quiet lower wall put the low boards in
// a hall. Keep the architecture outside the engine's playing enclosure.
function hall(ctx, cam) {
  const walls = [
    [
      [-12, -11],
      [12, -11],
    ],
    [
      [12, -11],
      [12, 19],
    ],
    [
      [12, 19],
      [-12, 19],
    ],
    [
      [-12, 19],
      [-12, -11],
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
        [-12, y, 7.05],
        [12, y, 7.05],
        [12, y, 7.25],
        [-12, y, 7.25],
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
    beyond: hall,
    lightGround: floor,
    lines,
  };
}
