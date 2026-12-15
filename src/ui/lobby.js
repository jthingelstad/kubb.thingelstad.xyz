// The lobby on a pitch link (docs/MULTIPLAYER.md "The lobby"), as the redesign's "A pitch
// with friends" boards draw it (LWait, LSeatOpen, LSeatPerson, LSeatBot, LMenu, LOptions,
// LGuest, LTablet; web 3.1.4). One thing to do, PLAY (READY for everyone but the host),
// and the seats, Us and Them, that a tap fills. Everything else is in a card: a seat's
// (invite, sit, add a bot; a player's profile, MOVE, REMOVE; a bot's level), the pitch
// menu (Share, Options, Change scene, PIN, Shuffle teams, the last game) and the game's
// options. Cards, never sheets, centered, at most 420 px.
//
// This class is what Pitch drives (src/net/pitch.js): it keeps the same calls the lobby
// always had (show, hide, update, say, setHead, setReplay, ...) and turns them into one
// view (a signal) that the screen, src/ui/lobby.jsx, draws with Preact. The words and
// the seats' plain rules are src/ui/lobby-words.js.
import { signal } from "@preact/signals";
import { bot, botName } from "./bot-words.js";
import { linkOrigin } from "../site/config.js";
import { h } from "./dom.js";
import { mount } from "./preact/bridge.js";
import { GamesList } from "./games-list.js";
import { tonight, tonightWords } from "../replay/games.js";
import {
  MATCH_OPTIONS,
  engineConstants,
  isSeat,
  lobbyOf,
  optionRows,
  optionsOf,
} from "../net/lobby.js";
import { roomEngine } from "../net/room-engine.js";
import { sceneId, sceneName, takesScene } from "../render/scenes.js";
import { togoUsed } from "./cards.js";
import { withoutKid } from "../game/kid-mode.js";
import { THROW_DEFAULT } from "../game/throw-level.js";
import { LobbyScreen } from "./lobby.jsx";
import {
  LOBBY_TEXT,
  LEVEL_WORD,
  SEAT_SAYS,
  BOT_LEVELS,
  botLevelName,
  headFacts,
  gameLine,
  watchingLine,
  seatPlan,
  sidesOf,
  sideWords,
  sidesChoices,
  seatSpoken,
} from "./lobby-words.js";

export {
  LOBBY_TEXT,
  LEVEL_WORD,
  SEAT_SAYS,
  BOT_LEVELS,
  botLevelName,
  headFacts,
  gameLine,
  watchingLine,
  seatSpoken,
};
export {
  seatLine,
  COMPUTER_ROW,
  KID_SWITCH,
  BOT_PLAYS,
} from "./lobby-words.js";

const L = LOBBY_TEXT;

// the engine's rows the lobby leaves out: the set, which the scene decides, and Games
// (every PLAY is one game); the scene is the owner's (Change scene in the menu)
export const HIDDEN_ROWS = new Set(["set", "games"]);
// the options' order (the LOptions board), the empty side's last
const LOBBY_ORDER = ["opening", "raising", "wind", "togo", "computer"];

export class Lobby {
  // hooks: { name(text), team(side|null), option(key, v), start(), share(), home(),
  //   teamName(side, t), addComputer(side, level), seatLevel(id, level),
  //   removeSeat(id), moveMember(id, side), kick(id), scene(choices, value),
  //   pitchCard(), holler(item), replay(), view(id), ready(on), shuffle(),
  //   sides(n), mute(id, on), root() }
  constructor(cards, game, hooks, { code, name, profile = null }) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.code = code;
    this.closeFn = null;
    this.names = game.names;
    this.youName = name;
    this.profile = typeof profile === "string" && profile ? profile : null;
    this.throwV = game.throwLevel ?? THROW_DEFAULT;
    this.head = {};
    this.noteText = "";
    this.engineText = "";
    this.saidText = "";
    this.replayOn = false;
    this.gamesOn = false;
    this.lastText = "";
    this.tonightText = "";
    this.hollersOn = !!hooks.holler;
    this.hollerSaid = new Map();
    this.finding = null;
    this.base = null;
    // what the screen draws, and the one card open over it (null: none)
    this.view = signal(null);
    this.card = signal(null);
    // the pitch's games, from two (src/ui/games-list.js)
    this.games = new GamesList({
      link: (n) => `${linkOrigin()}/p/${code}#${n}`,
    });
    this.act = this.actions();
    this.el = h("div.lb-host", { "data-test": "lobby-host" });
    mount(
      LobbyScreen,
      { view: this.view, card: this.card, act: this.act },
      this.el,
    );
    this.draw();
  }

  // What the screen's buttons do.
  actions() {
    const hk = this.hooks;
    const close = () => (this.card.value = null);
    return {
      back: () => hk.home?.(),
      open: (c) => (this.card.value = c),
      close,
      sit: (side) => {
        close();
        hk.team?.(side);
      },
      sitOut: () => {
        close();
        hk.team?.(null);
      },
      // the share card takes this card's place, or the card's Escape would close it
      // first (Codex on #474)
      share: () => {
        close();
        hk.share?.();
      },
      addBot: (side, level) => {
        this.botPick = level;
        close();
        hk.addComputer?.(side, level);
      },
      setLevel: (id, level) => hk.seatLevel?.(id, level),
      removeBot: (id) => {
        close();
        hk.removeSeat?.(id);
      },
      move: (id, side) => {
        close();
        hk.moveMember?.(id, side);
      },
      kick: (id) => {
        close();
        hk.kick?.(id);
      },
      // VIEW PROFILE: the profile takes the card's place, as the old sheet did
      view: (id) => {
        close();
        hk.view?.(id);
      },
      mute: (id, on) => {
        hk.mute?.(id, on);
        this.draw();
      },
      option: (k, v) => hk.option?.(k, v),
      sides: (n) => hk.sides?.(n),
      teamName: (side, t) => hk.teamName?.(side, t),
      scene: () => {
        if (!this.ownScene || !this.sceneChoices) return;
        close();
        hk.scene?.(this.sceneChoices, this.scene);
      },
      shuffleTeams: () => {
        close();
        hk.shuffle?.();
      },
      replay: () => {
        close();
        hk.replay?.();
      },
      games: () => {
        close();
        this.games.open();
      },
      pitchCard: () => {
        const s = hk.pitchCard?.();
        if (s) {
          close();
          this.sheet(s);
        }
      },
      start: () => hk.start?.(),
      ready: (on) => hk.ready?.(on),
      newName: () => this.shuffle(),
      setThrow: (v) => this.game.setThrowLevel?.(v),
      holler: (w) => hk.holler?.({ phrase: w }),
      names: this.names,
    };
  }

  // ---------- hollers ----------

  // A lobby holler: on its sender's seat for four seconds
  holler(from, { phrase, emoji }) {
    this.hollerSaid.set(from, {
      text: phrase ?? emoji,
      until: Date.now() + 4000,
    });
    this.draw();
    setTimeout(() => this.draw(), 4050);
  }

  // hollers on or off here (Settings' Hollers; off with emotes)
  hollersShown(on) {
    const v = !!on && !!this.hooks.holler;
    if (v === this.hollersOn) return;
    this.hollersOn = v;
    this.draw();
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
      scrim: "lobby-scrim",
      onClose: () => {
        this.closeFn = null;
        this.card.value = null;
        this.closeSheets();
        this.game?.showScene?.(null);
        // the pitch's games go with the lobby (a match the host starts)
        this.games.close();
      },
    });
    this.showScene();
  }

  // The pitch behind the lobby shows the room's scene while the lobby is up (a pitch
  // whose next match cannot take one: the day); a match then draws its own view's.
  showScene() {
    if (this.closeFn) this.game?.showScene?.(this.scene ?? "day");
  }

  hide() {
    this.games.close();
    this.card.value = null;
    this.closeSheets();
    if (this.closeFn) this.closeFn();
  }

  // Where another screen's sheets go: the game's layer over everything.
  get root() {
    return this.hooks.root?.() ?? this.el.closest?.("#ui") ?? document.body;
  }

  // One sheet of another screen's (the pitch's card, the scene picker, a profile) at a
  // time over the lobby; it closes with the lobby.
  sheet(s) {
    this.openSheet?.close?.("replaced");
    this.openSheet = s;
    return s;
  }

  closeSheets() {
    this.openSheet?.close?.("lobby");
    this.openSheet = null;
  }

  // ---------- what Pitch tells it ----------

  // head: { mode, pin, quick, house, card, signedIn, pinCode, maker }
  setHead(head) {
    this.head = head ?? {};
    this.draw();
  }

  // The pitch's place and FOLLOW (src/ui/pitch-place.js), kept for a page that mounts
  // it; the pitch's card carries it.
  setFinding(el) {
    this.finding = el ?? null;
  }

  setReplay(on) {
    this.replayOn = !!on;
    this.draw();
  }

  // the pitch's games (src/replay/games.js): listed from two, in place of REPLAY
  setGames(lines, watch, now = Date.now()) {
    this.gamesOn = this.games.set(lines, watch);
    const t = tonight(lines, now);
    this.tonightText = t ? tonightWords(t) : "";
    this.draw();
  }

  // The last match's result once its replay has expired, or null.
  setLast(text) {
    this.lastText = text || "";
    this.draw();
  }

  // A word over PLAY: a refusal, a change made, a pitch not reached yet.
  say(text) {
    this.noteText = text || "";
    this.draw();
  }

  // A seat change the host made, said once to a screen reader.
  announce(text) {
    this.saidText = "";
    this.draw();
    if (text)
      requestAnimationFrame(() => {
        this.saidText = text;
        this.draw();
      });
  }

  // Why the next match cannot start, or null when it can. While it cannot, PLAY is off.
  setEngine(text) {
    if ((text || "") === this.engineText) return;
    this.engineText = text || "";
    this.draw();
  }

  // the signed-in player's card name (Pitch.setCardName), or null for a guest
  setProfile(p) {
    this.profile = typeof p === "string" && p !== "" ? p : null;
    this.draw();
  }

  // The device's name changed (Settings, or NEW NAME here)
  setName(v) {
    if (typeof v === "string") this.youName = v;
    this.draw();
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

  // The device's throw changed (in Settings, or picked here).
  setThrow(v) {
    this.throwV = v ?? THROW_DEFAULT;
    this.draw();
  }

  // ---------- update ----------

  // st: { you, host, members, doc, status, nameOf(id), teamName(side), seatName(id),
  //   seatIsBot(id), bots, cardOf(id), cardLine(card), faceOf(id), engine, ownScene, pitchName,
  //   pitchTag, pitchRecord, mutedOf(id) }, engine the major.minor the next match runs
  //   on (null when none is carried by all: then the newest's options are shown)
  update(st) {
    this.st = st;
    const l = lobbyOf(st.doc);
    const byId = new Map(st.members.map((m) => [m.id, m]));
    const isHost = st.host === st.you;
    const open = st.status === "open";
    const loaded = !st.engine || !!roomEngine(st.engine);
    const mm = st.engine && loaded ? st.engine : undefined;
    const options = optionsOf(st.doc, mm);
    const kid = options.computer === "kid";
    const comps = l.computers ?? {};
    const throws = takesThrows(st.engine);
    const cardsOn = !!st.cardOf;
    // a card's avatar and place, "Beach king · Göteborg, Sweden" (the old player sheet's)
    const aboutOf = (id) => {
      const card = st.cardOf?.(id);
      return card && st.cardLine ? st.cardLine(card) || null : null;
    };
    // who is on each side, in throwing order: the members on the pitch and the seats
    const shown = {};
    for (const side of ["A", "B"])
      shown[side] = l.teams[side].filter((id) =>
        isSeat(id) ? !!comps[id] : byId.has(id),
      );
    const mySide = shown.A.includes(st.you)
      ? "A"
      : shown.B.includes(st.you)
        ? "B"
        : null;
    // a READY left on: off again once you leave your seat or the pitch plays
    if (this.mySide && !mySide && byId.get(st.you)?.me?.ready)
      this.hooks.ready?.(false);
    this.mySide = mySide;
    this.isHost = isHost;
    this.open = open;
    const anySeat = ["A", "B"].some((s) => shown[s].some((id) => isSeat(id)));
    const sides = sidesOf(st.doc);
    const plan = seatPlan(shown, sides, { unseated: !mySide });
    const teamName = (s) => st.teamName?.(s) ?? `Team ${s}`;
    const word = sideWords(mySide, teamName);
    const seatOf = (id, side, i, of) => {
      if (isSeat(id)) {
        const level = comps[id].level;
        const name = st.seatName?.(id) ?? botName(level);
        const named = !!st.seatIsBot?.(id);
        return {
          kind: "bot",
          id,
          side,
          name,
          level,
          shownLevel: kid ? "kid" : level,
          face: st.faceOf ? { bot: kid ? "kid" : level } : null,
          line: kid
            ? LEVEL_WORD.kid
            : named
              ? L.bot
              : `${bot("computer")} · ${LEVEL_WORD[level] ?? level}`,
          // "Pro Bot, Pro, 1 of 2 in Team B" (a name that says Bot drops "computer")
          spoken: named
            ? seatSpoken(name, kid ? "kid" : level, i + 1, of, side).replace(
                `, ${bot("computer")},`,
                ",",
              )
            : seatSpoken(name, kid ? "kid" : level, i + 1, of, side),
        };
      }
      const m = byId.get(id);
      const you = id === st.you;
      const host = id === st.host;
      const ready = !host && m.me?.ready === true;
      const away = !m.connected;
      const guest = cardsOn && !st.cardOf?.(id);
      const thr = throws ? (m.me?.throw ?? THROW_DEFAULT) : null;
      const words = [
        you ? L.you : null,
        host ? L.host : null,
        ready ? L.isReady : null,
        away ? L.away : null,
      ].filter(Boolean);
      if (words.length <= (you ? 1 : 0))
        words.push(thr ? L.throwLine(thr) : guest ? L.guest : null);
      return {
        kind: you ? "you" : "person",
        id,
        side,
        // everyone's name as the pitch has it, yours too (a name the pitch server
        // refused reads as it does to the others)
        name: st.nameOf(id),
        face: st.faceOf ? st.faceOf(id) : null,
        host,
        ready,
        away,
        guest,
        throw: thr,
        tag: st.cardOf?.(id)?.tag ?? null,
        about: aboutOf(id),
        line: words.filter(Boolean).join(" · "),
      };
    };
    const seats = {};
    for (const side of ["A", "B"]) {
      const ids = shown[side];
      seats[side] = plan[side].map((s, i) =>
        s.open
          ? { kind: "open", side, key: `open-${side}-${i}` }
          : seatOf(s.id, side, i, ids.length),
      );
    }
    // Watching: everyone on the pitch with no seat (you first, when you have none)
    const watchers = st.members
      .filter((m) => !shown.A.includes(m.id) && !shown.B.includes(m.id))
      .sort((a, b) => (a.id === st.you ? -1 : b.id === st.you ? 1 : 0))
      .map((m) => ({
        id: m.id,
        you: m.id === st.you,
        name: st.nameOf(m.id),
        face: st.faceOf ? st.faceOf(m.id) : null,
        guest: cardsOn && !st.cardOf?.(m.id),
        tag: st.cardOf?.(m.id)?.tag ?? null,
        about: aboutOf(m.id),
      }));
    const emptySide = ["A", "B"].some((s) => !shown[s].length);
    // the options: the host's to set, everyone else's to read. The rows are the next
    // match's engine's, the values the room's. The Computer row's form: the empty
    // side's level, the Kid match switch (only to turn off one a document already
    // holds: docs/MULTIPLAYER.md "Kid matches"), or none.
    const computerRow = emptySide
      ? "empty"
      : anySeat && options.computer === "kid"
        ? "kid"
        : null;
    const scened = loaded && takesScene(engineConstants(mm));
    this.scene = scened ? sceneId(options.scene) : "day";
    let rows, unavailable;
    try {
      const card = optionRows(this.scene, mm);
      rows = card.rows;
      unavailable = card.unavailable;
    } catch {
      rows = mm
        ? engineConstants(mm).MATCH_OPTIONS
        : loaded
          ? MATCH_OPTIONS
          : MATCH_OPTIONS.filter(([k]) => k in l.options);
    }
    rows = withoutKid(rows.filter(([k]) => !HIDDEN_ROWS.has(k)));
    this.sceneChoices = rows.find(([k]) => k === "scene")?.[2] ?? null;
    const optRows = rows
      .filter(([k]) => k !== "scene")
      .filter(([k]) => k !== "computer" || computerRow)
      // no Throw for first row in a Kid match, where the engine skips it (togoUsed)
      .filter(([k]) => k !== "togo" || togoUsed(options, computerRow != null))
      .sort(
        (a, b) =>
          (LOBBY_ORDER.indexOf(a[0]) + 1 || 99) -
          (LOBBY_ORDER.indexOf(b[0]) + 1 || 99),
      )
      .map(([k, label, choices]) => ({ k, label, choices }));
    this.ownScene = !!st.ownScene && !l.started;
    // the pitch's name, else its tag; a Quick Pitch by its own words
    const pn = st.pitchName ?? null;
    // people seated (bots alone never play: PLAY waits for a person)
    const players = [...shown.A, ...shown.B].filter((id) => !isSeat(id)).length;
    // PLAY waits for nobody on an empty side (a bot plays it) but for each open seat on
    // a side someone sits on (LWait: "1 seat open: tap it to fill")
    this.base = {
      you: st.you,
      isHost,
      open,
      mySide,
      status: st.status,
      pitchName: pn,
      pitchTag: st.pitchTag ?? null,
      hostName: st.host ? st.nameOf(st.host) : null,
      word,
      teamNames: { A: teamName("A"), B: teamName("B") },
      seats,
      counts: { A: shown.A.length, B: shown.B.length },
      openSeats: plan.open,
      emptySides: plan.empty,
      sides,
      sidesChoices: sidesChoices(shown),
      watchers,
      watchingLine:
        watchers.length && watchers.every((w) => w.you)
          ? L.watchYou
          : watchingLine(watchers.filter((w) => !w.you).map((w) => w.name)),
      players,
      options,
      optRows,
      unavailable: unavailable ?? null,
      computerRow,
      kid,
      throws,
      cardsOn,
      bots: !!st.bots,
      emptyBot: botLevelName(options.computer),
      gameLine: gameLine(options, { sides }),
      mutedOf: st.mutedOf ?? null,
      hasProfile: !!st.cardOf,
    };
    // the pitch's games: their head's name and scene
    this.games.setPitch({
      record: st.pitchRecord,
      name: pn ?? st.pitchTag ?? null,
      scene: sceneName(this.scene ?? "day"),
    });
    this.draw();
    this.showScene();
  }

  // your name as you see it: the profile's when signed in, else the device's
  youShown() {
    return this.profile ?? this.youName ?? "";
  }

  // The view the screen draws: what update() worked out, with the words set since.
  draw() {
    const b = this.base;
    const hd = this.head ?? {};
    const quick = !!hd.quick;
    const title = quick ? L.quick : (b?.pitchName ?? b?.pitchTag ?? null);
    const scene = this.scene ?? "day";
    const facts = headFacts({
      scene: sceneName(scene),
      mode: hd.mode ?? null,
      pin: hd.pin,
      quick,
      house: hd.house ?? null,
      tag: !quick && b?.pitchName ? b.pitchTag : null,
    });
    const now = Date.now();
    const hollers = {};
    for (const [id, { text, until }] of this.hollerSaid) {
      if (until <= now) this.hollerSaid.delete(id);
      else hollers[id] = text;
    }
    const status =
      b?.status === "connecting"
        ? "Connecting…"
        : b?.status === "reconnecting"
          ? "Reconnecting…"
          : "";
    this.view.value = {
      ready: !!b,
      ...(b ?? {}),
      title,
      facts,
      scene,
      quick,
      quickNote: quick && !hd.signedIn,
      houseOn: !!hd.house,
      mode: hd.mode ?? null,
      pinOn: !!hd.pin,
      pinCode: hd.pinCode ?? null,
      maker: hd.maker ?? null,
      cardOn: !!hd.card,
      ownScene: !!this.ownScene && !!this.sceneChoices,
      sceneName: sceneName(scene),
      statusText: status,
      note: this.noteText,
      engineNote: this.engineText,
      said: this.saidText,
      replayOn: this.replayOn,
      gamesOn: this.gamesOn,
      lastText: this.lastText,
      tonightText: this.tonightText,
      hollersOn: this.hollersOn,
      hollers,
      youName: this.youShown(),
      guestYou: !this.profile,
      throwV: this.throwV,
      canName: !this.profile && !!this.hooks.name,
      botPick: this.botPick ?? "club",
      readyMe: !!this.st?.members?.find((m) => m.id === this.st.you)?.me?.ready,
    };
  }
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
