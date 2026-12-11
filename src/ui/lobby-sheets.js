// The lobby's sheets and pickers (Throwing Wood 3.0 polish, the LobbySheets and Pickers
// boards): short sheets from the bottom over the lobby, one look for all of them. A
// kicker and one quiet word at the top (CLOSE, DONE or CANCEL), a title, the body, and
// for the host a wood band at the foot. The lobby stays under them, dimmed and inert.
//
//   lobbySheet(root, { kicker, close, title, body, band, test, onClose })  -> { el, body, close }
//   personSheet(root, { who, list, sceneNames, mute, host, view })          -> sheet
//   botSheet(root, { name, level, host, setLevel, remove })                 -> sheet
//   levelSheet(root, { kicker, title, value, pick })                        -> sheet
//   watchersSheet(root, { kicker, rows, open })                             -> sheet
//   sceneSheet(root, { kicker, choices, value, game, preview, pick })        -> sheet
//
// The words are LOBBY_SHEET_TEXT and BOT_PLAYS, which the iPhone and the TV mirror
// (docs/MULTIPLAYER.md "What the iPhone app mirrors").
import { h, button } from "./dom.js";
import { avatarImg, faceImg } from "./art.js";
import { coin, levelWord } from "./badges-board.js";
import { tagLine } from "./tag-line.js";
import { segBar } from "./seg.js";
import { sceneTiles } from "./scene-tiles.js";
import { cardLine, theirBadges, topBadges } from "./player-sheet.js";

export const LOBBY_SHEET_TEXT = {
  player: "Player",
  bot: "Bot",
  close: "CLOSE",
  done: "DONE",
  cancel: "CANCEL",
  guest: "guest",
  noProfile: "No profile yet.",
  // the three highest: others' badges carry no earned date yet, so not "newest"
  badges: "Top badges",
  view: "VIEW PROFILE",
  mute: "MUTE HOLLERS",
  unmute: "UNMUTE HOLLERS",
  muted: "Muted: their hollers stop on your screen only. They are not told.",
  host: "You are the host",
  move: (side) => `MOVE TO TEAM ${side}`,
  remove: "REMOVE FROM PITCH",
  level: "Level",
  removeBot: "REMOVE BOT",
  addBot: "Add a bot",
  watching: (n) => `Watching · ${n}`,
  scene: "Change scene",
  sceneNext: (name) => [name, "Starts with the next game."],
  options: "This game",
  setBy: (host) => `${host} (host) sets these.`,
};
const T = LOBBY_SHEET_TEXT;

// How each bot level plays: the line under its level in the bot's sheet, and (with
// `more`) its row in Add a bot.
export const BOT_PLAYS = {
  beginner: {
    line: "Tosses its kubbs and misses plenty.",
    more: "Good for learning.",
  },
  club: { line: "Hits its share and drops its kubbs in loose groups." },
  pro: { line: "Rarely misses. Drops tight groups.", more: "Bring your best." },
};
export const BOT_LEVELS = [
  ["beginner", "Beginner"],
  ["club", "Club"],
  ["pro", "Pro"],
];
export const botLevelName = (level) =>
  `${BOT_LEVELS.find(([v]) => v === level)?.[1] ?? "Club"} Bot`;

// A sheet over the lobby. close: the top word ([label, test]); band: the host's wood
// band, or null.
export function lobbySheet(
  root,
  {
    kicker,
    close: [word, wordTest] = [T.close, null],
    title = null,
    titleEl = null,
    body = [],
    band = null,
    test,
    onClose = null,
  },
) {
  const opener = document.activeElement;
  const titleId = `${test}-title`;
  const inner = h("div.lobby-sheet-body", body);
  const el = h(
    "div.lobby-sheet",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
      "data-test": test,
    },
    h(
      "div.lobby-sheet-head",
      h("span.lobby-sheet-kicker", kicker),
      button(word, () => close(), "quiet small", {
        "data-test": wordTest ?? `${test}-close`,
        "data-default": true,
      }),
    ),
    titleEl
      ? Object.assign(titleEl, { id: titleEl.id || titleId })
      : title
        ? h("h2.display.lobby-sheet-title", { id: titleId }, title)
        : null,
    inner,
    band
      ? h("div.lobby-sheet-band", { "data-test": `${test}-band` }, band)
      : null,
  );
  const scrim = h("div.scrim.player-scrim.lobby-sheet-scrim", el);
  const quieted = [...root.children].filter((c) => !c.inert);
  let closed = false;
  function close(why = "close") {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    scrim.remove();
    for (const c of quieted) c.inert = false;
    onClose?.(why);
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  }
  // Escape closes the top sheet, wherever the focus is (it moves in a frame late)
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    const top = [...document.querySelectorAll(".lobby-sheet-scrim")].at(-1);
    if (top !== scrim) return;
    e.stopPropagation();
    close("escape");
  };
  document.addEventListener("keydown", onKey, true);
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close("scrim");
  });
  root.append(scrim);
  for (const c of quieted) c.inert = true;
  requestAnimationFrame(() =>
    el.querySelector("[data-default]")?.focus({ preventScroll: true }),
  );
  return {
    el: scrim,
    body: inner,
    close,
    get closed() {
      return closed;
    },
  };
}

// The host's band: "You are the host", then its quiet words.
function hostBand(actions) {
  const shown = actions.filter(Boolean);
  if (!shown.length) return null;
  return [
    h("p.lobby-sheet-band-title", T.host),
    h("div.lobby-sheet-band-acts", shown),
  ];
}

// A person's sheet: a signed-in player's card, or a guest's.
// who: { kind: "player"|"guest", name, card? }; mute: { on, set(on) } | null;
// host: { move: [side, fn] | null, remove: fn } | null; view: fn | null (VIEW PROFILE).
export function personSheet(
  root,
  { who, list = null, sceneNames = [], mute = null, host = null, view = null },
) {
  const guest = who.kind !== "player";
  // "plain": social pitches off, so no profiles: the name and the host's band only
  const plain = who.kind === "plain";
  const face = guest
    ? faceImg({}, 64)
    : avatarImg(who.card?.king, 64, { alt: "" });
  face.classList.add("lobby-sheet-face");
  const top = guest ? [] : topBadges(theirBadges(list, who.card), 3);
  const said = h("p.lobby-sheet-note", { "data-test": "player-muted" });
  let muteBtn = null;
  if (mute) {
    muteBtn = button(
      mute.on ? T.unmute : T.mute,
      () => {
        mute.on = !mute.on;
        mute.set(mute.on);
        muteBtn.textContent = mute.on ? T.unmute : T.mute;
        muteBtn.setAttribute("aria-pressed", String(mute.on));
        said.textContent = mute.on ? T.muted : "";
      },
      "quiet small",
      {
        "data-test": "player-mute",
        "aria-pressed": String(!!mute.on),
      },
    );
    if (mute.on) said.textContent = T.muted;
  }
  const line = guest ? null : cardLine(who.card, sceneNames);
  const sheet = lobbySheet(root, {
    kicker: T.player,
    close: [T.close, "player-close"],
    test: "player-sheet",
    titleEl: h(
      "div.lobby-sheet-who",
      face,
      h(
        "div.lobby-sheet-words",
        h(
          "p.lobby-sheet-name",
          h("span.display", { "data-test": "player-sheet-name" }, who.name),
          guest && !plain ? h("span.lobby-guest", ` · ${T.guest}`) : null,
        ),
        plain
          ? null
          : guest
            ? h("p.lobby-sheet-line", T.noProfile)
            : line
              ? h("p.lobby-sheet-line", { "data-test": "player-line" }, line)
              : null,
        guest ? null : tagLine(who.card?.tag, { test: "player-tag" }),
      ),
    ),
    body: [
      top.length
        ? h(
            "div.lobby-sheet-badges",
            h("p.lobby-sheet-label", T.badges),
            h(
              "ul.lobby-sheet-badge-row",
              { "data-test": "player-top" },
              top.map((b) =>
                h(
                  "li",
                  { "data-badge": b.id },
                  coin(b.id, b.level, 56, b.steps),
                  h("span.lobby-badge-name", b.name),
                  h("span.lobby-badge-level", levelWord(b.level, b.steps)),
                ),
              ),
            ),
          )
        : null,
      !guest && view
        ? button(
            T.view,
            () => {
              sheet.close("view");
              view();
            },
            "wide",
            { "data-test": "player-view" },
          )
        : null,
      muteBtn ? h("div.lobby-sheet-acts", muteBtn) : null,
      mute ? said : null,
    ],
    band: host
      ? hostBand([
          host.move
            ? button(
                T.move(host.move[0]),
                () => {
                  sheet.close();
                  host.move[1]();
                },
                "quiet small",
                { "data-test": "player-move" },
              )
            : null,
          host.remove
            ? button(
                T.remove,
                () => {
                  sheet.close();
                  host.remove();
                },
                "quiet small",
                { "data-test": "member-kick" },
              )
            : null,
        ])
      : null,
  });
  sheet.el.querySelector(".lobby-sheet").dataset.kind = who.kind;
  return sheet;
}

// A bot's sheet: its face and name; the host's level bar and REMOVE BOT, else the line.
export function botSheet(root, { level, host = false, setLevel, remove }) {
  const nameEl = h("span.display", { "data-test": "player-sheet-name" });
  const face = h("span.lobby-sheet-face-box");
  const line = h("p.lobby-sheet-line", { "data-test": "bot-line" });
  const show = (v) => {
    nameEl.textContent = botLevelName(v);
    face.replaceChildren(faceImg({ bot: v }, 64));
    face.firstChild.classList.add("lobby-sheet-face");
    line.textContent = BOT_PLAYS[v]?.line ?? "";
  };
  show(level);
  const sheet = lobbySheet(root, {
    kicker: T.bot,
    close: [T.close, "player-close"],
    test: "player-sheet",
    titleEl: h(
      "div.lobby-sheet-who",
      face,
      h("div.lobby-sheet-words", h("p.lobby-sheet-name", nameEl)),
    ),
    body: [
      host
        ? h(
            "div.lobby-sheet-field",
            h("span.opt-label", { id: "bot-sheet-level" }, T.level),
            segBar({
              choices: BOT_LEVELS,
              value: level,
              key: "bot-level",
              labelledBy: "bot-sheet-level",
              onPick: (v) => {
                show(v);
                setLevel(v);
              },
            }).el,
          )
        : null,
      line,
      host
        ? h(
            "div.lobby-sheet-acts",
            button(
              T.removeBot,
              () => {
                sheet.close();
                remove();
              },
              "quiet small",
              { "data-test": "seat-remove" },
            ),
          )
        : null,
    ],
  });
  sheet.el.querySelector(".lobby-sheet").dataset.kind = "bot";
  return sheet;
}

// Add a bot (ADD BOT on a team) or a bot's level (LEVEL on its seat): the three levels as
// rows; one tap picks and closes. The tick marks `value`.
export function levelSheet(root, { kicker, title, value, pick, test }) {
  const sheet = lobbySheet(root, {
    kicker,
    close: [T.cancel, `${test}-cancel`],
    title,
    test,
    body: h(
      "ul.lobby-sheet-list.lobby-levels",
      BOT_LEVELS.map(([v]) =>
        h(
          "li",
          h(
            "button.lobby-row-btn",
            {
              type: "button",
              "data-value": v,
              "aria-current": v === value ? "true" : null,
              onclick: () => {
                sheet.close("pick");
                pick(v);
              },
            },
            faceImg({ bot: v }, 44),
            h(
              "span.lobby-row-words",
              h("span.display.lobby-row-title", botLevelName(v)),
              h(
                "span.lobby-row-line",
                [BOT_PLAYS[v].line, BOT_PLAYS[v].more]
                  .filter(Boolean)
                  .join(" "),
              ),
            ),
            h(
              "span.lobby-row-tick",
              { "aria-hidden": "true" },
              v === value ? "✓" : "",
            ),
          ),
        ),
      ),
    ),
  });
  return sheet;
}

// Who is watching: a row each (face, name, a guest's "· guest"); a row opens that
// player's sheet. rows: [{ id, name, face, guest }].
export function watchersSheet(root, { kicker, rows, open }) {
  const sheet = lobbySheet(root, {
    kicker,
    close: [T.done, "watchers-done"],
    title: T.watching(rows.length),
    test: "watchers-sheet",
    body: h(
      "ul.lobby-sheet-list",
      rows.map((r) =>
        h(
          "li",
          h(
            "button.lobby-row-btn",
            {
              type: "button",
              "data-member": r.id,
              "data-test": "watcher-row",
              onclick: () => {
                sheet.close("pick");
                open(r.id);
              },
            },
            r.face,
            h(
              "span.lobby-row-words",
              h(
                "span.lobby-row-name",
                r.name,
                r.guest ? h("span.lobby-guest", ` · ${T.guest}`) : null,
              ),
            ),
            h("span.lobby-row-chev", { "aria-hidden": "true" }, "›"),
          ),
        ),
      ),
    ),
  });
  return sheet;
}

// Change scene, the owner's: the nine tiles, the picked one ringed; a tap picks (the
// pitch behind shows it), DONE keeps it, CANCEL by the scrim or Escape puts it back.
export function sceneSheet(
  root,
  { kicker, choices, value, game = null, preview = null, pick },
) {
  let picked = value;
  const nameOf = (v) => choices.find(([c]) => c === v)?.[1] ?? v;
  const line = h("p.lobby-sheet-line", {
    "data-test": "lobby-scene-picker-line",
  });
  const drawLine = () => {
    const [name, rest] = T.sceneNext(nameOf(picked));
    line.replaceChildren(h("b", name), ` · ${rest}`);
  };
  const tiles = sceneTiles({
    choices,
    value,
    game,
    test: "lobby-scene-picker-tile",
    onPick: (v) => {
      picked = v;
      drawLine();
      preview?.(v);
    },
  });
  drawLine();
  const sheet = lobbySheet(root, {
    kicker,
    close: [T.done, "lobby-scene-picker-go"],
    title: T.scene,
    test: "lobby-scene-picker",
    body: [tiles.el, line],
    onClose: (why) => {
      tiles.stop();
      pick(why === "close" ? picked : null);
    },
  });
  return sheet;
}
