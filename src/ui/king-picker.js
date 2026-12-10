// The avatar on a player card (accounts, Throwing Wood 2.1; the plan's "The player
// card"), still called the king on the wire and in the api (`king`). Picked from tiles
// laid out as the Scene tiles are (src/ui/scene-tiles.js, docs/SYSTEM.md "Scene tiles"),
// each the avatar itself, a render of the engine's pieces in a scene (src/ui/art.js).
// While only kings are picked (art.js AVATARS_PICKABLE) the tiles are the nine scene
// kings and the card keeps the scene's id, the ones the api checks; with every avatar
// the card keeps the avatar's id. The names are the engine's (its Scene row).
//
//   const k = kingPicker({ choices, value, onPick })   choices: kingChoices(engine)
//   k.el, k.value(), k.set(id)
import { sceneTiles } from "./scene-tiles.js";
import { avatarChoices, avatarImg } from "./art.js";

export function kingPicker({ choices, value = null, onPick = null }) {
  const t = sceneTiles({
    choices: avatarChoices(choices),
    value,
    onPick,
    allowUnselected: true,
    test: "king-tile",
    dataKey: "king",
    image: (v) => avatarImg(v, 96),
  });
  t.el.classList.add("avatar-tiles");
  return t;
}

// The engine's nine scenes as [id, name] pairs: its Scene row (pitch.optionRows), the
// same list the solo card's tiles show. engine: the page's Engine (src/engine/index.js).
export function kingChoices(engine) {
  const rows = engine.call("pitch.optionRows", { scene: "day" }).value?.rows;
  const scene = rows?.find((r) => r[0] === "scene");
  return Array.isArray(scene?.[2]) ? scene[2] : [];
}
