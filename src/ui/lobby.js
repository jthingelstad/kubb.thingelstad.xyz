// The lobby on a pitch link (docs/MULTIPLAYER.md): your name (the device's
// generated name, in its name row: src/ui/name-row.js), the two teams with who is on
// them and, for a side of several, the team's name (the host's to pick), who is
// connected and who is host, who is watching, the link to share, who can join (open
// or invite only), the host's match options and START. Built once; update(state)
// changes only what changed, so picking a name is never interrupted by someone else
// joining.
import { tagLine } from "./tag-line.js";
import { bot, botName } from "./bot-words.js";
import { linkOrigin } from "../site/config.js";
import { kickButton } from "./out-of-step.js";
import { h, button, clear } from "./dom.js";
import { faceImg } from "./art.js";
import { GamesList } from "./games-list.js";
import { tonight, tonightWords } from "../replay/games.js";
import {
  MATCH_OPTIONS,
  SEAT_LEVELS,
  TEAM_MAX,
  engineConstants,
  isSeat,
  lobbyOf,
  optionLabel,
  optionRows,
  optionsOf,
} from "../net/lobby.js";
import { roomEngine } from "../net/room-engine.js";
import { youRow } from "./settings.js";
import { nameRow } from "./name-row.js";
import { segBar } from "./seg.js";
import { sceneId, sceneName, takesScene } from "../render/scenes.js";
import { scenePlate } from "./scene-tiles.js";
import { ROW_ORDER, togoUsed } from "./cards.js";
import { withoutKid } from "../game/kid-mode.js";
import { THROWS, THROW_WORD, THROW_DEFAULT } from "../game/throw-level.js";
import { FIND_WORDS } from "../net/finding.js";
import { HOLLER_LOBBY } from "../net/hollers.js";

// "Computer level", as the iPhone app and the solo card say it (the engine's label
// is "Computer")
const ROW_LABEL = { computer: "Computer level" };
const TEAM_LABEL = { A: "Team A", B: "Team B" };

// ---------- computer seats (engine 0.17; docs/SYSTEM.md "Computer seats") ----------

// A level as shown: the engine's words (its Computer row's labels).
export const LEVEL_WORD = {
  kid: "Kid",
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
};
// The Computer row beside seats: the level of the computer on an empty side, shown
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
// Everyone else's row: "Bold Birch · computer · Pro".
export function seatLine(name, level) {
  return `${name} · ${bot("computer")} · ${LEVEL_WORD[level] ?? level}`;
}
// the engine's rows the lobby leaves out: the set, which the scene decides, and Games
// (2.1.2: every START is one game)
export const HIDDEN_ROWS = new Set(["set", "games"]);
export const ACCESS_NOTE = {
  invite: "Only people with the link can join.",
  open: "Listed under Open games on the home page: anyone can join.",
};

// A lasting pitch's tag under its name in the lobby (3.0, the plan's "Tags": "it shows
// under the pitch's name on its card and in the lobby"), from the document's pitchTag
// (backend/pitch-server/PROTOCOL.md). Nothing without a name or a tag: a Quick Pitch
// has no tag. The line is built again only when the tag changes, so COPIED stays.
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
  // hooks: { name(text), settings?(), team(side|null), option(key, v),
  //          start(), share(), home(), menu() }
  constructor(cards, game, hooks, { code, name, profile = null }) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.code = code;
    this.closeFn = null;

    // one "You" row: your name, this device's (src/game/player-name.js), picked in
    // MENU's Settings, never here; no level, as a person throws on one meter from engine 0.13
    // (src/game/throw-level.js). Signed in with a profile, its name (the one this player
    // is on the pitch), with no picker
    this.names = game.names;
    this.you = youRow("lobby", {
      names: this.names,
      name,
      profile,
      // a guest changes their name in Settings, not on the pitch (Jamie, 2026-12-10)
      change: false,
      setName: (t) => hooks.name(t),
      settings: hooks.settings ?? null,
      caption: "You are",
    });

    // the person's throw (engine 1.3 on), the device's, under the name: shown only
    // while the next match's engine has throw levels (a pitch with an engine 1.0
    // player has none)
    this.throwSeg = segBar({
      choices: THROWS,
      value: game.throwLevel,
      key: "throw",
      labelledBy: "lobby-label-throw",
      onPick: (v) => game.setThrowLevel(v),
    });
    this.throwRow = h(
      "div.opt",
      { "data-test": "lobby-opt-throw", hidden: true },
      h("span.opt-label", { id: "lobby-label-throw" }, "Throw"),
      this.throwSeg.el,
    );

    this.teams = {};
    for (const side of ["A", "B"]) {
      const list = h("ul.roster", { "data-test": `team-${side}` });
      const count = h("span.team-count");
      const join = button(`JOIN ${side}`, () => hooks.team(side), "small", {
        "data-test": `join-${side}`,
      });
      // the host's: a computer player last in this team's order (docs/SYSTEM.md
      // "Computer seats")
      const add = button(
        bot("ADD COMPUTER"),
        () => hooks.addComputer?.(side),
        "small",
        {
          "data-test": `add-computer-${side}`,
          "data-focus": `add-${side}`,
          "aria-label": `${bot("Add a computer player to")} ${TEAM_LABEL[side]}`,
          hidden: true,
        },
      );
      const kidNote = h(
        "p.team-empty.team-kid",
        { "data-test": `team-${side}-kid`, hidden: true },
        bot(KID_NOTE),
      );
      const empty = h("p.team-empty");
      // a side of several plays under a team name, the host's to pick (a side of one
      // plays under its player's name)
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
          h("h3.team-head", TEAM_LABEL[side], count),
          teamName,
          list,
          kidNote,
          empty,
          join,
          add,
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
    this.watchList = h("p.watchers", { "data-test": "watchers" });
    // SIT OUT: stay in the lobby with no seat (the Words board; WATCH INSTEAD before)
    this.sitOut = button("SIT OUT", () => hooks.team(null), "quiet", {
      "data-test": "sit-out",
    });
    this.shareBtn = button("SHARE THE LINK", () => hooks.share(), "small", {
      "data-test": "share",
    });
    this.linkText = h(
      "span.link-text",
      new URL(linkOrigin()).host + location.pathname,
    );
    // the pitch's last finished match, when the room keeps its replay
    this.replayBtn = button(
      // REPLAY: a finished match again (the Words board; WATCH THE LAST MATCH before)
      "REPLAY",
      () => hooks.replay?.(),
      "small",
      { "data-test": "lobby-replay", hidden: true },
    );
    // the pitch's last finished match when its replay has expired (src/replay/window.js):
    // its result and the sentence, in place of WATCH THE LAST MATCH
    this.lastLine = h("p.lobby-last", {
      "data-test": "lobby-last",
      hidden: true,
    });
    this.optionsBox = h("div.lobby-options", { "data-test": "lobby-options" });
    this.startBtn = button("START", () => hooks.start(), "go big", {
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
    this.status = h("span.lobby-status");
    // what the pitch goes by (3.0; src/net/pitch-names.js): its typed name, else its
    // tag (Jamie, 2026-12-10: "Never the name generator"), only while accounts are on
    this.pitchNameText = h("span.lobby-pitch-name-text", {
      "data-test": "lobby-pitch-name-text",
    });
    this.pitchNameEl = h(
      "p.lobby-pitch-name",
      { hidden: true, "data-test": "lobby-pitch-name" },
      this.pitchNameText,
    );
    // its tag under its name (3.0); a pitch with no name shows its tag once, above
    this.pitchTag = pitchTagRow();
    // tonight's running score on this pitch (2.1.2: no Games setting, every START is
    // one game; src/replay/games.js tonight), from the pitch's games
    this.tonightEl = h("p.lobby-tonight", {
      hidden: true,
      "data-test": "lobby-tonight",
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

    // the pitch's games, from two (src/ui/games-list.js)
    this.games = new GamesList({
      link: (n) => `${linkOrigin()}/p/${code}#${n}`,
    });
    this.el = h(
      "div.card.options.lobby.lobby-cols",
      { "data-test": "lobby" },
      // the Lobby board's order (2.1.2): the pitch and SHARE first, then the teams,
      // then the match, then About this pitch near the end. Three groups that are
      // nothing on a narrow screen (display: contents, so the order is the one above);
      // on a wide one the Desktop board's two columns: the pitch and its teams at the
      // left, tonight's games, the match and About this pitch at the right, the notes
      // and START across both (game.css .lobby-cols)
      h(
        "div.lobby-main",
        h("p.kicker", `PITCH ${code}  `, this.status),
        this.pitchNameEl,
        this.pitchTag.el,
        h("div.share-row", this.shareBtn, this.linkText, this.replayBtn),
        h("h2.display.lobby-pick", "Pick a side"),
        this.tonightEl,
        this.you.el,
        this.throwRow,
        this.teamsEl,
        this.hollerRow,
        this.said,
        h("div.watch-row", this.watchList, this.sitOut),
      ),
      h(
        "div.lobby-side",
        this.games.el,
        this.lastLine,
        this.optionsBox,
        // About this pitch: its place, Who can find it, FOLLOW (2.1,
        // src/ui/pitch-place.js), while socialOn("pitches")
        (this.finding = h("div.lobby-finding", {
          "data-test": "lobby-finding",
          hidden: true,
        })),
      ),
      h(
        "div.lobby-tail",
        this.engineNote,
        this.note,
        h(
          "div.row.start-row",
          button("HOME", () => hooks.home(), "quiet", {
            "data-test": "lobby-home",
          }),
          this.waiting,
          this.startBtn,
        ),
      ),
    );
    this.optKey = null;
  }

  // A lobby holler: on its sender's row for four seconds (the Hollers board)
  // (a team's row, or their name under Watching for a member on no side); kept here
  // and drawn again after each update, which builds those anew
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
    const now = Date.now();
    for (const [id, { text, until }] of this.hollerSaid ?? []) {
      if (until <= now) {
        this.hollerSaid.delete(id);
        continue;
      }
      const at = this.el.querySelector(`[data-member="${CSS.escape(id)}"]`);
      at?.append(h("span.lobby-holler", { "data-test": "lobby-holler" }, text));
    }
  }

  // hollers on or off here (Settings' Hollers, an observer)
  hollersShown(on) {
    this.hollerRow.hidden = !on;
  }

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
    if (this.closeFn) this.closeFn();
  }

  // The pitch's place and WATCH THIS PITCH (src/ui/pitch-place.js), or nothing.
  setFinding(el) {
    clear(this.finding);
    if (el) this.finding.append(el);
    this.finding.hidden = !el;
    // About this pitch has Who can find it (2.1.2): the options' Who can join goes
    this.accessInFinding = !!el;
    this.optKey = null;
  }

  // Show WATCH THE LAST MATCH or not.
  setReplay(on) {
    this.replayOn = on;
    this.replayBtn.hidden = !on || this.gamesOn;
  }

  // the pitch's games (src/replay/games.js): listed from two, in place of WATCH THE
  // LAST MATCH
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
    // a refusal is read where it is (START's row stays at the foot while the card
    // scrolls): brought into view
    if (text && this.closeFn)
      this.note.scrollIntoView?.({ block: "center", behavior: "auto" });
  }

  // A seat change the host made, said once to a screen reader.
  announce(text) {
    this.said.textContent = "";
    if (text) requestAnimationFrame(() => (this.said.textContent = text));
  }

  // Why the next match cannot start, or null when it can. While it cannot, START is off.
  setEngine(text) {
    if (this.engineNote.textContent !== (text || ""))
      this.engineNote.textContent = text || "";
    this.engineNote.hidden = !text;
    if (text) this.startBtn.disabled = true;
  }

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

  // st: { you, host, members, doc, status, nameOf(id), teamName(side), seatName(id),
  //   player(id, { side, level? }) (a name opens the Player board's sheet),
  // engine }, engine the major.minor the next match runs on (null when none is
  // carried by all: then the newest's options are shown)
  update(st) {
    const l = lobbyOf(st.doc);
    // st.pitchName: the pitch's name or null; st.pitchTag: its tag or null. It goes by
    // its name, else its tag
    const pn = st.pitchName ?? null;
    const title = pn ?? st.pitchTag ?? null;
    this.pitchNameEl.hidden = !title;
    if (this.pitchNameText.textContent !== (title ?? ""))
      this.pitchNameText.textContent = title ?? "";
    this.pitchTag.show(pn, st.pitchTag ?? null);
    const byId = new Map(st.members.map((m) => [m.id, m]));
    const isHost = st.host === st.you;
    const mySide = l.teams.A.includes(st.you)
      ? "A"
      : l.teams.B.includes(st.you)
        ? "B"
        : null;
    // a Kid pitch: every computer plays as Kid, whatever its seat says (the seat keeps
    // its own level for when Kid is switched off)
    const loaded = !st.engine || !!roomEngine(st.engine);
    const mm = st.engine && loaded ? st.engine : undefined;
    const options = optionsOf(st.doc, mm);
    const kid = options.computer === "kid";
    const comps = l.computers ?? {};
    const throws = takesThrows(st.engine);
    this.throwRow.hidden = !throws;
    // who is on each side, in throwing order: the members on the pitch and the seats
    const shown = {};
    for (const side of ["A", "B"])
      shown[side] = l.teams[side].filter((id) =>
        isSeat(id) ? !!comps[id] : byId.has(id),
      );
    const anySeat = ["A", "B"].some((s) => shown[s].some((id) => isSeat(id)));
    this.teamsEl.classList.toggle("has-seats", anySeat);
    const open = st.status === "open";
    // where the keyboard is, to put it back after a list is drawn again
    const active = document.activeElement;
    const focus = this.teamsEl.contains(active)
      ? {
          key: active.dataset?.focus ?? null,
          add: active.closest(".team")?.querySelector("[data-focus^='add-']")
            ?.dataset.focus,
        }
      : null;

    for (const side of ["A", "B"]) {
      const t = this.teams[side];
      const ids = shown[side];
      const other = side === "A" ? "B" : "A";
      const full = ids.length >= TEAM_MAX;
      const otherFull = shown[other].length >= TEAM_MAX;
      t.count.textContent = ` ${ids.length} of ${TEAM_MAX}`;
      // the list is drawn again only when what it shows changed, and the keyboard
      // stays where it was (a seat's controls)
      const rows = ids.map((id, i) => {
        if (!isSeat(id)) {
          const m = byId.get(id);
          return {
            id,
            name: st.nameOf(id),
            connected: !!m.connected,
            host: id === st.host,
            you: id === st.you,
            // the person's throw beside the name (engine 1.3 on)
            throw: throws ? throwOf(m.me) : null,
          };
        }
        const level = comps[id].level;
        return {
          id,
          seat: true,
          name: st.seatName?.(id) ?? botName(comps[id].level),
          isBot: !!st.seatIsBot?.(id),
          level,
          shownLevel: kid ? "kid" : level,
          first: i === 0,
          last: i === ids.length - 1,
          // the doc's places of the rows either side, for a move up or down
          up: i > 0 ? l.teams[side].indexOf(ids[i - 1]) : null,
          down: i < ids.length - 1 ? l.teams[side].indexOf(ids[i + 1]) : null,
          place: i + 1,
          of: ids.length,
        };
      });
      const cards = rows.map((r) =>
        r.seat ? null : (st.cardOf?.(r.id) ?? null),
      );
      const listKey = JSON.stringify([
        rows,
        isHost,
        open,
        otherFull,
        kid,
        cards,
        !!st.bots,
      ]);
      if (listKey !== t.listKey) {
        t.listKey = listKey;
        clear(t.list);
        for (const r of rows)
          t.list.append(
            r.seat
              ? seatRow(r, {
                  side,
                  other,
                  host: isHost && open,
                  otherFull,
                  hooks: this.hooks,
                  bots: !!st.bots,
                  // the bot's name opens its sheet (the Player board)
                  player: st.player
                    ? () => st.player(r.id, { side, level: r.shownLevel })
                    : null,
                })
              : memberRow(byId.get(r.id), st, r.throw, {
                  // the host's TAKE OFF on everyone else's row (PROTOCOL.md `kick`)
                  kick: isHost && open && !r.you ? this.hooks.kick : null,
                  side,
                }),
          );
      }
      t.empty.textContent = ids.length
        ? ""
        : shown[other].length
          ? bot("The computer plays this side.")
          : "Nobody yet.";
      t.empty.hidden = !t.empty.textContent;
      t.kidNote.hidden = !(kid && ids.some((id) => isSeat(id)));
      t.join.hidden = mySide === side;
      t.join.disabled = full;
      t.join.textContent = full
        ? `${TEAM_LABEL[side]} IS FULL`
        : `JOIN ${side}`;
      t.add.hidden = !isHost;
      t.add.disabled = full || !open;
      this.teamNameShow(side, {
        several: ids.length > 1,
        isHost,
        name: st.teamName?.(side) ?? TEAM_LABEL[side],
      });
    }
    if (focus?.key && !this.teamsEl.contains(document.activeElement))
      refocus(this.teamsEl, focus);
    const emptySide = ["A", "B"].some((s) => !shown[s].length);

    const watching = st.members.filter(
      (m) => !l.teams.A.includes(m.id) && !l.teams.B.includes(m.id),
    );
    clear(this.watchList);
    // "Ana Quill (you, host)"; with nobody off the teams, "No one watching" (QA
    // 2026-12-10)
    if (!watching.length)
      this.watchList.append(
        h("span.watch-none", { "data-test": "watch-none" }, "No one watching"),
      );
    else this.watchList.append(h("span.opt-label", "Watching "));
    watching.forEach((m, i) => {
      if (i) this.watchList.append(", ");
      const marks = [
        m.id === st.you ? "you" : null,
        m.id === st.host ? "host" : null,
      ].filter(Boolean);
      this.watchList.append(
        h(
          `span.who${m.connected ? "" : ".away"}`,
          { "data-member": m.id },
          // a watcher's avatar (a signed-in one's card; 3.0), a guest's grey mark
          st.faceOf ? faceEl(st.faceOf(m.id), "watcher-face") : null,
          st.nameOf(m.id) + (marks.length ? ` (${marks.join(", ")})` : ""),
        ),
      );
    });
    this.sitOut.hidden = !mySide;

    // the options: the host's to set, everyone else's to read. The rows are the
    // next match's engine's (the computer's level since 0.9), the values the room's.
    // An older engine still loading: the five every engine has (`options`), none of
    // the newest's own, until it is in (the pitch draws the lobby again then).
    // the Computer row's form: the empty side's level, the Kid match switch, or none.
    // Kid is gone (src/game/kid-mode.js): no Kid on the empty side's row, and the
    // switch only to turn off a Kid match a document already holds (a pitch on 1.13
    // whose 2.0 host chose Kid: docs/MULTIPLAYER.md "Kid matches").
    const computerRow = emptySide
      ? "empty"
      : anySeat && options.computer === "kid"
        ? "kid"
        : null;
    const key = JSON.stringify([
      isHost,
      options,
      l.open,
      mm ?? null,
      loaded,
      computerRow,
      !!st.ownScene && !l.started,
    ]);
    if (key !== this.optKey) {
      this.optKey = key;
      clear(this.optionsBox);
      const access = l.open ? "open" : "invite";
      // Who can join, until About this pitch shows Who can find it (2.1.2, with the
      // pitches switch on; src/ui/pitch-place.js). Read only: it is chosen when the
      // pitch is made (src/ui/make-pitch.js; Jamie, 2026-12-10)
      if (!this.accessInFinding)
        this.optionsBox.append(
          h(
            "div.opt",
            { "data-test": "lobby-access" },
            h("span.opt-label", "Who can join"),
            h(
              "span.opt-value",
              { "data-test": "lobby-access-value" },
              l.open ? "Open" : "Invite only",
            ),
          ),
          h("p.access-note", ACCESS_NOTE[access]),
        );
      this.optionsBox.append(h("h3", "The match"));
      // the rows are the engine's card for the room's scene (engine 0.14,
      // `pitch.optionRows`): the Scene first, no Surface or Kubbs row (the scene
      // decides its surface and set, one unit since engine 1.10.0), then
      // Computer level (never Kid), Opening, Raising, Wind, as on the solo
      // card. An engine without optionRows (none carried today) walks its
      // MATCH_OPTIONS without the set, as before.
      const scened = loaded && takesScene(engineConstants(mm));
      this.scene = scened ? sceneId(options.scene) : "day";
      let rows, unavailable;
      try {
        // the pitch's card without the Games row (2.1.2: every START is one game;
        // a 2.0 host's best of on 1.13 plays on, its games shown one by one)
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
      const sceneRow = rows.find(([k]) => k === "scene");
      if (sceneRow) {
        // the Scene as a plate every player sees (2.1.2, scene first): its picture,
        // name, group and feeling
        const name =
          sceneRow[2].find(([v]) => v === this.scene)?.[1] ??
          optionLabel("scene", this.scene);
        this.optionsBox.append(
          h(
            "div.opt.opt-scene",
            { "data-test": "lobby-opt-scene", "aria-label": sceneRow[1] },
            scenePlate({
              id: this.scene,
              name,
              game: this.game,
              test: "lobby-scene",
              // the pitch's scene, chosen when it was made (2.1.2; Jamie,
              // 2026-12-10: "The pitch is the scene, its mode, a possible PIN
              // code. Those are not changeable."), and since 3.0 its owner's to
              // change between games (Jamie, 2026-12-11: "the owner of a pitch
              // should be able to change its scene."): CHANGE for the owner alone
              change:
                st.ownScene && !l.started && this.hooks.scene
                  ? () => this.hooks.scene(sceneRow[2], this.scene)
                  : null,
            }),
          ),
        );
      }
      if (unavailable) this.optionsBox.append(h("p.access-note", unavailable));
      const ordered = rows
        .filter(([k]) => k !== "scene")
        .sort(
          (a, b) =>
            (ROW_ORDER.indexOf(a[0]) + 1 || 99) -
            (ROW_ORDER.indexOf(b[0]) + 1 || 99),
        );
      for (const [k, label, choices] of ordered) {
        if (k === "computer") {
          this.computerRow(computerRow, choices, options, isHost);
          continue;
        }
        // no Throw to go row in a Kid match, where the engine skips it (togoUsed)
        if (k === "togo" && !togoUsed(options, computerRow != null)) continue;
        this.optionsBox.append(
          h(
            "div.opt",
            { "data-test": `lobby-opt-${k}` },
            h("span.opt-label", bot(ROW_LABEL[k] ?? label)),
            isHost
              ? seg(
                  choices,
                  options[k],
                  (v) => this.hooks.option(k, v),
                  k,
                  bot(ROW_LABEL[k] ?? label),
                ).el
              : h(
                  "span.opt-value",
                  choices.find(([v]) => v === options[k])?.[1] ??
                    optionLabel(k, options[k]),
                ),
          ),
        );
      }
      this.showScene();
    }

    // THIS PITCH'S GAMES' head: the pitch's name and its scene
    this.games.setPitch({
      name: st.pitchName ?? st.pitchTag ?? null,
      scene: sceneName(this.scene ?? "day"),
    });
    // anyone on a team, a seat too: START with no person is the engine's to refuse,
    // in its own words (startCheck's `text`)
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
      st.status === "open"
        ? ""
        : st.status === "connecting"
          ? "· CONNECTING"
          : st.status === "reconnecting"
            ? "· RECONNECTING"
            : "";
    // lobby hollers on the rows just built
    this.drawHollers();
  }

  // The device's name changed (in MENU, or picked here): the row says it.
  // the signed-in player's card name (Pitch.setCardName), or null for the guest's row
  setProfile(p) {
    this.you.setProfile(p);
  }

  setName(v) {
    this.you.setName(v);
  }

  // The device's throw changed (in Settings, or picked here): the row says it.
  setThrow(v) {
    this.throwSeg.set?.(v);
  }

  // The Computer row beside seats (docs/SYSTEM.md "Computer seats"): "An empty side
  // plays as" while a side has nobody and no seat; "Kid match" Off/On with no empty
  // side and a seat on the pitch; nothing when no computer plays.
  computerRow(form, choices, options, isHost) {
    if (!form) return;
    const value = options.computer;
    let bar;
    if (form === "empty")
      bar = isHost
        ? seg(
            choices,
            value,
            (v) => this.hooks.option("computer", v),
            "computer",
            COMPUTER_ROW.empty,
          ).el
        : h(
            "span.opt-value",
            choices.find(([v]) => v === value)?.[1] ??
              optionLabel("computer", value),
          );
    else
      bar = isHost
        ? seg(
            KID_SWITCH,
            value === "kid" ? "on" : "off",
            (v) => this.hooks.option("computer", v === "on" ? "kid" : "club"),
            "computer-kid",
            COMPUTER_ROW.kid,
          ).el
        : h("span.opt-value", value === "kid" ? "On" : "Off");
    this.optionsBox.append(
      h(
        "div.opt",
        { "data-test": "lobby-opt-computer", "data-form": form },
        h("span.opt-label", COMPUTER_ROW[form]),
        bar,
      ),
    );
  }
}

// A computer seat's row (docs/SYSTEM.md "Computer seats"). The host's: the name and
// " · computer", its level as a segmented bar (Kid in a Kid pitch, as a word), up and
// down in the team's order, across to the other team, and REMOVE. Everyone else's: one
// line, "Bold Birch · computer · Pro". Either way one group to a screen reader.
// r: the row (Lobby.update); o: { side, other, host, otherFull, hooks }.
function seatRow(
  r,
  { side, other, host, otherFull, hooks, bots = false, player = null },
) {
  // the bot mark (2.1, while socialOn("pitches"); Jamie, 2026-12-08: "folks should know
  // those are bots")
  // with the `bots` words on, the seat already says "bot": the mark is not said or
  // written twice ("Plucky Poplar BOT · Pro")
  const saysBot = bot("computer") !== "computer";
  // a name that says Bot itself ("Club Bot", engine 3.0.3) carries no mark at all: the
  // level is in the name (a generated seat name keeps the mark)
  const named = !!r.isBot;
  const spoken = named
    ? seatSpoken(r.name, r.shownLevel, r.place, r.of, side).replace(
        `, ${bot("computer")},`,
        ",",
      )
    : seatSpoken(r.name, r.shownLevel, r.place, r.of, side) +
      (bots && !saysBot ? `, ${FIND_WORDS.botSpoken}` : "");
  const kind = named || (bots && saysBot) ? "" : ` · ${bot("computer")}`;
  const botTag =
    bots && !named
      ? h(
          "span.tag.bot",
          { "data-test": "seat-bot", "aria-hidden": "true" },
          FIND_WORDS.bot,
        )
      : null;
  const base = {
    role: "group",
    "aria-label": spoken,
    "data-seat": r.id,
    "data-level": r.shownLevel,
  };
  // its level's bot avatar, with the bot mark (3.0)
  const face = bots ? faceEl({ bot: r.shownLevel }, "seat-face") : null;
  if (!host)
    return h(
      "li.member.seat",
      base,
      face,
      nameEl(r.name, player),
      botTag,
      // "Club Bot" says its level too: the level only where it differs (a Kid match)
      named && r.shownLevel === r.level
        ? null
        : h("span.seat-what", `${kind} · ${LEVEL_WORD[r.shownLevel]}`),
    );
  const k = (what) => `${r.id}:${what}`;
  const level =
    r.shownLevel === "kid"
      ? h("span.seat-kid", { "data-test": "seat-kid" }, LEVEL_WORD.kid)
      : segBar({
          choices: SEAT_LEVELS.map((v) => [v, LEVEL_WORD[v] ?? v]),
          value: r.level,
          onPick: (v) => hooks.seatLevel?.(r.id, v),
          key: k("level"),
          label: `${r.name}'s level`,
        }).el;
  for (const b of level.querySelectorAll("button"))
    b.dataset.focus = k("level");
  const small = (label, fn, focus, aria, off, test) =>
    button(label, fn, "small", {
      "data-focus": k(focus),
      "data-test": test,
      "aria-label": aria,
      disabled: off,
    });
  return h(
    "li.seat.seat-host",
    base,
    h(
      "div.seat-head",
      face,
      nameEl(r.name, player),
      botTag,
      kind ? h("span.seat-what", kind) : null,
    ),
    level,
    h(
      "div.seat-moves",
      small(
        "↑",
        () => hooks.moveSeat?.(r.id, side, r.up, "up"),
        "up",
        `Move ${r.name} up`,
        r.first,
        "seat-up",
      ),
      small(
        "↓",
        () => hooks.moveSeat?.(r.id, side, r.down, "down"),
        "down",
        `Move ${r.name} down`,
        r.last,
        "seat-down",
      ),
      small(
        `TO ${other}`,
        () => hooks.moveSeat?.(r.id, other, null, "across"),
        "across",
        `Move ${r.name} to ${TEAM_LABEL[other]}`,
        otherFull,
        "seat-across",
      ),
      button("REMOVE", () => hooks.removeSeat?.(r.id), "quiet", {
        "data-focus": k("remove"),
        "data-test": "seat-remove",
        "aria-label": `Remove ${r.name}`,
      }),
    ),
  );
}

// After the teams are drawn again: the keyboard back on the control it was on (by its
// data-focus; a level bar's chosen part), wherever its seat now is, else the next one
// along in that seat's row that is on, else (the seat removed) its team's ADD
// COMPUTER. focus: { key, add }.
function refocus(root, { key, add }) {
  const all = [...root.querySelectorAll("[data-focus]")];
  const at = all.filter((el) => el.dataset.focus === key && !el.disabled);
  const pick =
    at.find((el) => el.getAttribute("aria-checked") === "true") ?? at[0];
  if (pick) return pick.focus({ preventScroll: true });
  const seat = key.split(":").slice(0, 2).join(":");
  const after = ["level", "up", "down", "across", "remove"];
  const from = after.indexOf(key.split(":")[2]);
  const row = all.filter(
    (el) => el.dataset.focus.startsWith(seat + ":") && !el.disabled,
  );
  const next =
    row.find((el) => after.indexOf(el.dataset.focus.split(":")[2]) > from) ??
    row[0];
  if (next) return next.focus({ preventScroll: true });
  root.querySelector(`[data-focus="${add}"]`)?.focus({ preventScroll: true });
}

// A member's throw as the lobby says it: "Easy", "Standard" or "Hard".
const throwOf = (me) => THROW_WORD[me?.throw] ?? THROW_WORD[THROW_DEFAULT];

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
function faceEl(who, test) {
  const img = faceImg(who, 22);
  img.dataset.test = test;
  return img;
}

// A player's name: a button opening their sheet (the Player board) where the page offers
// it, else the name alone.
function nameEl(name, open) {
  return open
    ? h(
        "button.member-name.name-btn",
        { type: "button", "data-test": "player-name", onclick: open },
        name,
      )
    : h("span.member-name", name);
}

function memberRow(m, st, throwWord = null, { kick = null, side = null } = {}) {
  const tags = [];
  // a signed-in player's card (2.1, protocol revision 3, while socialOn("pitches")):
  // their avatar before the name (3.0: the picture, not its name), the country after
  // it, and a signed-in mark; a guest's grey mark before theirs
  const card = st.cardOf?.(m.id) ?? null;
  const face = st.cardOf
    ? faceEl(card ? { card: { king: card.king } } : {}, "member-face")
    : null;
  if (m.id === st.host) tags.push(h("span.tag", "HOST"));
  if (m.id === st.you) tags.push(h("span.tag.you", "YOU"));
  if (kick) tags.push(kickButton(st.nameOf(m.id), () => kick(m.id)));
  return h(
    `li.member${m.connected ? "" : ".away"}`,
    { "data-member": m.id },
    h("span.dot", {
      title: m.connected ? "Connected" : "Not connected",
      "aria-label": m.connected ? "connected" : "not connected",
    }),
    face,
    nameEl(st.nameOf(m.id), st.player ? () => st.player(m.id, { side }) : null),
    card
      ? h(
          "span.member-card",
          { "data-test": "member-card" },
          card.country ? [h("span.sep", " · "), card.country] : "",
          h(
            "span.tag.signed-in",
            {
              "data-test": "member-signed-in",
              title: FIND_WORDS.signedIn,
              "aria-label": FIND_WORDS.signedIn.toLowerCase(),
            },
            "✓",
          ),
        )
      : null,
    throwWord
      ? h(
          "span.member-throw",
          { "data-test": "member-throw" },
          h("span.sep", " · "),
          `${throwWord} throw`,
        )
      : null,
    tags,
  );
}

function seg(choices, value, onPick, key, label = null) {
  return segBar({ choices, value, onPick, key, label });
}
