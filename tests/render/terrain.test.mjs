// The documented 1.8 read model. This fixture is only data; old engines can
// continue to use their plane and never receive a call they do not understand.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { Game } from "../../src/game/game.js";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { terrainView, groundUnder } from "../../src/render/terrain.js";
import { Stage, sceneFromQuery } from "../../src/render/scenes.js";
import {
  drawMinimap,
  minimapGeometry,
  toMap,
} from "../../src/render/minimap.js";
import { projectView } from "../../src/render/camera.js";
import { lookAt } from "../../src/game/scenes.js";

const pitches = JSON.parse(
  fs.readFileSync(new URL("../fixtures/scene-pitches.json", import.meta.url)),
);
const at = (a, b, epsilon = 1e-8) =>
  assert.ok(Math.abs(a - b) <= epsilon, `${a} vs ${b}`);

test("sampled millimetres, both world frames and the pointer's inverse projection", () => {
  const { mars: p } = pitches,
    untouched = JSON.stringify(p);
  const A = terrainView(p, "A"),
    B = terrainView(p, "B");
  assert.equal(A, terrainView(p, "A"));
  assert.equal(B, terrainView(p, "B"));
  for (let j = 0; j < p.ny; j++)
    for (let i = 0; i < p.nx; i++) {
      const x = p.x0 + i * p.step,
        y = p.y0 + j * p.step,
        z = p.h[j * p.nx + i] / 1000;
      at(A.height(x, y), z);
      at(B.height(-x, 8 - y), z);
    }
  for (const side of [A, B]) {
    const cam = lookAt([-0.4, -3.15, 1.65], [0, 5.5, 0.1], 350);
    const view = { width: 660, height: 440 };
    for (const [x, y] of [
      [-1.24, 1.62],
      [0.31, 4.32],
      [1.34, 7.14],
    ]) {
      const screen = projectView(view, cam, x, y, side.height(x, y));
      const target = groundUnder(view, cam, screen[0], screen[1], side);
      at(target.x, x, 1e-5);
      at(target.y, y, 1e-5);
    }
  }
  for (const [i, o] of A.obstacles.entries()) {
    const b = B.obstacles[i];
    assert.deepEqual(b, { ...o, x: -o.x, y: 8 - o.y });
    at(B.height(b.x, b.y), A.height(o.x, o.y));
  }
  assert.equal(JSON.stringify(p), untouched);
  assert.equal(A.obstacles.length, 5);
});

test("a local footprint replaces the coarse geometry through the heel and joins both ends of the pitch", () => {
  const grid = {
    x0: -1,
    y0: 3,
    step: 0.5,
    nx: 5,
    ny: 5,
    h: Array(25).fill(10),
    slopeX: Array(25).fill(0),
    slopeY: Array(25).fill(0),
    hard: Array(25).fill(0),
    thick: Array(25).fill(0),
  };
  const d = {
    x0: -0.03,
    y0: 4,
    step: 0.02,
    nx: 4,
    ny: 3,
    h: [8, 8, 8, 8, 8, -4, -2, 8, 8, 8, 8, 8],
    slopeX: Array(12).fill(20),
    slopeY: Array(12).fill(0),
  };
  const p = { ...grid, detail: [d] };
  const a = terrainView(p),
    b = terrainView(p, "B");
  for (let j = 0; j < d.ny; j++)
    for (let i = 0; i < d.nx; i++) {
      const x = d.x0 + i * d.step,
        y = d.y0 + j * d.step,
        z = d.h[j * d.nx + i] * 0.001;
      at(a.height(x, y), z);
      at(b.height(-x, 8 - y), z);
      assert.ok(
        a.vertices.some(
          ([vx, vy, vz]) =>
            Math.abs(vx - x) < 1e-9 &&
            Math.abs(vy - y) < 1e-9 &&
            Math.abs(vz - z) < 1e-9,
        ),
      );
    }
  at(a.height(0, 4.02), -0.003);
  at(a.height(0, 3.99), 0.009);
  at(a.height(0, 3.98), 0.01);
  at(a.height(-0.04, 3.99), 0.0095);
  for (const x of [-1e-7, 0, 1e-7]) at(a.height(x, 4.02), -0.003, 2e-8);
  for (const p of [a, b])
    assert.ok(p.vertices.every((v) => v.every(Number.isFinite)));
});

test("flat Court retains four physical boards and their true height in each view", () => {
  const A = terrainView(pitches.court, "A"),
    B = terrainView(pitches.court, "B");
  assert.equal(A.cells.length, 0);
  assert.equal(A.height(1, 4), 0);
  assert.equal(A.obstacles.length, 4);
  for (const [i, b] of A.obstacles.entries()) {
    at(b.z + b.hz, 0.3);
    assert.deepEqual(B.obstacles[i], { ...b, x: -b.x, y: 8 - b.y });
  }
});

function draw(
  pitch,
  side,
  cam,
  items = [],
  size = { width: 400, height: 240 },
) {
  const cv = createCanvas(size.width, size.height);
  const ctx = cv.getContext("2d"),
    stage = new Stage({ reduced: true });
  stage.use(pitch.scene);
  stage.draw(ctx, size, cam, {
    pitch,
    pitchFrame: side,
    items,
    surface: pitch.surface,
    set: pitch.scene === "mars" ? "nasa" : "classic",
  });
  return (x, y, z) => {
    const point = projectView(size, cam, x, y, z);
    const [r, g, b] = ctx.getImageData(
      Math.round(point[0]),
      Math.round(point[1]),
      1,
      1,
    ).data;
    return [r, g, b];
  };
}

test("only Tournament grass has metre-wide mowing passes on the plane and the sampled terrain", () => {
  const samples = Array(18).fill(0);
  const uniform = {
    x0: -2.5,
    y0: 2,
    nx: 6,
    ny: 3,
    step: 1,
    h: samples,
    slopeX: samples,
    slopeY: samples,
    thick: samples,
    hard: samples,
  };
  const cam = lookAt([0, -3, 3.4], [0, 3.4, 0], 260);
  for (const [scene, surface] of [
    ["day", "grass"],
    ["beach", "sand"],
    ["night", "grass"],
    ["tournament", "grass"],
    ["tournament", "sand"],
    ["snow", "snow"],
    ["minnesota", "snow"],
    ["mars", "regolith"],
    ["bw", "sand"],
  ]) {
    const pitch = { ...uniform, scene, surface };
    const mown = scene === "tournament" && surface === "grass";
    for (const side of ["A", "B"]) {
      const terrain = terrainView(pitch, side);
      assert.equal(
        terrain.cells.some((c) => c.base === "stripe"),
        mown,
        scene,
      );
      // Avoid scenery, the firelight, the centre line and all shadows.
      if (["day", "beach", "tournament"].includes(scene)) {
        for (const flat of [true, false]) {
          const pixel = draw({ ...pitch, flat }, side, cam);
          const y = side === "A" ? 2.7 : 5.3;
          const colours = [-1.82, -0.82, 0.18].map((x) =>
            pixel(x, y, 0).join(","),
          );
          assert.equal(new Set(colours).size, mown ? 2 : 1, [
            scene,
            surface,
            side,
            flat,
          ]);
          if (mown) assert.equal(colours[0], colours[2]);
        }
      }
    }
  }
});

test("supplied Mars stakes rise from the same ground as the fallback stakes at both ends", async () => {
  const engine = await Engine.create({ sources: bundleLua() });
  try {
    engine.newMatch({ scene: "mars", seed: 77 });
    const pitch = engine.ground();
    for (const side of ["A", "B"]) {
      engine.setView(side);
      const stakes = engine.view().items.filter((it) => it.kind === "stake");
      assert.equal(stakes.length, 6);
      const terrain = terrainView(pitch, side);
      const [{ stake, h }] = stakes
        .map((stake) => ({ stake, h: terrain.height(stake.x, stake.y) }))
        .sort((a, b) => Math.abs(b.h) - Math.abs(a.h));
      const { x, y, z } = stake;
      assert.ok(Math.abs(h) > 0.015, "a visibly displaced stake");
      const cam = lookAt([x, y - 0.7, h + 0.14], [x, y, h + z], 320);
      const sampleZ = (h > 0 ? 2 * z : 0) + h / 2;
      const sample = (items) => draw(pitch, side, cam, items)(x, y, sampleZ);
      const without = stakes.filter((it) => it.id !== stake.id);
      assert.notDeepEqual(
        sample([]),
        sample(without),
        "the raised fallback crosses the probe",
      );
      assert.deepEqual(
        sample(stakes),
        sample([]),
        "the supplied stake crosses the same probe",
      );
    }
  } finally {
    engine.lua.global.close();
  }
});

test("both ends see the near-clipped side board where a solid board face should be", () => {
  const cam = lookAt([-2.85, 0, 0.7], [-3.5, 2, 0.16], 280);
  for (const side of ["A", "B"]) {
    const pixel = draw(pitches.court, side, cam);
    assert.deepEqual(pixel(-3.5, 2, 0.16), [168, 187, 190]);
  }
});

test("rock and wood occlude one another according to their order in the current view", () => {
  const { mars } = pitches,
    rock = mars.obstacles[3];
  const items = [
    { id: "reference", kind: "kubb", x: rock.x, y: rock.y + 0.3, z: rock.z },
  ];
  for (const side of ["A", "B"]) {
    const turn = side === "B",
      x = turn ? -rock.x : rock.x,
      y = turn ? 8 - rock.y : rock.y;
    const it = turn
      ? { ...items[0], x: -items[0].x, y: 8 - items[0].y }
      : items[0];
    const cam = lookAt([x, y - 1.5, rock.z], [x, y, rock.z], 320);
    const observed = draw(mars, side, cam, [it])(x, y, rock.z);
    const stone = draw(mars, side, cam)(x, y, rock.z);
    const bare = draw({ ...mars, obstacles: [] }, side, cam)(x, y, rock.z);
    assert.notDeepEqual(stone, bare);
    if (turn) assert.notDeepEqual(observed, stone);
    else assert.deepEqual(observed, stone);
  }
});

test("geometry is cached once per accepted session and reading cannot force a sliced throw", () => {
  const calls = [];
  const e = new Engine(null, (method, arg) => {
    calls.push(method);
    if (method === "ground") {
      assert.deepEqual(JSON.parse(arg), { step: 0.5 });
      return JSON.stringify({ on: true, pitch: pitches.court });
    }
    if (arg === "bad") return '{"error":"refused"}';
    return "{}";
  });
  assert.equal(e.ground(), null);
  assert.deepEqual(calls, []);
  e.features = ["ground"];
  e.job = { method: "frame" };
  assert.equal(e.ground(), null);
  assert.deepEqual(calls, []);
  e.job = null;
  const court = e.ground();
  assert.equal(e.ground(), court);
  e.callText("restore", "bad");
  assert.equal(e.ground(), court);
  for (const method of [
    "new",
    "restore",
    "restorePractice",
    "replayLoad",
    "replayBack",
    "replayRewind",
    "useTune",
    "setSurface",
    "reset",
  ]) {
    const prior = e.ground();
    e.callText(method);
    assert.notEqual(e.ground(), prior);
  }
  const prior = e.ground({});
  e.rebuild({ use: false });
  assert.equal(e.ground({}), prior);
  e.rebuild({ use: true });
  assert.notEqual(e.ground({}), prior);
  e.features = [];
  assert.equal(e.ground(), null);
});

test("grass changes once at the committed view, including equal revisions on rewind or restore", () => {
  let depth = 0,
    reads = 0;
  const e = new Engine(null, (method) => {
    if (method === "ground") {
      reads++;
      return JSON.stringify({ on: true, pitch: { depth } });
    }
    return "{}";
  });
  e.features = ["ground"];
  const g = Object.create(Game.prototype);
  g.engine = e;
  let rendered;
  g.stage = {
    id: "day",
    use() {},
    draw(ctx, view, camera, scene) {
      rendered = scene.pitch;
    },
  };
  g.adoptView({ scene: "day" });
  const fresh = g.pitch;
  g.world(null, {});
  assert.equal(rendered, fresh, "the ordinary Park descriptor may omit scene");
  assert.equal(g.pitchForScene("night"), undefined);
  assert.equal(e.ground({}), fresh);
  assert.equal(reads, 1);
  e.job = { method: "frame" };
  depth = 4;
  assert.equal(e.ground({ groundRevision: 12 }), fresh);
  e.job = null;
  // The engine has finished computing, but the old view is still playing.
  g.world(null, {});
  assert.equal(rendered, fresh);
  assert.equal(e.ground({}), fresh);
  g.adoptView({ scene: "day", groundRevision: 12 });
  g.world(null, {});
  const worn = g.pitch;
  assert.equal(rendered, worn);
  assert.equal(worn.depth, 4);
  assert.equal(e.ground({ groundRevision: 12 }), worn);
  assert.equal(reads, 2);
  for (const method of ["replayBack", "replayRewind", "restore"]) {
    depth++;
    e.callText(method);
    assert.equal(e.ground({ groundRevision: 12 }).depth, depth);
  }
  e.callText("reset");
  depth = 0;
  assert.equal(e.ground({}).depth, 0);
  assert.equal(reads, 6);
});

test("query picks only from the running engine's scene choices", () => {
  const old = [
    [
      "scene",
      "Scene",
      [
        ["day", "Park"],
        ["minnesota", "Minnesota"],
      ],
    ],
  ];
  const modern = [
    [
      "scene",
      "Scene",
      [
        ["day", "Park"],
        ["snow", "Snow"],
        ["court", "Court"],
        ["mars", "Mars"],
      ],
    ],
  ];
  assert.equal(sceneFromQuery("?scene=mars", old), null);
  assert.equal(sceneFromQuery("?scene=minnesota", old), "minnesota");
  assert.equal(sceneFromQuery("?scene=minnesota", modern), null);
  assert.equal(sceneFromQuery("?scene=mars", modern), "mars");
});

test("the minimap turns the painted court halves and the seeded rock with each player's frame", () => {
  const rect = { x: 0, y: 0, width: 160, height: 260 },
    g = minimapGeometry(rect, false);
  const cv = createCanvas(rect.width, rect.height),
    ctx = cv.getContext("2d");
  const pixel = (x, y) => {
    const pt = toMap(g, x, y);
    return [
      ...ctx.getImageData(Math.round(pt[0]), Math.round(pt[1]), 1, 1).data,
    ].slice(0, 3);
  };
  const map = (pitch, side) => {
    const stage = new Stage({ reduced: true });
    stage.use(pitch.scene);
    drawMinimap(ctx, rect, {
      surface: pitch.surface,
      mapPaint: stage.look.mapPaint,
      terrain: terrainView(pitch, side),
    });
  };
  const r = pitches.mars.obstacles.find((o) => o.id === "rock4");
  for (const side of ["A", "B"]) {
    map(pitches.mars, side);
    const turned = side === "B";
    assert.deepEqual(
      pixel(turned ? -r.x : r.x, turned ? 8 - r.y : r.y),
      [101, 67, 55],
    );
    assert.deepEqual(
      pixel(turned ? r.x : -r.x, turned ? r.y : 8 - r.y),
      [190, 113, 81],
    );
    map(pitches.court, side);
    assert.deepEqual(pixel(0, 2), turned ? [45, 99, 131] : [37, 130, 127]);
    assert.deepEqual(pixel(0, 6), turned ? [37, 130, 127] : [45, 99, 131]);
  }
  drawMinimap(ctx, rect, { surface: "grass" });
  assert.deepEqual(pixel(0, 2), [95, 164, 60]);
});
