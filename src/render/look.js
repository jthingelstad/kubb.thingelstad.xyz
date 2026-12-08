// How the game looks, served (kubb-engine docs/SESSION.md "Look", engine 1.13.12; the
// owner, 2026-12-08: "judiciously move those static definition items into data that we
// serve"). The site serves the newest engine's look at /look.json (tools/look.mjs writes
// it, with the web's own recolouring, src/render/look-over.json). The renderer's
// engine-made tables are made from that same look at build time (tools/render-paints.mjs):
// the painted sets (palette.js SETS, painted-sets.json) and, since engine 1.13.13, every
// scene's colours (scene-paints.json: each scene's ground and the pieces' paint, and
// palette.js's PARK, BEACH, MINNESOTA, TOURNAMENT, NIGHT and NEON, woods.js's WOODS and
// arena.js's ARENA, in the shapes the renderer reads). At start the page lays the served
// look over them (takeServedLook): the engine checks it (look.apply), and only a look it
// takes changes them. Anything else (no file, offline, not JSON, refused) keeps the tables
// the build made. What is still the renderer's own: the controls' skins (palette.js),
// GROUND's sand and snow (the minimap's), Black & White (one bit), and the colours the
// scenes' drawing code writes in place (docs/RENDER.md "Palette").
//
//   paintedSets({ order, names, sets })   the painted sets as SETS has them
//   scenePaints({ scenes })               the scenes' colours as scene-paints.json has them
//   useLook(look)                         lays a whole look (look.doc) over SETS and the scenes
//   takeServedLook({ engine, fetch })     fetch /look.json, give it to the engine, use it
import PAINT_TABLES from "./scene-paints.json" with { type: "json" };
import SET_TABLES from "./painted-sets.json" with { type: "json" };

export const LOOK_PATH = "/look.json";
// the most text the engine reads (look.TEXT_MAX)
export const LOOK_MAX = 64 * 1024;

const color = (rgb) => "#" + rgb.toString(16).padStart(6, "0");
const rgba = (rgb, a) =>
  `rgba(${(rgb >> 16) & 255}, ${(rgb >> 8) & 255}, ${rgb & 255}, ${a})`;

function paintedSet(name, set) {
  return {
    name,
    bands: set.bands.map(([from, to, rgb]) => ({
      from,
      to,
      paint: color(rgb),
    })),
    detail: set.detail,
    detailPaint: color(set.detailRgb),
    crown: color(set.head),
    emblem: set.emblem,
    emblemPaint: color(set.emblemRgb),
  };
}

export function paintedSets({ order, names, sets }) {
  const paints = {};
  for (const id of order)
    paints[id] = sets[id] ? paintedSet(names[id], sets[id]) : null;
  return paints;
}

// A table of the engine's colours as the canvas takes them: a colour "#rrggbb", or
// "rgba(r, g, b, a)" where the engine has its <key>Alpha beside it; lists and tables
// alike. Every number in these tables is a colour or an alpha.
const isFraction = (k) => k.endsWith("Alpha") || k === "reflect";
function canvas(t) {
  if (Array.isArray(t)) return t.map(color);
  const out = {};
  for (const [k, v] of Object.entries(t)) {
    if (k.endsWith("Alpha") && k.slice(0, -5) in t) continue;
    if (typeof v === "object") out[k] = canvas(v);
    else if (isFraction(k)) out[k] = v;
    else out[k] = k + "Alpha" in t ? rgba(v, t[k + "Alpha"]) : color(v);
  }
  return out;
}

// A scene's ground: its colours, with Techno's see-through pitch as one rgba; the numbers
// that are not colours (gridEvery, gridAlpha, reflect: a 0 or 1 too) and the flags as they are. A ground
// that has specks of no colour (Techno's) gets clear ones.
function ground(g) {
  const out = {};
  for (const [k, v] of Object.entries(g)) {
    if (k === "pitchAlpha") continue;
    if (k === "pitch" && "pitchAlpha" in g) out[k] = rgba(v, g.pitchAlpha);
    else if (
      typeof v === "number" &&
      Number.isInteger(v) &&
      k !== "gridEvery" &&
      !isFraction(k)
    )
      out[k] = color(v);
    else out[k] = v;
  }
  if (!("speck" in g) && !g.noSpeck) out.speck = "rgba(0, 0, 0, 0)";
  return out;
}

// A scene's paint for the pieces (world.js drawBox, drawKing, drawBaton).
function paint(p) {
  return {
    wood: canvas(p.wood),
    stake: canvas(p.stake),
    ink: color(p.ink),
    kingMark: color(p.kingMark),
  };
}

// Every scene's colours in the shapes the renderer reads them, from a look's scenes.
export function scenePaints({ scenes }) {
  const { day, beach, snow, tournament, night, neon, court, mars } = scenes;
  const own = (sc, extra) => ({
    sky: canvas(sc.sky),
    ground: ground(sc.ground),
    ...canvas(sc.scenery),
    ...extra,
    cone: canvas(sc.cone),
  });
  const { woods, ...nightScenery } = night.scenery;
  const { arena, ...neonScenery } = neon.scenery;
  return {
    day: {
      ground: ground(day.ground),
      paint: paint(day),
      cone: canvas(day.cone),
      park: { sky: canvas(day.sky), ...canvas(day.scenery) },
    },
    beach: { paint: paint(beach), beach: own(beach) },
    snow: { paint: paint(snow), minnesota: own(snow) },
    tournament: { paint: paint(tournament), tournament: own(tournament) },
    night: {
      night: {
        sky: canvas(night.sky),
        ...canvas(nightScenery),
        grounds: { grass: ground(night.ground) },
        glow: canvas(night.wood),
        glowKing: { ...canvas(night.kingWood), mark: color(night.kingMark) },
        stake: canvas(night.stake),
        wood: canvas(night.baton),
        ink: color(night.ink),
      },
      woods: canvas(woods),
    },
    neon: {
      neon: {
        sky: color(neon.ground.sky),
        grounds: { grid: ground(neon.ground) },
        solid: canvas(neon.wood),
        team: canvas(neon.team),
        king: { lit: color(neon.kingMark), dim: color(neon.kingDim) },
        stake: { lit: color(neon.ink) },
        baton: canvas(neon.baton),
        ...canvas(neonScenery),
      },
      arena: canvas(arena),
    },
    court: { ground: ground(court.ground), paint: paint(court) },
    mars: { ground: ground(mars.ground), paint: paint(mars) },
  };
}

// Bumped each time a look changes a colour the renderer holds, for a drawing cached from
// those tables to be made again (terrain.js's palettes, neon.js's lights; Codex on #302).
export let lookRevision = 0;
// A value made from the tables, made again once a served look has changed them.
export function byLook(make) {
  let value,
    at = -1;
  return () => {
    if (at !== lookRevision) {
      value = make();
      at = lookRevision;
    }
    return value;
  };
}

function replace(into, from) {
  if (JSON.stringify(into) === JSON.stringify(from)) return false;
  for (const k of Object.keys(into)) delete into[k];
  Object.assign(into, from);
  return true;
}

// `from` written into `into` in place, table by table, so every table the renderer holds
// stays the object it was (the scenes' modules keep these very objects). Only what `from`
// has is written: a look always has every key. Returns whether anything changed.
function refill(into, from) {
  let changed = false;
  for (const [k, v] of Object.entries(from)) {
    if (v && typeof v === "object" && into[k] && typeof into[k] === "object") {
      if (Array.isArray(v) && v.length !== into[k].length) {
        into[k].splice(0, into[k].length, ...v);
        changed = true;
      } else changed = refill(into[k], v) || changed;
    } else if (into[k] !== v) {
      into[k] = v;
      changed = true;
    }
  }
  return changed;
}

// A whole look (the engine's look.doc) laid over the tables the renderer reads, in place
// (palette.js and the scenes hold these very objects). A set the look does not have keeps
// what it had. Returns the look's hash.
export function useLook(look, sets = SET_TABLES, paints = PAINT_TABLES) {
  let changed = false;
  for (const [id, set] of Object.entries(sets)) {
    if (set && look.sets?.[id])
      changed = replace(set, paintedSet(set.name, look.sets[id])) || changed;
  }
  if (look.scenes) changed = refill(paints, scenePaints(look)) || changed;
  if (changed) lookRevision++;
  return look.hash;
}

// The site's served look, given to the page's newest engine and, when it takes it, drawn.
// Never throws and shows nothing; resolves to the hash in use, or null when the build's
// tables stay. An engine without the call (feature "servedLook") is left as it is.
export async function takeServedLook({
  engine,
  fetch = (...a) => globalThis.fetch(...a),
  url = LOOK_PATH,
  use = useLook,
} = {}) {
  try {
    if (!engine?.call("engineVersion").features?.includes("servedLook"))
      return null;
    const res = await fetch(url, { credentials: "omit" });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > LOOK_MAX) return null;
    const taken = engine.call("look.apply", { look: text });
    if (!taken?.ok) return null;
    return use(engine.call("look.doc"));
  } catch {
    return null;
  }
}
