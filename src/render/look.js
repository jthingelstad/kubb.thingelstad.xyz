// How the game looks, served (kubb-engine docs/SESSION.md "Look", engine 1.13.12; the
// owner, 2026-12-08: "judiciously move those static definition items into data that we
// serve"). The site serves the newest engine's look at /look.json (tools/look.mjs writes
// it, with the web's own recolouring, src/render/look-over.json). The renderer's
// engine-made tables, the painted sets (palette.js SETS) and the three outdoor grounds
// (BEACH, MINNESOTA and TOURNAMENT's ground), are made from that same look at build time
// (tools/render-paints.mjs), and at start the page lays the served look over them
// (takeServedLook): the engine checks it (look.apply), and only a look it takes changes
// them. Anything else (no file, offline, not JSON, refused) keeps the tables the build
// made. The rest of the renderer's colours are still its own (palette.js).
//
//   paintedSets({ order, names, sets })   the painted sets as SETS has them
//   sceneGrounds({ scenes })              the three grounds as scene-grounds.json has them
//   useLook(look)                         lays a whole look (look.doc) over SETS and the grounds
//   takeServedLook({ engine, fetch })     fetch /look.json, give it to the engine, use it
import GROUND_TABLES from "./scene-grounds.json" with { type: "json" };
import SET_TABLES from "./painted-sets.json" with { type: "json" };

export const LOOK_PATH = "/look.json";
// the most text the engine reads (look.TEXT_MAX)
export const LOOK_MAX = 64 * 1024;

const color = (rgb) => "#" + rgb.toString(16).padStart(6, "0");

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

// The three outdoor ground palettes the web draws directly from the engine.
export const GROUND_SCENES = ["beach", "snow", "tournament"];

function sceneGround(scene, ground) {
  const fields = [
    "pitch",
    ...(scene === "tournament" ? ["stripe"] : []),
    "rough",
    "speck",
    "sky",
    "haze",
    "line",
  ];
  return Object.fromEntries(fields.map((f) => [f, color(ground[f])]));
}

export function sceneGrounds({ scenes }) {
  return Object.fromEntries(
    GROUND_SCENES.map((s) => [s, sceneGround(s, scenes[s].ground)]),
  );
}

// Bumped each time a look changes a colour the renderer holds, for a drawing cached from
// those tables to be made again (terrain.js's palettes; Codex on #302).
export let lookRevision = 0;

function replace(into, from) {
  if (JSON.stringify(into) === JSON.stringify(from)) return false;
  for (const k of Object.keys(into)) delete into[k];
  Object.assign(into, from);
  return true;
}

// A whole look (the engine's look.doc) laid over the tables the renderer reads, in place
// (palette.js and the scenes hold these very objects). A set or scene the look does not
// have keeps what it had. Returns the look's hash.
export function useLook(look, sets = SET_TABLES, grounds = GROUND_TABLES) {
  let changed = false;
  for (const [id, set] of Object.entries(sets)) {
    if (set && look.sets?.[id])
      changed = replace(set, paintedSet(set.name, look.sets[id])) || changed;
  }
  for (const scene of GROUND_SCENES) {
    const g = look.scenes?.[scene]?.ground;
    if (g && grounds[scene])
      changed = replace(grounds[scene], sceneGround(scene, g)) || changed;
  }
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
