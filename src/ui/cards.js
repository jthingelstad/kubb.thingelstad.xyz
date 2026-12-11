// The cards over the pitch, in the Playdate's words (render/cards.lua): the
// hand-off before a team's turn, the pass inside a team and the settle before a
// raise by hand, each a status cue that asks for no tap (since web 1.33.0); the
// winner; and the web's own: the solo options, a plain notice (a pitch that
// cannot be reached), and the raise and punishment panels. On a shared pitch
// `cards.who(need)` (set by src/net/pitch.js) says who acts: the engine's cues
// then name them.
import { faceImg } from "./art.js";
import { bot, shownSide } from "./bot-words.js";
import { MAX_MINUTES } from "../game/clock.js";
import { h, button, clear } from "./dom.js";
import { prefs } from "../game/prefs.js";
import { soloOptions, THROWS } from "../game/throw-level.js";
import { youRow } from "./settings.js";
import { segBar } from "./seg.js";
import { sceneId } from "../render/scenes.js";
import { optionRows } from "../net/lobby.js";
import { levelShown, withoutKid } from "../game/kid-mode.js";
import {
  openScenePicker,
  scenePlate,
  sceneTiles,
  SCENE_TEXT,
} from "./scene-tiles.js";
import { WIDE_QUERY } from "./wide.js";
import {
  HANDOFF_LINES,
  handoffCpu,
  handoffKid,
  handoffLine,
  handoffTitle,
} from "./handoff-words.js";

export class Cards {
  constructor(root) {
    this.root = root;
    this.layer = h("div.card-layer", { "data-test": "cards" });
    this.panel = h("div.panel-host");
    root.append(this.panel, this.layer);
    this.open = null;
    this.panelKey = null;
  }

  // A card in the middle, over a dimmed pitch. Returns close().
  show(card, game = null, { modal = true, onClose = null } = {}) {
    this.close();
    // a card over the pitch (the winner, a notice) takes any cue's place
    this.dropCue();
    const scrim = h("div.scrim", card);
    this.layer.append(scrim);
    // a card dims the pitch: the game draws no meter round it
    this.dims = true;
    if (game && modal) game.modal++;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      scrim.remove();
      if (game && modal) game.modal = Math.max(0, game.modal - 1);
      if (this.open === close) {
        this.open = null;
        this.dims = false;
      }
      onClose?.();
    };
    this.open = close;
    const go = card.querySelector("[data-default]");
    if (go) requestAnimationFrame(() => go.focus({ preventScroll: true }));
    return close;
  }

  close() {
    if (this.open) this.open();
  }

  // ---------- status cues ----------

  // A status cue (the owner, 2026-12-04: "too many of these confirmation style
  // things you have to click on"): the engine's turn cards are said, never asked.
  // A short plate at the foot that the pitch stays live under: no dim, no button,
  // nothing to tap, taps passing through to the pitch. It fades after
  // `tune.cueMs`, or at once when the player starts their throw (any press or
  // key, `dropCue`). Screen readers hear it (role status). Returns drop().
  cue(el) {
    this.dropCue();
    const host = h(
      "div.cue",
      { role: "status", "aria-live": "polite", "data-test": "cue" },
      el,
    );
    this.layer.append(host);
    let gone = false;
    let timer = null;
    const drop = (quick = false) => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      if (this.cueDrop === drop) this.cueDrop = null;
      host.classList.add("out");
      if (quick) host.classList.add("quick");
      setTimeout(() => host.remove(), quick ? tune.cueQuickMs : tune.cueFadeMs);
    };
    timer = setTimeout(drop, tune.cueMs);
    this.cueDrop = drop;
    if (!this.cueKeys && globalThis.addEventListener) {
      // the player's first press or key takes the cue away at once
      this.cueKeys = () => this.dropCue(true);
      globalThis.addEventListener("pointerdown", this.cueKeys, true);
      globalThis.addEventListener("keydown", this.cueKeys, true);
    }
    // the keyboard goes to the throw's own control (nothing on the cue to focus)
    requestAnimationFrame(() => nextControl(this.root));
    return drop;
  }

  dropCue(quick = true) {
    this.cueDrop?.(quick);
  }

  // ---------- the engine's cards ----------

  // The hand-off before a team's turn, the pass inside a team and the settle before
  // a raise or punishment by hand: each a status cue (above), never a card to tap
  // through. The cue's title is "Your turn" for this browser's own turn, else the
  // name's; one line from the engine's state. On a shared pitch someone else's
  // turn is the same cue, so their aim is seen from the first moment
  // (docs/MULTIPLAYER.md "Aim").
  engineCard(card, need, game) {
    const c = card[card.kind];
    if (!c) return;
    const who = this.who?.(need);
    // a browser with no side in the match (docs/OBSERVER.md): the cue speaks of the
    // teams, not to one of them
    const watcher = !!game && !game.localSide && !game.seat?.sides?.length;
    const mine = who
      ? !!who.mine
      : !watcher && (game?.seat?.sides?.length ?? 1) <= 1;
    let el;
    if (card.kind === "handoff")
      el = cueCard(
        c.toName,
        mine,
        handoffLine(need),
        "handoff",
        handoffKid(need),
        handoffCpu(c),
      );
    else if (card.kind === "settle")
      el = cueCard(
        c.toName,
        mine,
        handoffLine(need, c),
        "settle",
        handoffKid(need),
      );
    else if (card.kind === "pass") el = pass(c);
    else return;
    if (who && card.kind === "pass") {
      el.prepend(
        h(
          `p.whose${who.mine ? ".mine" : ""}`,
          { "data-test": "whose" },
          who.text,
        ),
      );
    }
    this.cue(el);
  }

  // The throw to go's cue (engine 1.4; the engine has no card for it): before this
  // browser's own baton at the king, the hand-off's cue with the thrower's name and
  // one line. Once a round a side (a tie or both kings down throws again).
  togoCard(need, game) {
    const name =
      need.throwers?.[need.side]?.name || need.teams?.[need.side] || "";
    const mine = (game?.seat?.sides?.length ?? 1) <= 1;
    this.cue(
      cueCard(
        name,
        mine,
        {
          state: "togo",
          text: need.again ? HANDOFF_LINES.togoAgain : HANDOFF_LINES.togo,
        },
        "togo",
      ),
    );
  }

  // The winner card (the 1.0 design): the go button first and full width (REMATCH,
  // or WATCH REPLAY when `first`, or NEXT MATCH), then WATCH REPLAY and SCORE SHEET
  // plain side by side, one SHARE that opens the link, the reel and the embed, and
  // HOME quiet at the foot.
  //
  // again: the rematch button's words; stop: a STOP button that calls it and
  // takes itself and the note away (the computer against itself). replay: a
  // WATCH REPLAY button (a finished pitch, src/replay/player.js), the card's
  // main action when `first`; replayLabel its words (REPLAY AGAIN); back: a
  // BACK TO THE PITCH button (the end of a replay); teams: a line naming who
  // played (a finished pitch, for a browser that arrived after the end). share:
  // SHARE's card, { link?, embed?, reel? } (embed: EMBED's opener, src/ui/embed.js;
  // reel: a highlight reel, src/ui/reel.js; link: the pitch's address), or for a
  // match against the computer `shareMatch`, the share card (src/ui/share.js),
  // which makes the link and the reel. home: null leaves HOME out (an embed).
  // botLevel: the level of the side the game plays, which shows as "Club Bot".
  // series: a best-of series' standing, a line under the winner (a pitch, engine
  // 1.13.1); lobby: a LOBBY button beside the others (back to the pitch's lobby).
  winner(
    need,
    {
      rematch,
      // PLAY AGAIN against a bot (the Words board; REMATCH before), NEXT GAME on a pitch
      again = "PLAY AGAIN",
      lobby = null,
      series = null,
      home,
      note = null,
      stop = null,
      sheet = null,
      replay = null,
      replayLabel = "REPLAY",
      first = false,
      back = null,
      teams = null,
      embed = null,
      reel = null,
      link = null,
      shareMatch = null,
      botLevel = null,
      faces = null,
    },
  ) {
    const w = need.winner || {};
    // the match's "Computer" as its level's bot, "Club Bot" (src/ui/bot-words.js)
    const named = (n) => shownSide(n, botLevel);
    const lead =
      replay && first
        ? "replay"
        : rematch
          ? "rematch"
          : replay
            ? "replay"
            : null;
    const replayBtn = () =>
      button(replayLabel, replay, lead === "replay" ? "go wide" : "", {
        "data-default": lead === "replay",
        "data-test": "watch-replay",
      });
    const stats = [`${w.turns} ${w.turns === 1 ? "turn" : "turns"}`];
    // the length only when it is known: since engine 0.18.0 `minutes` is nil when no
    // action carried the clock (every action made here is stamped: Game.stamp), and
    // never one that cannot be true (a stamp from a clock gone wrong). A match from
    // before kept 0 for "no stamp", so 0 says nothing either.
    if (w.minutes >= 1 && w.minutes <= MAX_MINUTES)
      stats.push(`${w.minutes} min`);
    if (w.thrown)
      stats.push(`baton hits ${Math.round((100 * w.hits) / w.thrown)}%`);
    const noteEl = note
      ? h("p.waiting", { "data-test": "winner-note" }, note)
      : null;
    const stopBtn = stop
      ? button(
          // STOP THE BOTS: the bots playing on home (the Words board; STOP before)
          "STOP THE BOTS",
          () => {
            stop();
            noteEl?.remove();
            stopBtn.remove();
          },
          "",
          { "data-test": "stop" },
        )
      : null;
    const shareOpts = embed || reel || link ? { embed, reel, link } : null;
    const shareBtn =
      shareMatch || shareOpts
        ? button(
            "SHARE",
            () =>
              shareMatch
                ? shareMatch.open()
                : openShareCard(this.root, shareOpts),
            "wide",
            { "data-test": "winner-share" },
          )
        : null;
    const pair = [lead === "replay" ? null : replay ? replayBtn() : null];
    if (sheet)
      pair.push(
        button("SCORE SHEET", sheet, "", { "data-test": "winner-sheet" }),
      );
    if (stopBtn) pair.push(stopBtn);
    if (lobby)
      pair.push(button("LOBBY", lobby, "", { "data-test": "winner-lobby" }));
    if (back)
      pair.push(
        button("BACK TO THE PITCH", back, "", {
          "data-test": "replay-back-to-pitch",
        }),
      );
    const el = h(
      "div.card.winner",
      { "data-test": "winner" },
      h("p.kicker", need.short || "GAME"),
      // the winners' pictures over their name (a pitch, 3.0: src/ui/art.js faceImg)
      faces?.length
        ? h(
            "div.winner-faces",
            { "data-test": "winner-faces" },
            faces.map((f) => faceImg(f, 40)),
          )
        : null,
      h("h2.display", `${named(w.winnerName || "")} wins`),
      series ? h("p.series", { "data-test": "winner-series" }, series) : null,
      teams ? h("p.teams-line", { "data-test": "winner-teams" }, teams) : null,
      h("p", need.how || ""),
      h("p.stats", stats.join("  ·  ")),
      w.players
        ? h(
            "ul.players",
            w.players.map((p) =>
              h("li", `${named(p.name)}: ${p.hits} of ${p.thrown} batons`),
            ),
          )
        : null,
      noteEl,
      lead === "replay"
        ? replayBtn()
        : rematch
          ? button(again, rematch, "go wide", {
              "data-default": true,
              "data-test": "rematch",
            })
          : null,
      h("div.card-pair", pair.filter(Boolean)),
      shareBtn,
      // no HOME in an embed: its way out is the link to the pitch
      home
        ? h(
            "div.card-foot",
            button("HOME", home, "quiet", {
              "data-default": !lead,
              "data-test": "winner-home",
            }),
          )
        : null,
    );
    // a rematch from the replay's end (REPLAY AGAIN first) keeps its button
    if (lead === "replay" && rematch)
      el.querySelector(".card-pair").prepend(
        button(again, rematch, "", { "data-test": "rematch" }),
      );
    return this.show(el);
  }

  // ---------- the solo options ----------

  // The Computer level row is the computer's, a match option; a person's own level
  // is not shown (from engine 0.13 a person throws on one meter). name: the
  // device's name (src/game/player-name.js), a generated one, in the You row's name
  // row (src/ui/name-row.js): a pick there is the device's name (setName); onName(f)
  // hears a change made in MENU. names: the engine's door (src/game/names.js).
  // scene: the Scene's value when the address names one (?scene=), else the saved
  // one; onScene(id) hears it picked, so the pitch behind the card can show it.
  //
  // The card is scene first (engine 0.14, the engine's docs/PITCH.md `optionRows`):
  // its rows are the engine's for the scene picked, `pitch.optionRows({ scene })`:
  // the Scene as picture tiles with the engine's names, no Surface or Kubbs row (a
  // scene, its surface and its set are one unit, engine 1.10.0), then Computer level (Beginner, Club, Pro), Opening,
  // Raising and Wind. Picking another scene takes its rows and its defaults. HOME
  // quiet at the left, START go at the right. game: the Game behind the card, which
  // draws the tiles' pictures (sceneThumb).
  options(
    onStart,
    {
      home,
      names,
      name: kept,
      setName = null,
      onName = null,
      // signed in with a profile (src/game/profile.js): its name, shown with no picker,
      // and the way to hear it change
      profile = null,
      onProfile = null,
      // opens Settings, where a guest's name changes (SETTINGS beside the name)
      settings = null,
      scene = null,
      onScene = null,
      game = null,
      // open on the scene picker first (2.1.2, scene first): PLAY A BOT from home
      sceneFirst = false,
    },
  ) {
    const saved = soloSaved(scene ? { scene } : null);
    onScene?.(saved.scene);
    let current = kept;
    // the name: a guest's plain, with SETTINGS, where it changes (Jamie, 2026-12-10)
    const you = youRow("solo", {
      names,
      name: kept,
      profile,
      change: false,
      settings,
      setName: (t) => {
        current = t;
        setName?.(t);
      },
    });
    const stopName = onName?.((v) => {
      current = v;
      you.setName(v);
    });
    const stopProfile = onProfile?.((p) => you.setProfile(p));
    const values = { ...saved };
    // the person's throw (engine 1.3 on: Easy, Standard, Hard), the device's, under
    // the name: it is the person's, not the match's
    const throwRow = game?.setThrowLevel
      ? (() => {
          const seg = segBar({
            choices: THROWS,
            value: game.throwLevel,
            key: "throw",
            labelledBy: "solo-label-throw",
            onPick: (v) => game.setThrowLevel(v),
          });
          return h(
            "div.opt",
            { "data-test": "solo-opt-throw" },
            h("span.opt-label", { id: "solo-label-throw" }, "Throw"),
            seg.el,
          );
        })()
      : null;
    let card = soloCard(values.scene);
    const sceneRow = card.rows.find(([k]) => k === "scene");
    const sceneName = (v) => sceneRow[2].find(([c]) => c === v)?.[1] ?? v;
    // a wide screen (2.1.2, the Desktop board): scene first and the options on one
    // screen, the nine tiles at the left and the picked scene and options at the right,
    // so no picker over it (game.css .solo-wide)
    const wide = !!globalThis.matchMedia?.(WIDE_QUERY)?.matches;
    // the scene picked, as a plate at the top; CHANGE opens the picker (2.1.2)
    const plateBox = h("div.opt.opt-scene", { "data-test": "solo-opt-scene" });
    const pickScene = (v) => {
      if (v === values.scene) return;
      values.scene = v;
      card = soloCard(v);
      // the new scene's surface and set: the one kept where it allows it
      Object.assign(values, throughScene(values, card));
      drawRows();
      drawPlate();
      onScene?.(v);
    };
    const openPicker = (go, onClose = null) =>
      openScenePicker(this.root, {
        choices: sceneRow[2],
        value: values.scene,
        game,
        go,
        onPick: pickScene,
        // the pitch behind shows each tile pressed; CANCEL puts it back
        onPreview: (v) => onScene?.(v),
        onClose: (ok) => {
          if (!ok) onScene?.(values.scene);
          onClose?.(ok);
        },
        test: "solo-scene-picker",
      });
    const drawPlate = () =>
      plateBox.replaceChildren(
        scenePlate({
          id: values.scene,
          name: sceneName(values.scene),
          game,
          test: "solo-scene",
          change: wide ? null : () => openPicker(() => SCENE_TEXT.done),
        }),
      );
    drawPlate();
    const rowsBox = h("div.opt-rows");
    // the Throw to go row, hidden while it would do nothing (a Kid match: togoUsed)
    let togoEl = null;
    const showTogo = () => {
      if (togoEl) togoEl.hidden = !togoUsed(values);
    };
    const drawRows = () => {
      togoEl = null;
      rowsBox.replaceChildren(
        ...card.rows
          .filter(([k]) => k !== "scene" && k !== "set")
          .sort((a, b) => ROW_ORDER.indexOf(a[0]) - ROW_ORDER.indexOf(b[0]))
          .map(([key, label, choices]) => {
            const id = `solo-label-${key}`;
            const seg = segBar({
              choices,
              value: values[key],
              key,
              labelledBy: id,
              onPick: (v) => {
                values[key] = v;
                if (key === "computer") showTogo();
              },
            });
            const el = h(
              "div.opt",
              { "data-test": `solo-opt-${key}` },
              h("span.opt-label", { id }, bot(ROW_LABEL[key] ?? label)),
              seg.el,
            );
            if (key === "togo") togoEl = el;
            return el;
          }),
      );
      showTogo();
    };
    drawRows();
    const start = () => {
      const o = { ...values, ...throughScene(values, card) };
      // the match options are kept for the next card; the name is the device's
      prefs.set("solo", o);
      close();
      onStart({ ...o, name: current });
    };
    const tiles = wide
      ? sceneTiles({
          choices: sceneRow[2],
          value: values.scene,
          game,
          grouped: true,
          labelledBy: "solo-scenes-title",
          test: "solo-tile",
          onPick: (v) => pickScene(v),
        })
      : null;
    const options = [plateBox, you.el, throwRow, h("hr.rule"), rowsBox];
    const el = h(
      `div.card.options${wide ? ".solo-wide" : ""}`,
      { "data-test": "options" },
      h("h2.display", bot("Play the computer")),
      wide
        ? h(
            "div.solo-cols",
            h(
              "div.solo-scenes",
              h("p.opt-label", { id: "solo-scenes-title" }, SCENE_TEXT.pick),
              tiles.el,
            ),
            h("div.solo-side", ...options),
          )
        : options,
      h(
        "div.card-foot.start-row",
        button("HOME", home, "quiet", { "data-test": "solo-home" }),
        button("START", start, "go big", {
          "data-default": true,
          "data-test": "start",
        }),
      ),
    );
    const close = this.show(el, null, {
      onClose: () => {
        stopName?.();
        stopProfile?.();
        tiles?.stop();
      },
    });
    // PLAY A BOT opens on the scene picker; CANCEL there goes home (a wide screen
    // has the tiles on the card itself)
    if (sceneFirst && !wide)
      openPicker(
        (name) => `PLAY ${name.toUpperCase()}`,
        (ok) => {
          if (!ok) home();
        },
      );
    return close;
  }

  // ---------- a plain notice (a pitch that cannot be reached) ----------

  // { kicker, title, text, actions: [[label, fn, kind?]], test }
  // A kept match against the computer (src/game/solo-save.js): RESUME (go) and NEW
  // MATCH. words: RESUME_WORDS; sceneName the scene's shown name.
  resume(save, words, sceneName, { resume, fresh }) {
    let close;
    const el = h(
      "div.card.resume-card",
      { "data-test": "resume", role: "dialog", "aria-label": words.title },
      h("p.kicker", words.kicker),
      h("h2.display", words.title),
      h("p", { "data-test": "resume-text" }, words.text(save, sceneName)),
      h(
        "div.card-foot",
        button(words.fresh, () => (close(), fresh()), "", {
          "data-test": "resume-new",
        }),
        button(words.resume, () => (close(), resume()), "go", {
          "data-default": true,
          "data-test": "resume-go",
        }),
      ),
    );
    close = this.show(el);
    return close;
  }

  notice({ kicker = null, title, text, actions = [], test = "notice" }) {
    const el = h(
      "div.card.notice-card",
      { "data-test": test, role: "alert" },
      kicker ? h("p.kicker", kicker) : null,
      h("h2.display", title),
      text ? h("p", text) : null,
      h(
        "div.row",
        actions.map(([label, fn, kind = ""], i) =>
          button(
            label,
            fn,
            // leaving is quiet unless the card makes it the one thing to do
            kind || (label === "HOME" ? "quiet" : ""),
            i === 0 ? { "data-default": true } : {},
          ),
        ),
      ),
    );
    return this.show(el);
  }

  // ---------- the raise and punishment panels (not modal) ----------

  tick(game) {
    const phase = game.phase;
    // the kubb picked to raise (engine 1.4: any order), as its own raise need
    const n = phase === "raise" ? (game.raiseNeed?.() ?? game.need) : game.need;
    const ar = game.autoRaise;
    const auto =
      phase === "raise" && ar ? (ar.game ? "game" : ar.turn ? "turn" : "") : "";
    const key =
      phase === "raise" || phase === "punish"
        ? `${phase}:${n.kubb}:${n.n}:${auto}`
        : phase === "wait"
          ? "wait"
          : null;
    if (key !== this.panelKey) {
      this.panelKey = key;
      clear(this.panel);
      this.panelEl = null;
      if (phase === "raise") this.panelEl = raisePanel(n, game);
      else if (phase === "punish") this.panelEl = punishPanel(n, game);
      if (this.panelEl) this.panel.append(this.panelEl);
    }
    if (phase === "punish" && this.panelEl) {
      const why = this.panelEl.querySelector(".why");
      const ck = game.punishCheck;
      const t = ck && ck.ok === false ? ck.label || ck.why || "NOT THERE" : "";
      if (why.textContent !== t) why.textContent = t;
      why.hidden = !t;
      this.panelEl.querySelector("[data-test=place]").disabled = !!t;
    }
  }

  clearPanel() {
    this.panelKey = null;
    clear(this.panel);
  }
}

export const tune = {
  cueMs: 2500, // a status cue (a turn's hand-off, pass or settle) stays this long
  cueFadeMs: 300, // then fades
  cueQuickMs: 120, // or goes this fast when the player starts their throw
};

// The solo card's options as last saved (prefs "solo"), the computer's level moved
// across from the card's older Level row (src/game/throw-level.js), and the surface
// and set through the scene (engine 0.14: a scene decides them, so a choice of
// surface or set kept from before may come back changed). over: values to take
// first (the address's ?scene=). The name is the device's now
// (src/game/player-name.js moves an older card's across).
export const soloSaved = (over = null) => {
  const o = {
    ...SOLO_DEFAULTS,
    ...soloOptions(prefs.get("solo", {})),
    ...(over || {}),
  };
  delete o.name;
  // a kept Kid level is Beginner: Kid is gone (src/game/kid-mode.js)
  o.computer = levelShown(o.computer);
  o.scene = sceneId(o.scene); // one this copy does not draw: the day
  // These are defaults for a fresh local match. Only its own engine can say
  // whether a saved preference still exists (Minnesota retired in 1.8).
  let card = soloCard(o.scene);
  if (card.unavailable) card = soloCard("day");
  return { ...o, scene: card.scene, ...throughScene(o, card) };
};

// The engine's card for a scene (pitch.optionRows): { scene, rows, defaults }. Without
// a room engine (a test of the card alone) the scene alone and the day's defaults.
// The Computer row has no Kid, whether the engine lists it (1.13) or not (2.1):
// Kid is gone (src/game/kid-mode.js).
export function soloCard(scene) {
  try {
    const card = optionRows(scene);
    return { ...card, rows: withoutKid(card.rows) };
  } catch {
    return {
      scene,
      rows: [["scene", "Scene", [[scene, scene]]]],
      defaults: { surface: "grass", set: "classic" },
    };
  }
}

// The surface and set a card's scene takes from values `o`: the kept one where the
// scene's rows offer it, else the scene's default.
export function throughScene(o, card) {
  const pick = (key) => {
    const row = card.rows.find(([k]) => k === key);
    return row && row[2].some(([v]) => v === o[key])
      ? o[key]
      : card.defaults?.[key];
  };
  return { surface: pick("surface"), set: pick("set") };
}

export const SOLO_DEFAULTS = {
  computer: "club",
  surface: "grass",
  opening: "2-4-6",
  raising: "hand",
  wind: "off",
  set: "classic",
  scene: "day",
  // the throw to go (engine 1.4): on unless the player turns it off
  togo: "on",
};

// PLAY NOW on the landing page (the 1.0 design: "drops a first-time visitor
// straight into a match on defaults"): a device with no kept match options starts
// at once on these, Park (the day scene), a Beginner computer, 2-4-6, raising by
// hand, no wind; one that has kept options (it pressed START, or played a PLAY NOW
// match, which keeps these) gets the card. A saved name alone is not options.
export const FIRST_MATCH = {
  ...SOLO_DEFAULTS,
  computer: "beginner",
  scene: "day",
  opening: "2-4-6",
  raising: "hand",
  wind: "off",
};
export const soloKept = (saved) =>
  !!saved &&
  typeof saved === "object" &&
  Object.keys(saved).some((k) => k !== "name");

// The rows under the Scene tiles, in the design's order: the engine's rows (its
// labels and values) but Computer level first, as the design put it; "Computer
// level" as the iPhone app and the lobby say it (the engine's label is "Computer").
// (games: a shared pitch's Games row, engine 1.13.1, first after the Scene)
export const ROW_ORDER = [
  "games",
  "computer",
  "opening",
  "raising",
  "wind",
  "togo",
];
export const ROW_LABEL = { computer: "Computer level" };

// Whether the Throw to go row does anything for these options. The engine never
// throws for who goes first in a Kid match (its session.matchOptions keeps `togo`
// only when `rules` is not "kid", and a match is a Kid match when the computer is
// Kid and a computer plays), and its option rows do not say so, so the cards ask
// here and leave the row out (QA play-through 2026-12-02: the row did nothing in a
// Kid match). computerPlays: false on a pitch where people take both sides and no
// seat plays, which the Kid level does not touch.
export const togoUsed = (options, computerPlays = true) =>
  !(computerPlays && options?.computer === "kid");

// SHARE on the winner card of a finished pitch (the 1.0 design: "one SHARE button
// that opens link, reel and embed"): the pitch's link with COPY LINK, MAKE A
// HIGHLIGHT REEL (its button follows the reel, src/ui/reel.js) and EMBED, over the
// winner card, which stays. BACK, Escape and a press outside close it.
export function openShareCard(
  root,
  { link = null, reel = null, embed = null },
) {
  const status = h("p.sheet-status", {
    role: "status",
    "data-test": "share-status",
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = "Copied the link.";
    } catch {
      status.textContent = "Could not copy. The link is shown to copy.";
    }
  };
  const close = () => {
    scrim.remove();
    for (const el of quieted) el.inert = false;
    window.removeEventListener("keydown", esc);
  };
  const run = (fn) => () => {
    close();
    fn();
  };
  const body = h(
    "div.card.sheet.share-choices",
    {
      "data-test": "share-choices",
      role: "dialog",
      "aria-label": "Share this match",
    },
    h("h2.display", "Share this match"),
    link
      ? h(
          "div.share-link",
          h("span.link-text", { "data-test": "share-link" }, link),
          button("COPY LINK", copy, "", { "data-test": "share-copy" }),
        )
      : null,
    status,
    h(
      "div.card-pair",
      reel ? reel.button("", { "data-test": "winner-reel" }) : null,
      embed
        ? button("EMBED", run(embed), "", { "data-test": "winner-embed" })
        : null,
    ),
    h(
      "div.card-foot",
      button("BACK", close, "quiet", {
        "data-default": true,
        "data-test": "share-choices-back",
      }),
    ),
  );
  const scrim = h("div.scrim.sheet-scrim", body);
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  const esc = (e) => {
    if (e.key === "Escape") close();
  };
  root.append(scrim);
  const quieted = [...root.children].filter((el) => el !== scrim && !el.inert);
  for (const el of quieted) el.inert = true;
  window.addEventListener("keydown", esc);
  // the reel's own card opens over this one: close this one first
  body
    .querySelector("[data-test=winner-reel]")
    ?.addEventListener("click", () => close(), { capture: true });
  requestAnimationFrame(() =>
    body.querySelector("button")?.focus({ preventScroll: true }),
  );
  return { close };
}

// The hand-off's cue (the 1.0 design's "Hand-off", said rather than asked since
// web 1.33.0): the title and one line; no button, no turn number and no map (the
// header says the turn, the minimap the pitch). Also the settle's and the throw
// to go's. line: handoffLine's { state, text }.
function cueCard(name, mine, line, kind, kid = null, cpu = null) {
  return h(
    `div.cue-card.handoff`,
    { "data-test": kind, "data-line": line.state || "" },
    // a Kid match says so over the title (handoffKid)
    kid ? h("p.kicker", { "data-test": `${kind}-kid` }, kid) : null,
    h("h2.display", { "data-test": `${kind}-title` }, handoffTitle(name, mine)),
    line.text
      ? h("p.handoff-line", { "data-test": `${kind}-line` }, line.text)
      : null,
    // the turn opens with a computer player (engine 0.17)
    cpu ? h("p.handoff-cpu", { "data-test": `${kind}-cpu` }, cpu) : null,
  );
}

function pass(c) {
  const what =
    c.kind === "kubbs"
      ? "the kubbs in"
      : c.from === c.to
        ? `baton ${c.from}`
        : `batons ${c.from} to ${c.to}`;
  return h(
    "div.cue-card.pass",
    { "data-test": "pass" },
    h("p.kicker", c.team),
    h("h2.display", `Over to ${c.name}`),
    h("p", `${c.name} throws ${what}`),
  );
}

// Raising: an end for this kubb, AUTO (the engine's choice for this one), AUTO
// ALL (for every kubb still to raise this turn) or REST OF GAME (every raise from
// now to the end of the match). Raising is a match option (the solo card's and the
// lobby's Raising), so the part-way choice is here on the raise controls, not in
// MENU. While the raising is automatic the panel only says so, with BY HAND to
// take it back (src/game/auto-raise.js).
function raisePanel(n, game) {
  const kicker = h("p.kicker", `${n.team || ""}  RAISE ${n.n} OF ${n.of}`);
  const ar = game.autoRaise;
  if (ar && (ar.game || ar.turn))
    return h(
      "div.panel",
      { "data-test": "raise" },
      kicker,
      h(
        "p.panel-text",
        { "data-test": "raise-note" },
        ar.game
          ? "Raising automatically for the rest of the game."
          : "Raising the rest automatically.",
      ),
      slots(
        [
          button("BY HAND", () => game.setRaise("hand"), "small", {
            "data-test": "raise-hand",
          }),
          ar.game
            ? null
            : button("REST OF GAME", () => game.setRaise("auto"), "small", {
                "data-test": "raise-auto-game",
              }),
        ],
        [],
      ),
    );
  // The kubb on the pitch is the control (game.js raisePick, raise-touch.js):
  // END 1 and END 2 stay for the keyboard and screen readers, out of sight
  // until one has the keyboard's focus.
  const ends = (n.ends || []).map((e, i) =>
    button(
      e.ok === false ? `END ${i + 1}: ${e.why || "NO ROOM"}` : `END ${i + 1}`,
      () => game.raise(i),
      e.ok === false ? "small raise-end" : "small go raise-end",
      { disabled: e.ok === false, "data-test": `end-${i + 1}` },
    ),
  );
  return h(
    "div.panel",
    { "data-test": "raise" },
    n.camera?.lx != null && !n.kid
      ? h(
          "div.raise-heading",
          kicker,
          button(
            "THROWER’S VIEW",
            (event) => {
              game.turnRaiseView();
              event.currentTarget.setAttribute(
                "aria-pressed",
                String(game.raiseFromThrower),
              );
            },
            "small",
            {
              "aria-pressed": String(game.raiseFromThrower),
              "data-test": "raise-view",
            },
          ),
        )
      : kicker,
    h(
      "p.panel-text",
      { "data-test": "raise-text" },
      // two lines on a 390 px phone
      // engine 1.4: more than one lying, raised in any order
      (n.lying?.length ?? 0) > 1
        ? game.coarse
          ? "Pick any kubb. Touch it or drag it to the end to stand it on."
          : "Click any kubb to stand it up, nearer the end it should stand on."
        : game.coarse
          ? "Touch the kubb or drag it to the end to stand it on."
          : "Click the kubb to stand it up, nearer the end it should stand on.",
    ),
    slots(
      [
        button("AUTO", () => game.raiseAuto(), "small", {
          "data-test": "raise-auto",
        }),
        n.n < n.of
          ? button("AUTO ALL", () => game.raiseRest(), "small", {
              "data-test": "raise-auto-all",
            })
          : null,
        button("REST OF GAME", () => game.setRaise("auto"), "small", {
          "data-test": "raise-auto-game",
        }),
      ],
      ends,
    ),
  );
}

function punishPanel(n, game) {
  return h(
    "div.panel",
    { "data-test": "punish" },
    h("p.kicker", `${n.team || ""}  PUNISHMENT KUBB ${n.n} OF ${n.of}`),
    h("p.panel-text", "Drag or tap a spot in your half, clear of the circles."),
    h("p.why", { hidden: true }),
    slots(
      [],
      [
        button("PLACE IT", () => game.punish(), "small go", {
          "data-test": "place",
        }),
      ],
    ),
  );
}

// The panel's buttons in two fixed slots, in every state (the 1.0 design's one rule
// for this panel): the automatic choices, plain, at the left; the one confirming
// action (PLACE IT; raising by hand, END 1 and END 2, out of sight until focused)
// at the right.
function slots(autos, confirm) {
  return h(
    "div.row.panel-slots",
    h("div.panel-auto", autos.filter(Boolean)),
    h("div.panel-confirm", confirm.filter(Boolean)),
  );
}

// After a hand-off (or the settle or pass card) closes, the keyboard goes to what it
// needs next instead of being left on the page: the raise or punishment panel's first
// choice (END 1 shows itself when focused), else the meter's stand-in, which says how
// to throw. Only when the focus was on the card (it is now on nothing): a press on the
// pitch or a pointer elsewhere keeps its own. Two frames: the panel is built by the
// game's next frame.
// On a touchscreen whose keyboard has not been used (an iPhone in Safari, QA
// 2026-12-04) the meter's stand-in is not focused: the throw's bar is hidden there until
// a pull summons it, so its focus ring drew an empty outlined box at the bar's home,
// and nothing on a phone reads the focus. A key pressed on the page brings it back.
let keysUsed = false;
if (globalThis.addEventListener)
  globalThis.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Shift" && e.key !== "Meta") keysUsed = true;
    },
    true,
  );
const touchOnly = () =>
  !keysUsed && !!globalThis.matchMedia?.("(pointer: coarse)").matches;

export function nextControl(root, doc = globalThis.document) {
  if (!doc) return;
  const lost = () => {
    const a = doc.activeElement;
    return !a || a === doc.body || !a.isConnected;
  };
  if (!lost()) return;
  const shown = (el) =>
    !!el &&
    !el.disabled &&
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden";
  const pick = () => {
    if (!lost()) return true;
    const panel = [
      ...(root ?? doc).querySelectorAll(".panel-host .panel button"),
    ].find((b) => !b.disabled);
    const target =
      panel ??
      (touchOnly()
        ? null
        : [...doc.querySelectorAll("[data-test=meter-proxy]")].find(shown));
    if (!target) return false;
    target.focus({ preventScroll: true });
    return true;
  };
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!pick()) setTimeout(pick, 300);
    }),
  );
}
