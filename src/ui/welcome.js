// Arriving at a pitch (the Throwing Wood 1.0 design's "Pitch link welcome", 2.1.2's
// Arriving board, and the 3.0 polish's Join board, "Signed out: play as a guest"; Jamie,
// 2026-12-11).
//
// The welcome: a device that has never played sees one card before the lobby. BACK, the
// pitch first (its scene's picture, its name, "Beach · PIN · Sam playing"), then "Jump
// in as a guest?" with the name the game picked ("A name we picked for you."), PLAY AS
// GUEST (the one go), SIGN IN (comes back here, signed in) and one line on what signing
// in does ("Sign in to keep this game, earn badges and follow Kelp Cove."); JUST WATCH
// and HOW TO THROW stay as quiet words at its foot. Signed in, the card says "Jump in?"
// over the profile's name and PLAY. src/net/pitch.js shows it in the lobby's place on a
// pitch someone else made (the host who made the pitch goes straight to the lobby) and
// only while `firstVisit` holds.
//
//   const w = welcomeCard({ name, profile, signIn, back, host, join, watch, howto, game })
//   w.el            the card (Cards.show it)
//   w.setHost(t)    the host's name once the pitch says it (null: not known yet)
//   w.setPitch({ name, scene, sceneName, people, pin })
//                   the pitch as the lobby has it: its name (or null), its scene and
//                   the scene's name, who is on a side ([{ name, side }]) and whether
//                   it has a PIN
//   w.setName(n)    the guest's generated name
//   w.setProfile(n) the profile's name, signed in (null: a guest)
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
import { sceneThumb } from "./scene-tiles.js";
import { PITCH_CODE } from "../net/pitch-client.js";
import { withLock } from "./pin.js";

// Its words, in one place (the iPhone's welcome says the same).
export const WELCOME_WORDS = {
  back: "BACK",
  title: "Jump in as a guest?",
  titleSignedIn: "Jump in?",
  picked: "A name we picked for you.",
  yours: "Your profile's name.",
  join: "PLAY AS GUEST",
  joinSignedIn: "PLAY",
  signIn: "SIGN IN",
  why: (pitch) =>
    pitch
      ? `Sign in to keep this game, earn badges and follow ${pitch}.`
      : "Sign in to keep this game and earn badges.",
  pin: "PIN",
  playing: (names) =>
    names.length > 2
      ? `${names[0]} and ${names.length - 1} more playing`
      : `${names.join(" and ")} playing`,
  hosting: (host) => `${host}'s pitch`,
  watch: "JUST WATCH",
  howto: "HOW TO THROW",
};

// Has this device never played? No throw of its own kept (the `throwsMade` pref the
// throw's nudge counts, src/game/game.js), in practice, a match or a pitch.
export const firstVisit = (store) => !(Number(store.get("throwsMade", 0)) > 0);

// "Beach · PIN · Sam playing"
export function arrivingLine({
  sceneName = null,
  pin = false,
  people = [],
  host = null,
}) {
  const names = people.map((p) => p.name).filter(Boolean);
  return [
    sceneName,
    pin ? WELCOME_WORDS.pin : null,
    names.length
      ? WELCOME_WORDS.playing(names)
      : host
        ? WELCOME_WORDS.hosting(host)
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function welcomeCard({
  name,
  // signed in with a profile: the name played under
  profile = null,
  // SIGN IN, or null (accounts off): resolves true once signed in
  signIn = null,
  back = null,
  host = null,
  join,
  watch,
  howto = null,
  game = null,
}) {
  const W = WELCOME_WORDS;
  const picture = h("div.welcome-scene.welcome-pic", {
    "data-test": "welcome-scene",
  });
  const pitchName = h("b.display.welcome-pitch-name", {
    "data-test": "welcome-pitch-name",
  });
  const pitchLine = h("span.welcome-pitch-line", {
    "data-test": "welcome-pitch-line",
  });
  const title = h("h2.display.welcome-title", {
    id: "welcome-title",
    "data-test": "welcome-title",
  });
  const face = h("span.welcome-face");
  const nameText = h("b.name-text", { "data-test": "welcome-name-text" });
  const nameNote = h("span.welcome-name-note", {
    "data-test": "welcome-name-note",
  });
  const joinBtn = button(W.join, join, "go wide", {
    "data-default": true,
    "data-test": "welcome-join",
  });
  const signBtn = signIn
    ? button(W.signIn, () => signIn(), "wide welcome-signin", {
        "data-test": "welcome-signin",
      })
    : null;
  const why = h("p.welcome-why", { "data-test": "welcome-why" });
  const el = h(
    "div.card.welcome",
    {
      "data-test": "welcome",
      role: "dialog",
      "aria-labelledby": "welcome-title",
    },
    back
      ? button(W.back, back, "plain welcome-back", {
          "data-test": "welcome-back",
        })
      : null,
    h(
      "div.welcome-pitch",
      picture,
      h("span.welcome-pitch-text", pitchName, pitchLine),
    ),
    title,
    h(
      "div.welcome-you",
      { "data-test": "welcome-you" },
      face,
      h("span.welcome-name", nameText, nameNote),
    ),
    joinBtn,
    signBtn,
    why,
    h(
      "div.card-foot",
      button(W.watch, watch, "quiet", { "data-test": "welcome-watch" }),
      howto
        ? button(W.howto, howto, "quiet", { "data-test": "welcome-howto" })
        : null,
    ),
  );
  let hostName = host;
  let guestName = name;
  let profileName = profile;
  let pitch = {
    name: null,
    scene: null,
    sceneName: null,
    people: [],
    pin: false,
  };
  let drawnScene = null;
  const draw = () => {
    const mine = typeof profileName === "string" && profileName !== "";
    title.textContent = mine ? W.titleSignedIn : W.title;
    nameText.textContent = mine ? profileName : (guestName ?? "");
    nameNote.textContent = mine ? W.yours : W.picked;
    joinBtn.textContent = mine ? W.joinSignedIn : W.join;
    face.replaceChildren(faceImg(null, 40));
    if (signBtn) signBtn.hidden = mine;
    why.textContent = signBtn && !mine ? W.why(pitch.name) : "";
    why.hidden = !why.textContent;
    pitchName.textContent = pitch.name ?? "";
    pitchLine.replaceChildren(
      ...withLock(arrivingLine({ ...pitch, host: hostName })),
    );
    if (game && pitch.scene && pitch.scene !== drawnScene) {
      drawnScene = pitch.scene;
      try {
        picture.replaceChildren(sceneThumb(game, pitch.scene));
      } catch {
        picture.replaceChildren();
      }
    }
    picture.dataset.scene = pitch.scene ?? "day";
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
      pin: p?.pin === true,
    };
    draw();
  };
  draw();
  return {
    el,
    setHost,
    setPitch,
    setName: (v) => {
      guestName = v;
      draw();
    },
    setProfile: (p) => {
      profileName = p;
      draw();
    },
  };
}

// ---------- Join with a code ----------

export const JOIN_WORDS = {
  title: "Join with a code",
  lead: "The code at the end of the host's link, or paste the whole link.",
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
