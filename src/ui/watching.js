// The card an observer sees between matches (/p/<code>?observe=1, docs/OBSERVER.md),
// in place of the lobby: who is on each team, who is watching, and the ways on. An
// observer has no name box, no team buttons, no options and no START: it watches. It
// answers the calls the pitch makes on its lobby (src/ui/lobby.js), so Pitch drives
// either the same way.
import { faceImg } from "./art.js";
import { h, button, clear } from "./dom.js";
import { GamesList } from "./games-list.js";
import { tonight, tonightWords } from "../replay/games.js";
import { linkOrigin } from "../site/config.js";
import { lobbyOf, isSeat, optionsOf } from "../net/lobby.js";
import { sceneId, sceneName } from "../render/scenes.js";

export class WatchCard {
  // hooks: { replay(), join(), home() }
  constructor(cards, game, hooks, { code }) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.closeFn = null;
    this.status = h("span.lobby-status");
    this.state = h("p.watch-state", { "data-test": "watch-state" });
    // tonight's running score (2.1.2, src/replay/games.js tonight)
    this.tonightEl = h("p.lobby-tonight", {
      hidden: true,
      "data-test": "watch-tonight",
    });
    this.teamsBox = h("div.watch-teams", { "data-test": "watch-teams" });
    this.watchList = h("p.watchers", { "data-test": "watchers" });
    this.note = h("p.lobby-note", {
      role: "status",
      hidden: true,
      "data-test": "lobby-note",
    });
    // the last match's result once its replay has expired (Lobby.setLast)
    this.lastLine = h("p.lobby-last", {
      "data-test": "lobby-last",
      hidden: true,
    });
    this.replayBtn = button("REPLAY", () => hooks.replay?.(), "small", {
      "data-test": "lobby-replay",
      hidden: true,
    });
    // the pitch's games, from two (src/ui/games-list.js)
    this.games = new GamesList({
      link: (n) => `${linkOrigin()}/p/${code}#${n}`,
    });
    this.el = h(
      "div.card.options.lobby.watch-card",
      { "data-test": "watch-card" },
      h("p.kicker", `PITCH ${code}  `, this.status),
      h("h2.display", "Watching"),
      this.tonightEl,
      this.state,
      this.teamsBox,
      h("div.watch-row", this.watchList),
      this.lastLine,
      this.note,
      this.games.el,
      h(
        "div.row",
        this.replayBtn,
        button("JOIN THIS PITCH", () => hooks.join?.(), "", {
          "data-test": "watch-join",
        }),
        button("HOME", () => hooks.home()),
      ),
    );
  }

  get shown() {
    return !!this.closeFn;
  }

  show() {
    if (this.closeFn) return;
    this.closeFn = this.cards.show(this.el, this.game, {
      onClose: () => {
        this.closeFn = null;
        this.game?.showScene?.(null);
        // THIS PITCH'S GAMES goes with the watch card
        this.games.close();
      },
    });
    this.showScene();
  }

  // The pitch behind the card shows the pitch's Scene while the card is up, as the
  // lobby's does (QA 2026-12-10: it was Park, whatever the pitch's); a match then
  // draws its own view's.
  showScene() {
    if (this.closeFn && this.scene) this.game?.showScene?.(this.scene);
  }

  hide() {
    this.games.close();
    if (this.closeFn) this.closeFn();
  }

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

  setLast(text) {
    this.lastLine.textContent = text || "";
    this.lastLine.hidden = !text;
  }

  say(text) {
    this.note.textContent = text || "";
    this.note.hidden = !text;
  }

  // the lobby's: an observer starts nothing and throws nothing
  setEngine() {}
  // a name changed in MENU: the Watching line shows it when the room says so
  setName() {}

  // st: as Lobby.update's
  update(st) {
    const l = lobbyOf(st.doc);
    let scene = "day";
    try {
      scene = sceneId(optionsOf(st.doc).scene);
    } catch {
      scene = "day";
    }
    this.games.setPitch({
      record: st.pitchRecord,
      name: st.pitchName ?? st.pitchTag ?? null,
      scene: sceneName(scene),
    });
    this.scene = scene;
    this.showScene();
    const byId = new Map(st.members.map((m) => [m.id, m]));
    clear(this.teamsBox);
    let players = 0;
    for (const side of ["A", "B"]) {
      // members by their names, and a computer seat by its own (a seat is no member)
      const names = l.teams[side]
        .map((id) =>
          byId.has(id) ? st.nameOf(id) : isSeat(id) ? st.seatName?.(id) : null,
        )
        .filter(Boolean);
      players += l.teams[side].filter((id) => byId.has(id)).length;
      this.teamsBox.append(
        h(
          "p.watch-team",
          { "data-test": `watch-team-${side}` },
          h("span.opt-label", `Team ${side} `),
          names.length ? names.join(", ") : "nobody yet",
        ),
      );
    }
    this.state.textContent = players
      ? st.host
        ? `Waiting for ${st.nameOf(st.host)} to start the match.`
        : "Waiting for the host to start the match."
      : "Nobody has picked a side yet.";
    const watching = st.members.filter(
      (m) => !l.teams.A.includes(m.id) && !l.teams.B.includes(m.id),
    );
    clear(this.watchList);
    this.watchList.append(h("span.opt-label", "Watching "));
    watching.forEach((m, i) => {
      if (i) this.watchList.append(", ");
      this.watchList.append(
        h(
          `span.who${m.connected ? "" : ".away"}`,
          // their avatar (3.0): a signed-in watcher's card, a guest's grey mark
          st.faceOf ? faceImg(st.faceOf(m.id), 18) : null,
          st.nameOf(m.id) + (m.id === st.you ? " (you)" : ""),
        ),
      );
    });
    this.status.textContent =
      st.status === "connecting"
        ? "· CONNECTING"
        : st.status === "reconnecting"
          ? "· RECONNECTING"
          : "";
  }
}
