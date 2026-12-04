// A pitch's games (src/replay/games.js), listed in the lobby and on the watch card once
// a pitch has more than one: each with WATCH (its replay, where its own SHARE, score
// sheet, embed and reel are) and SHARE (its own link, /p/<code>#<n>). One game is
// WATCH THE LAST MATCH, as before.
import { h, button, clear } from "./dom.js";
import { gameWords } from "../replay/games.js";

export class GamesList {
  // link(n): game n's address; watch(n): play game n's replay
  constructor({ link }) {
    this.link = link;
    this.watch = null;
    this.rows = h("ol.pitch-games-list", { "data-test": "pitch-games-list" });
    this.status = h("p.sheet-status", { role: "status" });
    this.el = h(
      "div.pitch-games",
      { "data-test": "pitch-games", hidden: true },
      h("p.kicker", "GAMES ON THIS PITCH"),
      this.rows,
      this.status,
    );
  }

  // lines: [{ n, v, winner, turn, names }]; shown from two games
  set(lines, watch) {
    this.watch = watch;
    clear(this.rows);
    for (const line of lines)
      this.rows.append(
        h(
          "li.pitch-game",
          { "data-test": "pitch-game", "data-n": String(line.n) },
          h("span.pitch-game-words", gameWords(line)),
          button("WATCH", () => this.watch?.(line.n), "small", {
            "data-test": "pitch-game-watch",
          }),
          button("SHARE", () => this.share(line.n), "small quiet", {
            "data-test": "pitch-game-share",
          }),
        ),
      );
    this.el.hidden = lines.length < 2;
    return !this.el.hidden;
  }

  async share(n) {
    const url = this.link(n);
    try {
      if (navigator.share) {
        await navigator.share({ title: `Kubb: Throwing Wood, game ${n}`, url });
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this.status.textContent = `Copied the link to game ${n}.`;
    } catch {
      this.status.textContent = url;
    }
  }
}
