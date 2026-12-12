// The Scene as picture tiles (the 1.0 design's "Scene tiles"): each the scene's own
// picture (src/ui/scene-picture.js, the same on every screen), its name (the
// engine's, from pitch.optionRows' Scene row) under it. A radio group like the
// segmented bar: one Tab stop, the arrow keys, Home and End inside.
//
// Nine tiles form three rows of three. Older catalogues wrap four across on wide cards.
// On a phone both layouts wrap three across, with
// every tile at least 48 px tall to a finger (game.css `.tiles`; docs/SYSTEM.md
// "Scene tiles"). The solo card, the lobby (the host's) and practice's MENU use it.
//
//   const t = sceneTiles({ choices, value, onPick, game, labelledBy, test, grouped })
//   t.el, t.value(), t.set(v), t.stop()
//
// Scene first (Throwing Wood 2.1.2, the canvas's Scenes board; Jamie, 2026-12-09):
// `grouped` draws the nine as three labelled rows, Everyday, Demanding and Unreal, from
// easy to hard, with one line under them about the scene picked. Then:
//
//   scenePlate({ id, name, game, change, test })   the scene picked, as a plate: its
//                                                   picture, name, group and feeling,
//                                                   and CHANGE when `change` is given
//   openScenePicker(root, { choices, value, game, go, onPick, onClose, test })
//                                                   the picker over the screen: the
//                                                   nine tiles three by three, as on
//                                                   Make a pitch (the 3.0 Pickers
//                                                   board), and a go button named by
//                                                   go(name); Escape or a tap outside
//                                                   closes it with no change
import { h, button } from "./dom.js";
import { scenePicture } from "./scene-picture.js";

// Each scene's group (the engine's catalogue: core/scenes.lua `group`, held to it by
// tests/ui/scene-tiles.test.mjs) and its feeling, in a few words and in one line (the
// Scenes board's words; the iPhone says the same).
export const SCENE_INFO = Object.freeze({
  day: {
    group: "everyday",
    short: "forgiving",
    feel: "Forgiving and relaxed: a weekend pitch in the corner of the park.",
  },
  beach: {
    group: "everyday",
    short: "casual",
    feel: "Casual. Kubbs are easy to place, and a kubb that has settled into the sand is hard to topple.",
  },
  night: {
    group: "everyday",
    short: "magical",
    feel: "Magical, and the trickiest of the everyday three.",
  },
  tournament: {
    group: "demanding",
    short: "fair",
    feel: "Fair. The pitch gives the least help and the least trouble.",
  },
  court: {
    group: "demanding",
    short: "hard but readable",
    feel: "The hardest real ground in the game, and the easiest to read.",
  },
  snow: {
    group: "demanding",
    short: "changes as you play",
    feel: "A pitch that is different at the end of the match from the start.",
  },
  bw: {
    group: "unreal",
    short: "the gentlest",
    feel: "Simple, even, friendly. The gentlest scene.",
  },
  neon: {
    group: "unreal",
    short: "wild",
    feel: "Wild and unfamiliar: nothing learned on grass carries over.",
  },
  mars: {
    group: "unreal",
    short: "the hardest",
    feel: "The strangest place to throw, and the last one to master.",
  },
});
export const SCENE_GROUPS = Object.freeze([
  ["everyday", "Everyday"],
  ["demanding", "Demanding"],
  ["unreal", "Unreal"],
]);
const groupWord = (id) =>
  SCENE_GROUPS.find(([g]) => g === SCENE_INFO[id]?.group)?.[1] ?? null;

// "Snow · Demanding · changes as you play", or the name alone for a scene not listed
export function sceneShort(id, name) {
  const g = groupWord(id);
  return g ? `${name} · ${g} · ${SCENE_INFO[id].short}` : name;
}
// "Snow, Demanding. A pitch that is different at the end of the match from the start."
export function sceneLine(id, name) {
  const g = groupWord(id);
  return g ? `${name}, ${g}. ${SCENE_INFO[id].feel}` : name;
}

// "Park · Everyday. Forgiving and relaxed: ...": the flat grid's line
export function sceneLineFlat(id, name) {
  const g = groupWord(id);
  return g ? `${name} · ${g}. ${SCENE_INFO[id].feel}` : name;
}

export const SCENE_TEXT = {
  pick: "Pick a scene",
  change: "CHANGE",
  cancel: "CANCEL",
  done: "DONE",
  changeScene: (name) => `Change the scene, ${name}`,
  // the owner changes a pitch's scene (3.0, server 32): its card and its lobby
  changed: (name) => `The scene is now ${name}. The next game uses it.`,
  changeFailed: "Couldn't change the scene. Try again.",
  changeNotOwner: "Only the player who made this pitch can change its scene.",
};

export function sceneTiles({
  choices,
  value,
  onPick = null,
  labelledBy = null,
  allowUnselected = false,
  test = "scene-tile",
  // draws a tile's picture itself, at once, in place of the scene's picture (the
  // player card's kings: src/ui/king-picker.js); and the group's data-key
  paint = null,
  dataKey = "scene",
  // a tile's picture as an element of its own (the profile's avatars: src/ui/art.js),
  // in place of a canvas
  image = null,
  // three labelled rows and the picked scene's line (2.1.2, scene first)
  grouped = false,
  // one grid of the nine with the picked scene's line under it, its group in the line
  // (the 3.0 polish's Make a pitch board: "Park · Everyday. Forgiving and relaxed...")
  flat = false,
}) {
  let current = choices.some(([v]) => v === value)
    ? value
    : allowUnselected
      ? null
      : choices[0][0];
  const canvases = [];
  const btns = choices.map(([v, label]) => {
    // a scene's own picture (src/ui/scene-picture.js), the same everywhere
    const pic = image?.(v) ?? (paint ? null : scenePicture(v));
    if (pic) pic.setAttribute("aria-hidden", "true");
    const canvas =
      pic ??
      h("canvas", {
        width: 192,
        height: 112,
        "aria-hidden": "true",
      });
    if (!pic) canvases.push([canvas, v]);
    return h(
      "button.tile",
      {
        type: "button",
        role: "radio",
        "aria-checked": String(v === current),
        tabindex: v === (current ?? choices[0][0]) ? "0" : "-1",
        "data-value": v,
        "data-test": `${test}-${v}`,
        onclick: () => pick(v),
        onkeydown: (e) => {
          const i = choices.findIndex(([c]) => c === current);
          const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
            e.key
          ];
          let j = d ? (i + d + choices.length) % choices.length : null;
          if (e.key === "Home") j = 0;
          if (e.key === "End") j = choices.length - 1;
          if (j === null) return;
          e.preventDefault();
          pick(choices[j][0]);
          btns[j].focus();
        },
      },
      canvas,
      h("span.tile-name", label),
    );
  });
  function mark(v) {
    current = v;
    for (const b of btns) {
      const on = b.dataset.value === v;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
  function pick(v) {
    if (v === current) return;
    mark(v);
    drawLine?.();
    onPick?.(v);
  }
  if (paint) for (const [c, v] of canvases) paint(c, v);
  const groupedNow =
    (grouped || flat) && choices.every(([v]) => Object.hasOwn(SCENE_INFO, v));
  const line = groupedNow
    ? h("p.scene-line", { "aria-live": "polite", "data-test": `${test}-line` })
    : null;
  const nameOf = (v) => choices.find(([c]) => c === v)?.[1] ?? v;
  const drawLine = () => {
    if (line)
      line.textContent = current
        ? (flat ? sceneLineFlat : sceneLine)(current, nameOf(current))
        : "";
  };
  const groupRows = () =>
    SCENE_GROUPS.map(([g, word]) => {
      const mine = btns.filter((b) => SCENE_INFO[b.dataset.value]?.group === g);
      if (!mine.length) return null;
      const id = `${test}-group-${g}`;
      return h(
        "div.tile-group",
        { role: "group", "aria-labelledby": id, "data-group": g },
        h("p.opt-label.tile-group-name", { id }, word),
        h("div.tiles", { "data-count": String(mine.length) }, mine),
      );
    });
  const el = groupedNow
    ? h(
        "div.scene-groups",
        {
          role: "radiogroup",
          ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
          "data-key": dataKey,
          "data-count": String(choices.length),
        },
        flat
          ? h(
              "div.tiles.tiles-flat",
              { "data-count": String(btns.length) },
              btns,
            )
          : groupRows(),
        line,
      )
    : h(
        "div.tiles",
        {
          role: "radiogroup",
          ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
          "data-key": dataKey,
          "data-count": String(choices.length),
        },
        btns,
      );
  drawLine();
  return {
    el,
    value: () => current,
    set: (v) => {
      mark(v);
      drawLine();
    },
    // nothing left to stop: a scene's picture is drawn once a page
    stop: () => {},
  };
}

// A picture of a scene (src/ui/scene-picture.js): the lobby's head, the Backyard, a
// pitch's card, the welcome, Playing now. `game` is no longer needed; kept so callers
// read the same.
export function sceneThumb(_game, id, { cls = "" } = {}) {
  return scenePicture(id, { cls: cls ? `scene-thumb ${cls}` : "scene-thumb" });
}

// The scene picked, as a plate: its picture, name, group and feeling; CHANGE (when
// `change`) opens the picker. The same for every player; only the host has CHANGE.
export function scenePlate({
  id,
  name,
  game = null,
  change = null,
  test = "scene-plate",
}) {
  return h(
    "div.scene-plate",
    { "data-test": test, "data-scene": id },
    sceneThumb(game, id),
    h(
      "div.scene-plate-text",
      h("b.scene-plate-name", { "data-test": `${test}-name` }, name),
      groupWord(id)
        ? h(
            "span.scene-plate-feel",
            `${groupWord(id)} · ${SCENE_INFO[id].short}`,
          )
        : null,
    ),
    change
      ? button(SCENE_TEXT.change, change, "small", {
          "data-test": `${test}-change`,
          "aria-label": SCENE_TEXT.changeScene(name),
          "aria-haspopup": "dialog",
        })
      : null,
  );
}

// The scene picker over everything under `root`: the nine tiles three by three with the
// picked scene's line (Make a pitch's grid) and the go button (go(name): "DONE").
// onPick(v) on go; Escape or a tap outside closes it with no change.
export function openScenePicker(
  root,
  {
    choices,
    value,
    game = null,
    go,
    onPick,
    onClose = null,
    // each tile pressed, before go (the pitch behind the card shows it)
    onPreview = null,
    test = "scene-picker",
  },
) {
  const opener = document.activeElement;
  const titleId = `${test}-title`;
  let picked = value;
  const goBtn = button("", () => done(true), "go wide", {
    "data-default": true,
    "data-test": `${test}-go`,
  });
  const nameOf = (v) => choices.find(([c]) => c === v)?.[1] ?? v;
  const label = () => {
    goBtn.textContent = go(nameOf(picked));
  };
  const tiles = sceneTiles({
    choices,
    value,
    game,
    flat: true,
    labelledBy: titleId,
    test: `${test}-tile`,
    onPick: (v) => {
      picked = v;
      label();
      onPreview?.(v);
    },
  });
  picked = tiles.value();
  label();
  const body = h(
    "div.card.scene-picker",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
      "data-test": test,
    },
    h(
      "div.scene-picker-head",
      h("h2.display", { id: titleId }, SCENE_TEXT.pick),
    ),
    tiles.el,
    goBtn,
  );
  const scrim = h("div.scrim.scene-scrim", body);
  const quieted = [...root.children].filter((el) => !el.inert);
  let closed = false;
  function done(ok) {
    if (closed) return;
    closed = true;
    tiles.stop();
    document.removeEventListener("keydown", onKey, true);
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (ok) onPick?.(picked);
    onClose?.(ok);
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  }
  // Escape closes the picker alone, wherever the focus is, while it is the top
  // layer (a sheet or card under it never sees it: public/game.css's one order)
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    const tops = [...document.querySelectorAll(".scrim:not([hidden])")];
    if (tops.at(-1) !== scrim) return;
    e.stopPropagation();
    done(false);
  };
  document.addEventListener("keydown", onKey, true);
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) done(false);
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    body
      .querySelector('[role="radio"][aria-checked="true"]')
      ?.focus({ preventScroll: true }),
  );
  return { close: () => done(false) };
}
