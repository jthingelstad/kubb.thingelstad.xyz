// The Black & White scene (engine id `bw`; docs/SCENES.md): the Playdate game's own
// look, opened to every game (the owner: "This IS the Playdate"). Pure black and white,
// 1-bit, as throwingwood-playdate's render/world.lua draws it: white ground and sky, black
// lines, a sparse dithered rough past the pitch (its own pattern for each surface),
// pieces white with black faces where they turn from the light, black ink and solid
// black shadows. Every grey is a dither pattern, never a tint: Team A's band is a 50%
// checker, Team B's solid black; the king's marks black. The controls go black and
// white too (MONO_SKIN: the meter, the minimap, the plates and the page's tokens).
//
// The patterns are 8 by 8 tiles, one bit a Playdate pixel (a frame px, the 400 x 240
// frame drawWorld draws in), drawn at half that so they read on a large screen, and
// moved with the far baseline as the Playdate moves its rough (so the rough does not
// swim when the camera turns).
import { project, projectPoly } from "./camera.js";
import { newCanvas } from "./glow.js";
import { hash, horizon, polyPath, skyPoint } from "./scenery.js";

// The patterns as rows of bits (1 black), the Playdate's way (gfx.setPattern).
export const PATTERNS = {
  // the rough on grass: the Playdate's tufts (world.tune.roughPattern)
  grass: [0x00, 0x22, 0x00, 0x00, 0x00, 0x88, 0x00, 0x00],
  // sand: a fine stipple
  sand: [0x80, 0x00, 0x08, 0x00, 0x40, 0x00, 0x04, 0x00],
  // snow: bare, a sparkle here and there
  snow: [0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x00],
  checker: [0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55],
  light: [0x88, 0x00, 0x22, 0x00, 0x88, 0x00, 0x22, 0x00], // 12.5%
  dark: [0x77, 0xff, 0xdd, 0xff, 0x77, 0xff, 0xdd, 0xff], // 87.5%
};

export const tune = {
  scale: 0.5, // frame px a pattern bit is drawn at
};

const BLACK = "#000000",
  WHITE = "#ffffff";

// One pattern, made once (null where no canvas can be made: plain colours then).
const made = new Map();
export function pattern(name) {
  if (made.has(name)) return made.get(name);
  const rows = PATTERNS[name];
  let p = null;
  const c = rows && newCanvas(8, 8);
  const g = c?.getContext?.("2d");
  if (g) {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, 8, 8);
    g.fillStyle = BLACK;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++)
        if ((rows[y] >> (7 - x)) & 1) g.fillRect(x, y, 1, 1);
    try {
      p = g.createPattern(c, "repeat");
    } catch {
      p = null;
    }
  }
  made.set(name, p);
  return p;
}

// Each pattern's fill, or a plain colour of about its weight where patterns cannot
// be made.
const fill = (name, fallback) => pattern(name) || fallback;

// Move every pattern to the far baseline's middle on the screen (the Playdate's
// phase), at tune.scale.
function phase(cam) {
  const p = project(cam, 0, 8, 0) || [0, 0];
  const s = tune.scale;
  for (const pat of made.values()) {
    if (!pat?.setTransform) continue;
    try {
      const m =
        typeof DOMMatrix === "function"
          ? new DOMMatrix([s, 0, 0, s, p[0], p[1]])
          : { a: s, b: 0, c: 0, d: s, e: p[0], f: p[1] };
      pat.setTransform(m);
    } catch {
      // a canvas without pattern transforms keeps the Playdate's own size
    }
  }
}

function grounds() {
  const base = {
    mono: true,
    pitch: WHITE,
    speck: BLACK,
    sky: WHITE,
    haze: WHITE,
    line: BLACK,
  };
  return {
    // the pattern is the rough's texture: no tufts drawn over it
    grass: { ...base, rough: fill("grass", WHITE), noSpeck: true },
    sand: { ...base, rough: fill("sand", WHITE), noSpeck: true },
    snow: { ...base, rough: fill("snow", WHITE), noSpeck: true },
  };
}

// The pieces: white faces, black where they face away from the light (the
// Playdate's), the grain black up close.
const WOOD = {
  top: WHITE,
  light: WHITE,
  shade: BLACK,
  end: WHITE,
  endShade: BLACK,
  grain: BLACK,
  grainShade: BLACK,
  ring: BLACK,
  bevel: WHITE,
};

// The controls in black and white (useSkin; the page's tokens): the meter's bands
// told apart by their shapes alone (the power band striped, the release band
// solid, the overpowered zone cross-hatched: the 1.0 design's marks), the teams
// white (Team A, circles on the minimap) and black (Team B, squares).
export const MONO_SKIN = {
  ui: { ink: BLACK, paper: WHITE, drop: BLACK },
  team: {
    A: { fill: WHITE, deep: WHITE, text: BLACK },
    B: { fill: BLACK, deep: BLACK, text: WHITE },
  },
  hud: {
    face: WHITE,
    faceShade: WHITE,
    frame: BLACK,
    ring: WHITE,
    tick: BLACK,
    power: BLACK,
    powerDeep: BLACK,
    release: BLACK,
    releaseDeep: BLACK,
    dead: WHITE,
    over: BLACK,
    hand: BLACK,
    knob: WHITE,
    knobGrab: WHITE,
    glow: "rgba(0, 0, 0, 0)",
    peak: BLACK,
    prompt: WHITE,
    promptInk: BLACK,
    mapGrass: WHITE,
    mapLine: BLACK,
    wind: WHITE,
    kidCone: WHITE,
    mapGround: {
      grass: { rough: WHITE, pitch: WHITE, line: BLACK },
      sand: { rough: WHITE, pitch: WHITE, line: BLACK },
      snow: { rough: WHITE, pitch: WHITE, line: BLACK },
    },
  },
  burst: {
    flash: WHITE,
    star: BLACK,
    ink: BLACK,
    inner: WHITE,
    word: WHITE,
    kingInner: WHITE,
    crown: BLACK,
    chip: [WHITE, BLACK, WHITE, BLACK],
  },
  aim: {
    marker: WHITE,
    markerEdge: BLACK,
    arc: WHITE,
    arcEdge: BLACK,
    track: BLACK,
    thrower: WHITE,
    footAllowed: WHITE,
    footChosen: WHITE,
    footRefused: BLACK,
    keepOut: "rgba(0, 0, 0, 0)",
    keepOutEdge: BLACK,
  },
  css: {
    "--ink": BLACK,
    "--paper": WHITE,
    "--look-plate": BLACK,
    "--look-plate-ink": WHITE,
    "--wood": WHITE,
    "--wood-dark": BLACK,
    "--muted": BLACK,
    "--marigold": WHITE,
    "--violet": BLACK,
    "--power": BLACK,
    "--release": BLACK,
    "--stand-run": WHITE,
    "--stand-zone": WHITE,
    "--field": WHITE,
    "--stem": BLACK,
    "--knob-face": WHITE,
    "--held": WHITE,
    "--baton": WHITE,
    "--accent": BLACK,
    "--on-accent": WHITE,
    "--shadow-sm": "3px 3px 0 #000000",
    "--shadow": "5px 5px 0 #000000",
  },
};

// ---------- the land round it (since web 1.40.0) ----------
//
// The owner left Black & White's scenery open (the review, 2026-12-04: "bare on
// purpose"); in the whole-pitch and watch views it read as unfinished rather than
// simple. So, in the Playdate's own manner and nothing more: a line of low hills on
// the horizon, dithered at 50% under a black ridge line, and a few clouds drawn as an
// ink line over the white sky, still. Pure 1-bit: no grey, no motion. Web and iPhone
// only; the Playdate's renderer keeps its own picture.
export const landTune = {
  hillR: 110, // m from the pitch's middle
  hillSegs: 96,
  hillLow: 3, // m
  hillHigh: 13,
  clouds: [
    // azimuth (degrees from +y toward -x), elevation, width (degrees)
    [-24, 5, 7],
    [14, 7.5, 5],
    [48, 4.2, 6],
    [-70, 6.5, 5.5],
    [120, 5.5, 6.5],
    [-140, 4.8, 6],
    [170, 7, 4.5],
  ],
};

const HILLS = (() => {
  const t = landTune;
  const knots = 12;
  const h = Array.from(
    { length: knots },
    (_, i) => t.hillLow + hash(i * 37 + 11) * (t.hillHigh - t.hillLow),
  );
  const pts = [];
  for (let i = 0; i < t.hillSegs; i++) {
    const u = (i / t.hillSegs) * knots;
    const a = Math.floor(u),
      f = u - a;
    const e = (1 - Math.cos(f * Math.PI)) / 2;
    const z =
      h[a % knots] * (1 - e) +
      h[(a + 1) % knots] * e +
      (hash(i * 13 + 5) - 0.5) * 0.6;
    const ang = (i / t.hillSegs) * Math.PI * 2;
    pts.push([t.hillR * Math.cos(ang), 4 + t.hillR * Math.sin(ang), z]);
  }
  return pts;
})();

function hills(ctx, cam, kx) {
  const n = HILLS.length;
  const ridge = [];
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = HILLS[i],
      b = HILLS[(i + 1) % n];
    const p = projectPoly(
      cam,
      [a[0], b[0], b[0], a[0]],
      [a[1], b[1], b[1], a[1]],
      [0, 0, b[2], a[2]],
    );
    if (p.length < 8) continue;
    polyPath(ctx, p);
    ridge.push(p);
  }
  ctx.fillStyle = fill("checker", WHITE);
  ctx.fill();
  ctx.strokeStyle = BLACK;
  ctx.lineWidth = 1.2 / kx;
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const p of ridge) {
    ctx.moveTo(p[4], p[5]);
    ctx.lineTo(p[6], p[7]);
  }
  ctx.stroke();
}

function clouds(ctx, cam, kx) {
  const puffs = [
    [-0.62, 0, 0.34],
    [-0.22, -0.16, 0.48],
    [0.24, -0.2, 0.4],
    [0.6, -0.02, 0.3],
  ];
  for (const [az, el, size] of landTune.clouds) {
    const p = skyPoint(cam, az, el);
    if (!p) continue;
    const r = ((size * Math.PI) / 180) * cam.f * 0.5;
    ctx.beginPath();
    for (const [ox, oy, rr] of puffs) {
      ctx.moveTo(p[0] + ox * r + rr * r, p[1] + oy * r);
      ctx.arc(p[0] + ox * r, p[1] + oy * r, rr * r, 0, Math.PI * 2);
    }
    ctx.rect(p[0] - r * 0.92, p[1], r * 1.84, r * 0.2);
    // the ink line: the whole outline stroked at twice its width, then the cloud
    // filled white over it, so only its outside edge shows
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 2.4 / kx;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.fillStyle = WHITE;
    ctx.fill();
  }
}

const L = (() => {
  // the Playdate's light (render/world shadowX 0.55, shadowY -0.3): from the far left
  const lx = -0.55,
    ly = 0.3,
    lz = 1;
  const n = Math.hypot(lx, ly, lz);
  return [lx / n, ly / n, lz / n];
})();

// A piece's band: Team A a checker, Team B solid black; nothing else is lit.
function litOf(it) {
  const T = it.team === "A" ? "A" : it.team === "B" ? "B" : null;
  if (!T) return { ink: BLACK, bevel: WHITE, band: null, bandDeep: null };
  const band = T === "A" ? fill("checker", WHITE) : BLACK;
  return {
    ink: BLACK,
    bevel: WHITE,
    band,
    bandDeep: T === "A" ? fill("checker", BLACK) : BLACK,
  };
}

export function makeMono({ reduced = false } = {}) {
  const G = grounds();
  return {
    id: "bw",
    skin: MONO_SKIN,
    reduced,
    mono: true,
    groundOf: (surface) => G[surface] || G.grass,
    // the classic look only: a set's paint is colour
    setOf: () => null,
    light: {
      shadowX: 0.55,
      shadowY: -0.3,
      L,
      awayBelow: -0.35,
      topAbove: 0.75,
      shadowFill: BLACK,
    },
    paint: {
      wood: WOOD,
      stake: {
        top: WHITE,
        light: WHITE,
        shade: BLACK,
        end: WHITE,
        endShade: BLACK,
      },
      ink: BLACK,
      kingMark: BLACK,
      batonShade: BLACK,
      litOf,
    },
    clearing: null,
    cone: { cone: WHITE, band: BLACK, ink: BLACK },
    // a spinning piece's own pose never faded over its in-between poses: no greys
    spinOpaque: true,
    // every frame: the patterns move with the far baseline
    sky: (ctx, cam) => phase(cam),
    // the Playdate's horizon: one black line where the ground meets the white sky
    beyond: (ctx, cam, kx, B) => {
      const hz = horizon(cam);
      if (!hz) return;
      clouds(ctx, cam, kx);
      hills(ctx, cam, kx);
      ctx.strokeStyle = BLACK;
      ctx.lineWidth = 1.2 / kx;
      ctx.beginPath();
      ctx.moveTo(B.left - 2, hz.y + (B.left - 2 - cam.cx) * hz.slope);
      ctx.lineTo(B.right + 2, hz.y + (B.right + 2 - cam.cx) * hz.slope);
      ctx.stroke();
    },
  };
}
