// Watching the other side throw (a trial, ?cam=near|side|target|tv; the owner, 2026-12-04:
// "the view when you're watching the computer throw or the other player throw is too far
// back ... a wide angle to the camera that seems strange ... you really can't see the
// movement ... we should not be seeing first person through the computer ... let's do
// something that's more visually interesting").
//
// The engine's end camera (camera.fromEnd, "end") is a person's eyes on the player's own
// baseline with a lens fitted to keep the whole throw (where it left the hand, its flight,
// where it came to rest) and the near half: a wide lens on a baton 6 to 8 m off, which
// then turns part of the way toward it (camera.endFollow). These are three cameras of the
// page's own that stand in for it while the other side's throw plays:
//
//   near    the same place, a step in and to the side, with a person's lens (about 40
//           degrees) that follows the baton all the way and settles on where it struck
//   side    a broadcast camera on the sideline, level with the baton and moving with it
//           down the pitch, so the arc and the turn of the wood are seen side on, then
//           holding on the hit
//   target  low behind the kubbs it is thrown at, looking back up the pitch: the thrower
//           releases, the baton comes toward the camera and the hit is close
//
// Each is a pure function of the recording and the time shown, never of the frame rate, so
// a replay scrubbed or a SKIP shows the same picture. Drawing only: the engine, the
// recording and every hash are the same whichever camera draws them. A throw still in
// flight (engine 1.7.0's sliced throws, no recording yet), the throw to go and reduced
// motion keep the engine's camera.

import { frameBounds } from "../render/camera.js";
import { lookAt } from "./../render/freecam.js";

export const MODES = ["near", "side", "target", "tv"];

export const tune = {
  sampleDt: 0.05, // s between the track's samples (asked of the engine once a recording)
  smooth: 0.18, // s of path the followed point is averaged over (the head lags a little)
  settle: 0.45, // s after the first hit over which the look eases onto the hit
  near: { back: 0.4, side: 0.9, height: 1.55, hfov: 40 },
  side: { off: 4.2, height: 1.15, lead: 1.3, hfov: 52, minY: -0.5, maxY: 9.5 },
  target: { back: 2.6, side: 0.9, height: 0.55, hfov: 50, launchZ: 1.1 },
};

const D = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (s) => (s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s));
const lerp = (a, b, k) => a + (b - a) * k;

// The thrown body's track in the viewer's frame, sampled once per recording from the
// engine (`sample(t)`: the projectile's [x, y, z] as showAt draws it, or null; the engine
// turns the pitch, never this page): { dt, pts, dur } or null.
const tracks = new WeakMap();
function trackOf(rec, sample) {
  if (!rec || rec.kind === "togo" || typeof sample !== "function") return null;
  if (tracks.has(rec)) return tracks.get(rec);
  const dur = rec.duration;
  let tr = null;
  if (Number.isFinite(dur) && dur > 0) {
    const dt = tune.sampleDt;
    const pts = [];
    for (let t = 0; t < dur + dt; t += dt) {
      const p = sample(Math.min(t, dur));
      if (!p) break;
      pts.push(p);
    }
    if (pts.length >= 2) tr = { dt, pts, dur };
  }
  tracks.set(rec, tr);
  return tr;
}

// The thrown body at t s: [x, y, z].
function at(tr, t) {
  const f = Math.max(0, t / tr.dt);
  const n = tr.pts.length - 1;
  const i = Math.min(n, Math.floor(f));
  const j = Math.min(n, i + 1);
  const k = Math.min(1, f - i);
  const a = tr.pts[i],
    b = tr.pts[j];
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

// The followed point: the body averaged over the last tune.smooth s (a head that keeps up
// but never jerks).
function followed(tr, t) {
  const n = 6;
  let x = 0,
    y = 0,
    z = 0;
  for (let i = 0; i < n; i++) {
    const p = at(tr, Math.max(0, t - (tune.smooth * i) / (n - 1)));
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return [x / n, y / n, z / n];
}

// Where the throw is going: the first hit, else where it came to rest.
function goalOf(rec, tr) {
  const h = rec.timeline?.firstHit;
  const rest = at(tr, tr.dur);
  if (h && Number.isFinite(h.x))
    return { x: h.x, y: h.y, z: h.z ?? 0.1, t: h.t, rest };
  const c = rec.timeline?.firstContact;
  const land = c && Number.isFinite(c.x) ? c : rec.landing;
  return {
    x: land?.x ?? rest[0],
    y: land?.y ?? rest[1],
    z: 0.1,
    t: c?.t ?? rec.landing?.T ?? tr.dur,
    rest,
  };
}

// The lens: a horizontal field of hfov degrees on the canvas's frame, its principal point
// in the middle across and a little under the middle down (the score plates are on top).
function lens(c, W, H, hfov) {
  const b = frameBounds(W, H);
  const w = Math.max(1, b.right - b.left);
  c.f = w / 2 / Math.tan((hfov * D) / 2);
  c.cx = (b.left + b.right) / 2;
  c.cy = b.top + (b.bottom - b.top) * 0.56;
  return c;
}

// The look point at t: the followed body, eased onto the hit after it.
function lookPoint(tr, goal, t) {
  const p = followed(tr, t);
  const k = smooth((t - goal.t) / tune.settle);
  if (k <= 0) return p;
  // after the hit: the hit, drawn toward where the body rests by at most a metre (a
  // baton that runs off the pitch is not chased onto empty grass), a kubb's height up
  let rx = goal.rest[0] - goal.x,
    ry = goal.rest[1] - goal.y;
  const rn = Math.hypot(rx, ry);
  const reach = Math.min(1, rn / 2);
  if (rn > 1e-6) {
    rx = (rx / rn) * reach;
    ry = (ry / rn) * reach;
  }
  const hx = goal.x + rx,
    hy = goal.y + ry;
  return [lerp(p[0], hx, k), lerp(p[1], hy, k), lerp(p[2], 0.15, k)];
}

// The director (?cam=tv; the owner, 2026-12-04: "can we dynamically pick different
// views throughout the game so the player is more seeing a televised view"): each throw
// gets a shot list, picked from the throw itself (so a replay cuts the same way), and a
// throw that strikes something cuts once, a moment before the strike, so the slow motion
// round the hit plays on the second angle. A miss stays on the sideline (from behind the
// target there would be nothing to see); a kubb thrown in never goes behind the target
// (it is aimed at the ground, not at a kubb).
export const shots = {
  baton: [
    ["side"],
    ["near", "target"],
    ["side", "target"],
    ["target"],
    ["side", "near"],
    ["near"],
  ],
  miss: [["side"], ["near"], ["side"]],
  kubb: [["near"], ["side"], ["near", "side"]],
};
export const cutLead = 0.22; // s before the strike the cut comes
export const cutMin = 0.45; // s: a flight shorter than this is one shot

function pickOf(rec, n) {
  const l = rec.launch || {};
  const v = [l.speed, l.loft, l.swivel, l.x, l.tilt, rec.duration];
  let h = 2166136261;
  for (const x of v) {
    const q = Math.round((Number(x) || 0) * 1e4);
    h = Math.imul(h ^ (q & 0xffff), 16777619);
    h = Math.imul(h ^ (q >>> 16), 16777619);
  }
  return (h >>> 0) % n;
}

function directed(rec, goal, t) {
  const kubb = rec.projectile?.kind && rec.projectile.kind !== "baton";
  const hit = !!rec.timeline?.firstHit;
  const list = kubb ? shots.kubb : hit ? shots.baton : shots.miss;
  const plan = list[pickOf(rec, list.length)];
  if (plan.length < 2 || goal.t < cutMin) return plan[0];
  return t < goal.t - cutLead ? plan[0] : plan[1];
}

// The camera standing in for the engine's end camera at playback time t, or null (keep
// the engine's). mode: one of MODES. rec: the recording (its landing and timeline in the
// viewer's frame, session/wide.lua). sample(t): the projectile at t in the viewer's
// frame, from the engine's showAt. W, H: CSS px.
export function watchCamera(mode, rec, t, W, H, into = {}, sample = null) {
  if (!MODES.includes(mode)) return null;
  const tr = trackOf(rec, sample);
  if (!tr) return null;
  const goal = goalOf(rec, tr);
  if (mode === "tv") mode = directed(rec, goal, t);
  const [lx, ly] = at(tr, 0);
  const look = lookPoint(tr, goal, t);
  let c;
  if (mode === "near") {
    const n = tune.near;
    // a step in from the baseline, to the side away from where it lands
    const s = goal.x > 0 ? -1 : 1;
    c = lookAt(into, s * n.side, -n.back, n.height, look[0], look[1], look[2]);
    lens(c, W, H, n.hfov);
  } else if (mode === "side") {
    const n = tune.side;
    // the sideline nearer where it lands; the eye level with the followed body, a little
    // behind it toward the thrower, and still once the body has struck
    const s = goal.x >= 0 ? 1 : -1;
    const dir = Math.sign(goal.y - ly) || -1;
    const tf = Math.min(t, goal.t);
    const fy = followed(tr, tf)[1];
    const ey = clamp(fy - dir * n.lead, n.minY, n.maxY);
    c = lookAt(into, s * n.off, ey, n.height, look[0], look[1], look[2]);
    lens(c, W, H, n.hfov);
  } else {
    const n = tune.target;
    // behind where it strikes, on the line from the thrower, a little to the side
    let ux = goal.x - lx,
      uy = goal.y - ly;
    const un = Math.hypot(ux, uy) || 1;
    ux /= un;
    uy /= un;
    const s = goal.x >= 0 ? 1 : -1;
    const ex = goal.x + ux * n.back + -uy * n.side * s * Math.sign(uy || 1);
    const ey = goal.y + uy * n.back;
    // at the release the camera looks at the thrower, then follows the body in
    const k0 = smooth(t / 0.25);
    const lp = [
      lerp(lx, look[0], k0),
      lerp(ly, look[1], k0),
      lerp(n.launchZ, look[2], k0),
    ];
    // never look closer than a metre and a half: a body coming at the lens is let past
    const dx = lp[0] - ex,
      dy = lp[1] - ey;
    const dd = Math.hypot(dx, dy);
    if (dd < 1.5) {
      const g = [goal.x, goal.y, 0.15];
      const k = smooth((1.5 - dd) / 1.0);
      lp[0] = lerp(lp[0], g[0], k);
      lp[1] = lerp(lp[1], g[1], k);
      lp[2] = lerp(lp[2], g[2], k);
    }
    c = lookAt(into, ex, ey, n.height, lp[0], lp[1], lp[2]);
    lens(c, W, H, n.hfov);
  }
  c.kind = "watch";
  c.key = null;
  return c;
}
