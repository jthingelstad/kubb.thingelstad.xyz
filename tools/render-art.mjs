// The avatars and badge icons (2.1.2; the owner, 2026-12-09: "renders of the engine's
// own pieces and scenes", nothing drawn by hand). Each picture is a few of the engine's
// pieces posed on a scene's own ground, filmed by the engine's camera and drawn by the
// game's renderer (src/render/world.js through Stage, the reel's path on
// @napi-rs/canvas): the pieces, sets and paint are the newest carried engine's
// (`wood.piece`, `wood.sets`, `wood.palette` as the renderer takes them), the camera is
// the engine's core/camera (`lookAt`, then `fit` to the pieces), and the scenes and
// badges are the engine's lists. What to draw is data, tools/art/art.json; the only
// colours of this tool's own are the rings round each picture (art.json `rings`, the
// boards' level tones).
//
//   npm run art            draw every picture at every size into public/art/ and write
//                          public/art/manifest.json
//   npm run art -- --check (in `npm run check`) fail when a committed picture differs
//                          from its manifest hash, or when a fresh drawing of any
//                          picture differs from the one the manifest records
//   node tools/render-art.mjs --sheet <file.png>   a contact sheet: every picture at
//                          128 and 32 px
//
// "A fresh drawing" is the list of every call the drawing makes on its canvas, with its
// arguments rounded (as tests/render/scene-day.test.mjs pins the day), hashed: the same
// on every machine, where the PNG's bytes may differ by a rounding between two builds
// of the canvas library. A change to the engine's pieces, a scene's paint, the camera
// or the renderer moves it, and the check says to run `npm run art`.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { format } from "prettier";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";
import { Stage } from "../src/render/scenes.js";
import { setSpriteMaker } from "../src/render/glow.js";
import { SIZES as PIECE_SIZES } from "../src/render/world.js";
import { servedList, stepsOf } from "../src/badges/served.js";
import { badgesOver } from "./badges-list.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ART_DIR = path.join(root, "public", "art");
export const DATA = path.join(root, "tools", "art", "art.json");
export const SIZES = [64, 128, 256, 512];
// every picture at 128 and 32 px, for looking at the set (written by npm run art)
export const SHEET = path.join(root, "docs", "art", "contact-sheet.png");

// ---------- poses ----------

const rad = (d) => (d * Math.PI) / 180;
const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
const rotate = (q, v) => {
  const p = qmul(qmul(q, [0, ...v]), [q[0], -q[1], -q[2], -q[3]]);
  return [p[1], p[2], p[3]];
};

// A piece's pose from art.json: { kind, x, y, yaw?, tilt?, dir?, lift?, team? }.
// yaw turns it about the vertical (degrees); tilt tips it over toward the compass
// direction dir (degrees, 0 = +x, 90 = +y: toward Team B's baseline), 90 lying; it
// stands on its lowest corner, lifted lift metres (a baton in the air). Returns the
// renderer's item and the eight corners of its box (for the camera's fit).
export function poseItem(p, i) {
  const h = PIECE_SIZES[p.kind];
  if (!h) throw new Error(`art: no piece "${p.kind}"`);
  const yaw = [
    Math.cos(rad(p.yaw ?? 0) / 2),
    0,
    0,
    Math.sin(rad(p.yaw ?? 0) / 2),
  ];
  const d = rad(p.dir ?? 0);
  const t = rad(p.tilt ?? 0) / 2;
  // the axis z x dir tips the top toward dir
  const tip = [
    Math.cos(t),
    -Math.sin(d) * Math.sin(t),
    Math.cos(d) * Math.sin(t),
    0,
  ];
  let q = qmul(tip, yaw);
  const n = Math.hypot(...q);
  q = q.map((v) => v / n);
  const local = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1])
        local.push(rotate(q, [sx * h[0], sy * h[1], sz * h[2]]));
  const z = -Math.min(...local.map((c) => c[2])) + (p.lift ?? 0);
  const item = {
    id: p.id ?? `${p.kind}${i + 1}`,
    kind: p.kind,
    x: p.x,
    y: p.y,
    z,
    qw: q[0],
    qx: q[1],
    qy: q[2],
    qz: q[3],
    ...(p.team ? { team: p.team } : {}),
    ...(p.kind !== "baton" && (p.tilt ?? 0) >= 45 ? { toppled: true } : {}),
  };
  const corners = local.map((c) => [c[0] + p.x, c[1] + p.y, c[2] + z]);
  return { item, corners };
}

// ---------- the engine ----------

// One engine for a run: the newest carried, as the build bundles it.
// ART_ENGINE names another engine folder, for a trial before a sync; the check and
// the committed art use the newest carried.
export async function openEngine(
  sources = bundleLua(process.env.ART_ENGINE || undefined),
) {
  const engine = await Engine.create({ sources });
  const lua = (code) => engine.lua.doString(code);
  // read once, while the engine's globals are open: the scenes, and the camera as a
  // function of JSON text (a closure keeps the engine's tw after a session starts)
  const scenes = JSON.parse(
    await lua(
      "local o = {} for i, e in ipairs(tw.scenes.list) do o[i] = { id = e.id, name = e.name } end return tw.web.json.encode(o)",
    ),
  );
  const camera = await lua(`local json, cam = tw.web.json, tw.camera
    return function(text)
      local a = json.decode(text)
      local c = cam.lookAt(cam.new(), a.eye[1], a.eye[2], a.eye[3], a.at[1], a.at[2], a.at[3])
      cam.fit(c, a.points, a.box)
      return json.encode(c)
    end`);
  const badges = engine.call("badges.list");
  return { engine, camera, scenes, badges, version: engine.version };
}

// The engine's camera (core/camera): from eye to at with a level horizon, its lens and
// principal point fitted so every point falls inside box (frame px), centred.
function engineCamera(E, eye, at, points, box) {
  return JSON.parse(E.camera(JSON.stringify({ eye, at, points, box })));
}

// A scene's ground and the surface and set it decides (a match on it, as the reel
// opens one), fetched once a run.
async function sceneGround(E, id, cache) {
  if (!cache.has(id)) {
    E.engine.newMatch({ scene: id });
    E.engine.pitchGround = undefined;
    const v = E.engine.view();
    if (v.scene !== id) throw new Error(`art: the engine has no scene "${id}"`);
    cache.set(id, { surface: v.surface, set: v.set, pitch: E.engine.ground() });
  }
  return cache.get(id);
}

// ---------- the pictures ----------

// Everything drawn, in the order the manifest lists it: { group, id, scene, pieces,
// camera, ring, meta }.
export function pictures(data, E, over = badgesOver()) {
  const sceneIds = E.scenes.map((s) => s.id);
  const out = [];
  for (const a of data.avatars) {
    if (!sceneIds.includes(a.scene))
      throw new Error(`art: avatar ${a.id}: no scene ${a.scene}`);
    out.push({
      group: "avatars",
      id: a.id,
      scene: a.scene,
      shot: data.shots[a.shot],
      ring: data.rings.avatar,
      meta: {
        scene: a.scene,
        piece: a.piece,
        ...(a.team ? { team: a.team } : {}),
      },
    });
  }
  // a bot's avatar at each level (Jamie, 2026-12-10: bots are "<Level> Bot", shown beside
  // their name like a player's avatar): the bot shot in the level's scene, in the level's
  // ring, so a bot never looks like a profile's avatar
  for (const [level, scene] of Object.entries(data.levelScenes)) {
    if (!data.bots) break;
    if (!sceneIds.includes(scene))
      throw new Error(`art: bot ${level}: no scene ${scene}`);
    out.push({
      group: "bots",
      id: `bot-${level}`,
      scene,
      shot: data.shots[data.bots.shot],
      ring: data.rings[level],
      meta: { level, scene },
    });
  }
  // the engine's badges and the served ones (src/badges/badges-over.json), each at
  // every level it has: a one-level badge ("one") in its own scene and ring
  const all = servedList(E.badges, over).badges;
  const want = all.map((b) => b.id);
  const have = Object.keys(data.badges);
  const missing = want.filter((id) => !have.includes(id));
  const extra = have.filter((id) => !want.includes(id));
  if (missing.length || extra.length)
    throw new Error(
      `art: tools/art/art.json's badges must be the engine's (${E.version}) and the over file's: ` +
        [
          missing.length && `missing ${missing.join(", ")}`,
          extra.length && `not listed ${extra.join(", ")}`,
        ]
          .filter(Boolean)
          .join("; "),
    );
  for (const b of all) {
    const spec = data.badges[b.id];
    for (const level of stepsOf(b)) {
      const shot = spec[level] ?? spec.shot;
      const scene = spec.scene ?? data.levelScenes[level];
      if (!sceneIds.includes(scene))
        throw new Error(`art: badge ${b.id}: no scene for ${level}`);
      out.push({
        group: "badges",
        id: `${b.id}-${level}`,
        scene,
        shot: typeof shot === "string" ? data.shots[shot] : shot,
        ring: data.rings[level],
        meta: {
          badge: b.id,
          family: b.family,
          level,
          scene,
        },
      });
    }
  }
  for (const p of out) if (!p.shot) throw new Error(`art: ${p.id} has no shot`);
  return out;
}

// The frame a square canvas of side S shows is 400 frame px across, centred on the
// core camera's principal point (200, 120): the picture's circle is radius 200.
const CX = 200,
  CY = 120,
  R = 200;

// Draw one picture on ctx (a canvas, or the recorder) at S px square: the scene's
// ground and pieces clipped to a circle, then its ring (the ring's tone, and a thin ink
// edge outside it).
export async function drawPicture(ctx, S, pic, E, cache, stages) {
  const g = await sceneGround(E, pic.scene, cache);
  const posed = pic.shot.pieces.map(poseItem);
  const items = posed.map((p) => p.item);
  const points = posed.flatMap((p) => p.corners);
  const c = pic.shot.camera;
  const mid = c.at ?? centre(points);
  const el = rad(c.elevation),
    az = rad(c.azimuth);
  const dist = c.distance ?? 3;
  const eye = [
    mid[0] + dist * Math.cos(el) * Math.cos(az),
    mid[1] + dist * Math.cos(el) * Math.sin(az),
    mid[2] + dist * Math.sin(el),
  ];
  const ringW = pic.ring.width * R;
  const inner = R - ringW;
  const half = inner * (c.fill ?? 0.62);
  const box = {
    left: CX - half,
    top: CY - half,
    right: CX + half,
    bottom: CY + half,
  };
  const camera = engineCamera(E, eye, mid, points, box);
  if (!stages.has(pic.scene)) {
    const st = new Stage({ reduced: true });
    st.use(pic.scene);
    stages.set(pic.scene, st);
  }
  const stage = stages.get(pic.scene);
  const k = S / (2 * R);
  // frame px to canvas px: x' = k x, y' = k (y - CY + R)
  const fx = (x) => k * x,
    fy = (y) => k * (y - CY + R);
  ctx.save();
  ctx.beginPath();
  ctx.arc(fx(CX), fy(CY), k * inner, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  stage.draw(
    ctx,
    { width: S, height: S, dpr: 1 },
    camera,
    { surface: g.surface, set: g.set, pitch: g.pitch, pitchFrame: "A", items },
    0,
  );
  ctx.restore();
  // the ring, and the ink edge outside it
  const edge = pic.ring.edge * R;
  ctx.save();
  ctx.beginPath();
  ctx.arc(fx(CX), fy(CY), k * (inner + ringW / 2), 0, Math.PI * 2);
  ctx.lineWidth = k * ringW;
  ctx.strokeStyle = pic.ring.tone;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(fx(CX), fy(CY), k * (R - edge / 2), 0, Math.PI * 2);
  ctx.lineWidth = Math.max(1, k * edge);
  ctx.strokeStyle = pic.ring.ink;
  ctx.stroke();
  if (pic.ring.innerEdge) {
    ctx.beginPath();
    ctx.arc(fx(CX), fy(CY), k * inner, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, k * pic.ring.innerEdge * R);
    ctx.strokeStyle = pic.ring.ink;
    ctx.stroke();
  }
  ctx.restore();
}

function centre(points) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]);
      hi[i] = Math.max(hi[i], p[i]);
    }
  return lo.map((v, i) => (v + hi[i]) / 2);
}

// ---------- the recorder (a drawing's hash) ----------

export function recorder() {
  const log = [];
  const num = (v) =>
    typeof v === "number" ? (Math.round(v * 1e3) / 1e3).toString() : v;
  const fmt = (args) =>
    args
      .map((a) =>
        Array.isArray(a)
          ? "[" + a.map(num).join(",") + "]"
          : a && typeof a === "object"
            ? (a.__rec ?? "{obj}")
            : String(num(a)),
      )
      .join(",");
  const made = (name, args) => {
    const id = `${name}#${log.length}`;
    log.push(`${id}(${fmt(args)})`);
    return new Proxy(
      { __rec: id },
      {
        get(t, key) {
          if (key === "__rec") return t.__rec;
          return (...a) => log.push(`${id}.${String(key)}(${fmt(a)})`);
        },
      },
    );
  };
  // a sprite canvas (glow.js): its own recording context
  const canvas = (w, h) => {
    const id = `canvas#${log.length}`;
    log.push(`${id}(${w},${h})`);
    return { __rec: id, width: w, height: h, getContext: () => ctxFor(id) };
  };
  const ctxFor = (prefix) =>
    new Proxy(
      {},
      {
        get(_, key) {
          if (key === "canvas") return { width: 0, height: 0 };
          if (
            [
              "createLinearGradient",
              "createRadialGradient",
              "createPattern",
            ].includes(key)
          )
            return (...a) => made(`${prefix}.${key}`, a);
          if (key === "measureText")
            return (s) => ({ width: String(s).length });
          if (key === "getTransform")
            return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
          return (...a) => {
            log.push(`${prefix}.${String(key)}(${fmt(a)})`);
          };
        },
        set(_, key, value) {
          log.push(
            `${prefix}.${String(key)}=${typeof value === "object" ? value?.__rec : num(value)}`,
          );
          return true;
        },
      },
    );
  return { ctx: ctxFor("ctx"), canvas, log };
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// A picture's drawing hash: every call at 512 px.
async function drawingHash(pic, E, cache) {
  const rec = recorder();
  setSpriteMaker(rec.canvas);
  try {
    await drawPicture(rec.ctx, 512, pic, E, cache, new Map());
  } finally {
    setSpriteMaker((w, h) => createCanvas(w, h));
  }
  return sha256(rec.log.join("\n"));
}

// ---------- the run ----------

const GROUPS = ["avatars", "bots", "badges"];
export const fileOf = (pic, size) => `${pic.group}/${pic.id}-${size}.png`;

// The web's own short list of the pictures (src/ui/art.js reads it): the ids and what
// each shows, without the manifest's hashes. Written beside the manifest, checked with it.
export const LIST = path.join(root, "src", "ui", "art-list.json");
export function artList(manifest) {
  return {
    engine: manifest.engine,
    sizes: manifest.sizes,
    avatars: manifest.avatars.map(({ id, scene, piece, team }) =>
      team ? { id, scene, piece, team } : { id, scene, piece },
    ),
    bots: (manifest.bots ?? []).map((b) => b.id),
    badges: manifest.badges.map((b) => b.id),
  };
}
const listText = (manifest) =>
  format(JSON.stringify(artList(manifest)), { parser: "json" });

export async function renderAll({ write = true } = {}) {
  const data = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const E = await openEngine();
  const pics = pictures(data, E);
  const cache = new Map();
  setSpriteMaker((w, h) => createCanvas(w, h));
  const manifest = {
    engine: E.version,
    sizes: SIZES,
    rings: Object.fromEntries(
      Object.entries(data.rings).map(([k, r]) => [
        k,
        { tone: r.tone, ink: r.ink },
      ]),
    ),
    avatars: [],
    bots: [],
    badges: [],
  };
  const pngs = new Map();
  for (const pic of pics) {
    const entry = {
      id: pic.id,
      ...pic.meta,
      drawing: await drawingHash(pic, E, cache),
      files: {},
    };
    for (const S of SIZES) {
      const cv = createCanvas(S, S);
      await drawPicture(cv.getContext("2d"), S, pic, E, cache, new Map());
      const png = cv.toBuffer("image/png");
      const file = fileOf(pic, S);
      pngs.set(file, png);
      entry.files[S] = { path: file, sha256: sha256(png) };
    }
    manifest[pic.group].push(entry);
  }
  if (write) {
    for (const g of GROUPS) {
      const dir = path.join(ART_DIR, g);
      fs.mkdirSync(dir, { recursive: true });
      for (const f of fs.readdirSync(dir))
        if (f.endsWith(".png")) fs.rmSync(path.join(dir, f));
    }
    for (const [file, png] of pngs)
      fs.writeFileSync(path.join(ART_DIR, file), png);
    fs.writeFileSync(
      path.join(ART_DIR, "manifest.json"),
      await format(JSON.stringify(manifest), { parser: "json" }),
    );
    fs.writeFileSync(LIST, await listText(manifest));
    await contactSheet(SHEET);
  }
  return { manifest, pngs, pics };
}

// The check: the committed files against the manifest, and a fresh drawing of every
// picture against the manifest's. Returns a list of problems (empty: all good).
export async function checkArt() {
  const problems = [];
  const mfile = path.join(ART_DIR, "manifest.json");
  if (!fs.existsSync(mfile))
    return ["public/art/manifest.json is missing: run npm run art"];
  const manifest = JSON.parse(fs.readFileSync(mfile, "utf8"));
  const data = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const E = await openEngine();
  if (manifest.engine !== E.version)
    problems.push(
      `the art was drawn on engine ${manifest.engine}, the newest carried is ${E.version}`,
    );
  const pics = pictures(data, E);
  const listed = new Map(
    [...manifest.avatars, ...(manifest.bots ?? []), ...manifest.badges].map(
      (e) => [e.id, e],
    ),
  );
  const cache = new Map();
  const files = new Set();
  for (const pic of pics) {
    const entry = listed.get(pic.id);
    if (!entry) {
      problems.push(`${pic.id}: not in the manifest`);
      continue;
    }
    listed.delete(pic.id);
    if ((await drawingHash(pic, E, cache)) !== entry.drawing)
      problems.push(
        `${pic.id}: a fresh drawing differs from the committed one`,
      );
    for (const S of SIZES) {
      const f = entry.files?.[S];
      const want = fileOf(pic, S);
      if (!f || f.path !== want) {
        problems.push(`${pic.id}: no ${S} px file in the manifest`);
        continue;
      }
      files.add(want);
      const abs = path.join(ART_DIR, want);
      if (!fs.existsSync(abs)) problems.push(`${want}: missing`);
      else if (sha256(fs.readFileSync(abs)) !== f.sha256)
        problems.push(`${want}: differs from its manifest hash`);
    }
  }
  for (const id of listed.keys())
    problems.push(`${id}: in the manifest but not in tools/art/art.json`);
  for (const g of GROUPS) {
    const dir = path.join(ART_DIR, g);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir))
      if (!files.has(`${g}/${f}`))
        problems.push(`public/art/${g}/${f}: not in the manifest`);
  }
  if (
    !fs.existsSync(LIST) ||
    fs.readFileSync(LIST, "utf8") !== (await listText(manifest))
  )
    problems.push(
      "src/ui/art-list.json differs from the manifest: run npm run art",
    );
  return problems;
}

// A contact sheet: every picture at 128 px and again at 32 px, on the site's paper.
export async function contactSheet(out) {
  const data = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const E = await openEngine();
  const pics = pictures(data, E);
  const cache = new Map();
  setSpriteMaker((w, h) => createCanvas(w, h));
  const cols = 9;
  const big = 128,
    small = 32,
    pad = 8;
  const cell = big + pad;
  const rows = (list) => Math.ceil(list.length / cols);
  const av = pics.filter((p) => p.group !== "badges"); // avatars, then bots
  const bd = pics.filter((p) => p.group === "badges");
  // badges: one row per badge, its levels (three, or one) at 128, then at 32
  const byBadge = [];
  for (const p of bd) {
    const last = byBadge[byBadge.length - 1];
    if (last && last[0].meta.badge === p.meta.badge) last.push(p);
    else byBadge.push([p]);
  }
  const bRows = byBadge.length;
  const W = Math.max(cols * cell, 3 * cell + 3 * (small + pad) + 260) + pad;
  const H =
    pad + rows(av) * cell + rows(av) * (small + pad) + 24 + bRows * cell + pad;
  const cv = createCanvas(W, H);
  const ctx = cv.getContext("2d");
  ctx.fillStyle = data.sheet.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = data.sheet.ink;
  ctx.font = "14px sans-serif";
  const one = async (pic, S) => {
    const c = createCanvas(S, S);
    await drawPicture(c.getContext("2d"), S, pic, E, cache, new Map());
    return c;
  };
  let y = pad;
  for (let i = 0; i < av.length; i++)
    ctx.drawImage(
      await one(av[i], big),
      pad + (i % cols) * cell,
      y + Math.floor(i / cols) * cell,
    );
  y += rows(av) * cell;
  for (let i = 0; i < av.length; i++)
    ctx.drawImage(
      await one(av[i], small),
      pad + (i % cols) * (small + pad),
      y + Math.floor(i / cols) * (small + pad),
    );
  y += rows(av) * (small + pad) + 24;
  for (let r = 0; r < bRows; r++) {
    for (let j = 0; j < byBadge[r].length; j++) {
      const pic = byBadge[r][j];
      ctx.drawImage(await one(pic, big), pad + j * cell, y);
      ctx.drawImage(
        await one(pic, small),
        pad + 3 * cell + j * (small + pad),
        y + (big - small) / 2,
      );
    }
    ctx.fillStyle = data.sheet.ink;
    ctx.fillText(
      byBadge[r][0].meta.badge,
      pad + 3 * cell + 3 * (small + pad) + 8,
      y + big / 2 + 5,
    );
    y += cell;
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, cv.toBuffer("image/png"));
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const args = process.argv.slice(2);
  const close = (E) => E?.engine?.lua?.global?.close?.();
  if (args.includes("--check")) {
    const problems = await checkArt();
    if (problems.length) {
      console.error(
        `art: ${problems.length} problem(s); run npm run art and commit public/art/\n  ${problems.slice(0, 40).join("\n  ")}`,
      );
      process.exit(1);
    }
    console.log("art: every picture matches its manifest and a fresh drawing");
  } else if (args.includes("--sheet")) {
    const out = args[args.indexOf("--sheet") + 1];
    await contactSheet(out);
    console.log(`Wrote ${out}`);
  } else {
    const { manifest } = await renderAll();
    console.log(
      `Wrote ${manifest.avatars.length} avatars and ${manifest.badges.length} badges at ${SIZES.join(", ")} px to public/art/ (engine ${manifest.engine})`,
    );
  }
  void close;
  process.exit(0);
}
