// Your online games on the game's home (#games, src/site/landing.mjs homeScreen): the
// list src/net/history.js keeps on this device, newest first, each game with WATCH
// (its link, /p/<code>#<n>, which opens its replay) and SHARE (the link itself). The
// names were the game's own when kept; they are judged again here by the engine when
// it is loaded (names: src/game/names.js), else each side shows its default.
import { onlineGames } from "../net/history.js";
import { gameLink } from "../replay/games.js";
import { linkOrigin } from "../site/config.js";

const DAY = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// What a line says: who played, the series, the result from this device's side.
export function gameRowWords(g, names = null) {
  const side = (k) => {
    const t = g.names?.[k];
    return t && names?.teamPasses(t, 1) ? t : `Team ${k}`;
  };
  const you = g.side;
  const them = you === "A" ? "B" : "A";
  const title = you
    ? `${side(you)} vs ${side(them)}`
    : `${side("A")} vs ${side("B")}`;
  const parts = [];
  if (g.of > 1)
    parts.push(
      g.game ? `Game ${g.game} of best of ${g.of}` : `Best of ${g.of}`,
    );
  parts.push(
    !g.end
      ? "Not finished"
      : !g.winner
        ? "Over"
        : g.winner === you
          ? "You won"
          : "You lost",
  );
  return { title, line: parts.join(" · ") };
}

export function showOnlineGames(root = document, { names = null, list } = {}) {
  const section = root.querySelector?.("[data-your-games]");
  if (!section) return 0;
  const ol = section.querySelector("[data-your-games-list]");
  const status = section.querySelector("[data-your-games-status]");
  const games = list ?? onlineGames();
  while (ol.firstChild) ol.removeChild(ol.firstChild);
  const origin = linkOrigin();
  for (const g of games) {
    const url = gameLink(origin, g.code, g.n);
    const words = gameRowWords(g, names);
    const li = el("li", "your-game");
    li.dataset.test = "your-game";
    li.dataset.code = g.code;
    li.dataset.n = String(g.n);
    const text = el("div", "your-game-text");
    text.append(
      el("span", "your-game-title", words.title),
      el(
        "span",
        "your-game-line",
        `${DAY.format(new Date(g.at))} · ${words.line}`,
      ),
    );
    const watch = el("a", "btn small", "Replay");
    watch.href = gameLink("", g.code, g.n);
    watch.dataset.test = "your-game-watch";
    const share = el("button", "btn small quiet", "Share");
    share.type = "button";
    share.dataset.test = "your-game-share";
    share.addEventListener("click", () => shareLink(url, g.n, status));
    li.append(text, watch, share);
    ol.append(li);
  }
  status.textContent = games.length ? "" : "No online games yet.";
  status.hidden = games.length > 0;
  return games.length;
}

async function shareLink(url, n, status) {
  try {
    if (navigator.share) {
      await navigator.share({ title: "Kubb: Throwing Wood", url });
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  status.hidden = false;
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = `Copied the link to game ${n}.`;
  } catch {
    status.textContent = url;
  }
}
