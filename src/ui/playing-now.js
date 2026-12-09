// Playing now, pitches near me and the pitches you watch, on the game's home (#online;
// Throwing Wood 2.1, the plan's "Finding a game"; Jamie, 2026-12-08), shown only while
// socialOn("pitches") (src/net/social.js); docs/MULTIPLAYER.md "Finding a game". It takes
// the place of the open games list there (public/js/open-games.js), which the reading
// page keeps.
//
//   playingNow(root, { pitchUrl, carry, engine, api, signedIn, fetch })
//     -> { el, refresh(), setEngine(engine), stop() }
//
// - The house pitches first: Beginner, Club and Pro, each with its name (the engine's
//   pitch.houseNames) and how many are on it now; OPEN goes to the copy GET /open names.
// - Join: open games waiting for players, with the bots' level, the seats free and the
//   host's country when the host is signed in. JOIN opens the pitch.
// - Watch: open games under way, with the score so far. WATCH opens it as an observer
//   (?observe=1, docs/OBSERVER.md).
// - Pitches near me (signed in, with a card): listed pitches nearest the card's city;
//   signed out, a line saying where to sign in.
// - Pitches you watch (signed in): each with OPEN and STOP. The web gets no alerts yet;
//   it says so.
// GET /open is asked again every 30 seconds while the page is in view.
import { h, clear } from "./dom.js";
import {
  FIND_WORDS as W,
  OPEN_EVERY_MS,
  fetchOpen,
  houseNames,
} from "../net/finding.js";

const link = (text, href, test, cls = "btn small") =>
  h(`a.${cls.split(" ").join(".")}`, { href, "data-test": test }, text);

export function playingNow(
  root,
  {
    pitchUrl,
    carry = "",
    engine = null,
    api = null,
    signedIn = false,
    fetch = globalThis.fetch,
  },
) {
  const href = (code, observe = false) => {
    const q = [observe ? "observe=1" : "", carry].filter(Boolean).join("&");
    return `/p/${code}${q ? `?${q}` : ""}`;
  };
  let names = houseNames(engine);
  let last = null;
  let timer = null;
  let busy = false;

  const houseList = h("ul.find-list.find-house", { "data-test": "find-house" });
  const joinList = h("ul.find-list", { "data-test": "find-join" });
  const watchList = h("ul.find-list", { "data-test": "find-watch" });
  const status = h(
    "p.find-status",
    {
      role: "status",
      "data-test": "find-status",
    },
    W.looking,
  );
  const houseBox = h(
    "div.find-section",
    { hidden: true },
    h("h3.find-title", W.houseTitle),
    h("p.find-lead", W.houseLead),
    houseList,
  );
  const joinNone = h("p.find-none", W.joinNone);
  const watchNone = h("p.find-none", W.watchNone);
  const joinBox = h(
    "div.find-section",
    { hidden: true },
    h("h3.find-title", W.joinTitle),
    joinList,
    joinNone,
  );
  const watchBox = h(
    "div.find-section",
    { hidden: true },
    h("h3.find-title", W.watchTitle),
    watchList,
    watchNone,
  );
  const nearList = h("ul.find-list", { "data-test": "find-near" });
  const nearSaid = h("p.find-none", { "data-test": "find-near-status" });
  const nearBox = h(
    "div.find-section",
    { "data-test": "find-near-box" },
    h("h3.find-title", W.nearTitle),
    h("p.find-lead", W.nearLead),
    nearList,
    nearSaid,
  );
  const watchingList = h("ul.find-list", { "data-test": "find-watching" });
  const watchingSaid = h("p.find-none");
  const watchingBox = h(
    "div.find-section",
    { "data-test": "find-watching-box", hidden: !signedIn },
    h("h3.find-title", W.watchingTitle),
    h("p.find-lead", W.watchingNote),
    watchingList,
    watchingSaid,
  );
  const el = h(
    "div.playing-now",
    {
      role: "region",
      "aria-labelledby": "playing-now-title",
      "data-test": "playing-now",
    },
    h("h3.display", { id: "playing-now-title" }, W.playingNow),
    houseBox,
    joinBox,
    watchBox,
    status,
    nearBox,
    watchingBox,
  );

  function row(text, ...acts) {
    return h(
      "li.find-row",
      h("span.find-text", text),
      h("span.find-acts", ...acts),
    );
  }

  function draw(open) {
    last = open;
    clear(houseList);
    for (const x of open.house ?? []) {
      const li = row(
        [W.houseLine(names[x.level] ?? null, x.level), W.onNow(x.players)].join(
          " · ",
        ),
        link(W.open, href(x.pitch), `house-${x.level}`),
      );
      li.dataset.level = x.level;
      li.dataset.pitch = x.pitch;
      houseList.append(li);
    }
    houseBox.hidden = !(open.house ?? []).length;
    clear(joinList);
    for (const g of open.join ?? [])
      joinList.append(
        row(
          [W.bots(g.level), W.seatsFree(g.free), g.country]
            .filter(Boolean)
            .join(" · "),
          link(W.join, href(g.pitch), "find-join-go"),
        ),
      );
    joinBox.hidden = open.join === null;
    joinNone.hidden = !!(open.join ?? []).length;
    clear(watchList);
    for (const g of open.watch ?? [])
      watchList.append(
        row(
          [W.score(g.score), W.bots(g.level), W.players(g.players), g.country]
            .filter(Boolean)
            .join(" · "),
          link(
            W.watch,
            href(g.pitch, true),
            "find-watch-go",
            "btn small quiet",
          ),
        ),
      );
    watchBox.hidden = open.watch === null;
    watchNone.hidden = !!(open.watch ?? []).length;
    status.textContent = "";
    status.hidden = true;
  }

  async function look() {
    if (busy || globalThis.document?.hidden) return;
    busy = true;
    try {
      draw(await fetchOpen({ pitchUrl, fetch }));
    } catch {
      if (!last) {
        status.hidden = false;
        status.textContent = W.offline;
      }
    } finally {
      busy = false;
    }
  }

  async function near() {
    clear(nearList);
    if (!signedIn || !api) {
      nearSaid.textContent = W.nearSignIn;
      return;
    }
    try {
      const list = await api.near();
      for (const p of list)
        nearList.append(
          row(
            [p.name ?? W.aPitch, W.nearLine(p)].join(" · "),
            link(W.open, href(p.code), "find-near-go"),
          ),
        );
      nearSaid.textContent = list.length ? "" : W.nearNone;
    } catch (err) {
      nearSaid.textContent =
        err?.code === "bad-place" || err?.code === "signed-out"
          ? W.nearSignIn
          : W.offline;
    }
  }

  async function watching() {
    clear(watchingList);
    if (!signedIn || !api) return;
    try {
      const list = await api.watching();
      for (const w of list) {
        const stop = h(
          "button.btn.small.quiet",
          { type: "button", "data-test": "find-unwatch" },
          W.unwatch,
        );
        stop.addEventListener("click", async () => {
          stop.disabled = true;
          try {
            await api.unwatch(w.code);
            watching();
          } catch {
            stop.disabled = false;
          }
        });
        watchingList.append(
          row(
            w.name ?? W.aPitch,
            link(W.open, href(w.code), "find-watching-go"),
            stop,
          ),
        );
      }
      watchingSaid.textContent = list.length ? "" : W.watchingNone;
    } catch {
      watchingSaid.textContent = W.offline;
    }
  }

  function schedule() {
    clearInterval(timer);
    timer = globalThis.document?.hidden
      ? null
      : setInterval(look, OPEN_EVERY_MS);
  }
  const onVisible = () => {
    schedule();
    if (!globalThis.document?.hidden) look();
  };
  globalThis.document?.addEventListener?.("visibilitychange", onVisible);
  root?.append?.(el);
  schedule();
  const refresh = () => Promise.all([look(), near(), watching()]);
  refresh();
  return {
    el,
    refresh,
    setEngine(e) {
      names = houseNames(e);
      if (last) draw(last);
    },
    stop() {
      clearInterval(timer);
      globalThis.document?.removeEventListener?.("visibilitychange", onVisible);
    },
  };
}
