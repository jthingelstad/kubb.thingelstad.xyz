// The king on a player card (accounts, Throwing Wood 2.1; the plan's "The player card",
// Jamie, 2026-12-08): one of the nine scene kings, picked from tiles laid out as the
// Scene tiles are (src/ui/scene-tiles.js, docs/SYSTEM.md "Scene tiles"). The kings are
// the engine's scenes, its Scene row (pitch.optionRows), so the ids are the ones the
// api checks (`king` is a scene id) and the names are the engine's. Each tile shows the
// king standing on that scene's own ground in that scene's wood (src/render/palette.js
// PAINTS, the engine's look).
//
// The king's adornment (badges, Throwing Wood 2.1; Jamie, 2026-12-08, option c): every
// badge level earned counts one, and at 10, 30 and 60 the king gains a step, the engine's
// badges.adornment. Each step has a simple mark here (drawAdornment): 1 a band on the
// crown, 2 a cape behind the king, 3 the crown in gold. The seam: the art is Jamie's to
// approve once drawn, and it replaces drawAdornment alone. A guest's king and a bot's are
// never adorned (the caller passes 0).
//
//   const k = kingPicker({ choices, value, onPick, adorn })   choices: [[id, name], ...]
//   k.el, k.value(), k.set(id)
import { sceneTiles } from "./scene-tiles.js";
import { PAINTS, INK, WOOD } from "../render/palette.js";

// The ground and the wood each scene's king stands in, from the scene's own paint.
export function kingColours(id) {
  const p = PAINTS[id] ?? {};
  // a scene's own table holds its ground where the scene draws its own (Beach's
  // `beach`, Snow's `minnesota`, the Tournament's `tournament`)
  const own = p.beach ?? p.minnesota ?? p.tournament ?? null;
  const ground =
    p.ground?.pitch ??
    own?.ground?.pitch ??
    p.night?.grounds?.grass?.pitch ??
    (id === "neon" ? "#02060c" : null) ??
    (id === "bw" ? "#ffffff" : null) ??
    PAINTS.day.ground.pitch;
  const sky =
    p.ground?.sky ??
    own?.ground?.sky ??
    p.night?.sky?.mid ??
    (id === "neon" ? "#000000" : null) ??
    (id === "bw" ? "#ffffff" : PAINTS.day.ground.sky);
  const wood = p.paint?.wood ?? WOOD;
  const mark =
    p.paint?.kingMark ??
    p.night?.kingMark ??
    p.neon?.kingMark ??
    PAINTS.day.paint.kingMark;
  return {
    ground,
    sky,
    light: id === "bw" ? "#ffffff" : wood.light,
    shade: id === "bw" ? "#d9d9d9" : wood.shade,
    top: id === "bw" ? "#ffffff" : wood.top,
    mark: id === "bw" ? INK : mark,
  };
}

// The adornment's colours, for the simple marks (the seam above).
export const ADORN = Object.freeze({
  band: "#e8b923",
  cape: "#7c3aed",
  gold: "#f2c230",
});

// A king, front on, on the scene's ground: the block with its crown's notches, its
// collar, in ink outlines as the woodcut pieces are drawn. `adorn` 0 to 3: the badges'
// adornment step (drawAdornment).
export function drawKing(canvas, id, { adorn = 0 } = {}) {
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return false;
  const W = canvas.width;
  const H = canvas.height;
  const c = kingColours(id);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = c.sky;
  ctx.fillRect(0, 0, W, H * 0.62);
  ctx.fillStyle = c.ground;
  ctx.fillRect(0, H * 0.62, W, H * 0.38);
  const kw = W * 0.18;
  const kh = H * 0.66;
  const x = (W - kw) / 2;
  const base = H * 0.86;
  const y = base - kh;
  const notch = kw / 3;
  ctx.lineWidth = Math.max(2, W / 64);
  ctx.strokeStyle = INK;
  ctx.lineJoin = "round";
  const step = Number.isInteger(adorn) ? Math.max(0, Math.min(3, adorn)) : 0;
  // the cape goes behind the king
  if (step >= 2) {
    ctx.fillStyle = ADORN.cape;
    ctx.beginPath();
    ctx.moveTo(x - kw * 0.1, y + kh * 0.3);
    ctx.lineTo(x - kw * 0.55, base);
    ctx.lineTo(x + kw * 1.55, base);
    ctx.lineTo(x + kw * 1.1, y + kh * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // the shadow, then the body with its crown
  ctx.fillStyle = "rgba(22, 19, 15, 0.35)";
  ctx.beginPath();
  ctx.ellipse(W / 2 + kw * 0.3, base, kw * 0.9, H * 0.04, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x, y + notch * 0.6);
  ctx.lineTo(x + notch * 0.5, y);
  ctx.lineTo(x + notch, y + notch * 0.6);
  ctx.lineTo(x + notch * 1.5, y);
  ctx.lineTo(x + notch * 2, y + notch * 0.6);
  ctx.lineTo(x + notch * 2.5, y);
  ctx.lineTo(x + kw, y + notch * 0.6);
  ctx.lineTo(x + kw, base);
  ctx.closePath();
  ctx.fillStyle = step >= 3 ? ADORN.gold : c.light;
  ctx.fill();
  ctx.fillStyle = c.shade;
  ctx.fillRect(x + kw * 0.66, y + notch * 0.6, kw * 0.34, kh - notch * 0.6);
  ctx.stroke();
  // the collar
  ctx.fillStyle = c.mark;
  ctx.fillRect(x, y + kh * 0.26, kw, kh * 0.07);
  ctx.strokeRect(x, y + kh * 0.26, kw, kh * 0.07);
  // the band on the crown, from the first step
  if (step >= 1) {
    ctx.fillStyle = ADORN.band;
    ctx.fillRect(x, y + notch * 0.7, kw, kh * 0.06);
    ctx.strokeRect(x, y + notch * 0.7, kw, kh * 0.06);
  }
  return true;
}

export function kingPicker({
  choices,
  value = null,
  onPick = null,
  adorn = 0,
}) {
  return sceneTiles({
    choices,
    value,
    onPick,
    allowUnselected: true,
    test: "king-tile",
    dataKey: "king",
    paint: (canvas, id) => drawKing(canvas, id, { adorn }),
  });
}

// The engine's nine scenes as [id, name] pairs: its Scene row (pitch.optionRows), the
// same list the solo card's tiles show. engine: the page's Engine (src/engine/index.js).
export function kingChoices(engine) {
  const rows = engine.call("pitch.optionRows", { scene: "day" }).value?.rows;
  const scene = rows?.find((r) => r[0] === "scene");
  return Array.isArray(scene?.[2]) ? scene[2] : [];
}
