// The whole pitch in the thrower's view (the default since web 1.39.0 on a computer and a
// tablet, on a phone since 1.41.2 only with ?view=pitch; ?view=off for the engine's;
// the owner, 2026-12-04: "on a computer, you should probably see the whole pitch. That feels like it would make a lot more sense and be more grounded to the
// player"). The engine's aim camera is the
// Playdate's: a long lens (about 25 degrees) on a 400 x 240 frame, looking at the target
// half, with the near pitch and the horizon off the screen. A browser, a phone and an
// iPad have the room for more, so here the thrower's own aim and throws are drawn through
// a camera of the page's own: behind the middle of the thrower's baseline, level (the
// horizon straight and every kubb upright), its lens and principal point fitted so the
// whole pitch, the far kubbs' tops and a band of land and sky beyond fall inside the
// canvas. It depends on the canvas alone: it never moves while a player aims, stands
// somewhere else or throws, so a tap anywhere on the pitch lands where it looks.
//
// Drawing only. The engine is never told: the aim, the stance, the throw and every hash
// are the same whichever camera draws them, and every un-projection (a tap that aims, the
// target's ring) goes through the same camera as the picture (Game.aimCameraShown).
// The other side's throws (the engine's end camera), the raise and the punishment
// scenes, and the wide view keep their own cameras.

import { frameBounds } from "../render/camera.js";
import { lookAt } from "../render/freecam.js";

// A phone (the owner, 2026-12-04, after a match played in Safari on an iPhone against
// the app: "it didn't look like it was laid out properly for an iPhone"): a touchscreen
// whose screen's short side is under `phoneUnder` CSS px. There the default is the
// engine's aim camera, as the iPhone app shows; the whole pitch drew the far kubbs a few
// px tall on a 393 x 659 Safari window. Read from the screen, not the window, so a turned
// phone or Safari's bars change nothing, and an iPad (768 and up) keeps the whole pitch.
export const phoneUnder = 500;

export function isPhone({ coarse, width, height }) {
  return (
    !!coarse &&
    Math.min(width, height) > 0 &&
    Math.min(width, height) < phoneUnder
  );
}

export function phoneScreen(win = globalThis) {
  const scr = win?.screen;
  if (!scr) return false;
  return isPhone({
    coarse: !!win.matchMedia?.("(pointer: coarse)").matches,
    width: scr.width,
    height: scr.height,
  });
}

export const tune = {
  // where the eyes stand: between backMin and backMax m behind the baseline and low and
  // high m up, whichever shows the far kubbs largest while the pitch keeps `depth` of the
  // box's height (a long lens from far back would show them larger, but squash the pitch
  // into a strip nobody could aim along). A wide canvas gets about a person's eyes, a tall
  // one a crane's.
  backMin: 2,
  backMax: 10,
  backStep: 0.25,
  low: 1.7,
  high: 10,
  step: 0.1,
  depth: 0.6, // the least share of the box's height the pitch takes, near line to far
  // the pitch (the thrower's view frame: the thrower's baseline y = 0, the far one 8)
  halfWidth: 2.5,
  length: 8,
  kubbTop: 0.3, // m: the far kubbs' tops (and the king's crown) are kept in view
  pad: 0.3, // m round the pitch's corners (a lying kubb, the line)
  // sky over the horizon, a share of the height from the near line to the horizon
  sky: 0.12,
  // CSS px kept clear: `top` over the pitch (the header and its plates), `skyTop` over
  // the sky, `bottom` under the near line and `side` at each side
  top: 96,
  skyTop: 0,
  bottom: 24,
  side: 12,
  fMax: 2400, // frame px: never longer than this
  // CSS px: the smallest grass tuft drawn (world.js; the engine's view draws from 1.2).
  // The land to the horizon holds three times the tufts of the engine's view, most of
  // them a pixel or two tall: noise to the eye and cost to every frame.
  tuftMin: 3,
};

const huge = Number.POSITIVE_INFINITY;

// The pitch's corners and the far kubbs' tops, in the thrower's view frame.
function keepPoints() {
  const t = tune;
  const w = t.halfWidth + t.pad;
  const y0 = -t.pad;
  const y1 = t.length + t.pad;
  return [
    [-w, y0, 0],
    [w, y0, 0],
    [-w, y1, 0],
    [w, y1, 0],
    [-w, y1, t.kubbTop],
    [w, y1, t.kubbTop],
  ];
}

// A level camera at eye (x, ey, ez) fitted to the box: { f, cx, cy } in frame px, the
// pitch (pts) between box.top and box.bottom, the horizon and its sky under box.skyTop.
function fitLevel(x, ey, ez, pts, box) {
  let umin = huge,
    umax = -huge,
    vmin = huge,
    vmax = -huge;
  for (const [px, py, pz] of pts) {
    const d = py - ey;
    if (d < 0.05) continue;
    const u = (px - x) / d;
    const v = (pz - ez) / d;
    umin = Math.min(umin, u);
    umax = Math.max(umax, u);
    vmin = Math.min(vmin, v);
    vmax = Math.max(vmax, v);
  }
  // the horizon is v = 0 on a level camera; the sky a share above it
  const vs = -vmin * tune.sky;
  const bw = Math.max(1, box.right - box.left);
  // a row y = cy - f v: the pitch's top (vmax) at or under box.top, the sky's (vs) at or
  // under box.skyTop, the near line (vmin) at or over box.bottom
  const f = Math.min(
    tune.fMax,
    bw / Math.max(1e-6, umax - umin),
    Math.max(1, box.bottom - box.top) / Math.max(1e-6, vmax - vmin),
    Math.max(1, box.bottom - box.skyTop) / Math.max(1e-6, vs - vmin),
  );
  const lo = Math.max(box.top + f * vmax, box.skyTop + f * vs);
  const hi = box.bottom + f * vmin;
  // the room left over goes half above and half below
  const cy = (lo + hi) / 2;
  const cx = (box.left + box.right) / 2 - (f * (umin + umax)) / 2;
  return { f, cx, cy };
}

// The pitch camera (the thrower's view frame) for a canvas of W x H CSS px,
// drawn with the renderer's own scale rule (view.fit null). `into` is filled and
// returned (a new camera when omitted).
export function pitchCamera(W, H, into = {}) {
  const t = tune;
  const x = 0;
  const y = 0;
  const key = `${W}:${H}`;
  if (into.key === key) return into;
  const b = frameBounds(W, H);
  const k = Math.min(W / 400, H / 240);
  const box = {
    left: b.left + t.side / k,
    right: b.right - t.side / k,
    top: b.top + Math.min(t.top, H * 0.3) / k,
    skyTop: b.top + t.skyTop / k,
    bottom: b.bottom - t.bottom / k,
  };
  const pts = keepPoints();
  const need = t.depth * (box.bottom - box.top);
  let best = null;
  for (let back = t.backMin; back <= t.backMax + 1e-9; back += t.backStep) {
    const ey = y - back;
    for (let ez = t.low; ez <= t.high + 1e-9; ez += t.step) {
      const r = fitLevel(x, ey, ez, pts, box);
      const deep = r.f * ez * (1 / (pts[0][1] - ey) - 1 / (pts[2][1] - ey));
      const size = r.f / (pts[2][1] - ey);
      if (deep < need) continue;
      if (!best || size > best.size * 1.0001) best = { ...r, ey, ez, size };
    }
  }
  if (!best)
    best = {
      ...fitLevel(x, y - t.backMin, t.high, pts, box),
      ey: y - t.backMin,
      ez: t.high,
    };
  const ey = best.ey;
  const c = lookAt(into, x, ey, best.ez, x, ey + 10, best.ez);
  c.f = best.f;
  c.cx = best.cx;
  c.cy = best.cy;
  c.kind = "pitch";
  c.key = key;
  return c;
}

// The camera `e` of the way from a to b (core/camera's blend: the lens by ratio, the
// principal point, the eyes and the look point straight), written into `into`. The
// side view (the engine's shoulder camera while ARC or TILT is open) swings out from the
// pitch camera and back this way.
export function blendCams(into, a, b, e) {
  const k = e <= 0 ? 0 : e >= 1 ? 1 : e;
  const m = (p, q) => p + (q - p) * k;
  const c = lookAt(
    into,
    m(a.px, b.px),
    m(a.py, b.py),
    m(a.pz, b.pz),
    m(a.lx, b.lx),
    m(a.ly, b.ly),
    m(a.lz, b.lz),
  );
  c.f = a.f * (b.f / a.f) ** k;
  c.cx = m(a.cx, b.cx);
  c.cy = m(a.cy, b.cy);
  c.kind = "pitch";
  c.key = null;
  return c;
}

// The side view's swing (s, the engine's shoulder.time) and its ease (camera.smooth).
export const planSwing = 0.4;
export const smooth = (s) => (s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s));

// Is this engine camera one the pitch camera stands in for? The thrower's own aim and
// throw (the aim, follow and impact cameras carry no kind); never the end camera (the
// other side's throws, the throw to go's), the raise's or one already the pitch's.
export function standsInFor(c) {
  return !!c && c.kind == null;
}
