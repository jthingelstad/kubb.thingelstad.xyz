// A pitch's games (src/replay/games.js; 2.1.2, the canvas's "A pitch over time"): THIS
// PITCH'S GAMES in the lobby and on the watch card once the pitch has a game, in place
// of WATCH THE LAST MATCH, opens the pitch's games over the card: "<Pitch>'s games"
// with DONE, its scene and how long it stays open, then each evening under its heading
// ("TONIGHT · TEAM A 2 · TEAM B 1", or its day's), newest first; each game its number,
// who won (with STREAK on the game that ends a run of three or more wins by one side),
// who played and how long, REPLAY (its replay, where its own SHARE, score sheet, embed
// and reel are) and SHARE (its own link: /t/<TAG> when the game has a tag, 3.0, else
// /p/<code>#<n>). Each game's tag shows small under its words, with COPY.
import { h, button, clear } from "./dom.js";
import { evenings, eveningTitle, streaks } from "../replay/games.js";
import { shownSide } from "./bot-words.js";
import { tagLine } from "./tag-line.js";
import { tagLink } from "../net/tags.js";
import { linkOrigin } from "../site/config.js";

// Availability belongs to the pitch. A replay can outlive it.
export function availability(record) {
  if (!record || record.faded != null) return null;
  if (record.quick) return "today only";
  return Number.isFinite(record.fadesAt)
    ? GAMES_WORDS.until(record.fadesAt)
    : null;
}

export const GAMES_WORDS = {
  open: "THIS PITCH'S GAMES",
  title: (name) => (name ? `${name}'s games` : "This pitch's games"),
  done: "DONE",
  replay: "REPLAY",
  share: "SHARE",
  won: (line) => (line.winner ? `Team ${line.winner} won` : "Over"),
  who: (line) =>
    [
      // a side the game played is its bot, not "Computer" (src/ui/bot-words.js)
      `${shownSide(line.names.A, null)} v ${shownSide(line.names.B, null)}`,
      line.turn ? (line.turn === 1 ? "1 turn" : `${line.turn} turns`) : null,
    ]
      .filter(Boolean)
      .join(" · "),
  until: (t) =>
    `open until ${new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`,
};

export class GamesList {
  // link(n): game n's address; watch(n): play game n's replay; root(): where the sheet
  // goes; now(): the time
  constructor({
    link,
    now = () => Date.now(),
    root = () => document.getElementById("ui") ?? document.body,
  }) {
    this.link = link;
    this.now = now;
    this.root = root;
    this.watch = null;
    this.lines = [];
    this.name = null;
    this.scene = null;
    this.sheet = null;
    this.status = h("p.sheet-status", { role: "status" });
    this.el = h(
      "div.pitch-games",
      { "data-test": "pitch-games", hidden: true },
      button(GAMES_WORDS.open, () => this.open(), "small", {
        "data-test": "pitch-games-open",
        "aria-haspopup": "dialog",
      }),
    );
  }

  // the pitch's name and its scene's name, for the sheet's head
  setPitch({ name = null, scene = null, record = null } = {}) {
    const when = availability(record);
    if (
      name === this.name &&
      scene === this.scene &&
      when === this.availability
    )
      return;
    this.name = name;
    this.scene = scene;
    this.availability = when;
    if (this.sheet) this.drawSheet();
  }

  // lines: [{ n, v, winner, turn, names }]; THIS PITCH'S GAMES from one game
  set(lines, watch) {
    this.watch = watch;
    this.lines = lines ?? [];
    this.el.hidden = !this.lines.length;
    if (this.sheet) this.drawSheet();
    return !this.el.hidden;
  }

  open() {
    if (this.sheet) return;
    const opener = document.activeElement;
    const body = h("div.card.pitch-games-sheet", {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "pitch-games-title",
      "data-test": "pitch-games-sheet",
    });
    const scrim = h("div.scrim.games-scrim", body);
    const root = this.root();
    const quieted = [...root.children].filter((el) => !el.inert);
    const close = () => {
      if (!this.sheet) return;
      this.sheet = null;
      scrim.remove();
      for (const el of quieted) el.inert = false;
      if (opener && opener !== document.body && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
    scrim.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    });
    scrim.addEventListener("pointerdown", (e) => {
      if (e.target === scrim) close();
    });
    this.sheet = { body, close };
    this.drawSheet();
    root.append(scrim);
    for (const el of quieted) el.inert = true;
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  }

  // the sheet goes, if it is up (its lobby or watch card closed under it)
  close() {
    this.sheet?.close();
  }

  drawSheet() {
    const { body, close } = this.sheet;
    const marks = streaks(this.lines);
    const head = [this.scene, this.availability].filter(Boolean).join(" · ");
    clear(body);
    body.append(
      h(
        "div.pitch-games-head",
        h(
          "h2.display",
          { id: "pitch-games-title" },
          GAMES_WORDS.title(this.name),
        ),
        button(GAMES_WORDS.done, close, "quiet small", {
          "data-default": true,
          "data-test": "pitch-games-done",
        }),
      ),
      head ? h("p.pitch-games-sub", head) : "",
      ...evenings(this.lines).map((e) =>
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
                h("span.pitch-game-n", String(line.n)),
                h(
                  "span.pitch-game-words",
                  h(
                    "b",
                    GAMES_WORDS.won(line),
                    marks.has(line.n)
                      ? h(
                          "span.tag.pitch-streak",
                          { "data-test": "pitch-streak" },
                          `STREAK ${marks.get(line.n)}`,
                        )
                      : null,
                  ),
                  h("span.pitch-game-who", GAMES_WORDS.who(line)),
                  tagLine(line.tag, { test: "pitch-game-tag" }),
                ),
                button(
                  GAMES_WORDS.replay,
                  () => {
                    close();
                    this.watch?.(line.n);
                  },
                  "small",
                  { "data-test": "pitch-game-watch" },
                ),
                button(
                  GAMES_WORDS.share,
                  () => this.share(line.n),
                  "small quiet",
                  {
                    "data-test": "pitch-game-share",
                  },
                ),
              ),
            ),
          ),
        ),
      ),
      this.status,
    );
  }

  // game n's link: its tag's page when it has a tag, else the pitch's link with #<n>
  linkFor(n) {
    const line = this.lines.find((l) => l.n === n);
    return tagLink(linkOrigin(), line?.tag) ?? this.link(n);
  }

  async share(n) {
    const url = this.linkFor(n);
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
