// A pitch's games (src/replay/games.js), listed in the lobby and on the watch card once
// a pitch has more than one, grouped by evening (2.1.2, the canvas's "A pitch over
// time"): each evening under its heading, "TONIGHT · TEAM A 2 · TEAM B 1" or its day's,
// newest first; each game with REPLAY (its replay, where its own SHARE, score sheet,
// embed and reel are) and SHARE (its own link, /p/<code>#<n>), and STREAK on the game
// that ends a run of three or more wins by one side. One game is WATCH THE LAST MATCH, as
// before.
import { h, button, clear } from "./dom.js";
import { gameWords, evenings, eveningTitle, streaks } from "../replay/games.js";

export class GamesList {
  // link(n): game n's address; watch(n): play game n's replay
  constructor({ link, now = () => Date.now() }) {
    this.link = link;
    this.now = now;
    this.watch = null;
    this.rows = h("div.pitch-games-list", { "data-test": "pitch-games-list" });
    this.status = h("p.sheet-status", { role: "status" });
    this.el = h(
      "div.pitch-games",
      { "data-test": "pitch-games", hidden: true },
      h("p.kicker", "THIS PITCH'S GAMES"),
      this.rows,
      this.status,
    );
  }

  // lines: [{ n, v, winner, turn, names }]; shown from two games
  set(lines, watch) {
    this.watch = watch;
    clear(this.rows);
    const marks = streaks(lines);
    for (const e of evenings(lines))
      this.rows.append(
        h(
          "section.pitch-evening",
          { "data-test": "pitch-evening" },
          h("p.opt-label.pitch-evening-title", eveningTitle(e, this.now())),
          h(
            "ol.pitch-games-evening",
            e.lines.map((line) =>
              h(
                "li.pitch-game",
                { "data-test": "pitch-game", "data-n": String(line.n) },
                h(
                  "span.pitch-game-words",
                  gameWords(line),
                  marks.has(line.n)
                    ? h(
                        "span.tag.pitch-streak",
                        { "data-test": "pitch-streak" },
                        `STREAK ${marks.get(line.n)}`,
                      )
                    : null,
                ),
                button("REPLAY", () => this.watch?.(line.n), "small", {
                  "data-test": "pitch-game-watch",
                }),
                button("SHARE", () => this.share(line.n), "small quiet", {
                  "data-test": "pitch-game-share",
                }),
              ),
            ),
          ),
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
