// Every colour of the renderer, in one place (docs/RENDER.md "Palette").
// Woodcut in color: the Playdate game's ink outlines and hard ink shadows,
// with flat colour where it had white and the 50% checker.
//
// The rest of the client (HUD, cards, lobby) takes its colours from here
// too, so a team or a target is the same colour everywhere.

import PAINTS from "./scene-paints.json" with { type: "json" };
import SETS from "./painted-sets.json" with { type: "json" };

// Every scene's colours, made from the engine's look (src/render/look.js scenePaints; since
// engine 1.13.13): each scene's ground and the pieces' paint, and the scene tables below.
// A served look recolours these objects in place (useLook).
export { PAINTS };

export const INK = "#16130f"; // outlines, shadows, the type's edge: the 1.0 system's one ink (it was #17140f)
export const PAPER = "#fbf6ea"; // plates, the dial's face, the type's fill on ink

// The two teams' accents. Not the sites' colours (#1a5eb6, #b3123f,
// #b5461a, #1d7348): marigold and violet read apart on every ground and from
// each other for most colour-blind players (yellow against purple).
export const TEAM = {
  A: { fill: "#f2b705", deep: "#b98500", text: INK, name: "marigold" },
  B: { fill: "#8e44ad", deep: "#5e2777", text: PAPER, name: "violet" },
};

// The grounds. pitch: the playing area;
// rough: outside the sidelines and past the baselines; sky: above the horizon;
// line: the white field lines; speck: the rough's texture marks.
// grass is Park's, the engine's (PAINTS.day.ground); sand and snow are the web's own,
// drawn only by the minimap of a scene with the day's controls (Beach, Snow).
export const GROUND = {
  grass: PAINTS.day.ground,
  sand: {
    pitch: "#e8cf98",
    rough: "#d2b277",
    speck: "#b8955a",
    sky: "#f3e6cf",
    haze: "#eadbb9",
    line: "#ffffff",
  },
  snow: {
    pitch: "#eef3f8",
    rough: "#d3dfec",
    speck: "#b4c6da",
    sky: "#c9d9ea",
    haze: "#dfe8f2",
    line: "#4f86c6", // white lines vanish on snow: blue paint, as on a winter pitch
  },
};

// Pale wood (birch): the lit top, the lit sides, the side away from the
// light, the end grain, and the grain strokes; the stakes darker, older wood; the
// king's collar, ring and diamond. The engine's Park (PAINTS.day.paint, world.js
// DAY_PAINT); each scene paints with its own (PAINTS.<scene>.paint).
export const WOOD = PAINTS.day.paint.wood;

// The engine's wood.sets, converted to canvas colors when the vendor pin changes.
export { SETS };

// Marks on the ground and in the air while aiming.
export const AIM = {
  marker: "#fff6c8", // the target circle and its cross
  markerEdge: INK,
  arc: "#ffffff", // the planned throw, dashed
  arcEdge: INK,
  track: "rgba(22, 19, 15, 0.28)", // the arc's trace on the ground
  thrower: "#ffffff",
  footAllowed: "#ffffff",
  footChosen: "#fff6c8",
  footRefused: "#e5484d",
  keepOut: "rgba(229, 72, 77, 0.32)",
  keepOutEdge: "#c42b31",
};

// The HUD: the dial, the minimap, plates and flags.
export const HUD = {
  face: PAPER,
  faceShade: "#eadfc8",
  frame: INK,
  ring: "#f1e7d2",
  tick: INK,
  power: "#ff7a3d", // the power target (backswing side)
  powerDeep: "#c4521f",
  release: "#33b6e8", // the release target (forward side)
  releaseDeep: "#1f7fa8",
  dead: "#c9bfa9", // the dead zone round 6 o'clock
  over: "#e5484d", // the overpowered slice
  hand: "#7a5530",
  knob: "#f2e2c0",
  knobGrab: "#ffffff",
  glow: "rgba(255, 246, 200, 0.55)",
  peak: INK,
  prompt: PAPER,
  promptInk: INK,
  mapGrass: "#5fa43c",
  mapLine: "#ffffff",
  wind: "#ffffff",
  kidCone: "#ff7a1f", // the Kid line's cones on the minimap
};

// The hit bursts.
export const BURST = {
  flash: "#fff6c8",
  star: INK,
  inner: "#ffd23f",
  word: "#ffffff",
  kingInner: "#ffd23f",
  crown: "#ffd23f",
  chip: ["#ecd2a0", "#b88a4f", "#f6e4bf", INK],
};

// The controls' skin: what the HUD draws with (the meters, the minimap, the
// nudge, the bursts) besides HUD's and BURST's own colours. ink: lines and
// type; paper: faces; drop: the hard shadow under a plate. A scene that
// skins the controls (src/render/scenes.js, `skin`) changes these, HUD,
// BURST and AIM through useSkin, and the page's CSS tokens through its css;
// the day's are these, as they always were.
export const UI = { ink: INK, paper: PAPER, drop: INK };
BURST.ink = INK;
const DAY_SKIN = {
  team: { A: { ...TEAM.A }, B: { ...TEAM.B } },
  ui: { ...UI },
  hud: { ...HUD },
  burst: { ...BURST },
  aim: { ...AIM },
};
function reskin(into, day, over) {
  for (const k of Object.keys(into)) if (!(k in day)) delete into[k];
  Object.assign(into, day, over);
}
export function useSkin(skin = null) {
  // the teams' colours too, for a scene that has none (Black & White)
  reskin(TEAM.A, DAY_SKIN.team.A, skin?.team?.A);
  reskin(TEAM.B, DAY_SKIN.team.B, skin?.team?.B);
  reskin(UI, DAY_SKIN.ui, skin?.ui);
  reskin(HUD, DAY_SKIN.hud, skin?.hud);
  reskin(BURST, DAY_SKIN.burst, skin?.burst);
  reskin(AIM, DAY_SKIN.aim, skin?.aim);
}

// Type. Londrina Solid Black is the display face (bursts, prompts, numbers);
// Inter is the label face. Never italic.
export const FONT = {
  display: '"Londrina Solid", "Arial Black", Impact, sans-serif',
  label: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
};

export function groundOf(surface) {
  return GROUND[surface] || GROUND.grass;
}

// A scene's minimap paint: its ground (read through, so a served look reaches it) and
// the minimap's own colours (Court's other half, the fixtures).
export function mapPaint(ground, own) {
  return Object.assign(Object.create(ground), own);
}

export function setOf(name) {
  return SETS[name] || null;
}

// ---------- the night scene (src/render/night.js) ----------
// docs/SCENES.md. Moonlight is cool and dim; the lines,
// the stakes and the glowing set give their own light; the stardust is warm.
// sky (top, mid, low), star, milky, moon, grounds.grass (the ground by
// moonlight: edge is the clearing's dark rim, rim the silhouette against the sky, glow
// the lines' bloom, line their core), glow (the glowing set: kubbs pale aqua, the king
// gold in glowKing; a look only: the same pieces, sizes and weights as every set),
// stake, wood (plain wood by moonlight, for the batons, never painted), ink, shadow,
// vignette, dust and kingDust (the stardust: warm white and gold, with a little cool).
// The engine's Camping (PAINTS.night.night).
export const NIGHT = PAINTS.night.night;

// The night's controls (useSkin, and the page's CSS tokens): dark faces,
// moonlit type and lines; the meter's bands keep their day colours, which
// read on the dark face as on the light one.
// Team B's violet, deeper in the two dark scenes so white type on it holds 7:1 there
// (8.55:1 with white, 7.93:1 with the paper; the day's #8e44ad is 5.87:1): the
// header's chip, the minimap, the WATCH tab and the lobby's team head. The pieces keep
// the day's violet (world.js PIECE_TEAM). docs/SYSTEM.md "Scenes".
export const DARK_VIOLET = { fill: "#6c3483", deep: "#4a2259" };

export const NIGHT_SKIN = {
  team: { B: DARK_VIOLET },
  ui: { ink: "#dbe9ff", paper: "#0d1424", drop: "rgba(0, 0, 0, 0.55)" },
  hud: {
    face: "#0d1424",
    faceShade: "#152038",
    frame: "#dbe9ff",
    ring: "#1a2540",
    tick: "#dbe9ff",
    dead: "#2c3754",
    hand: "#b9d3ff",
    knob: "#e3edff",
    knobGrab: "#ffffff",
    glow: "rgba(150, 205, 255, 0.5)",
    peak: "#dbe9ff",
    prompt: "#0d1424",
    promptInk: "#dbe9ff",
    mapGrass: "#284a3b",
    mapLine: "#e6f8ff",
    wind: "#dbe9ff",
    mapGround: {
      grass: { rough: "#1a3329", pitch: "#284a3b", line: "#e6f8ff" },
      sand: { rough: "#554c3e", pitch: "#6e6452", line: "#fff3dc" },
      snow: { rough: "#61779c", pitch: "#9fb4d3", line: "#1f5fd0" },
    },
  },
  burst: { flash: "#d9f6ff" },
  aim: { track: "rgba(200, 225, 255, 0.2)" },
  css: {
    "--ink": "#dbe9ff",
    "--paper": "#0d1424",
    // the closed plates and the rail's steps, on the pitch itself (game.css)
    "--look-plate": "rgb(13 20 36 / 0.85)",
    "--look-plate-ink": "#dbe9ff",
    "--look-hint-edge": "0 0 0 2px #dbe9ff",
    "--wood": "#1c2a45",
    "--muted": "#a9bcdc",
    "--stand-run": "#24452f",
    "--stand-zone": "#17263a",
    "--field": "#0a101d",
    "--stem": "#8fb4e8",
    "--knob-face": "#c9dcff",
    "--held": "#1a2742",
    // the 1.0 system's "insides" (a boxed name row, the scene tiles' ground)
    "--baton": "#121c31",
    "--accent": "#9cc8ff",
    "--on-accent": "#0d1424",
    "--violet": DARK_VIOLET.fill,
    "--shadow-sm":
      "0 0 0 1px rgba(219, 233, 255, 0.18), 0 0 12px rgba(110, 180, 255, 0.35)",
    "--shadow":
      "0 0 0 1px rgba(219, 233, 255, 0.18), 0 0 16px rgba(110, 180, 255, 0.35)",
  },
};

// The neon (src/render/neon.js, docs/SCENES.md): a black world on
// a grid of light. The pieces are dark solids edged in light: each side in
// its own colour (the team colours, brightened), the king in his own, the
// stakes and batons white. A piece that lies is dimmed. The grid's colour
// and spacing say the surface.
// sky; grounds.grid, the Techno scene's own floor (engine 0.14's `grid` surface):
// flat, glossy and electronic, nothing organic. A faint grid a metre apart (gridEvery,
// gridAlpha) on a near-black floor that mirrors what stands on it (reflect), its pitch a
// pane a shade lighter, the lines cyan light (line the core, glow its bloom and the
// horizon's); solid, the pieces' dark bodies (every tone the faces take); team and king,
// the light at the edges (lit, and dimmed while the piece lies); stake; baton; ribbon,
// spark and kingSpark; shadow. The engine's Techno (PAINTS.neon.neon).
export const NEON = PAINTS.neon.neon;

// The neon's controls: thin light lines on black, the meter a ring of light
// whose bands are coloured light.
export const NEON_SKIN = {
  team: { B: DARK_VIOLET },
  ui: { ink: "#c8fdff", paper: "#02050a", drop: "rgba(43, 228, 255, 0.35)" },
  hud: {
    face: "#02050a",
    faceShade: "#061019",
    frame: "#5ff0ff",
    ring: "#04121a",
    tick: "#8ff4ff",
    power: "#ff9a4a",
    powerDeep: "#ff7a1f",
    release: "#3fe0ff",
    releaseDeep: "#16b8e6",
    dead: "#10222c",
    over: "#ff4d6a",
    hand: "#c8fdff",
    knob: "#e9feff",
    knobGrab: "#ffffff",
    glow: "rgba(95, 240, 255, 0.55)",
    peak: "#ffffff",
    prompt: "#02050a",
    promptInk: "#c8fdff",
    mapGrass: "#04121a",
    mapLine: "#c8fdff",
    wind: "#c8fdff",
    mapGround: {
      grass: { rough: "#02070b", pitch: "#0a2a33", line: "#c8fdff" },
      sand: { rough: "#070502", pitch: "#30200a", line: "#fff0c8" },
      snow: { rough: "#03060d", pitch: "#1c2a48", line: "#ffffff" },
    },
  },
  // the bursts: a star of light round a black inside, the word white
  burst: {
    flash: "#c8fdff",
    ink: "#5ff0ff",
    inner: "#02050a",
    kingInner: "#1a0410",
    crown: "#ff5c9d",
    word: "#ffffff",
    chip: ["#5ff0ff", "#ff5c9d", "#ffc94a", "#02050a"],
  },
  aim: {
    track: "rgba(95, 240, 255, 0.22)",
    arcEdge: "#02050a",
    markerEdge: "#02050a",
  },
  css: {
    "--ink": "#c8fdff",
    "--paper": "#02050a",
    "--look-plate": "rgb(2 5 10 / 0.85)",
    "--look-plate-ink": "#c8fdff",
    "--look-hint-edge": "0 0 0 2px #c8fdff",
    "--wood": "#06141c",
    "--muted": "#86c4cf",
    "--stand-run": "#06303a",
    "--stand-zone": "#041821",
    "--field": "#000000",
    "--stem": "#5ff0ff",
    "--knob-face": "#c8fdff",
    "--held": "#062430",
    "--baton": "#041018",
    "--accent": "#5ff0ff",
    "--on-accent": "#02050a",
    "--violet": DARK_VIOLET.fill,
    "--shadow-sm":
      "0 0 0 1px rgba(95, 240, 255, 0.55), 0 0 10px rgba(43, 228, 255, 0.45)",
    "--shadow":
      "0 0 0 1px rgba(95, 240, 255, 0.55), 0 0 16px rgba(43, 228, 255, 0.45)",
  },
};

// ---------- the outdoor scenes (beach.js, minnesota.js, tournament.js) ----------
// Each keeps the day's controls (its skin is the day's: the same type, plates and
// contrast) and draws its own sky, ground and what stands round the pitch, in the
// day's flat colour with the ink line. Surfaces are the engine's (a scene decides
// them: Beach sand, Minnesota snow, Tournament grass).

// The beach: a sand pitch by the sea, a hot clear sky: sky, sun, sea, wet (the sand
// the waves reach), ground, umbrella, towel, pole, sail, hull, grass (the dune grass),
// puff, cone. The engine's Beach (PAINTS.beach.beach); where the sea starts is beach.js's.
export const BEACH = PAINTS.beach.beach;

// Minnesota: a winter park in snow, bare birches and pines, a low cold sun: sky, sun,
// ground, bank (the snowbanks round the park), bankShade, pine, birch, shadow (a cold
// shadow), flake, puff, cone. The engine's Snow (PAINTS.snow.minnesota).
export const MINNESOTA = PAINTS.snow.minnesota;

// Park (src/render/park.js): a corner of a park on a summer weekend. The day's
// grass and pieces, a summer sky with flat clouds, round-canopy trees and a few park
// things round the pitch. The engine's Park (PAINTS.day.park).
export const PARK = PAINTS.day.park;

// Numbered pitches on mown grass, with a canopy beyond the neighbouring row: sky,
// ground, neighbour, card, tent, wood, cone. The engine's Tournament
// (PAINTS.tournament.tournament).
export const TOURNAMENT = PAINTS.tournament.tournament;
