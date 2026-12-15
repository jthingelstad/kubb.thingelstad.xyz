// src/game/layout.js and the pure parts of src/game/sound.js and
// src/game/scenes.js: the match screens' parts (the strip, the minimap, the throw tray
// upright, the rail wide; web 3.1.8), the tall-canvas framing (its un-projection must
// match its projection), and the knock take choice.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  verdictBox,
  cornerRow,
  railFit,
  skipPlace,
  layoutFor,
  worldFit,
  stillFit,
  panFor,
  isTall,
  linearFirst,
  inLinearZone,
  tune,
} from "../../src/game/layout.js";
import { pickTake } from "../../src/game/sound.js";
import {
  lookAt,
  teamOf,
  raiseCamera,
  punishCamera,
  punishNearY,
} from "../../src/game/scenes.js";
import {
  project,
  projectView,
  unprojectView,
} from "../../src/render/camera.js";
import { linearGeometry, tune as linearTune } from "../../src/render/linear.js";

const overlaps = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const SIZES = [
  [1280, 768],
  [1180, 820],
  [390, 844],
  [844, 390],
  [768, 1024],
  [360, 640],
  [320, 568],
  [667, 375],
];
const SAFE = [{}, { top: 47, bottom: 34 }, { left: 47, right: 47, bottom: 21 }];
const inside = (L, b) =>
  b.x >= L.safe.left - 1e-9 &&
  b.y >= L.safe.top - 1e-9 &&
  b.x + b.width <= L.W - L.safe.right + 1e-9 &&
  b.y + b.height <= L.H - L.safe.bottom + 1e-9;
const each = (fn) => {
  for (const [W, H] of SIZES)
    for (const safe of SAFE)
      for (const side of ["right", "left"])
        fn(layoutFor(W, H, safe, false, "linear", { side, coarse: true }), {
          what: `${W}x${H} ${JSON.stringify(safe)} ${side}`,
          side,
        });
};

test("tall canvases are the upright ones", () => {
  assert.equal(isTall(390, 844), true);
  assert.equal(isTall(1280, 768), false);
  assert.equal(isTall(844, 390), false);
  assert.equal(isTall(500, 500), false);
});

test("upright: the throw tray at the foot, the plates away from the bar, the emote at the bar's side", () => {
  each((L, { what, side }) => {
    if (!L.tall) return;
    assert.equal(L.rail, null, what);
    assert.equal(L.bar.y, L.H - L.safe.bottom - tune.barH, what);
    assert.equal(L.pitch.y1, L.bar.y, what);
    for (const k of ["plan", "hint", "emote"]) {
      const b = L[k];
      assert.ok(inside(L, b), `${what}: ${k} on the screen`);
      assert.ok(b.y >= L.bar.y, `${what}: ${k} in the tray`);
    }
    assert.equal(L.plan.width, 2 * tune.plateW.bar + tune.plateGap, what);
    assert.equal(L.plan.height, tune.plateH.bar, what);
    assert.equal(L.emote.width, tune.emote, what);
    assert.ok(!overlaps(L.plan, L.hint) && !overlaps(L.hint, L.emote), what);
    // mirrored with the bar: plates at the far edge from the throwing thumb
    const platesLeft = L.plan.x < L.emote.x;
    assert.equal(platesLeft, side === "right", `${what}: plates' side`);
    assert.equal(L.planEdge, side === "right" ? "left" : "right", what);
    // the bar's home stands over the tray at its own edge, under the minimap
    assert.ok(
      L.dial.y + L.dial.height <= L.bar.y,
      `${what}: the bar over the tray`,
    );
    assert.ok(
      L.dial.y >= L.minimap.y + L.minimap.height,
      `${what}: under the map`,
    );
    assert.ok(
      L.dial.x < L.W / 2 === (side === "left"),
      `${what}: the bar's edge`,
    );
    // the steps: a column under the strip at the left
    assert.equal(L.steps.dir, "column", what);
    assert.ok(L.steps.y >= L.header.y + L.header.height, what);
    assert.ok(!overlaps(L.steps, L.minimap), `${what}: steps and map`);
  });
});

test("wide: the rail at the meter's edge holds the steps, the bar, the hint, the plates and the emote", () => {
  each((L, { what, side }) => {
    if (L.tall) return;
    const k = L.phone ? "phone" : "wide";
    assert.equal(L.bar, null, what);
    const r = L.rail;
    assert.equal(r.x === 0, side === "left", `${what}: the rail's edge`);
    assert.equal(
      r.width,
      tune.railW[k] + (side === "right" ? L.safe.right : L.safe.left),
      what,
    );
    const parts = ["plan", "hint", "emote", "dial"];
    if (L.steps) parts.push("steps");
    for (const p of parts) {
      assert.ok(inside(L, L[p]), `${what}: ${p} on the screen`);
      assert.ok(
        L[p].x >= r.x - 1e-9 && L[p].x + L[p].width <= r.x + r.width + 1e-9,
        `${what}: ${p} in the rail`,
      );
    }
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++)
        assert.ok(
          !overlaps(L[parts[i]], L[parts[j]]),
          `${what}: ${parts[i]} and ${parts[j]}`,
        );
    // top to bottom: steps, the bar, the hint, then the plates and the emote
    if (L.steps) assert.ok(L.steps.y + L.steps.height <= L.dial.y, what);
    assert.ok(L.dial.y + L.dial.height <= L.hint.y, what);
    assert.ok(L.hint.y + L.hint.height <= L.plan.y, what);
    assert.equal(L.planEdge, side, what);
    // the steps only where there is the height
    assert.equal(
      !!L.steps,
      L.H - L.safe.top - L.safe.bottom >= tune.stepsFrom,
      `${what}: steps`,
    );
    // the pitch is what the rail leaves; the strip and the minimap are on it
    for (const p of ["header", "minimap"]) {
      assert.ok(!overlaps(L[p], r), `${what}: ${p} off the rail`);
      assert.ok(inside(L, L[p]), `${what}: ${p} on the screen`);
    }
  });
});

// The frame beside the rail (Codex on web PR #473: on a phone on its side the opaque
// rail covered the right of the frame, and the targets there): the whole frame fits
// the room the rail leaves, and upright there is no rail fit.
test("wide: the frame fits the room beside the rail, never under it", () => {
  each((L, { what }) => {
    const f = railFit(L);
    if (L.tall) return assert.equal(f, null, what);
    const r = L.rail;
    const x0 = r.x > 0 ? 0 : r.x + r.width;
    const x1 = r.x > 0 ? r.x : L.W;
    assert.ok(f.ox >= x0 - 1e-9, `${what}: left ${f.ox}`);
    assert.ok(f.ox + 400 * f.k <= x1 + 1e-9, `${what}: right`);
    assert.ok(
      f.oy >= -1e-9 && f.oy + 240 * f.k <= L.H + 1e-9,
      `${what}: height`,
    );
    // as big as the room allows
    assert.ok(
      Math.abs(f.k - Math.min((x1 - x0) / 400, L.H / 240)) < 1e-9,
      `${what}: scale`,
    );
  });
});

// A small window, wide but narrow beside the rail (Codex on web PR #473: 500 x 500):
// the strip stands under the minimap, never on the rail or its steps.
test("wide but narrow: the strip under the minimap, off the rail", () => {
  for (const [W, H] of [
    [500, 500],
    [520, 480],
    [560, 420],
    [600, 600],
    [640, 480],
  ])
    for (const side of ["right", "left"])
      for (const coarse of [true, false])
        for (const header of [null, "practice", "watch"]) {
          const L = layoutFor(W, H, {}, false, "linear", {
            side,
            coarse,
            header,
          });
          const what = `${W}x${H} ${side} ${coarse} ${header}`;
          if (L.tall) continue;
          assert.ok(
            !overlaps(L.header, L.rail),
            `${what}: the strip and the rail`,
          );
          assert.ok(!overlaps(L.header, L.minimap), `${what}: the minimap`);
          if (L.steps)
            assert.ok(!overlaps(L.header, L.steps), `${what}: the steps`);
          assert.ok(L.header.width > 150, `${what}: room (${L.header.width})`);
          const row = cornerRow(L);
          if (row) {
            assert.ok(!overlaps(row, L.rail), `${what}: the row and the rail`);
            assert.ok(
              !overlaps(row, L.header),
              `${what}: the row and the strip`,
            );
          }
        }
  assert.equal(layoutFor(500, 500).header.stacked, true);
  assert.equal(layoutFor(1280, 800).header.stacked, undefined);
});

test("an open plate stays on the screen, under the tray's ceiling and off the rail", () => {
  each((L, { what }) => {
    const t = L.tray;
    for (const [key, o] of Object.entries(t.open)) {
      const box = {
        x: o.x + o.dx,
        y: t.foot - o.height,
        width: o.width,
        height: o.height,
      };
      const tag = `${what}: ${key}`;
      assert.ok(box.x >= L.safe.left + tune.plateEdge - 1e-9, `${tag} left`);
      assert.ok(
        box.x + box.width <= L.W - L.safe.right - tune.plateEdge + 1e-9,
        `${tag} right`,
      );
      assert.ok(
        box.y >= t.ceiling - 1e-9 || o.height === t.plateH,
        `${tag} top`,
      );
      if (L.rail) {
        assert.ok(!overlaps(box, L.rail), `${tag} off the rail`);
        assert.ok(!overlaps(box, L.minimap), `${tag} off the minimap`);
      }
    }
  });
});

test("the strip and the minimap: across the top upright, side by side at the pitch's top left wide", () => {
  each((L, { what }) => {
    assert.equal(L.header.y, L.safe.top + tune.railTop, what);
    assert.ok(!overlaps(L.header, L.minimap), what);
    if (L.tall) {
      assert.equal(
        L.minimap.x + L.minimap.width,
        L.header.x + L.header.width,
        `${what}: under the strip's right end`,
      );
    } else {
      assert.equal(L.minimap.x, L.pitch.x0 + tune.plateEdge, what);
      assert.ok(L.header.x > L.minimap.x + L.minimap.width, what);
      assert.ok(L.header.width <= tune.stripW, what);
    }
  });
});

test("a finger on a wide canvas: the knob's channel grabs, the body and the meter's half are throw zone", () => {
  for (const side of ["right", "left"]) {
    const L = layoutFor(844, 390, {}, false, "linear", { side, coarse: true });
    const g = linearGeometry(L.dial, side);
    const reach = linearTune.grabTouch;
    const touch = { touch: true, reach };
    const mouse = { touch: false, reach: linearTune.grabMouse };
    const chanMid = g.chanX + g.chanW / 2;
    const laneMid = g.laneLeft + g.laneW / 2;
    const outer = side === "right" ? g.right + 4 : g.left - 4;
    const tag = side;
    // the knob's channel, and a little past the body's outer edge
    assert.equal(linearFirst(L, g, chanMid, g.y0 + 30, touch), "dial", tag);
    assert.equal(linearFirst(L, g, outer, g.y0, touch), "dial", tag);
    // the lane beside the knob, and the body away from it: a tap aims, a drag strokes
    assert.equal(linearFirst(L, g, laneMid, g.y0, touch), "zone", tag);
    assert.equal(linearFirst(L, g, chanMid, g.yF + 4, touch), "zone", tag);
    // a mouse grabs across the body and the body keeps its press, as before
    assert.equal(linearFirst(L, g, laneMid, g.y0, mouse), "dial", tag);
    assert.equal(linearFirst(L, g, chanMid, g.yF + 4, mouse), "none", tag);
    // off the meter: nothing claimed first
    assert.equal(linearFirst(L, g, L.W / 2, g.y0, touch), null, tag);
    // the zone: the meter's half, top to bottom, for a finger
    const near = side === "right" ? L.W * 0.75 : L.W * 0.25;
    const far = side === "right" ? L.W * 0.25 : L.W * 0.75;
    assert.equal(inLinearZone(L, near, 20, { touch: true }), true, tag);
    assert.equal(inLinearZone(L, far, L.H - 5, { touch: true }), false, tag);
    // a mouse keeps the lower band
    assert.equal(inLinearZone(L, near, 20), false, tag);
    assert.equal(inLinearZone(L, far, L.H * 0.7), true, tag);
  }
  // upright, a finger is as before: across the body, the body swallowed,
  // the lower 40% the zone
  const T = layoutFor(390, 844, {}, false, "linear", { coarse: true });
  const g = linearGeometry(T.dial, "right");
  const touch = { touch: true, reach: linearTune.grabTouch };
  assert.equal(linearFirst(T, g, g.laneLeft + 2, g.y0, touch), "dial");
  assert.equal(linearFirst(T, g, g.cx, g.yF + 4, touch), "none");
  assert.equal(inLinearZone(T, 100, 844 * 0.65, { touch: true }), true);
  assert.equal(inLinearZone(T, 300, 844 * 0.5, { touch: true }), false);
});

test("a wide canvas keeps the renderer's framing", () => {
  assert.equal(worldFit(1280, 768), null);
  assert.equal(stillFit(844, 390), null);
  assert.equal(panFor(1280, 768, 30), 200);
});

// A phone on its side (Jamie's two-hands ask, 2026-11-19, and the panel that
// followed it): the raise and punishment panel is a bar along the bottom, at
// most tune.stillBar px with its gap, and must cover neither the kubb being
// raised (both end numbers, r 17 px) nor the near baseline of the half a
// punishment kubb goes in.
const PHONES = [
  [852, 393, 21],
  [932, 430, 21],
  [844, 390, 21],
  [667, 375, 0],
  [568, 320, 0],
  [800, 360, 24],
];
const barTop = (H, bottom) => H - bottom - tune.stillBar;

test("the punishment scene's lowest ground is the near baseline", () => {
  const cam = punishCamera();
  assert.ok(Math.abs(punishNearY() - project(cam, 0, 0, 0)[1]) < 1e-9);
  // the camera looks straight down the pitch: the baseline is level on screen
  for (const x of [-2.5, -1, 1, 2.5])
    assert.ok(Math.abs(project(cam, x, 0, 0)[1] - punishNearY()) < 1e-9);
  // and the rest of the half is above it
  assert.ok(project(cam, 0, 4, 0)[1] < punishNearY());
});

test("a phone on its side: the panel's bar stays under the near baseline", () => {
  for (const [W, H, bottom] of PHONES) {
    const fit = stillFit(W, H, 1, { lowest: punishNearY(), bottom });
    // these phones keep the renderer's rule: the baseline is already clear
    assert.equal(fit, null, `${W}x${H}`);
    const view = { width: W, height: H, fit };
    const y = projectView(view, punishCamera(), 0, 0, 0)[1];
    assert.ok(
      y + tune.stillClear <= barTop(H, bottom) + 1e-9,
      `${W}x${H}: baseline ${y.toFixed(1)}, bar ${barTop(H, bottom)}`,
    );
  }
});

test("a window too short for the bar lifts the punishment scene, not the bar", () => {
  const W = 640,
    H = 300,
    bottom = 21;
  const fit = stillFit(W, H, 1, { lowest: punishNearY(), bottom });
  const k = Math.min(W / 400, H / 240);
  assert.ok(fit, "lifted");
  assert.ok(
    Math.abs(fit.k - k) < 1e-9 && Math.abs(fit.ox - (W - 400 * k) / 2) < 1e-9,
  );
  const view = { width: W, height: H, fit };
  const cam = punishCamera();
  const y = projectView(view, cam, 0, 0, 0)[1];
  assert.ok(Math.abs(y + tune.stillClear - barTop(H, bottom)) < 1e-6);
  // the king and the centre line stay on the screen
  assert.ok(projectView(view, cam, 0, 4, 0.3)[1] > 0);
  // a finger still lands where it points
  const back = unprojectView(view, cam, W / 2, y - 20);
  const there = projectView(view, cam, back.x, back.y, 0);
  assert.ok(Math.abs(there[1] - (y - 20)) < 1e-6);
});

test("a phone on its side: the kubb being raised and both its numbers clear the bar", () => {
  const need = { pose: { x: 0.7, y: 2.3, angle: 0.35, standing: false } };
  const cam = raiseCamera(need);
  const { x, y, angle } = need.pose;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (const [W, H, bottom] of PHONES) {
    // the raise passes no lowest: the renderer's rule
    assert.equal(stillFit(W, H, 1.8), null);
    const view = { width: W, height: H, fit: null };
    for (const k of [1, -1]) {
      // the number, 7 cm past the footprint, and its 17 px circle
      const label = projectView(
        view,
        cam,
        x + k * c * 0.18,
        y + k * s * 0.18,
        0,
      );
      assert.ok(
        label[1] + 17 < barTop(H, bottom) - tune.stillClear,
        `${W}x${H}`,
      );
      assert.ok(label[0] - 17 > 0 && label[0] + 17 < W, `${W}x${H} across`);
      // the kubb's near corners
      for (const sd of [1, -1]) {
        const p = projectView(
          view,
          cam,
          x + k * c * 0.075 - sd * s * 0.035,
          y + k * s * 0.075 + sd * c * 0.035,
          0,
        );
        assert.ok(p[1] < barTop(H, bottom) - tune.stillClear);
      }
    }
  }
});

test("tall screens and taller windows keep their framing", () => {
  const opt = { lowest: punishNearY(), bottom: 34 };
  assert.deepEqual(stillFit(393, 852, 1, opt), stillFit(393, 852, 1));
  assert.deepEqual(stillFit(390, 844, 1.8, opt), stillFit(390, 844, 1.8));
  for (const [W, H] of [
    [1440, 900],
    [1180, 820],
    [1024, 500],
  ])
    assert.equal(stillFit(W, H, 1, opt), null, `${W}x${H}`);
});

test("a tall canvas zooms in, keeps the frame's edges and pans to the target", () => {
  const W = 390,
    H = 844;
  const f = worldFit(W, H, 200);
  assert.ok(Math.abs(f.k - (W / 400) * tune.tallZoom) < 1e-9);
  // the frame's centre stays in the middle of the screen
  assert.ok(Math.abs(f.ox + 200 * f.k - W / 2) < 1e-9);
  // panned to an edge, the frame never leaves a gap
  const l = worldFit(W, H, -500),
    r = worldFit(W, H, 900);
  assert.ok(l.ox <= 1e-9 && l.ox + 400 * l.k >= W - 1e-9);
  assert.ok(r.ox <= 1e-9 && r.ox + 400 * r.k >= W - 1e-9);
  // a target near the frame's left edge pulls the pan left, never past it
  const p = panFor(W, H, 60);
  assert.ok(p < 200);
  const fp = worldFit(W, H, p);
  const sx = fp.ox + 60 * fp.k;
  assert.ok(sx > 0 && sx < W);
});

test("framed views un-project to the points they project", () => {
  const cam = lookAt([0.4, -1.5, 1.6], [0, 4, 0], 600);
  for (const [W, H] of SIZES) {
    for (const fit of [null, worldFit(W, H, 150), stillFit(W, H, 1.8)]) {
      const view = { width: W, height: H, fit };
      for (const [x, y] of [
        [0, 2],
        [-1.5, 6],
        [2, 7.5],
      ]) {
        const s = projectView(view, cam, x, y, 0);
        if (!s) continue;
        const back = unprojectView(view, cam, s[0], s[1]);
        assert.ok(back, `${W}x${H} un-projects`);
        assert.ok(Math.abs(back.x - x) < 1e-6 && Math.abs(back.y - y) < 1e-6);
      }
    }
  }
});

test("the raise camera sees the lying kubb from the defender's side", () => {
  const need = { pose: { x: 1.93, y: 3.26, angle: -1.559, standing: false } };
  const cam = raiseCamera(need);
  const view = { width: 1280, height: 768, fit: null };
  const s = projectView(view, cam, need.pose.x, need.pose.y, 0.035);
  assert.ok(s, "the kubb is in front of the camera");
  assert.ok(s[0] > 0 && s[0] < 1280 && s[1] > 0 && s[1] < 768 * 0.7);
});

test("pieces belong to a team by their id", () => {
  assert.equal(teamOf("a3"), "A");
  assert.equal(teamOf("b10"), "B");
  assert.equal(teamOf("king"), undefined);
});

test("a knock never repeats the last take and prefers a quiet one", () => {
  const seq = [0, 0.13, 0.5, 0.99, 0.42, 0.77];
  let last = null;
  for (const r of seq) {
    const t = pickTake(9, last, new Set(), () => r);
    assert.ok(t >= 0 && t < 9 && t !== last);
    last = t;
  }
  const busy = new Set([0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(
    pickTake(9, null, busy, () => 0.5),
    8,
  );
  // all busy: still a take, still not the last
  assert.notEqual(
    pickTake(2, 1, new Set([0, 1]), () => 0.9),
    1,
  );
});

// The tray (the Throwing Wood 1.0 design, "Aim layout", building on Jamie's
// two hands, 2026-11-19: "in landscape the tilt, arc, stand controls should be
// pushed to the left hand side of the screen so the user can control those with
// the left hand and the throw with the right hand"): ARC, TILT and STAND as three
// plates of one size, 86 by 60 on a phone and 104 by 70 wider, in a column with
// 8 px gaps at the edge away from the meter, upright and wide, mouse and touch;
// the minimap under the header's right end. The iPhone app ports these.
const SIZES_TRAY = [
  [390, 844, { top: 47, bottom: 34 }, true], // a phone upright
  [390, 664, {}, true], // its browser with the bars showing
  [852, 393, { left: 59, right: 59, bottom: 21 }, true], // on its side
  [844, 390, {}, true],
  [667, 375, {}, true],
  [1280, 800, {}, false], // a desktop
  [1440, 900, {}, false],
  [1180, 820, { top: 24, bottom: 20 }, true], // a tablet on its side
  [768, 1024, {}, true], // a tablet upright
];

test("the verdict's box keeps off the header, the minimap, the tray and the meter in every layout", () => {
  const sizes = [
    [402, 665],
    [390, 844],
    [390, 664],
    [430, 932],
    [844, 390],
    [932, 430],
    [667, 375],
    [1280, 800],
    [1280, 768],
  ];
  const hit = (a, b) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;
  for (const [W, H] of sizes)
    for (const side of ["right", "left"])
      for (const coarse of [true, false])
        for (const adv of [false, true]) {
          const L = layoutFor(W, H, {}, false, "linear", { side, coarse });
          const v = verdictBox(L, { adv });
          const what = `${W}x${H} ${side} ${coarse} ${adv}`;
          assert.ok(v && v.width >= 150, `${what}: room (${v?.width})`);
          const box = {
            x: v.x,
            y: v.y,
            width: v.width,
            height: L.tall ? tune.verdictTall : tune.verdictTallWide - 30,
          };
          assert.ok(!hit(box, L.header), `${what}: the header`);
          assert.ok(!hit(box, L.minimap), `${what}: the minimap`);
          assert.ok(!hit(box, L.plan), `${what}: the plates`);
          if (L.bar) assert.ok(!hit(box, L.bar), `${what}: the tray`);
          if (L.rail) assert.ok(!hit(box, L.rail), `${what}: the rail`);
          assert.ok(!hit(box, L.dial), `${what}: the meter`);
        }
  // upright the far baseline stands at 41% of the height
  for (const [W, H] of [
    [402, 665],
    [390, 844],
  ]) {
    const f = worldFit(W, H, 200);
    assert.ok(Math.abs((f.oy + tune.anchorY * f.k) / H - 0.41) < 1e-9);
    // a throw's own far baseline (a Kid match's, nearer the camera) the same
    const g = worldFit(W, H, 200, 150);
    assert.ok(Math.abs((g.oy + 150 * g.k) / H - 0.41) < 1e-9);
  }
});

// The corner's plates (practice's BATONS | KUBBS and RESET, the watch view's tray):
// the verdict keeps off them too (QA 2026-12-05: on a phone, upright and on its side,
// the chips of a practice throw were under that row).
test("the verdict's box keeps off practice's and the watch view's corner row", () => {
  const hit = (a, b) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;
  for (const [W, H] of [
    [320, 568],
    [375, 667],
    [393, 852],
    [440, 956],
    [852, 393],
    [956, 440],
    [667, 375],
    [1180, 820],
    [1440, 900],
  ])
    for (const header of ["practice", "watch"])
      for (const side of ["right", "left"]) {
        const L = layoutFor(W, H, {}, false, "linear", {
          side,
          coarse: true,
          header,
        });
        const row = cornerRow(L);
        const what = `${W}x${H} ${header} ${side}`;
        assert.ok(row, `${what}: a corner row`);
        // never on the strip or its MENU (Codex on web PR #473: 667 x 375 practice);
        // under it where the rail leaves the row too short, never on the rail
        assert.ok(!hit(row, L.header), `${what}: the row and the strip`);
        assert.ok(
          row.x >= 0 && row.x + row.width <= W,
          `${what}: on the screen`,
        );
        if (L.rail)
          assert.ok(!hit(row, L.rail), `${what}: the row and the rail`);
        if (row.under) assert.ok(!hit(row, L.minimap), `${what}: the minimap`);
        // the throw's steps stand under the row, never on it (Codex on web PR #473:
        // upright practice), and above the tray
        if (L.steps) {
          assert.ok(!hit(L.steps, row), `${what}: the steps and the row`);
          if (L.bar)
            assert.ok(
              L.steps.y + L.steps.height <= L.bar.y,
              `${what}: the steps over the tray`,
            );
        }
        const v = verdictBox(L);
        assert.ok(v.width > 100, `${what}: room (${v.width})`);
        const box = { x: v.x, y: v.y, width: v.width, height: 40 };
        assert.ok(!hit(box, row), `${what}: the corner row`);
        assert.ok(!hit(box, L.header), `${what}: the header`);
      }
  // no corner row in a match
  assert.equal(cornerRow(layoutFor(393, 852, {}, false, "linear", {})), null);
});

// SKIP (and the computer's bar in its place) never on the strip or its MENU (Codex on
// web PR #473: 667 x 375, the strip reaching the rail): under the strip's right end
// there, else the pitch's top right corner beside the rail.
test("SKIP keeps off the strip: its corner, or under the strip where the strip reaches it", () => {
  each((L, { what }) => {
    const sp = skipPlace(L);
    if (L.tall) return assert.equal(sp, null, what);
    const box = {
      x: L.pitch.x1 - tune.plateEdge - tune.skipW,
      y: sp.under ? sp.y : L.safe.top + tune.railTop,
      width: tune.skipW,
      height: 44,
    };
    assert.ok(!overlaps(box, L.header), `${what}: SKIP and the strip`);
    assert.ok(!overlaps(box, L.rail), `${what}: SKIP and the rail`);
  });
  assert.equal(skipPlace(layoutFor(667, 375)).under, true);
  assert.equal(skipPlace(layoutFor(1280, 800)).under, false);
  // and off practice's (the watch view's) corner row, which stands under the strip
  // too on a phone on its side (Codex on web PR #473: 667 x 375, 47 px insets, a
  // 102 px strip)
  for (const [W, H] of [
    [667, 375],
    [844, 390],
    [852, 393],
    [956, 440],
    [1180, 820],
  ])
    for (const safe of [{}, { left: 47, right: 47 }])
      for (const side of ["right", "left"])
        for (const header of ["practice", "watch"])
          for (const railH of [undefined, 102]) {
            const L = layoutFor(W, H, safe, false, "linear", {
              side,
              coarse: true,
              header,
              railH,
            });
            const what = `${W}x${H} ${JSON.stringify(safe)} ${side} ${header} ${railH}`;
            const sp = skipPlace(L);
            const row = cornerRow(L);
            const box = {
              x: L.pitch.x1 - tune.plateEdge - tune.skipW,
              y: sp.under ? sp.y : L.safe.top + tune.railTop,
              width: tune.skipW,
              height: 44,
            };
            assert.ok(!overlaps(box, row), `${what}: SKIP and the corner row`);
            assert.ok(!overlaps(box, L.header), `${what}: SKIP and the strip`);
            assert.ok(box.y + box.height <= H, `${what}: SKIP on the screen`);
          }
});
