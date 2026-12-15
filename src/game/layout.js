// Where things go on the screen: the dial, the minimap, the plan buttons' side
// (and on a wide canvas the plan block's rect) and the world's framing, from
// the canvas size and the safe-area insets.
// Pure: tested in tests/game/layout.test.mjs.
//
// The world's framing (docs/CLIENT.md "Framing"). On a landscape screen the
// renderer's own rule holds: the 400 x 240 frame scaled by
// k = min(W / 400, H / 240) and centred. A tall canvas (a phone held upright)
// would show the frame as a thin band, the pieces tiny; there the client
// zooms in by `tallZoom` (the frame's sides are cropped: the far end of the
// pitch is narrow and sits in the middle), pans across to keep the target
// circle in view, and anchors the frame's target height (frame y `anchorY`)
// at `anchorAt` of the height, so the target half reads in the upper middle
// and the near pitch below carries the dial. The mapping travels as
// view.fit, which drawWorld and every un-projection use.

import { linearGeometry, knobHit, bodyHit } from "../render/linear.js";
import { minimapGeometry, tune as mapTune } from "../render/minimap.js";
import { frameScale } from "../render/camera.js";

export const tune = {
  tallFrom: 1.05, // H / W above this is a tall canvas
  tallZoom: 1.3, // of the width-fit scale
  // The far baseline (frame y `anchorY`: the aim camera's own, Game.farFrameY, else
  // 96, a throw from the baseline's) is placed `anchorAt` of the way down a tall
  // canvas: 0.41 since web 0.17.0 (the owner, 2026-11-22: "I wonder if our camera view
  // should be a touch lower so the kubbs we are aiming at are a little lower on the
  // screen"). Before, frame y 112 stood at 0.33, which put the far baseline at 30% of
  // the height from the baseline and 41% from a Kid match's line; now it is 41% from
  // anywhere, and the band under the header holds the minimap and the verdict
  // (verdictBox).
  anchorY: 96,
  anchorAt: 0.41,
  stillAt: 0.42, // a tall canvas's raise and punishment scenes
  // a short wide canvas (a phone on its side): the raise and punishment panel
  // is a bar along the bottom (public/game.css, max-height 460px), at most
  // stillBar px tall with its 8 px off the safe area, and the near baseline
  // stays stillClear px above it (stillFit)
  stillShort: 460,
  stillBar: 80,
  stillClear: 8,
  margin: 14, // px from the edges (plus the safe area)
  railH: 46,
  // CSS px from the top that the score strip takes before the page has measured it
  // (10 off the edge and its height, the plate and the label under it)
  railBox: 112,
  // the wide view's box (wideBox): CSS px kept clear at the top for the strip, the
  // status pill and the menu (more on a tall screen), and at the other edges
  wideTop: 70,
  wideTopTall: 132,
  wideEdge: 16,
  // the throw's bar (render/linear.js): its box's width, of the canvas's, upright
  linearW: 0.2,
  linearWMin: 64,
  linearWMax: 96,
  // its height on a tall canvas: this much of the canvas's, but never under
  // linearHMin where there is the room, at most linearHMax. Its foot stands on the
  // throw tray, so a shorter one loses its top.
  linearH: 0.47,
  linearHMin: 390,
  linearHMax: 450,
  // The match screens (the new look, web 3.1.8; the MReady and WPower boards). A
  // tall screen has the throw tray, a dark bar barH tall over the safe bottom: ARC
  // and TILT as two small plates (plateW by plateH), the hint (THROW, POWER,
  // RELEASE ...) and the emote button. A wide one has the rail, railW at the
  // meter's edge (narrower on a phone on its side), dark from top to bottom: the
  // throw's steps at its top, the bar in the middle and, at its foot, the hint over
  // ARC, TILT and the emote button. layout.js measures nothing: these are the parts'
  // CSS size, and tests/game/plan-client.test.mjs holds the page to them.
  barH: 80,
  railW: { phone: 236, wide: 280 },
  railPad: { phone: 12, wide: 18 },
  plateW: { bar: 58 },
  plateH: { bar: 48, phone: 48, wide: 52 },
  plateGap: 8,
  emote: 56, // the emote button's place, square
  hintH: 44,
  stepsH: 30, // the steps' chips (THROW, POWER, RELEASE)
  stepsGap: 6,
  // a wide screen shorter than this (a phone on its side) leaves the steps out:
  // the hint says the same, and the bar keeps its travel
  stepsFrom: 480,
  // the strip's place beside the minimap on a wide screen (its plate and MENU)
  stripW: 372,
  // the touch size a plate never goes under (48 to a finger, 44 with a mouse)
  touchMin: 48,
  mouseMin: 44,
  // An open plate grows up from its place, its foot staying where it is: ARC to
  // openArcW by openArcH, TILT or SPIN and STAND to openSideW wide, kept on the
  // screen, up to the tray's ceiling at most.
  openArcW: 86,
  openArcH: { phone: 256, wide: 300 },
  openSideW: { phone: 200, wide: 240 },
  openSideH: 84,
  openStandH: { phone: 150, wide: 180 },
  planClear: 24,
  // the header (headerBox): railTop under the safe top; the minimap mapGap under it
  railTop: 10,
  // the verdict's box (verdictBox): px off what it keeps clear of, and the most it
  // grows to upright (the flag and two rows of chips) and on a wide canvas
  verdictGap: 8,
  verdictTall: 132,
  verdictTallWide: 104,
  verdictAdv: 34, // px the box moves off the line's chip (down upright, up at the foot)
  // a wide screen's verdict at the pitch's foot (verdictBox): its width at most and
  // the height of its one row
  verdictFootW: 420,
  verdictRow: 74,
  verdictCompactW: 260, // px: a box narrower takes the compact chips (game.css)
  mapGap: 8,
  // the corner's row of plates (cornerRow): practice's BATONS | KUBBS and RESET
  // (232) or the watch view's THROWER'S VIEW (95), trayRight off the edge (the
  // rail's on a wide screen), headerGap px kept from the strip
  plateEdge: 12,
  skipW: 80,
  trayRight: 12,
  trayW: { practice: 232, watch: 95 },
  railPracticeW: 218,
  headerGap: 8,
};
export function isTall(W, H) {
  return H > W * tune.tallFrom;
}

// The world's mapping { k, ox, oy } for a W x H canvas, the frame's x
// centred on centerX (a tall canvas pans; elsewhere null: the renderer's rule).
// anchorY: the far baseline's frame y in the aim camera (Game.farFrameY), else the
// usual one.
export function worldFit(W, H, centerX = 200, anchorY = null) {
  if (!isTall(W, H)) return null;
  const k = (W / 400) * tune.tallZoom;
  const half = W / k / 2; // frame px either side of the centre
  const cx = Math.max(half, Math.min(400 - half, centerX));
  const ay = Number.isFinite(anchorY) ? anchorY : tune.anchorY;
  return { k, ox: W / 2 - cx * k, oy: H * tune.anchorAt - ay * k };
}

// The mapping for the raise and punishment scenes on a tall canvas: the
// whole frame across (zoom 1: a half of the pitch must fit; the raise zooms in on its kubb), its middle at
// `stillAt` of the height, above the panel at the bottom.
//
// On a short wide canvas the renderer's rule holds unless the scene's lowest
// ground the player works on (`lowest`, a frame y: the punishment scene's near
// baseline) would come down to the bar at the bottom (`bottom`: the safe
// area's bottom inset); then the same scale, lifted just enough. Elsewhere
// null: the renderer's rule.
export function stillFit(W, H, zoom = 1, { lowest = null, bottom = 0 } = {}) {
  if (isTall(W, H)) {
    const k = (W / 400) * zoom;
    return { k, ox: W / 2 - 200 * k, oy: H * tune.stillAt - 120 * k };
  }
  if (lowest == null || H > tune.stillShort) return null;
  const k = Math.min(W / 400, H / 240);
  const oy = (H - 240 * k) / 2;
  const over = oy + k * lowest - (H - bottom - tune.stillBar - tune.stillClear);
  if (over <= 0) return null;
  return { k, ox: (W - 400 * k) / 2, oy: oy - over };
}

// The last throw's verdict (the flag and its chips, game.css .center): where it
// stands so it is never over the place the next throw is aimed at, the tray, the
// minimap or the meter (the owner, 2026-11-22, of a verdict over the target on a short
// Safari window: "the display stays on the screen for a while keeping the player from
// being able to aim at times"). { x, y, width }: the box's top left and width, CSS px;
// it is as tall as its chips wrap to (verdictTall at most, upright).
// - Upright: the band under the strip (from the minimap's top), from the left
//   margin to verdictGap short of the minimap. The thrower's view is fitted so the
//   far baseline is below the band (anchorAt).
// - Wide: the strip's own row, from verdictGap past the strip to short of the rail
//   (or the corner's plates), centred on the pitch where that leaves it room; where
//   the row is too narrow (the rail on a phone on its side), at the pitch's foot,
//   `bottom` px over the screen's bottom.
// null where there is no layout or no minimap (the wide view: the CSS default).
export function verdictBox(L, { adv = false } = {}) {
  if (!L?.minimap || !L.header) return null;
  const t = tune;
  const s = L.safe;
  if (L.tall) {
    // under the Kid or advantage line's chip when it shows (game.css .adv, hud.js)
    let y = L.minimap.y + (adv ? t.verdictAdv : 0);
    // practice's corner row (BATONS | KUBBS, RESET) stands under the strip at the
    // left, at the minimap's top: the verdict goes under it
    const row = cornerRow(L);
    if (row) y = Math.max(y, row.y + row.height + t.verdictGap);
    let left = s.left + t.plateEdge;
    // the bar's home at the left edge stands under the minimap's foot, which the
    // grown box reaches: it starts past the bar there
    const d = L.dial;
    if (L.meterSide === "left" && d && d.y < y + t.verdictTall)
      left = Math.max(left, d.x + d.width + t.verdictGap);
    const right = L.minimap.x - t.verdictGap;
    return { x: left, y, width: Math.max(0, right - left) };
  }
  const p = L.pitch;
  let y = L.header.y;
  let a = L.header.x + L.header.width + t.verdictGap;
  let b = p.x1 - t.plateEdge;
  const row = cornerRow(L);
  if (row && row.x < b) b = Math.min(b, row.x - t.verdictGap);
  if (b - a < t.verdictCompactW) {
    // the rail leaves the strip's row no room (a phone on its side): the far
    // baseline is level with the band under the strip, so the verdict stands at the
    // pitch's foot instead, centred on it, over the Kid or advantage line's chip
    const room = p.x1 - p.x0 - 2 * (t.plateEdge + t.skipW + t.verdictGap);
    const width = Math.max(0, Math.min(t.verdictFootW, room));
    const foot = p.y1 - t.plateEdge - (adv ? t.verdictAdv : 0);
    return {
      x: (p.x0 + p.x1 - width) / 2,
      y: foot - t.verdictRow,
      bottom: L.H - foot,
      width,
    };
  }
  const half = (p.x0 + p.x1) / 2 - a;
  const width = half >= 160 && a + 2 * half <= b ? 2 * half : b - a;
  return { x: a, y, width: Math.max(0, width) };
}

// The corner's row of plates: practice's BATONS | KUBBS and RESET or the watch
// view's tray, at the top right of the pitch on a wide canvas (short of the rail),
// under the strip where that row is too short, under the strip at the left of a tall
// one. null when there is none.
export function cornerRow(L) {
  const w = L?.corner ? tune.trayW[L.corner] : null;
  if (!w || !L.header) return null;
  const s = L.safe ?? {};
  if (L.tall)
    return {
      x: (s.left ?? 0) + tune.plateEdge,
      y: L.header.y + L.header.height + tune.mapGap,
      width: w,
      height: tune.railH,
    };
  // short of the rail, as the page's --look-r keeps it (game.css .tray)
  const x = L.pitch.x1 - tune.trayRight - w;
  // where the rail leaves the strip's row too short for both (a phone on its side),
  // the row stands under the strip, at its left (`under`: the page's corner-under)
  const h = L.header;
  if (Number.isFinite(h.x) && x < h.x + h.width + tune.headerGap)
    return {
      x: h.x,
      y: h.y + h.height + tune.mapGap,
      width: w,
      height: tune.railH,
      under: true,
    };
  return { x, y: h.y, width: w, height: tune.railH };
}

// The width of the room the world is framed in: the canvas's, less the rail's on a
// wide canvas (Game.shownAim's pitch camera fits it).
export function roomW(L, W) {
  return L?.rail ? W - L.rail.width : W;
}

// The frame's mapping on a wide canvas with the rail ({ k, ox, oy }, camera.js
// viewFit's): the renderer's scale rule over the room the rail leaves, so nothing
// the player aims at or picks sits under the opaque rail (Codex on web PR #473: on a
// phone on its side the rail covered the right of the frame). Null with no rail.
export function railFit(L) {
  const r = L?.rail;
  if (!r || !(L.W > 0) || !(L.H > 0)) return null;
  const x0 = r.x > 0 ? 0 : r.width;
  const w = roomW(L, L.W);
  if (!(w > 0)) return null;
  const f = frameScale(w, L.H);
  return { k: f.k, ox: x0 + f.ox, oy: f.oy };
}

// Where SKIP (and the computer's speed and skip in its place) stands on a wide
// screen: its top right corner beside the rail, or, where the strip reaches over that
// corner (a phone on its side: the rail leaves the strip's row no room), under the
// strip's right end. Practice's (the watch view's) corner row is kept clear too: where
// it stands in SKIP's corner, or under the strip beside it without room for both,
// SKIP goes under the row (Codex on web PR #473). { under, y } (under: moved down from
// the corner; y the CSS px of its top then), or null upright.
export function skipPlace(L) {
  if (!L?.header || L.tall) return null;
  const t = tune;
  const h = L.header;
  const x0 = L.pitch.x1 - t.plateEdge - t.skipW;
  let y = null;
  if (h.x + h.width + t.headerGap + t.skipW > L.pitch.x1 - t.plateEdge)
    y = h.y + h.height + t.mapGap;
  const row = cornerRow(L);
  if (row) {
    const top = y ?? L.safe.top + t.railTop;
    const meets =
      row.x + row.width + t.headerGap > x0 &&
      row.y < top + t.railH &&
      top < row.y + row.height;
    if (meets) y = row.y + row.height + t.mapGap;
  }
  return { under: y !== null, y };
}

// The frame x the view should centre on to keep frame x `fx` in sight with
// `room` frame px to spare (a tall canvas; 200 elsewhere).
export function panFor(W, H, fx, room = 40) {
  if (!isTall(W, H) || fx == null || !Number.isFinite(fx)) return 200;
  const k = (W / 400) * tune.tallZoom;
  const half = W / k / 2;
  const lo = fx - (half - room),
    hi = fx + (half - room);
  return Math.max(lo, Math.min(hi, 200));
}

// The bar's box on a tall canvas: at the meter's edge under the minimap,
// linearH of the height (linearHMin to linearHMax), its foot half a margin over
// the throw tray. The bar is summoned beside the finger on a touchscreen
// (Game.barAt): this is its home.
function linearBox(L) {
  const t = tune;
  const { W, H, safe: s, minimap } = L;
  const m = t.margin;
  const w = Math.max(t.linearWMin, Math.min(t.linearWMax, W * t.linearW));
  const top = minimap.y + minimap.height + m * 0.7;
  const bottom = L.bar.y - m * 0.5;
  const h = Math.max(
    0,
    Math.min(bottom - top, Math.max(H * t.linearH, t.linearHMin), t.linearHMax),
  );
  const left = L.meterSide === "left";
  const box = {
    x: left ? s.left + m * 0.5 : W - s.right - m * 0.5 - w,
    y: bottom - h,
    width: w,
    height: h,
  };
  // at the right edge its body's outer edge lines up with the minimap plaque's
  // (on a phone the two are as wide)
  if (!left) {
    const p = minimapGeometry(minimap);
    box.x +=
      p.x + p.w + p.pad + mapTune.frame - linearGeometry(box, "right").right;
  }
  return box;
}

// The strip's box (the GScore board: your face and the kubbs standing, the other
// side's, MENU, the label under them), railTop under the safe top, `railH` tall as
// the page measures it. Upright across the safe width, the minimap under its right
// end; wide, beside the minimap at the pitch's top left, stripW at most and short of
// the corner's plates, or under the minimap (`stacked`) where the pitch beside the
// rail is too narrow for both. game.css reads it as --rail-w, --head-x and --head-y.
function headerBox(L, railH, mode = null) {
  const t = tune;
  const { W, safe: s } = L;
  if (L.tall)
    return {
      x: s.left + t.plateEdge,
      y: s.top + t.railTop,
      width: W - s.left - s.right - 2 * t.plateEdge,
      height: railH,
    };
  const p = L.pitch;
  const x = p.x0 + t.plateEdge + mapWidth(L) + t.mapGap;
  let end = p.x1 - t.plateEdge;
  if (mode) {
    const row = cornerRow({ ...L, corner: mode, header: { y: 0 } });
    // the strip keeps short of the corner's row where it still has its least width;
    // else the row goes under it (cornerRow)
    if (row && row.x - t.headerGap - x >= t.railPracticeW)
      end = Math.min(end, row.x - t.headerGap);
  }
  // a window too narrow beside the rail for the strip at its least width (a small
  // desktop window, Codex on web PR #473: 500 x 500): the strip stands under the
  // minimap at the pitch's left, as wide as the pitch allows, never on the rail
  if (p.x1 - t.plateEdge - x < t.railPracticeW) {
    const sx = p.x0 + t.plateEdge;
    return {
      x: sx,
      y: s.top + t.railTop + mapHeight(mapWidth(L)) + t.mapGap,
      width: Math.max(0, Math.min(t.stripW, p.x1 - t.plateEdge - sx)),
      height: railH,
      stacked: true,
    };
  }
  const width = Math.max(
    Math.min(t.railPracticeW, t.stripW),
    Math.min(t.stripW, end - x),
  );
  return { x, y: s.top + t.railTop, width, height: railH };
}

// The minimap's width: min(78, 19%) of a tall canvas's width, 8.5% of a wide one's
// (56 to 118, at most 16% of the height). It is twice as tall less a twentieth.
function mapWidth(L) {
  return L.tall
    ? Math.min(78, L.W * 0.19)
    : Math.max(56, Math.min(118, L.W * 0.085, L.H * 0.16));
}

const mapHeight = (mw) => mw * 1.95;

// The minimap: under the strip's right end upright; at the pitch's top left on a
// wide canvas, the strip beside it. It does not move while a control is held.
function minimapBox(L) {
  const mw = mapWidth(L);
  const t = tune;
  const box = L.tall
    ? {
        x: L.header.x + L.header.width - mw,
        y: L.header.y + L.header.height + t.mapGap,
      }
    : { x: L.pitch.x0 + t.plateEdge, y: L.safe.top + t.railTop };
  return { ...box, width: mw, height: mapHeight(mw) };
}

// The screen's regions in CSS px (the match screens of the new look, web 3.1.8).
// safe = { top, right, bottom, left }. opts.side ("right", the default, or "left":
// Settings, Meter side) is the edge the throw's bar and the rail stand at.
// opts.coarse: a touchscreen. opts.header: what the page's corner row holds,
// "practice", "watch" or null (cornerRow). opts.railH: the strip's height as the
// page measures it.
//
// A tall canvas (a phone held upright, the MReady board): the strip across the top,
// the minimap under its right end, and the throw tray at the foot (`L.bar`, barH
// over the safe bottom, drawn dark by the canvas): ARC and TILT as two plates at its
// left, the hint, the emote button at its right; the bar's home at the meter's edge
// over it; the steps under the strip at the left.
// A wide canvas (the WPower board; a phone on its side too): the rail (`L.rail`,
// railW at the meter's edge, top to bottom) with the steps at its top, the bar, then
// the hint over ARC, TILT and the emote button at its foot; the minimap at the
// pitch's top left and the strip beside it.
// `L.pitch` is what the rail or the tray leaves of the screen ({ x0, x1, y1 }),
// `L.tray` the plates' row, `L.plan` its closed box, `L.hint`, `L.emote` and
// `L.steps` the other parts' boxes. The throw's bar is always the linear one
// (`L.meter`), its box `L.dial`. The swipe and meter arguments are kept for the
// callers' sake and change nothing.
export function layoutFor(
  W,
  H,
  safe = {},
  _swipe = false,
  _meter = "linear",
  { side: edge = "right", coarse = false, header = null, railH = null } = {},
) {
  const t = tune;
  const s = { top: 0, right: 0, bottom: 0, left: 0, ...safe };
  const tall = isTall(W, H);
  const phone = Math.min(W, H) < 520;
  const meterSide = edge === "left" ? "left" : "right";
  const rh = Number.isFinite(railH) && railH > 0 ? railH : t.railBox - 10;
  const L = {
    W,
    H,
    safe: s,
    tall,
    phone,
    coarse: !!coarse,
    railH: rh,
    corner: header,
    meter: "linear",
    meterSide,
    track: false,
  };
  if (tall) {
    L.bar = {
      x: 0,
      y: H - s.bottom - t.barH,
      width: W,
      height: t.barH + s.bottom,
    };
    L.rail = null;
    L.pitch = { x0: s.left, x1: W - s.right, y1: L.bar.y };
  } else {
    const rw = t.railW[phone ? "phone" : "wide"];
    L.bar = null;
    if (meterSide === "right") {
      L.rail = { x: W - s.right - rw, y: 0, width: rw + s.right, height: H };
      L.pitch = { x0: s.left, x1: L.rail.x, y1: H - s.bottom };
    } else {
      L.rail = { x: 0, y: 0, width: rw + s.left, height: H };
      L.pitch = { x0: L.rail.width, x1: W - s.right, y1: H - s.bottom };
    }
  }
  L.header = headerBox(L, rh, header);
  L.minimap = minimapBox(L);
  Object.assign(L, tall ? barParts(L) : railParts(L));
  return L;
}

// Where an open plate of width w, from a plate at px, is shifted to stay on the
// screen (plateEdge inside the safe edges): its dx, 0 where it fits.
function keepOn(L, px, w) {
  const t = tune;
  const lo = L.safe.left + t.plateEdge - px;
  const hi = L.W - L.safe.right - t.plateEdge - (px + w);
  return Math.max(lo, Math.min(0, hi));
}

// The plates' row (ARC, TILT or SPIN, and STAND, which the timed throw leaves
// hidden): plates pw by ph from x0 at y, their open sizes grown up to the ceiling.
function plateRow(L, x0, y, pw, ph, ceiling, beside = null) {
  const t = tune;
  const k = L.phone ? "phone" : "wide";
  const gap = t.plateGap;
  const foot = y + ph;
  const room = Math.max(ph, foot - ceiling);
  const xs = { arc: x0, side: x0 + pw + gap, stand: x0 + 2 * (pw + gap) };
  const open = {};
  const sizes = {
    arc: [Math.max(pw, t.openArcW), t.openArcH[k]],
    side: [t.openSideW[k], t.openSideH],
    stand: [t.openSideW[k], t.openStandH[k]],
  };
  for (const [key, [w, hgt]] of Object.entries(sizes)) {
    const width = Math.min(
      w,
      L.W - L.safe.left - L.safe.right - 2 * t.plateEdge,
    );
    // in the rail an open plate stands beside it, over the pitch, clear of the bar
    const x = beside
      ? beside.side === "right"
        ? beside.x - gap - width
        : beside.x + gap
      : xs[key];
    open[key] = {
      x,
      dx: keepOn(L, x, width),
      width,
      height: Math.min(hgt, room),
    };
  }
  const plan = { x: x0, y, width: 2 * pw + gap, height: ph };
  return {
    tray: { ...plan, foot, ceiling, plateW: pw, plateH: ph, gap, open },
    plan,
  };
}

// A tall canvas's parts: the throw tray at the foot, the bar over it, the steps
// under the strip.
function barParts(L) {
  const t = tune;
  const { W, safe: s } = L;
  const by = L.bar.y;
  const inner = t.barH - 8; // the tray's 8 px of padding at its foot
  const pw = t.plateW.bar;
  const ph = t.plateH.bar;
  // the plates at the left and the emote at the right, mirrored when the bar is at
  // the left, so the plates keep away from the thumb that throws
  const mirror = L.meterSide === "left";
  const rowW = 2 * pw + t.plateGap;
  const x0 = mirror ? W - s.right - t.plateEdge - rowW : s.left + t.plateEdge;
  const py = by + (inner - ph) / 2;
  const ceiling = L.header.y + L.header.height + t.mapGap;
  const row = plateRow(L, x0, py, pw, ph, ceiling);
  const emote = {
    x: mirror ? s.left + t.plateEdge : W - s.right - t.plateEdge - t.emote,
    y: by + (inner - t.emote) / 2,
    width: t.emote,
    height: t.emote,
  };
  const hx = mirror ? emote.x + t.emote + t.plateGap : x0 + rowW + t.plateGap;
  const hEnd = mirror ? x0 - t.plateGap : emote.x - t.plateGap;
  const hint = {
    x: hx,
    y: py + (ph - t.hintH) / 2,
    width: Math.max(0, hEnd - hx),
    height: t.hintH,
  };
  // under the practice corner row where there is one (it stands at the same spot)
  const corner = cornerRow(L);
  const steps = {
    x: s.left + t.plateEdge,
    y: corner ? corner.y + corner.height + t.mapGap : ceiling,
    // its chips' column, short of the minimap beside it on a narrow screen
    width: Math.min(150, L.minimap.x - t.mapGap - s.left - t.plateEdge),
    height: 3 * t.stepsH + 2 * t.stepsGap,
    dir: "column",
  };
  return {
    ...row,
    planEdge: mirror ? "right" : "left",
    emote,
    hint,
    steps,
    dial: linearBox(L),
  };
}

// A wide canvas's parts, in the rail: the steps at its top, the bar under them,
// and at its foot the hint over ARC, TILT and the emote button.
function railParts(L) {
  const t = tune;
  const { H, safe: s } = L;
  const k = L.phone ? "phone" : "wide";
  const pad = t.railPad[k];
  const ph = t.plateH[k];
  const cw = t.railW[k];
  const cx = L.meterSide === "right" ? L.rail.x : s.left;
  const emote = {
    x: cx + cw - pad - t.emote,
    y: H - s.bottom - pad - t.emote,
    width: t.emote,
    height: t.emote,
  };
  const pw = Math.floor((cw - 2 * pad - t.emote - 2 * t.plateGap) / 2);
  const py = emote.y + (t.emote - ph) / 2;
  const hint = {
    x: cx + pad,
    y: emote.y - 12 - t.hintH,
    width: cw - 2 * pad,
    height: t.hintH,
  };
  const stepsOn = H - s.top - s.bottom >= t.stepsFrom;
  const steps = stepsOn
    ? {
        x: cx + pad,
        y: s.top + pad,
        width: cw - 2 * pad,
        // three chips wrap to two rows in the rail's width (the WPower board)
        height: 2 * t.stepsH + t.stepsGap,
        dir: "row",
      }
    : null;
  const top = steps ? steps.y + steps.height + 14 : s.top + pad;
  const bottom = hint.y - 14;
  const bw = t.linearWMax;
  const dial = {
    x: cx + (cw - bw) / 2,
    y: top,
    width: bw,
    height: Math.max(0, Math.min(bottom - top, 520)),
  };
  const ceiling = steps ? steps.y + steps.height + t.mapGap : s.top + pad;
  // an open plate beside the rail stands under the minimap where they meet
  const besideX = L.meterSide === "right" ? cx : cx + cw;
  const m = L.minimap;
  const reach = t.plateGap + Math.max(t.openArcW, t.openSideW[k]);
  const under =
    m &&
    (L.meterSide === "right"
      ? m.x + m.width > besideX - reach
      : m.x < besideX + reach);
  const row = plateRow(
    L,
    cx + pad,
    py,
    pw,
    ph,
    under ? Math.max(ceiling, m.y + m.height + t.mapGap) : ceiling,
    { side: L.meterSide, x: besideX },
  );
  return { ...row, planEdge: L.meterSide, emote, hint, steps, dial };
}

// What a press claims of the linear meter (L.meter "linear", g its
// geometry), in the press order of Game.down. `first` comes before the
// target circle and the thrower: "dial" (the knob, grabbed), "none" (the
// body away from the knob: kept from the pitch, nothing happens) or null.
// On a wide canvas a finger (`touch`) grabs only across the knob's channel
// and the rest of the body is "zone" (a tap aims, a drag strokes): the
// whole-height box stands over the far baseline's outer kubb, which a tap
// there must still reach. A mouse, and every pointer on a tall canvas, are
// as before.
export function linearFirst(L, g, x, y, { touch = false, reach }) {
  const wideTouch = touch && !L.tall;
  if (knobHit(g, x, y, reach, wideTouch)) return "dial";
  if (bodyHit(g, x, y)) return wideTouch ? "zone" : "none";
  return null;
}

// Is a press (that nothing else took) in the linear meter's throw zone,
// where a drag strokes the knob and a tap still aims? The canvas below
// `zoneFrom` of its height; on a wide canvas with a finger the meter's half
// of it, top to bottom (the lower 40% of a phone on its side, about 156 px,
// is too shallow for a whole draw back and flick; the plan block and the
// minimap are on the other half). A mouse keeps the lower band.
// `narrow` (target-ring.js zoneNarrows: the target's ring is in the upright zone; the
// owner, 2026-11-27): the band is only the meter's half of the width, so a drag on the
// other half moves the aim. A press on the ring itself is never the zone's (Game.down).
export function inLinearZone(
  L,
  x,
  y,
  { touch = false, zoneFrom = 0.6, narrow = false } = {},
) {
  const metersHalf = L.meterSide === "left" ? x <= L.W / 2 : x >= L.W / 2;
  if (touch && !L.tall) return metersHalf;
  if (y < L.H * zoneFrom) return false;
  return narrow && L.tall ? metersHalf : true;
}

// The wide view's box: where the whole pitch is fitted (vendor/engine/session/wide.lua), in
// frame coordinates by the renderer's scale rule (k = min(W / 400, H / 240),
// centred; the canvas shows the world beyond the 400 x 240 frame, so the box
// is the whole window less the HUD's margins). With k, for sizes in CSS px.
export function wideBox(W, H, safe = {}) {
  const s = { top: 0, right: 0, bottom: 0, left: 0, ...safe };
  const k = Math.min(W / 400, H / 240);
  const ox = (W - 400 * k) / 2,
    oy = (H - 240 * k) / 2;
  const e = tune.wideEdge;
  const top = (isTall(W, H) ? tune.wideTopTall : tune.wideTop) + s.top;
  return {
    left: (s.left + e - ox) / k,
    right: (W - s.right - e - ox) / k,
    top: (top - oy) / k,
    bottom: (H - s.bottom - e - oy) / k,
    k,
  };
}
