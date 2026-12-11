// The PIN (2.1.2, the design's Pin board; backend/pitch-server/PROTOCOL.md section 4c): an
// optional lock on a pitch, like a meeting passcode. The long link still finds the pitch;
// with a PIN on, someone new needs the link and the PIN to play or watch.
//
//   pinGate(root, { pitch, onJoin, onWatch, onCancel, game })
//                       the arriving card: the pitch, "<host>'s pitch has a PIN", four
//                       boxes and a number pad, JOIN, JUST WATCH and CANCEL.
//                       -> { el, ask(why, retry), close() }
//   pinRow({ host, on, digits })
//                       the lobby's "PIN to get in", read only: No PIN, or a PIN the
//                       device that set it may SHOW; the PIN is set once, when the
//                       pitch is made (src/ui/make-pitch.js). -> { el, update() }
//   lockIcon()          the lock Playing now shows by a pitch with a PIN
//
// The digits live in memory only, on the device that set them, for the life of the
// pitch there: never kept in storage (PROTOCOL.md 4c "Who shows the digits").
import { h, button } from "./dom.js";
import { sceneThumb } from "./scene-tiles.js";
import { sceneName } from "../render/scenes.js";

export const PIN_WORDS = {
  kicker: (scene) =>
    scene ? `YOU'RE INVITED · ${scene.toUpperCase()}` : "YOU'RE INVITED",
  title: "A pitch with a PIN",
  has: (host) =>
    host
      ? `${host}'s pitch has a PIN. Ask them for it.`
      : "This pitch has a PIN. Ask the host.",
  wrong: (host) =>
    host
      ? `That's not the PIN. Check with ${host}.`
      : "That's not the PIN. Check with the host.",
  wait: (min) =>
    `Too many tries. Try again in ${min} minute${min === 1 ? "" : "s"}.`,
  join: "JOIN",
  watch: "JUST WATCH",
  cancel: "CANCEL",
  boxes: "PIN, four numbers",
  rowTitle: "PIN to get in",
  optional: "(optional)",
  none: "None",
  // the lobby's row with no PIN: plain words, not the PIN's spaced figures (QA
  // 2026-12-10)
  noPin: "No PIN",
  show: "SHOW",
  hide: "HIDE",
  hidden: "••••",
  rowNoteNone: "Anyone with the link gets in.",
  rowNoteOn: "Anyone new needs the link and this PIN.",
  rowHas: "This pitch has a PIN. Ask the host.",
  rowHasHost: "This pitch has a PIN. Only the device that set it can show it.",
  playingNow: "PIN",
};
const W = PIN_WORDS;

export const isPin = (t) => typeof t === "string" && /^\d{4}$/.test(t);

export function lockIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "17");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("pin-lock");
  const body = document.createElementNS(ns, "rect");
  for (const [k, v] of Object.entries({
    x: 2,
    y: 10,
    width: 16,
    height: 12,
    rx: 2,
  }))
    body.setAttribute(k, v);
  body.setAttribute("fill", "currentColor");
  const shackle = document.createElementNS(ns, "path");
  shackle.setAttribute("d", "M6 10V7a4 4 0 0 1 8 0v3");
  shackle.setAttribute("fill", "none");
  shackle.setAttribute("stroke", "currentColor");
  shackle.setAttribute("stroke-width", "3");
  svg.append(body, shackle);
  return svg;
}

// pitch: { name, scene, host } from the refusal (PROTOCOL.md 4c), any of them null
export function pinGate(
  root,
  { pitch = null, onJoin, onWatch = null, onCancel, game = null },
) {
  let digits = "";
  const host = pitch?.host || null;
  const scene = typeof pitch?.scene === "string" ? pitch.scene : "day";
  const boxes = [0, 1, 2, 3].map(() =>
    h("span.pin-box", { "aria-hidden": "true" }),
  );
  const said = h("p.pin-said", {
    role: "status",
    "data-test": "pin-said",
    hidden: true,
  });
  const joinBtn = button(W.join, () => go(), "go wide", {
    "data-test": "pin-join",
  });
  const field = h(
    "div.pin-boxes",
    {
      role: "textbox",
      tabindex: "0",
      inputmode: "numeric",
      "aria-label": W.boxes,
      "data-test": "pin-boxes",
    },
    boxes,
  );
  const key = (k, label = k) =>
    h(
      "button.pin-key",
      {
        type: "button",
        "data-key": k,
        "aria-label": label === "⌫" ? "Delete" : label,
        onclick: () => press(k),
      },
      label,
    );
  const pad = h(
    "div.pin-pad",
    { "data-test": "pin-pad" },
    ..."123456789".split("").map((d) => key(d)),
    h("span"),
    key("0"),
    key("back", "⌫"),
  );
  let picture = null;
  if (game) {
    try {
      picture = h("div.welcome-scene", sceneThumb(game, scene));
    } catch {
      picture = null;
    }
  }
  const el = h(
    "div.card.welcome.pin-card",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "pin-title",
      "data-test": "pin-gate",
    },
    picture,
    h("p.kicker", W.kicker(safeSceneName(scene))),
    h("h2.display", { id: "pin-title" }, pitch?.name || W.title),
    h(
      "p.pin-has",
      { "data-test": "pin-has" },
      lockIcon(),
      h("span", W.has(host)),
    ),
    field,
    said,
    joinBtn,
    pad,
    h(
      "div.card-foot",
      onWatch
        ? button(W.watch, () => onWatch(), "quiet", {
            "data-test": "pin-watch",
          })
        : null,
      button(W.cancel, () => onCancel(), "quiet", {
        "data-test": "pin-cancel",
      }),
    ),
  );
  const scrim = h("div.scrim.pin-scrim", el);
  let waitUntil = 0;
  function draw() {
    boxes.forEach((b, i) => {
      b.textContent = digits[i] ?? "";
      b.classList.toggle("on", i === digits.length);
    });
    joinBtn.disabled = digits.length !== 4 || Date.now() < waitUntil;
  }
  function press(k) {
    if (k === "back") digits = digits.slice(0, -1);
    else if (/^\d$/.test(k) && digits.length < 4) digits += k;
    draw();
  }
  function go() {
    if (digits.length !== 4 || Date.now() < waitUntil) return;
    joinBtn.disabled = true;
    onJoin(digits);
  }
  const onKey = (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace") press("back");
    else if (e.key === "Enter") {
      // a focused JUST WATCH or CANCEL (or a pad key) takes its own Enter
      const f = document.activeElement;
      if (f && f !== joinBtn && f.tagName === "BUTTON" && scrim.contains(f))
        return;
      go();
    } else if (e.key === "Escape") onCancel();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  // the gate is modal: its keys wherever focus fell (a disabled JOIN drops it)
  document.addEventListener("keydown", onKey, true);

  draw();
  root.append(scrim);
  requestAnimationFrame(() => field.focus({ preventScroll: true }));
  return {
    el: scrim,
    // the pitch's answer to a join: needed (first), wrong (the digits stay), wait
    ask(why, retry = null) {
      if (why === "wrong") {
        said.textContent = W.wrong(host);
        said.hidden = false;
      } else if (why === "wait") {
        const ms = Number.isFinite(retry) ? retry : 600000;
        waitUntil = Date.now() + ms;
        said.textContent = W.wait(Math.max(1, Math.ceil(ms / 60000)));
        said.hidden = false;
        setTimeout(draw, ms + 50);
      }
      draw();
    },
    close() {
      document.removeEventListener("keydown", onKey, true);
      scrim.remove();
    },
  };
}

function safeSceneName(id) {
  try {
    return sceneName(id);
  } catch {
    return null;
  }
}

// The lobby's PIN row, read only (2.1.2; Jamie, 2026-12-10: the PIN is the pitch's,
// chosen when it is made, src/ui/make-pitch.js). host(): this browser is the host;
// on(): the pitch has a PIN; digits(): the PIN this device set (memory only) or null.
// Everyone reads whether it has one; the device that set it may SHOW and HIDE its
// digits.
export function pinRow({ host, on, digits }) {
  let shown = false;
  const value = h("span.opt-value.pin-value", {
    "data-test": "pitch-pin-value",
  });
  const showBtn = button(
    W.show,
    () => {
      shown = !shown;
      update();
    },
    "small quiet",
    {
      "data-test": "pitch-pin-show",
      "aria-controls": "pitch-pin-value",
    },
  );
  value.id = "pitch-pin-value";
  const note = h("p.opt-note", {
    id: "pitch-pin-note",
    "data-test": "pitch-pin-note",
  });
  const el = h(
    "div.opt.pitch-pin",
    { "data-test": "pitch-pin" },
    h("span.opt-label", W.rowTitle),
    value,
    showBtn,
    note,
  );
  function update() {
    const isHost = host();
    const has = on();
    const mine = has ? digits() : null;
    if (!mine) shown = false;
    value.textContent = !has ? W.noPin : mine && shown ? mine : W.hidden;
    value.classList.toggle("pin-none", !has);
    showBtn.hidden = !mine;
    showBtn.textContent = shown ? W.hide : W.show;
    showBtn.setAttribute("aria-pressed", shown ? "true" : "false");
    note.textContent = !has
      ? W.rowNoteNone
      : mine
        ? W.rowNoteOn
        : isHost
          ? W.rowHasHost
          : W.rowHas;
  }
  update();
  return { el, update };
}
