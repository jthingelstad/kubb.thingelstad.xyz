// The avatars and badge icons (Throwing Wood 2.1.2; Jamie, 2026-12-09: renders of the
// engine's own pieces and scenes, nothing drawn by hand). tools/render-art.mjs draws
// them into public/art/ (served at /art/) at 64, 128, 256 and 512 px, each round with
// its ring built in; src/ui/art-list.json is its short list of what there is.
//
//   avatarImg(king, cssPx)          a card's avatar as an <img>, any size
//   badgeImg(badge, level, cssPx)   a badge's icon at a level (beginner, club, pro, one)
//   registerBadgeIcons(list)        the served list's icons for badges the build lacks
//   avatarId(king)                  the avatar a card's `king` shows
//   avatarChoices(sceneNames)       what the profile's picker offers, as [id, name]
//   avatarName(king, sceneNames)    "Park king", "Techno kubb B"
//   botImg(level, cssPx)            a bot's avatar at its level (beginner, club, pro)
//   faceImg(who, cssPx)             the picture beside a name where a player acts: a
//                                   card's avatar, a bot's, or the grey guest mark
//   faceAttrs(who, cssPx)           the same picture as attributes, for a component
import { h } from "./dom.js";
import LIST from "./art-list.json" with { type: "json" };

// What a profile can pick. "all": every avatar, stored as its id (Jamie, 2026-12-09: any
// avatar can be picked; the api and pitch server take them since 2026-12-10); "kings":
// the nine scene kings, stored as the scene's id, as before.
export const AVATARS_PICKABLE = "all";

export const ART_LIST = LIST;
const SIZES = LIST.sizes;
const AVATARS = new Map(LIST.avatars.map((a) => [a.id, a]));
const BADGES = new Set(LIST.badges);
const BOTS = new Set(LIST.bots ?? []);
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

// A picture's attributes, for an <img> built here or in a component (pictureAttrs).
function pictureAttrs(group, id, cssPx, alt) {
  const srcset = [1, 2, 3]
    .map((d) => `${file(group, id, sizeFor(cssPx * d))} ${d}x`)
    .join(", ");
  return {
    src: file(group, id, sizeFor(cssPx)),
    srcset,
    width: cssPx,
    height: cssPx,
    alt: alt ?? "",
    decoding: "async",
    draggable: "false",
    "data-art": id,
  };
}

function picture(group, id, cssPx, cls, alt) {
  return h(`img.${cls}`, pictureAttrs(group, id, cssPx, alt));
}

// The avatar alone: no adornment is drawn over it (Jamie, 2026-12-09: "Approved: drop
// the king adornment (crown, cape, gold crown) from avatars in 2.1.2").
export function avatarImg(king, cssPx, { alt = null } = {}) {
  return picture("avatars", avatarId(king), cssPx, "avatar", alt);
}

// A bot's avatar: its level's, the club bot's for a level the art does not have.
export function botImg(level, cssPx, { alt = null } = {}) {
  const id = BOTS.has(`bot-${level}`) ? `bot-${level}` : "bot-club";
  return picture("bots", id, cssPx, "avatar.bot-face", alt);
}

// The picture beside a name where a player acts (Throwing Wood 3.0: lobby rows, the turn
// header, hollers, the crowd, the moment row, the watching list, the welcome card, the
// winner card): { card } a signed-in player's avatar, { bot: level } a bot's, anything
// else a guest's grey mark (the Park king, greyed, as the Player board shows a guest).
// faceImg's picture as an <img>'s attributes (its class in `class`), for a Preact
// component (src/game/look-parts.jsx's score strip).
export function faceAttrs(who, cssPx) {
  if (who?.bot) {
    const id = BOTS.has(`bot-${who.bot}`) ? `bot-${who.bot}` : "bot-club";
    return {
      ...pictureAttrs("bots", id, cssPx),
      class: "avatar bot-face face",
      "aria-hidden": "true",
    };
  }
  const id = avatarId(who?.card ? who.card.king : "day-king");
  return {
    ...pictureAttrs("avatars", id, cssPx),
    class: who?.card ? "avatar face" : "avatar guest-face face",
    "aria-hidden": "true",
  };
}

export function faceImg(who, cssPx) {
  let img;
  if (who?.bot) img = botImg(who.bot, cssPx);
  else if (who?.card) img = avatarImg(who.card.king, cssPx);
  else {
    img = avatarImg("day-king", cssPx);
    img.classList.add("guest-face");
  }
  img.classList.add("face");
  img.setAttribute("aria-hidden", "true");
  return img;
}

// Badges this build has no art for, from the served list (src/net/badge-list.js): their
// icon template ("/art/badges/<id>-{level}-{size}.png") and sizes, by id.
const SERVED = new Map();
export function registerBadgeIcons(list) {
  const sizes = Array.isArray(list?.icons?.sizes) ? list.icons.sizes : SIZES;
  for (const b of list?.badges ?? [])
    if (typeof b?.icon === "string" && b.icon)
      SERVED.set(b.id, { icon: b.icon, sizes });
}

// A badge at a level, or null for one the art does not have (a newer engine's, before
// the served list names its icon).
export function badgeImg(badge, level, cssPx, { alt = null } = {}) {
  const id = `${badge}-${level}`;
  if (BADGES.has(id)) return picture("badges", id, cssPx, "badge-icon", alt);
  const s = SERVED.get(badge);
  if (!s) return null;
  const sized = (px) =>
    s.sizes.find((n) => n >= px) ?? s.sizes[s.sizes.length - 1];
  const src = (px) =>
    s.icon.replace("{level}", level).replace("{size}", String(sized(px)));
  return h("img.badge-icon", {
    src: src(cssPx),
    srcset: [1, 2, 3].map((d) => `${src(cssPx * d)} ${d}x`).join(", "),
    width: cssPx,
    height: cssPx,
    alt: alt ?? "",
    decoding: "async",
    draggable: "false",
    "data-art": id,
  });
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
  // a scene's king, kubb and baton to a row of three; Techno, the one scene with two
  // kubbs (A and B), goes last with its kubbs side by side, so every row before it
  // stays whole and its baton ends the grid (QA 2026-12-10: B stood alone after Mars)
  const four = new Set(LIST.avatars.filter((a) => a.team).map((a) => a.scene));
  const order = [
    ...LIST.avatars.filter((a) => !four.has(a.scene)),
    ...LIST.avatars.filter((a) => four.has(a.scene)),
  ];
  return order.map((a) => [a.id, avatarName(a.id, sceneNames)]);
}
