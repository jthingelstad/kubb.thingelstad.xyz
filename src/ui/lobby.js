// The lobby on a pitch link (docs/MULTIPLAYER.md "The lobby"), as the 3.0 polish's Lobby
// board draws it. The head is the pitch: its scene's picture (which opens the pitch's
// card), its name (else its tag), one line of facts ("Beach · Nearby · PIN"), its tag
// with COPY and SHARE. Then you, with your throw; the two teams, one line a player
// (face, name, throw), JOIN and ADD BOT under each; who is watching on one line; the
// hollers; "This game", the options folded into one line (the host's OPTIONS opens
// them; a wide screen shows them open); BACK and PLAY. A face or name opens that
// player's sheet (src/ui/lobby-sheets.js). Built once; update(state) changes only
// what changed, so a sheet or a pick is never interrupted by someone joining.
import { tagLine } from "./tag-line.js";
import { bot, botName } from "./bot-words.js";
import { linkOrigin } from "../site/config.js";
import { h, button, clear } from "./dom.js";
import { faceImg } from "./art.js";
import { GamesList } from "./games-list.js";
import { tonight, tonightWords } from "../replay/games.js";
import {
  MATCH_OPTIONS,
  TEAM_MAX,
  engineConstants,
  isSeat,
  lobbyOf,
  optionLabel,
  optionRows,
  optionsOf,
} from "../net/lobby.js";
import { roomEngine } from "../net/room-engine.js";
import { nameRow } from "./name-row.js";
import { segBar } from "./seg.js";
import { sceneId, sceneName, takesScene } from "../render/scenes.js";
import { sceneThumb } from "./scene-tiles.js";
import { togoUsed } from "./cards.js";
import { withoutKid } from "../game/kid-mode.js";
import { THROWS, THROW_DEFAULT } from "../game/throw-level.js";
import { HOLLER_LOBBY } from "../net/hollers.js";
import { lockIcon } from "./pin.js";
import { WIDE_QUERY } from "./wide.js";
import {
  BOT_LEVELS,
  botLevelName,
  botSheet,
  levelSheet,
  lobbySheet,
  watchersSheet,
  LOBBY_SHEET_TEXT,
} from "./lobby-sheets.js";

const TEAM_LABEL = { A: "Team A", B: "Team B" };

// ---------- the words (docs/MULTIPLAYER.md "What the iPhone app mirrors") ----------

export const LOBBY_TEXT = {
  you: "You",
  guest: "guest",
  host: "host",
  shuffle: "SHUFFLE",
  share: "SHARE",
  copied: "LINK COPIED",
  copyFailed: "COPY FAILED",
  join: (side) => `JOIN ${side}`,
  full: (side) => `${TEAM_LABEL[side]} IS FULL`,
  addBot: "ADD BOT",
  level: "Level",
  watching: "Watching",
  watchNone: "Nobody",
  more: (n) => `and ${n} more`,
  game: "This game",
  options: "OPTIONS",
  back: "BACK",
  play: "PLAY",
  changeScene: "CHANGE SCENE",
  quick: "Quick Pitch",
  quickLine: "today only",
  quickNote: "Sign in to make a pitch that lasts.",
  house: "House",
  pin: "PIN",
  modes: { invite: "Invite", open: "Open", nearby: "Nearby" },
  // the lobby's own names for the engine's rows and values (the Pickers board)
  rows: {
    opening: "First turns",
    raising: "Raise kubbs",
    wind: "Wind",
    togo: "Throw for first",
  },
  values: {
    opening: { "2-4-6": "2, 4, 6", six: "6 batons" },
    raising: { hand: "By hand", auto: "Auto" },
  },
  notes: {
    opening: {
      "2-4-6": "The first team throws 2 batons, the next 4, then 6 each.",
      six: "Every turn is 6 batons, the first one too.",
    },
    togo: {
      on: "A throw at the king picks who goes first.",
      off: "Team A throws first.",
    },
  },
  // the "This game" line: "2-4-6 · raise by hand · wind off"
  line: {
    opening: { "2-4-6": "2-4-6", six: "6 batons" },
    raising: { hand: "raise by hand", auto: "raise auto" },
    wind: (v) => `wind ${optionLabel("wind", v).toLowerCase()}`,
    togo: { on: "throw for first" },
    computer: (level) => `empty side: ${botLevelName(level)}`,
  },
};
const L = LOBBY_TEXT;
// "Std" in the lobby's narrow places (the Lobby board)
export const THROW_SHORT = { easy: "Easy", standard: "Std", hard: "Hard" };

// ---------- computer seats (engine 0.17; docs/SYSTEM.md "Computer seats") ----------

// A level as shown: the engine's words (its Computer row's labels).
export const LEVEL_WORD = {
  kid: "Kid",
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
};
// The Computer row in the options: the level of the computer on an empty side, shown
// while a side has nobody and no seat; with no empty side and a seat on the pitch, a
// Kid match switch (Kid is the match's, never a seat's); else not shown.
export const COMPUTER_ROW = {
  empty: "An empty side plays as",
  kid: "Kid match",
};
export const KID_SWITCH = [
  ["off", "Off"],
  ["on", "On"],
];
export const KID_NOTE = "Kid match: every computer plays as Kid.";
// What the host's changes say, once, to a screen reader.
export const SEAT_SAYS = {
  add: (name, side, level) =>
    `${name} joins ${TEAM_LABEL[side]} at ${LEVEL_WORD[level] ?? level}.`,
  level: (name, level) => `${name} now plays at ${LEVEL_WORD[level] ?? level}.`,
  up: (name) => `${name} moves up.`,
  down: (name) => `${name} moves down.`,
  across: (name, side) => `${name} moves to ${TEAM_LABEL[side]}.`,
  remove: (name) => `${name} is off the team.`,
};

// A seat read as one thing: "Bold Birch, computer, Pro, 2 of 3 in Team A".
export function seatSpoken(name, level, place, of, side) {
  return `${name}, ${bot("computer")}, ${LEVEL_WORD[level] ?? level}, ${place} of ${of} in ${TEAM_LABEL[side]}`;
}
// A seat's words: "Bold Birch · computer · Pro".
export function seatLine(name, level) {
  return `${name} · ${bot("computer")} · ${LEVEL_WORD[level] ?? level}`;
}
// the engine's rows the lobby leaves out: the set, which the scene decides, and Games
// (2.1.2: every START is one game), and the scene, the owner's (CHANGE SCENE)
export const HIDDEN_ROWS = new Set(["set", "games"]);
// the options' order in the lobby (the Pickers board), the empty side's last
const LOBBY_ORDER = ["opening", "raising", "wind", "togo", "computer"];

// The head's line of facts (the Lobby board): "Beach · Nearby · PIN", a house pitch's
// "Park · House · Club", a Quick Pitch's "Park · today only". pin: the lock goes before
// "PIN" (drawn by headLine).
export function headFacts({
  scene,
  mode = null,
  pin = false,
  quick = false,
  house = null,
}) {
  if (quick) return { words: [scene, L.quickLine], pin: false };
  if (house)
    return { words: [scene, L.house, LEVEL_WORD[house] ?? house], pin: false };
  return {
    words: [scene, mode ? L.modes[mode] : null].filter(Boolean),
    pin: !!pin,
  };
}

// "2-4-6 · raise by hand · wind off" (the "This game" line)
export function gameLine(options, { computer = false } = {}) {
  const W = L.line;
  return [
    W.opening[options.opening] ?? null,
    W.raising[options.raising] ?? null,
    options.wind ? W.wind(options.wind) : null,
    W.togo[options.togo] ?? null,
    computer && options.computer && options.computer !== "kid"
      ? W.computer(options.computer)
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// "Lea Moss, Tom Reyes and 4 more"
export function watchingLine(names) {
  if (!names.length) return L.watchNone;
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} ${L.more(names.length - 2)}`;
}

// A lasting pitch's tag under its name in the lobby (3.0, the plan's "Tags"), from the
// document's pitchTag (backend/pitch-server/PROTOCOL.md). Nothing without a name or a
// tag: a Quick Pitch shows none, and a pitch with no name has its tag as its title. The
// line is built again only when the tag changes, so COPIED stays.
export function pitchTagRow() {
  const el = h("p.lobby-pitch-tag", {
    hidden: true,
    "data-test": "lobby-pitch-tag",
  });
  let shown;
  return {
    el,
    show(name, tag) {
      const want = name ? (tag ?? null) : null;
      if (want === shown) return;
      shown = want;
      const line = tagLine(want, { test: "lobby-pitch-tag-line" });
      el.replaceChildren(...(line ? [line] : []));
      el.hidden = !line;
    },
  };
}

export class Lobby {
  // hooks: { name(text), team(side|null), option(key, v), start(), share(), home(),
  //   teamName(side, t), addComputer(side, level), seatLevel(id, level),
  //   removeSeat(id), moveMember(id, side), kick(id), scene(choices, value),
  //   pitchCard(), holler(item), replay(), player(id, o) }
  constructor(cards, game, hooks, { code, name, profile = null }) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.code = code;
    this.closeFn = null;
    this.names = game.names;
    this.youName = name;
    this.profile = profile;
    this.botPick = "club";
    this.wide = globalThis.matchMedia?.(WIDE_QUERY) ?? null;
    this.wide?.addEventListener?.("change", () => this.placeOptions());

    // ---- the head: the pitch ----
    this.pic = h("button.lobby-pic", {
      type: "button",
      "data-test": "lobby-pic",
      "aria-label": "The pitch's card",
      onclick: () => {
        // one of the lobby's sheets: it closes when the lobby does
        const s = hooks.pitchCard?.();
        if (s) this.sheet(s);
      },
    });
    this.pitchNameText = h("span.lobby-pitch-name-text", {
      "data-test": "lobby-pitch-name-text",
    });
    this.pitchNameEl = h(
      "h2.display.lobby-pitch-name",
      { "data-test": "lobby-pitch-name" },
      this.pitchNameText,
    );
    this.status = h("span.lobby-status");
    this.headLine = h("p.lobby-head-line", { "data-test": "lobby-head-line" });
    this.sceneChange = button(
      L.changeScene,
      () => this.changeScene(),
      "quiet small",
      {
        "data-test": "lobby-scene-change",
        "aria-haspopup": "dialog",
        hidden: true,
      },
    );
    this.pitchTag = pitchTagRow();
    this.shareBtn = button(L.share, () => hooks.share(), "small", {
      "data-test": "share",
    });
    this.quickNote = h(
      "p.lobby-quick-note",
      { "data-test": "lobby-quick-note", hidden: true },
      L.quickNote,
    );

    // ---- you ----
    this.youFace = h("span.lobby-you-face");
    this.youNameEl = h("span.lobby-you-name", {
      "data-test": "lobby-you-name",
    });
    this.youGuest = h("span.lobby-guest", ` · ${L.guest}`);
    this.shuffleBtn = button(L.shuffle, () => this.shuffle(), "quiet small", {
      "data-test": "lobby-name-shuffle",
      hidden: true,
    });
    this.throwSeg = segBar({
      choices: THROWS.map(([v]) => [v, THROW_SHORT[v]]),
      value: game.throwLevel,
      key: "throw",
      labelledBy: "lobby-label-throw",
      onPick: (v) => game.setThrowLevel(v),
    });
    this.throwRow = h(
      "div.lobby-throw",
      { "data-test": "lobby-opt-throw", hidden: true },
      h("span.visually-hidden", { id: "lobby-label-throw" }, "Your throw"),
      this.throwSeg.el,
    );
    this.youEl = h(
      "div.lobby-you",
      { "data-test": "lobby-you" },
      this.youFace,
      h(
        "div.lobby-you-words",
        h("span.opt-label", L.you),
        h("p.lobby-you-line", this.youNameEl, this.youGuest),
        this.shuffleBtn,
      ),
      this.throwRow,
    );

    // ---- the teams ----
    this.teams = {};
    for (const side of ["A", "B"]) {
      const list = h("ul.roster", { "data-test": `team-${side}` });
      const count = h("span.team-count");
      const join = button(L.join(side), () => hooks.team(side), "small", {
        "data-test": `join-${side}`,
      });
      // the host's: a bot last in this team's order (docs/SYSTEM.md "Computer seats")
      const add = button(L.addBot, () => this.addBot(side), "small", {
        "data-test": `add-computer-${side}`,
        "aria-haspopup": "dialog",
        "aria-label": `Add a bot to ${TEAM_LABEL[side]}`,
        hidden: true,
      });
      const kidNote = h(
        "p.team-empty.team-kid",
        { "data-test": `team-${side}-kid`, hidden: true },
        bot(KID_NOTE),
      );
      const empty = h("p.team-empty");
      // a side of several plays under a team name, the host's to pick
      const teamName = h("div.team-name", {
        "data-test": `team-${side}-name-box`,
        hidden: true,
      });
      this.teams[side] = {
        list,
        count,
        join,
        add,
        kidNote,
        empty,
        teamName,
        row: null,
        listKey: null,
        el: h(
          `section.team.team-${side.toLowerCase()}`,
          h("h3.team-head", h("span", TEAM_LABEL[side]), count),
          teamName,
          list,
          kidNote,
          empty,
          h("div.team-btns", join, add),
        ),
      };
    }
    this.teamsEl = h("div.teams", this.teams.A.el, this.teams.B.el);
    // the host's seat changes, said once (docs/SYSTEM.md "Computer seats")
    this.said = h("p.visually-hidden", {
      role: "status",
      "aria-live": "polite",
      "data-test": "lobby-said",
    });
    // Watching: one line, which opens the list
    this.watchNames = h("span.lobby-watch-names", {
      "data-test": "watchers-names",
    });
    this.watchBtn = h(
      "button.lobby-watching",
      {
        type: "button",
        "data-test": "watchers",
        "aria-haspopup": "dialog",
        onclick: () => this.openWatchers(),
      },
      h("span.lobby-watch-label", L.watching),
      this.watchNames,
      h("span.lobby-row-chev", { "aria-hidden": "true" }, "›"),
    );
    // a watcher's lobby holler, under the Watching line: "Lea Moss: GOOD GAME!"
    this.watchSaid = h("p.lobby-watch-said", {
      "data-test": "lobby-watch-said",
      hidden: true,
    });
    // SIT OUT: stay in the lobby with no seat (the Words board)
    this.sitOut = button("SIT OUT", () => hooks.team(null), "quiet small", {
      "data-test": "sit-out",
    });

    // hollers between games (the Hollers board): READY!, ONE MORE?, GOOD GAME!, HANG ON,
    // each shown on its sender's row for four seconds
    this.hollerRow = h(
      "div.lobby-hollers",
      {
        role: "group",
        "aria-label": "Holler",
        "data-test": "lobby-hollers",
        hidden: !hooks.holler,
      },
      HOLLER_LOBBY.map((w) =>
        h(
          "button.holler-btn.holler-w",
          {
            type: "button",
            "data-shout": w,
            onclick: () => hooks.holler?.({ phrase: w }),
          },
          w,
        ),
      ),
    );

    // ---- this game ----
    this.gameLineEl = h("span.lobby-game-line", {
      "data-test": "lobby-game-line",
    });
    this.optionsBtn = button(L.options, () => this.openOptions(), "small", {
      "data-test": "lobby-options-open",
      "aria-haspopup": "dialog",
    });
    this.gameRow = h(
      "div.lobby-game",
      { "data-test": "lobby-game" },
      h(
        "button.lobby-game-words",
        {
          type: "button",
          "data-test": "lobby-game-read",
          onclick: () => this.openOptions(),
        },
        h("b", L.game),
        this.gameLineEl,
      ),
      this.optionsBtn,
    );
    // the options themselves: open on a wide screen, in a sheet on a phone
    this.optionsBox = h("div.lobby-options", { "data-test": "lobby-options" });
    this.optionsHome = h("div.lobby-options-home", this.optionsBox);

    // the pitch's last finished match, when the room keeps its replay
    this.replayBtn = button("REPLAY", () => hooks.replay?.(), "small", {
      "data-test": "lobby-replay",
      hidden: true,
    });
    // its result and the sentence once its replay has expired (src/replay/window.js)
    this.lastLine = h("p.lobby-last", {
      "data-test": "lobby-last",
      hidden: true,
    });
    this.startBtn = button(L.play, () => hooks.start(), "go big", {
      "data-test": "lobby-start",
    });
    this.waiting = h("p.waiting", { "data-test": "waiting" });
    this.note = h("p.lobby-note", {
      role: "status",
      hidden: true,
      "data-test": "lobby-note",
    });
    // what keeps the next match from starting, when the players' versions of the game
    // have no engine in common (Pitch.lobbyEngine)
    this.engineNote = h("p.lobby-note.lobby-engine", {
      role: "status",
      hidden: true,
      "data-test": "lobby-engine",
    });
    // tonight's running score on this pitch (src/replay/games.js tonight)
    this.tonightEl = h("p.lobby-tonight", {
      hidden: true,
      "data-test": "lobby-tonight",
    });
    // the pitch's games, from two (src/ui/games-list.js)
    this.games = new GamesList({
      link: (n) => `${linkOrigin()}/p/${code}#${n}`,
    });
    // About this pitch (src/ui/pitch-place.js): kept for a page that mounts it; the
    // lobby's head and the pitch's card carry what it said (3.0 polish)
    this.finding = h("div.lobby-finding", {
      "data-test": "lobby-finding",
      hidden: true,
    });

    this.el = h(
      "div.card.options.lobby.lobby-cols",
      { "data-test": "lobby" },
      // the Lobby board's order: the pitch, you, the teams, Watching, the hollers, This
      // game, BACK and PLAY. Three groups that are nothing on a narrow screen
      // (display: contents); on a wide one two columns: the pitch and its teams at the
      // left, this game, its options and the pitch's games at the right, the notes and
      // PLAY across both (game.css .lobby-cols)
      h(
        "div.lobby-main",
        (this.headEl = h(
          "header.lobby-head",
          this.pic,
          h(
            "div.lobby-head-words",
            this.pitchNameEl,
            h("div.lobby-head-facts", this.headLine, this.status),
            this.sceneChange,
          ),
        )),
        (this.headRow = h(
          "div.lobby-head-row",
          this.pitchTag.el,
          this.shareBtn,
        )),
        this.quickNote,
        this.youEl,
        this.teamsEl,
        h("div.lobby-watch-row", this.watchBtn, this.sitOut),
        this.watchSaid,
        this.hollerRow,
        this.said,
      ),
      h(
        "div.lobby-side",
        this.gameRow,
        this.optionsHome,
        this.tonightEl,
        this.games.el,
        h("div.lobby-replay-row", this.replayBtn),
        this.lastLine,
        this.finding,
      ),
      h(
        "div.lobby-tail",
        this.engineNote,
        this.note,
        h(
          "div.row.start-row",
          button(L.back, () => hooks.home(), "quiet", {
            "data-test": "lobby-home",
          }),
          this.waiting,
          this.startBtn,
        ),
      ),
    );
    this.optKey = null;
    this.headKey = null;
    this.setProfile(profile);
  }

  // ---------- hollers ----------

  // A lobby holler: on its sender's row for four seconds (the Hollers board)
  holler(from, { phrase, emoji }) {
    this.hollerSaid ??= new Map();
    this.hollerSaid.set(from, {
      text: phrase ?? emoji,
      until: Date.now() + 4000,
    });
    this.drawHollers();
    setTimeout(() => this.drawHollers(), 4050);
  }

  drawHollers() {
    for (const e of this.el.querySelectorAll(".lobby-holler")) e.remove();
    this.watchSaid.replaceChildren();
    const now = Date.now();
    for (const [id, { text, until }] of this.hollerSaid ?? []) {
      if (until <= now) {
        this.hollerSaid.delete(id);
        continue;
      }
      const at =
        this.el.querySelector(`li[data-member="${CSS.escape(id)}"]`) ??
        (id === this.st?.you ? this.youEl : null);
      if (at) {
        at.append(
          h("span.lobby-holler", { "data-test": "lobby-holler" }, text),
        );
        continue;
      }
      // someone watching: under the Watching line, by name
      if (this.watching?.some((m) => m.id === id))
        this.watchSaid.append(
          h(
            "span.lobby-holler",
            { "data-test": "lobby-holler", "data-member": id },
            `${this.st.nameOf(id)}: ${text}`,
          ),
        );
    }
    this.watchSaid.hidden = !this.watchSaid.childElementCount;
  }

  // hollers on or off here (Settings' Hollers, an observer)
  hollersShown(on) {
    this.hollerRow.hidden = !on;
  }

  // ---------- showing ----------

  get shown() {
    return !!this.closeFn;
  }

  show() {
    // held while the pitch's maker is making it (src/ui/make-pitch.js)
    if (this.closeFn || this.held) return;
    // (Cards.show closes us when another card takes the screen)
    this.closeFn = this.cards.show(this.el, this.game, {
      onClose: () => {
        this.closeFn = null;
        this.closeSheets();
        this.game?.showScene?.(null);
        // THIS PITCH'S GAMES goes with the lobby (a match the host starts)
        this.games.close();
      },
    });
    this.showScene();
  }

  // The pitch behind the lobby and the page show the room's Scene while the lobby
  // is up (a pitch whose next match cannot take one: the day); a match then draws
  // its own view's.
  showScene() {
    if (this.closeFn) this.game?.showScene?.(this.scene ?? "day");
  }

  hide() {
    this.games.close();
    this.closeSheets();
    if (this.closeFn) this.closeFn();
  }

  // Where the sheets go: the game's layer over everything (Pitch passes it in).
  get root() {
    return this.hooks.root?.() ?? this.el.closest("#ui") ?? document.body;
  }

  // One sheet at a time over the lobby.
  sheet(s) {
    this.openSheet?.close?.("replaced");
    this.openSheet = s;
    return s;
  }

  closeSheets() {
    this.openSheet?.close?.("lobby");
    this.openSheet = null;
  }

  // ---------- the pitch (Pitch.setHead) ----------

  // head: { scene, mode, pin, quick, house, owner } from the pitch's record and
  // document; the picture opens the pitch's card while it has one (not a Quick Pitch)
  setHead(head) {
    this.head = head;
    this.drawHead();
  }

  drawHead() {
    const hd = this.head ?? {};
    const scene = this.scene ?? "day";
    const key = JSON.stringify([hd, scene, !!this.ownScene]);
    if (key === this.headKey) return;
    this.headKey = key;
    this.pic.replaceChildren(
      sceneThumb(this.game, scene, { width: 144, height: 104 }),
    );
    this.pic.disabled = !hd.card;
    this.pic.dataset.scene = scene;
    const facts = headFacts({
      scene: sceneName(scene),
      mode: hd.mode ?? null,
      pin: hd.pin,
      quick: hd.quick,
      house: hd.house ?? null,
    });
    this.headLine.replaceChildren(
      facts.words.join(" · "),
      ...(facts.pin
        ? [" · ", h("span.lobby-pin", h("span.lobby-lock", lockIcon()), L.pin)]
        : []),
    );
    this.quickNote.hidden = !(hd.quick && !hd.signedIn);
    this.sceneChange.hidden = !this.ownScene;
  }

  // CHANGE SCENE, the owner's (the Pickers board)
  changeScene() {
    if (!this.ownScene || !this.sceneChoices) return;
    this.hooks.scene?.(this.sceneChoices, this.scene);
  }

  // The pitch's place and FOLLOW (src/ui/pitch-place.js), or nothing.
  setFinding(el) {
    clear(this.finding);
    if (el) this.finding.append(el);
    this.finding.hidden = !el;
  }

  // Show REPLAY or not.
  setReplay(on) {
    this.replayOn = on;
    this.replayBtn.hidden = !on || this.gamesOn;
  }

  // the pitch's games (src/replay/games.js): listed from two, in place of REPLAY
  setGames(lines, watch, now = Date.now()) {
    this.gamesOn = this.games.set(lines, watch);
    this.replayBtn.hidden = !this.replayOn || this.gamesOn;
    const t = tonight(lines, now);
    this.tonightEl.textContent = t ? tonightWords(t) : "";
    this.tonightEl.hidden = !t;
  }

  // The last match's result once its replay has expired, or null.
  setLast(text) {
    this.lastLine.textContent = text || "";
    this.lastLine.hidden = !text;
  }

  say(text) {
    this.note.textContent = text || "";
    this.note.hidden = !text;
    // a refusal is read where it is (PLAY's row stays at the foot while the card
    // scrolls): brought into view
    if (text && this.closeFn)
      this.note.scrollIntoView?.({ block: "center", behavior: "auto" });
  }

  // A seat change the host made, said once to a screen reader.
  announce(text) {
    this.said.textContent = "";
    if (text) requestAnimationFrame(() => (this.said.textContent = text));
  }

  // Why the next match cannot start, or null when it can. While it cannot, PLAY is off.
  setEngine(text) {
    if (this.engineNote.textContent !== (text || ""))
      this.engineNote.textContent = text || "";
    this.engineNote.hidden = !text;
    if (text) this.startBtn.disabled = true;
  }

  // ---------- you ----------

  // the signed-in player's card name (Pitch.setCardName), or null for a guest
  setProfile(p) {
    this.profile = typeof p === "string" && p !== "" ? p : null;
    this.drawYou();
  }

  // The device's name changed (Settings, or SHUFFLE here)
  setName(v) {
    if (typeof v === "string") this.youName = v;
    this.drawYou();
  }

  drawYou() {
    const name = this.profile ?? this.youName ?? "";
    if (this.youNameEl.textContent !== name) this.youNameEl.textContent = name;
    // a guest's made name carries "· guest" (the Lobby board), and SHUFFLE until they
    // take a seat (the Names board)
    this.youGuest.hidden = !!this.profile || !this.cardsOn;
    this.shuffleBtn.hidden =
      !!this.profile || !!this.mySide || !this.hooks.name;
  }

  shuffle() {
    let text = null;
    try {
      text = this.names.roll("player").text;
    } catch {
      text = null;
    }
    if (text) this.hooks.name?.(text);
  }

  // The device's throw changed (in Settings, or picked here): the row says it.
  setThrow(v) {
    this.throwSeg.set?.(v);
  }

  // ---------- the team names ----------

  // A side's team name: the host picks it in a name row, everyone else reads it.
  // Shown while the side has several players.
  teamNameShow(side, { several, isHost, name }) {
    const t = this.teams[side];
    t.teamName.hidden = !several;
    if (!several) return;
    // the host's row once the side has its rolled name (src/net/pitch.js
    // rollTeamNames); until then, and for everyone else, the name as text
    const mode = isHost && this.names.valid("team", name).ok ? "host" : "read";
    if (t.mode !== mode) {
      t.mode = mode;
      t.row = null;
      t.text = null;
      if (mode === "host")
        t.row = nameRow({
          names: this.names,
          kind: "team",
          text: name,
          label: `${TEAM_LABEL[side]}'s name`,
          key: `team-${side}-name`,
          onChange: (v) => this.hooks.teamName?.(side, v),
        });
      else
        t.text = h("p.team-title", { "data-test": `team-${side}-name-text` });
      t.teamName.replaceChildren(
        h("span.opt-label", "Plays as"),
        t.row ? t.row.el : t.text,
      );
    }
    if (t.row) t.row.set(name);
    else if (t.text.textContent !== name) t.text.textContent = name;
  }

  // ---------- the sheets ----------

  // ADD BOT on a team: the three levels; one tap seats that bot (the Pickers board)
  addBot(side) {
    if (!this.isHost) return;
    this.sheet(
      levelSheet(this.root, {
        kicker: TEAM_LABEL[side],
        title: LOBBY_SHEET_TEXT.addBot,
        value: this.botPick,
        test: "add-bot",
        pick: (v) => {
          this.botPick = v;
          this.hooks.addComputer?.(side, v);
        },
      }),
    );
  }

  // LEVEL on a bot's seat: the same rows under the bot's name
  botLevel(r) {
    this.sheet(
      levelSheet(this.root, {
        kicker: TEAM_LABEL[r.side],
        title: r.name,
        value: r.level,
        test: "bot-level",
        pick: (v) => this.hooks.seatLevel?.(r.id, v),
      }),
    );
  }

  // A bot's face or name: its sheet; the host's level bar and REMOVE BOT
  openBot(r) {
    this.sheet(
      botSheet(this.root, {
        level: r.level,
        host: this.isHost && this.open,
        setLevel: (v) => this.hooks.seatLevel?.(r.id, v),
        remove: () => this.hooks.removeSeat?.(r.id),
      }),
    );
  }

  // A person's face or name: their sheet (Pitch.openPlayer draws it); the host's band
  // moves them to the other team or takes them off the pitch
  openPerson(id, side) {
    const st = this.st;
    const host =
      this.isHost && this.open && id !== st.you
        ? {
            move: side
              ? [
                  side === "A" ? "B" : "A",
                  () => this.hooks.moveMember?.(id, side === "A" ? "B" : "A"),
                ]
              : null,
            remove: this.hooks.kick ? () => this.hooks.kick(id) : null,
          }
        : null;
    const s = st.player?.(id, { side, host });
    if (s) this.sheet(s);
  }

  // Watching: everyone on the pitch with no seat, a row each
  openWatchers() {
    const rows = this.watching ?? [];
    if (!rows.length) return;
    this.sheet(
      watchersSheet(this.root, {
        kicker: this.title ?? "",
        rows: rows.map((m) => ({
          id: m.id,
          name: this.st.nameOf(m.id),
          guest: this.cardsOn && !this.st.cardOf?.(m.id),
          face: this.st.faceOf
            ? faceEl(this.st.faceOf(m.id), "watcher-face", 44)
            : h("span"),
        })),
        open: (id) => this.openPerson(id, null),
      }),
    );
  }

  // OPTIONS (the host's) or the "This game" line (anyone's): the options in a sheet on
  // a phone; open beside the teams on a wide screen
  openOptions() {
    if (this.isWide()) {
      this.optionsBox.scrollIntoView?.({ block: "nearest" });
      return;
    }
    const s = lobbySheet(this.root, {
      kicker: this.title ?? "",
      close: [LOBBY_SHEET_TEXT.done, "lobby-options-done"],
      title: L.game,
      test: "lobby-options-sheet",
      body: [],
      onClose: () => {
        this.optionsSheet = null;
        this.placeOptions();
      },
    });
    this.optionsSheet = s;
    this.sheet(s);
    this.placeOptions();
  }

  isWide() {
    return !!this.wide?.matches;
  }

  // The options' box: in the sheet while it is open, else in the lobby (shown there on
  // a wide screen only)
  placeOptions() {
    const at = this.optionsSheet?.body ?? this.optionsHome;
    if (this.optionsBox.parentNode !== at) at.append(this.optionsBox);
  }

  // ---------- update ----------

  // st: { you, host, members, doc, status, nameOf(id), teamName(side), seatName(id),
  //   seatIsBot(id), bots, cardOf(id), faceOf(id), player(id, o), engine, ownScene,
  //   pitchName, pitchTag }, engine the major.minor the next match runs on (null when
  //   none is carried by all: then the newest's options are shown)
  update(st) {
    this.st = st;
    const l = lobbyOf(st.doc);
    this.cardsOn = !!st.cardOf;
    // st.pitchName: the pitch's name or null; st.pitchTag: its tag or null. It goes by
    // its name, else its tag; a Quick Pitch by its own words
    const pn = st.pitchName ?? null;
    const quick = !!this.head?.quick;
    const title = quick ? L.quick : (pn ?? st.pitchTag ?? null);
    this.title = title;
    this.pitchNameEl.hidden = !title;
    if (this.pitchNameText.textContent !== (title ?? ""))
      this.pitchNameText.textContent = title ?? "";
    this.pitchTag.show(quick ? null : pn, quick ? null : (st.pitchTag ?? null));
    // SHARE beside the tag; with no tag row (a title that is the tag, a Quick Pitch)
    // beside the title, so the head keeps to its lines
    const shareAt = this.pitchTag.el.hidden ? this.headEl : this.headRow;
    if (this.shareBtn.parentNode !== shareAt) shareAt.append(this.shareBtn);
    const byId = new Map(st.members.map((m) => [m.id, m]));
    const isHost = st.host === st.you;
    this.isHost = isHost;
    const open = st.status === "open";
    this.open = open;
    const mySide = l.teams.A.includes(st.you)
      ? "A"
      : l.teams.B.includes(st.you)
        ? "B"
        : null;
    this.mySide = mySide;
    // a Kid pitch: every computer plays as Kid, whatever its seat says
    const loaded = !st.engine || !!roomEngine(st.engine);
    const mm = st.engine && loaded ? st.engine : undefined;
    const options = optionsOf(st.doc, mm);
    const kid = options.computer === "kid";
    const comps = l.computers ?? {};
    const throws = takesThrows(st.engine);
    this.throwRow.hidden = !throws;
    // you: your face beside your name
    const youFace = st.faceOf ? st.faceOf(st.you) : null;
    const faceKey = JSON.stringify(youFace);
    if (faceKey !== this.youFaceKey) {
      this.youFaceKey = faceKey;
      this.youFace.replaceChildren(
        ...(youFace ? [faceEl(youFace, "you-face", 44)] : []),
      );
    }
    this.drawYou();
    // who is on each side, in throwing order: the members on the pitch and the seats
    const shown = {};
    for (const side of ["A", "B"])
      shown[side] = l.teams[side].filter((id) =>
        isSeat(id) ? !!comps[id] : byId.has(id),
      );
    const anySeat = ["A", "B"].some((s) => shown[s].some((id) => isSeat(id)));
    this.teamsEl.classList.toggle("has-seats", anySeat);

    for (const side of ["A", "B"]) {
      const t = this.teams[side];
      const ids = shown[side];
      const full = ids.length >= TEAM_MAX;
      t.count.textContent = `${ids.length} of ${TEAM_MAX}`;
      // the list is drawn again only when what it shows changed
      const rows = ids.map((id, i) => {
        if (!isSeat(id)) {
          const m = byId.get(id);
          return {
            id,
            side,
            name: st.nameOf(id),
            connected: !!m.connected,
            host: id === st.host,
            you: id === st.you,
            guest: this.cardsOn && !st.cardOf?.(id),
            face: st.faceOf ? st.faceOf(id) : null,
            // the person's throw beside the name (engine 1.3 on)
            throw: throws ? (m.me?.throw ?? THROW_DEFAULT) : null,
          };
        }
        const level = comps[id].level;
        return {
          id,
          side,
          seat: true,
          name: st.seatName?.(id) ?? botName(comps[id].level),
          isBot: !!st.seatIsBot?.(id),
          level,
          shownLevel: kid ? "kid" : level,
          place: i + 1,
          of: ids.length,
        };
      });
      const listKey = JSON.stringify([rows, isHost, open, kid, !!st.bots]);
      if (listKey !== t.listKey) {
        t.listKey = listKey;
        clear(t.list);
        for (const r of rows)
          t.list.append(
            r.seat
              ? seatRow(r, {
                  host: isHost && open,
                  bots: !!st.bots,
                  open: () => this.openBot(r),
                  level: () => this.botLevel(r),
                })
              : memberRow(r, {
                  open: st.player ? () => this.openPerson(r.id, side) : null,
                }),
          );
      }
      const other = side === "A" ? "B" : "A";
      t.empty.textContent = ids.length
        ? ""
        : shown[other].length
          ? bot("The computer plays this side.")
          : "Nobody yet.";
      t.empty.hidden = !t.empty.textContent;
      t.kidNote.hidden = !(kid && ids.some((id) => isSeat(id)));
      t.join.hidden = mySide === side;
      t.join.disabled = full;
      t.join.textContent = full ? L.full(side) : L.join(side);
      // gone when the team is full (the Lobby board)
      t.add.hidden = !isHost || full;
      t.add.disabled = !open;
      this.teamNameShow(side, {
        several: ids.length > 1,
        isHost,
        name: st.teamName?.(side) ?? TEAM_LABEL[side],
      });
    }
    const emptySide = ["A", "B"].some((s) => !shown[s].length);

    // Watching: "Lea Moss, Tom Reyes and 4 more", the line opening the list
    // (the others: you are on your own row above)
    const watching = st.members.filter(
      (m) =>
        m.id !== st.you &&
        !l.teams.A.includes(m.id) &&
        !l.teams.B.includes(m.id),
    );
    this.watching = watching;
    const wline = watchingLine(watching.map((m) => st.nameOf(m.id)));
    if (this.watchNames.textContent !== wline)
      this.watchNames.textContent = wline;
    this.watchBtn.disabled = !watching.length;
    this.sitOut.hidden = !mySide;

    // the options: the host's to set, everyone else's to read. The rows are the next
    // match's engine's, the values the room's. The Computer row's form: the empty
    // side's level, the Kid match switch (only to turn off one a document already
    // holds: docs/MULTIPLAYER.md "Kid matches"), or none.
    const computerRow = emptySide
      ? "empty"
      : anySeat && options.computer === "kid"
        ? "kid"
        : null;
    const hostName = st.host ? st.nameOf(st.host) : null;
    const key = JSON.stringify([
      isHost,
      options,
      mm ?? null,
      loaded,
      computerRow,
      hostName,
    ]);
    if (key !== this.optKey) {
      this.optKey = key;
      clear(this.optionsBox);
      const scened = loaded && takesScene(engineConstants(mm));
      this.scene = scened ? sceneId(options.scene) : "day";
      let rows, unavailable;
      try {
        const card = optionRows(this.scene, mm);
        rows = withoutKid(card.rows);
        unavailable = card.unavailable;
      } catch {
        rows = (
          mm
            ? engineConstants(mm).MATCH_OPTIONS
            : loaded
              ? MATCH_OPTIONS
              : MATCH_OPTIONS.filter(([k]) => k in l.options)
        ).filter(([k]) => !HIDDEN_ROWS.has(k));
      }
      rows = withoutKid(rows.filter(([k]) => !HIDDEN_ROWS.has(k)));
      // the scene's choices, for CHANGE SCENE (the owner's)
      this.sceneChoices = rows.find(([k]) => k === "scene")?.[2] ?? null;
      if (unavailable) this.optionsBox.append(h("p.opt-note", unavailable));
      const ordered = rows
        .filter(([k]) => k !== "scene")
        .sort(
          (a, b) =>
            (LOBBY_ORDER.indexOf(a[0]) + 1 || 99) -
            (LOBBY_ORDER.indexOf(b[0]) + 1 || 99),
        );
      for (const [k, label, choices] of ordered) {
        if (k === "computer") {
          this.computerRow(computerRow, choices, options, isHost);
          continue;
        }
        // no Throw for first row in a Kid match, where the engine skips it (togoUsed)
        if (k === "togo" && !togoUsed(options, computerRow != null)) continue;
        this.optRow(k, label, choices, options[k], isHost);
      }
      if (!isHost && hostName)
        this.optionsBox.append(
          h(
            "p.lobby-options-who",
            { "data-test": "lobby-options-who" },
            LOBBY_SHEET_TEXT.setBy(hostName),
          ),
        );
      this.gameLineEl.textContent = gameLine(options, {
        computer: computerRow === "empty",
      });
      this.showScene();
    }
    this.optionsBtn.hidden = !isHost;
    this.gameRow.classList.toggle("is-host", isHost);
    this.ownScene = !!st.ownScene && !l.started;
    this.drawHead();

    // THIS PITCH'S GAMES' head: the pitch's name and its scene
    this.games.setPitch({
      record: st.pitchRecord,
      name: st.pitchName ?? st.pitchTag ?? null,
      scene: sceneName(this.scene ?? "day"),
    });
    // anyone on a team, a seat too: PLAY with no person is the engine's to refuse, in
    // its own words (startCheck's `text`)
    const players = shown.A.length + shown.B.length;
    this.startBtn.hidden = !isHost;
    this.startBtn.disabled = players === 0 || st.status !== "open";
    this.waiting.hidden = isHost;
    this.waiting.textContent = st.host
      ? `Waiting for ${st.nameOf(st.host)} to start.`
      : "Waiting for the host to start.";
    const hint = bot(
      "Join a team to start. An empty side is played by the computer.",
    );
    if (isHost && players === 0) this.say(hint);
    else if (this.note.textContent === hint) this.say("");
    this.status.textContent =
      st.status === "connecting"
        ? "Connecting…"
        : st.status === "reconnecting"
          ? "Reconnecting…"
          : "";
    // lobby hollers on the rows just built
    this.drawHollers();
  }

  // One option: its capitals over the host's bar and the line under it; everyone
  // else reads "Wind ........ Off".
  optRow(k, label, choices, value, isHost) {
    const name = L.rows[k] ?? label;
    const words = choices.map(([v, w]) => [v, L.values[k]?.[v] ?? w]);
    const note = L.notes[k]?.[value] ?? null;
    if (isHost) {
      const id = `lobby-label-${k}`;
      this.optionsBox.append(
        h(
          "div.opt.lobby-opt",
          { "data-test": `lobby-opt-${k}` },
          h("span.opt-label", { id }, name),
          segBar({
            choices: words,
            value,
            key: k,
            labelledBy: id,
            onPick: (v) => this.hooks.option(k, v),
          }).el,
          note ? h("p.opt-note", note) : null,
        ),
      );
      return;
    }
    this.optionsBox.append(
      h(
        "div.opt.lobby-opt.lobby-opt-read",
        { "data-test": `lobby-opt-${k}` },
        h("span.lobby-opt-name", name),
        h(
          "span.opt-value",
          words.find(([v]) => v === value)?.[1] ?? optionLabel(k, value),
        ),
      ),
    );
  }

  // The Computer row (docs/SYSTEM.md "Computer seats"): "An empty side plays as"
  // while a side has nobody and no seat; "Kid match" Off/On with no empty side and a
  // seat on the pitch; nothing when no computer plays.
  computerRow(form, choices, options, isHost) {
    if (!form) return;
    const value = options.computer;
    const id = "lobby-label-computer";
    let bar;
    if (form === "empty")
      bar = isHost
        ? segBar({
            choices,
            value,
            key: "computer",
            labelledBy: id,
            onPick: (v) => this.hooks.option("computer", v),
          }).el
        : h(
            "span.opt-value",
            choices.find(([v]) => v === value)?.[1] ??
              optionLabel("computer", value),
          );
    else
      bar = isHost
        ? segBar({
            choices: KID_SWITCH,
            value: value === "kid" ? "on" : "off",
            key: "computer-kid",
            labelledBy: id,
            onPick: (v) =>
              this.hooks.option("computer", v === "on" ? "kid" : "club"),
          }).el
        : h("span.opt-value", value === "kid" ? "On" : "Off");
    this.optionsBox.append(
      h(
        `div.opt.lobby-opt${isHost ? "" : ".lobby-opt-read"}`,
        { "data-test": "lobby-opt-computer", "data-form": form },
        h(
          isHost ? "span.opt-label" : "span.lobby-opt-name",
          { id },
          COMPUTER_ROW[form],
        ),
        bar,
      ),
    );
  }
}

// A bot's row: its face and name (both open its sheet), and for the host LEVEL, which
// opens the three levels under its name (the Lobby board). A Kid match says Kid.
function seatRow(r, { host, bots = false, open, level }) {
  const named = !!r.isBot;
  const spoken = named
    ? seatSpoken(r.name, r.shownLevel, r.place, r.of, r.side).replace(
        `, ${bot("computer")},`,
        ",",
      )
    : seatSpoken(r.name, r.shownLevel, r.place, r.of, r.side);
  return h(
    "li.member.seat",
    {
      "aria-label": spoken,
      role: "group",
      "data-seat": r.id,
      "data-level": r.shownLevel,
    },
    whoBtn(
      bots ? faceEl({ bot: r.shownLevel }, "seat-face", 30) : null,
      h("span.member-name", r.name),
      open,
    ),
    // a generated seat name (a member on an older build) says what it is
    named
      ? null
      : h("span.member-note", `${bot("computer")} · ${LEVEL_WORD[r.level]}`),
    r.shownLevel === "kid"
      ? h("span.member-side", { "data-test": "seat-kid" }, LEVEL_WORD.kid)
      : host
        ? h(
            "button.lobby-level",
            {
              type: "button",
              "data-test": "seat-level",
              "aria-haspopup": "dialog",
              "aria-label": `${r.name}'s level`,
              onclick: level,
            },
            L.level,
          )
        : null,
  );
}

// A person's row: face, name (a guest's "· guest"), "host", their throw.
function memberRow(r, { open }) {
  return h(
    `li.member${r.connected ? "" : ".away"}`,
    {
      "data-member": r.id,
      title: r.connected ? null : "Not connected",
    },
    whoBtn(
      r.face ? faceEl(r.face, "member-face", 30) : null,
      h(
        "span.member-label",
        h("span.member-name", r.name),
        r.guest ? h("span.lobby-guest", ` · ${L.guest}`) : null,
      ),
      open,
    ),
    r.connected
      ? null
      : h(
          "span.visually-hidden",
          { "data-test": "member-away" },
          ", not connected",
        ),
    r.host
      ? h("span.member-note", { "data-test": "member-host" }, L.host)
      : null,
    r.throw
      ? h(
          "span.member-side.member-throw",
          { "data-test": "member-throw", "data-throw": r.throw },
          THROW_SHORT[r.throw] ?? THROW_SHORT.standard,
        )
      : null,
  );
}

// The face and name, one button opening that player's sheet where the page offers it.
function whoBtn(face, name, open) {
  return open
    ? h(
        "button.member-who",
        { type: "button", "data-test": "player-name", onclick: open },
        face,
        name,
      )
    : h("span.member-who", face, name);
}

// Whether the engine `mm` (the next match's) has throw levels (engine 1.3 on).
function takesThrows(mm) {
  // an engine not loaded yet is asked once it is (the lobby is drawn again then)
  if (mm && !roomEngine(mm)) return false;
  try {
    return Array.isArray(engineConstants(mm || undefined)?.THROW_LEVELS);
  } catch {
    return false;
  }
}

// The picture before a name in the lobby (src/ui/art.js faceImg).
function faceEl(who, test, px = 30) {
  const img = faceImg(who, px);
  img.dataset.test = test;
  return img;
}

export { BOT_LEVELS };
