// Arriving at a pitch (the Throwing Wood 1.0 design's "Pitch link welcome", and 2.1.2's
// Arriving board; Jamie, 2026-12-09).
//
// The welcome: a device that has never played sees one card before the lobby, the
// pitch first: its scene's picture, "YOU'RE INVITED · SNOW", the pitch's name, who
// invited them and who is already there, two sentences on kubb, their generated name
// with CHANGE, JOIN THE GAME, and the quiet links JUST WATCH and HOW TO THROW.
// src/net/pitch.js shows it in the lobby's place on a pitch someone else made (the host
// who made the pitch goes straight to the lobby) and only while `firstVisit` holds.
//
//   const w = welcomeCard({ names, name, setName, host, join, watch, howto, game })
//   w.el            the card (Cards.show it)
//   w.setHost(t)    the host's name once the pitch says it (null: not known yet)
//   w.setPitch({ name, scene, sceneName, people })
//                   the pitch as the lobby has it: its name (or null), its scene and
//                   the scene's name, and who is on a side ([{ name, side }])
//
// Join with a code (the Arriving board's third phone): one sheet that takes the whole
// code as the host's link ends ("k7q2 xbm4 9hft": spaces, capitals and dashes are
// only how it was read out) or the whole link pasted, and goes to that pitch.
//
//   readCode(text)                     the pitch code in a typed code or a pasted link,
//                                      or null
//   openJoinCode(root, { go })         the sheet; go(code) on JOIN
import { faceImg } from "./art.js";
import { h, button } from "./dom.js";
import { youRow } from "./settings.js";
import { sceneThumb } from "./scene-tiles.js";
import { PITCH_CODE } from "../net/pitch-client.js";

// Its words, in one place (the iPhone's welcome says the same). The two sentences
// on kubb are the landing page's own (src/site/landing.mjs, the hero's lede).
export const WELCOME_WORDS = {
  brand: "KUBB: THROWING WOOD",
  invitedKicker: (scene) =>
    scene ? `YOU'RE INVITED · ${scene.toUpperCase()}` : "YOU'RE INVITED",
  invited: (host) => `${host} invited you to a game of kubb`,
  invitedNobody: "You’re invited to a game of kubb",
  asked: (host) => `${host} asked you to throw wood on their pitch.`,
  kubb: "Throw batons at the other team’s kubbs. Knock them all down, then topple the king.",
  side: (side) => `Team ${side}`,
  youWillBe: "You'll play as",
  join: "JOIN THE GAME",
  watch: "JUST WATCH",
  howto: "HOW TO THROW",
};

// Has this device never played? No throw of its own kept (the `throwsMade` pref the
// throw's nudge counts, src/game/game.js), in practice, a match or a pitch.
export const firstVisit = (store) => !(Number(store.get("throwsMade", 0)) > 0);

export function welcomeCard({
  names,
  name,
  setName = null,
  // signed in with a profile: the name played under, shown with no picker
  profile = null,
  // opens Settings, where a guest changes their name
  settings = null,
  host = null,
  join,
  watch,
  howto = null,
  game = null,
}) {
  const W = WELCOME_WORDS;
  const kicker = h("p.kicker", { "data-test": "welcome-kicker" });
  const picture = h("div.welcome-scene", {
    "data-test": "welcome-scene",
    hidden: true,
  });
  const title = h("h2.display", { "data-test": "welcome-title" });
  const asked = h("p.welcome-asked", { "data-test": "welcome-asked" });
  const people = h("ul.welcome-people", {
    "data-test": "welcome-people",
    hidden: true,
  });
  const you = youRow("welcome", {
    names,
    name,
    setName,
    profile,
    // a guest changes their name in Settings, not on the pitch (Jamie, 2026-12-10)
    change: false,
    settings,
    caption: W.youWillBe,
  });
  const el = h(
    "div.card.welcome",
    {
      "data-test": "welcome",
      role: "dialog",
      "aria-labelledby": "welcome-title",
    },
    picture,
    kicker,
    title,
    asked,
    people,
    h("p.welcome-kubb", W.kubb),
    you.el,
    button(W.join, join, "go wide", {
      "data-default": true,
      "data-test": "welcome-join",
    }),
    h(
      "div.card-foot",
      button(W.watch, watch, "quiet", { "data-test": "welcome-watch" }),
      howto
        ? button(W.howto, howto, "quiet", { "data-test": "welcome-howto" })
        : null,
    ),
  );
  title.id = "welcome-title";
  let hostName = host;
  let pitch = { name: null, scene: null, sceneName: null, people: [] };
  let drawnScene = null;
  const draw = () => {
    kicker.textContent = W.invitedKicker(pitch.sceneName);
    // the pitch's name first; until it has one, who invited them
    const want = pitch.name
      ? pitch.name
      : hostName
        ? W.invited(hostName)
        : W.invitedNobody;
    if (title.textContent !== want) title.textContent = want;
    asked.textContent = pitch.name && hostName ? W.asked(hostName) : "";
    asked.hidden = !asked.textContent;
    if (game && pitch.scene && pitch.scene !== drawnScene) {
      drawnScene = pitch.scene;
      picture.replaceChildren(sceneThumb(game, pitch.scene));
      picture.hidden = false;
    }
    people.replaceChildren(
      ...pitch.people.map((p) =>
        h(
          "li",
          // their picture (3.0): a card's avatar, a bot's, a guest's grey mark
          p.face ? faceImg(p.face, 20) : null,
          h("b", p.name),
          ` · ${W.side(p.side)}`,
        ),
      ),
    );
    people.hidden = !pitch.people.length;
  };
  const setHost = (t) => {
    hostName = t || null;
    draw();
  };
  const setPitch = (p) => {
    pitch = {
      name: p?.name ?? null,
      scene: p?.scene ?? null,
      sceneName: p?.sceneName ?? null,
      people: Array.isArray(p?.people) ? p.people : [],
    };
    draw();
  };
  draw();
  return {
    el,
    setHost,
    setPitch,
    setName: (v) => you.setName(v),
    setProfile: (p) => you.setProfile(p),
  };
}

// ---------- Join with a code ----------

export const JOIN_WORDS = {
  title: "Join with a code",
  lead: "The letters at the end of the host's link, or paste the whole link.",
  label: "Pitch code or link",
  join: "JOIN",
  cancel: "CANCEL",
  wrong: "No pitch with that code. Check the letters, or paste the whole link.",
  found: (code) => `Pitch ${code.toUpperCase()}`,
};

// The pitch code in what was typed or pasted: a code as the host read it out (spaces,
// dashes and capitals left out) or a pitch's link (/p/<code>, with or without the
// rest of its address), or null for anything else.
export function readCode(text) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const link = /\/p\/([^/?#\s]+)/i.exec(t);
  const raw = (link ? link[1] : t).replace(/[\s-]+/g, "").toLowerCase();
  return PITCH_CODE.test(raw) ? raw : null;
}

export function openJoinCode(root, { go, onClose = null }) {
  const W = JOIN_WORDS;
  const opener = document.activeElement;
  const field = h("input.account-field.join-code-field", {
    type: "text",
    inputmode: "text",
    autocomplete: "off",
    autocapitalize: "none",
    spellcheck: "false",
    maxlength: "200",
    "aria-label": W.label,
    "aria-describedby": "join-code-said",
    "data-test": "join-code-field",
  });
  const said = h("p.join-code-said", {
    id: "join-code-said",
    role: "status",
    "data-test": "join-code-said",
  });
  const joinBtn = button(W.join, () => submit(), "go wide", {
    "data-default": true,
    "data-test": "join-code-go",
    disabled: true,
  });
  const body = h(
    "form.card.join-code",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "join-code-title",
      "data-test": "join-code",
      onsubmit: (e) => {
        e.preventDefault();
        submit();
      },
    },
    h(
      "div.join-code-head",
      h("h2.display", { id: "join-code-title" }, W.title),
      button(W.cancel, () => close(), "quiet small", {
        "data-test": "join-code-cancel",
      }),
    ),
    h("p", W.lead),
    field,
    said,
    joinBtn,
  );
  // what is typed: the pitch shown as soon as it reads as one; a wrong one said under
  // the field, the letters kept
  const check = (loud) => {
    const code = readCode(field.value);
    joinBtn.disabled = !code;
    said.textContent = code
      ? W.found(code)
      : loud && field.value.trim()
        ? W.wrong
        : "";
    return code;
  };
  field.addEventListener("input", () => check(false));
  field.addEventListener("blur", () => check(true));
  function submit() {
    const code = check(true);
    if (!code) {
      field.focus();
      return;
    }
    close();
    go(code);
  }
  const scrim = h("div.scrim.join-scrim", body);
  const quieted = [...root.children].filter((el) => !el.inert);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    onClose?.();
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  }
  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() => field.focus({ preventScroll: true }));
  return { close };
}
