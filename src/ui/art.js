// The avatars and badge icons (Throwing Wood 2.1.2; Jamie, 2026-12-09: renders of the
// engine's own pieces and scenes, nothing drawn by hand). tools/render-art.mjs draws
// them into public/art/ (served at /art/) at 64, 128, 256 and 512 px, each round with
// its ring built in; src/ui/art-list.json is its short list of what there is.
//
//   avatarImg(king, cssPx)          a card's avatar as an <img>, any size
//   badgeImg(badge, level, cssPx)   a badge's icon at a level (beginner, club, pro)
//   avatarId(king)                  the avatar a card's `king` shows
//   avatarChoices(sceneNames)       what the profile's picker offers, as [id, name]
//   avatarName(king, sceneNames)    "Park king", "Techno kubb B"
import { h } from "./dom.js";
import LIST from "./art-list.json" with { type: "json" };

// What a profile can pick. "kings": the nine scene kings, stored as the scene's id (what
// the api checks before the 28 avatars); "all": every avatar, stored as its id (Jamie,
// 2026-12-09: any avatar can be picked), once the api takes them.
export const AVATARS_PICKABLE = "kings";

// The badges' adornment of the king (a band, a cape, a golden crown at 10, 30 and 60
// levels) is not drawn over the avatars: Jamie's to decide (2026-12-09). Every avatar
// carries its step as `data-adorn`; true marks it (`.adorned`, game.css) and says it on
// the badge moment.
export const AVATAR_ADORNMENT = false;

export const ART_LIST = LIST;
const SIZES = LIST.sizes;
const AVATARS = new Map(LIST.avatars.map((a) => [a.id, a]));
const BADGES = new Set(LIST.badges);
const SCENES = new Set(LIST.avatars.map((a) => a.scene));

// The avatar a card's `king` shows: an avatar's id, or a scene's (a card made before the
// 28, and every card while only kings are picked) as that scene's king; anything else
// the Park king.
export function avatarId(king) {
  if (AVATARS.has(king)) return king;
  if (SCENES.has(king) && AVATARS.has(`${king}-king`)) return `${king}-king`;
  return "day-king";
}

// The file for a picture shown `px` device pixels across: the smallest that covers it.
const sizeFor = (px) => SIZES.find((s) => s >= px) ?? SIZES[SIZES.length - 1];
const file = (group, id, size) => `/art/${group}/${id}-${size}.png`;

function picture(group, id, cssPx, cls, alt) {
  const srcset = [1, 2, 3]
    .map((d) => `${file(group, id, sizeFor(cssPx * d))} ${d}x`)
    .join(", ");
  return h(`img.${cls}`, {
    src: file(group, id, sizeFor(cssPx)),
    srcset,
    width: cssPx,
    height: cssPx,
    alt: alt ?? "",
    decoding: "async",
    draggable: "false",
    "data-art": id,
  });
}

export function avatarImg(king, cssPx, { alt = null, adorn = 0 } = {}) {
  const img = picture("avatars", avatarId(king), cssPx, "avatar", alt);
  const step = Number.isInteger(adorn) ? Math.max(0, Math.min(3, adorn)) : 0;
  img.dataset.adorn = String(step);
  if (AVATAR_ADORNMENT && step > 0) img.classList.add("adorned");
  return img;
}

// A badge at a level, or null for one the art does not have (a newer engine's).
export function badgeImg(badge, level, cssPx, { alt = null } = {}) {
  const id = `${badge}-${level}`;
  return BADGES.has(id)
    ? picture("badges", id, cssPx, "badge-icon", alt)
    : null;
}

const PIECES = { king: "king", kubb: "kubb", baton: "baton" };

// An avatar's name in the engine's scene names ([[id, name], ...], pitch.optionRows'
// Scene row: kingChoices): "Park king"; Techno's two kubbs "Techno kubb A" and "B";
// null for a `king` that is neither an avatar nor a scene.
export function avatarName(king, sceneNames = []) {
  if (!AVATARS.has(king) && !SCENES.has(king)) return null;
  const a = AVATARS.get(avatarId(king));
  const scene = new Map(sceneNames).get(a.scene) ?? a.scene;
  const team = a.team ? ` ${a.team}` : "";
  return `${scene} ${PIECES[a.piece] ?? a.piece}${team}`;
}

// What the profile's picker offers: [value, name] pairs, the value what the card keeps.
export function avatarChoices(sceneNames = [], pickable = AVATARS_PICKABLE) {
  if (pickable !== "all")
    return sceneNames.filter(([s]) => SCENES.has(s)).map(([s, n]) => [s, n]);
  return LIST.avatars.map((a) => [a.id, avatarName(a.id, sceneNames)]);
}
