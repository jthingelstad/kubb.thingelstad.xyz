// Pick a pitch, the game's first screen (Throwing Wood 3.0 polish; the Pitches, Filters,
// Kinds and States boards; Jamie, 2026-12-11). The page draws it with no script
// (src/site/landing.mjs homeScreen): the title, NEW PITCH, the one field, the filters and
// the Backyard's row. This fills in the rest:
//
// - the Backyard row's picture and line from the kept lineup (prefs "solo"); it is the
//   first row under All only, and needs no signal;
// - the list, the api's ranked one (GET /api/pitches/list, src/net/pitch-list.js), 20 a
//   page with SHOW 20 MORE, asked again every 30 seconds while the first page is on
//   screen, and once more when the tab comes back. The client never reorders it;
// - the filters (Yours, Following and Played on ask to sign in when signed out; Near me
//   asks for the device's place; By scene shows the nine tiles), and the field: a name
//   searches the filter that is on, a #tag goes to its page, a code or a pitch's link
//   joins it;
// - the states: Finding pitches…, Can't reach the pitches (Try again), No signal (the
//   field and filters dimmed), an empty filter with its line and, for Playing now and
//   Need players, the house pitch rows the api sends as `fallback`.
//
//   mountPickPitch(root, { base, carry, sceneName, saved, level, signedIn, onSignIn,
//                          openCard, go, fetch, locate, online })
//     -> { setSignedIn(bool), setHouse(names), refresh(), stop() }
import { h, button } from "./dom.js";
import { lockIcon } from "./pin.js";
import { fillScenePicture, scenePicture } from "./scene-picture.js";
import { apiCall } from "../net/api.js";
import { reads } from "../net/read-cache.js";
import { locate as locateHere } from "../net/where.js";
import { tagCode } from "../net/tags.js";
import { seatNames, lineupOf } from "../game/backyard.js";
import {
  FILTERS,
  FILTERS_SHOWN,
  appendRows,
  LIST_EVERY_MS,
  PICK_WORDS as W,
  SCENE_ORDER,
  SIGNED_IN_FILTERS,
  countWords,
  emptyWords,
  fieldIntent,
  listQuery,
  readList,
  rowAction,
  rowLine,
  rowTitle,
  searchText,
} from "../net/pitch-list.js";

const SEARCH_MS = 300;
const CHEVRON = () => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 12 20");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "20");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M2 2l8 8-8 8");
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
};

// The Backyard's line: "Beach · you vs Club Bot", "Park · 2 v 2 with bots".
export function backyardLine(saved, sceneName) {
  const lineup = lineupOf(saved ?? {});
  const scene = sceneName(saved?.scene ?? "day");
  const vs =
    lineup.A.length === 0 && lineup.B.length === 1
      ? W.youVs(seatNames(lineup).B[0])
      : W.sidesWithBots(lineup.A.length + 1, lineup.B.length);
  return `${scene} · ${vs}`;
}

export function mountPickPitch(
  root,
  {
    base = null,
    carry = "",
    sceneName = (id) => id,
    saved = null,
    level = null,
    signedIn = null,
    onSignIn = null,
    openCard = null,
    go = (href) => globalThis.location.assign(href),
    fetch = globalThis.fetch,
    locate = locateHere,
    online = () => globalThis.navigator?.onLine !== false,
    everyMs = LIST_EVERY_MS,
    // the kept first pages (src/net/read-cache.js); null keeps none
    cache = reads(),
  } = {},
) {
  const list = root.querySelector("[data-pick-list]");
  const backyard = root.querySelector("[data-backyard]");
  const status = root.querySelector("[data-pick-status]");
  const more = root.querySelector("[data-pick-more]");
  const form = root.querySelector("[data-pick-find]");
  const field = form?.querySelector("input");
  const filtersEl = root.querySelector("[data-pick-filters]");
  const scenesEl = root.querySelector("[data-pick-scenes]");
  const link = (path) =>
    carry ? `${path}${path.includes("?") ? "&" : "?"}${carry}` : path;

  // the Backyard row: its scene's picture and the lineup's line
  if (backyard) {
    const pic = backyard.querySelector("[data-backyard-pic]");
    if (pic) {
      pic.dataset.scene = saved?.scene ?? "day";
      fillScenePicture(pic);
    }
    const line = backyard.querySelector("[data-backyard-line]");
    if (line) line.textContent = backyardLine(saved, sceneName);
    for (const a of backyard.querySelectorAll("a[href]"))
      if (carry && !a.dataset.pitch) a.href = link(a.getAttribute("href"));
  }

  let filter = "all";
  let scene = null;
  let q = "";
  let house = {};
  let you = signedIn; // null: not known yet
  let rows = [];
  let next = null;
  let total = null;
  let fallback = [];
  let asking = 0; // the newest ask's number: an older answer is dropped
  let state = "loading";
  let point = null;
  let timer = null;
  let searchTimer = null;
  let stopped = false;
  let paged = false; // SHOW 20 MORE was pressed: the list is no longer asked again

  // ---- drawing ----

  // each scene's own picture (src/ui/scene-picture.js), as everywhere else
  const pic = (id) => scenePicture(id ?? "day", { cls: "pick-pic" });
  const lineEl = (row) => {
    const parts = rowLine(row, { sceneName, filter });
    const out = [];
    parts.forEach((p, i) => {
      if (i) out.push(" · ");
      if (p?.pin) out.push(lockIcon(), W.pin);
      else out.push(p);
    });
    return h("span.pick-row-line", out);
  };
  const rowEl = (row, { fallbackRow = false } = {}) => {
    const t = rowTitle(row, house);
    const act = rowAction(row);
    const href =
      act === "watch"
        ? link(`/p/${row.code}?observe=1`)
        : link(`/p/${row.code}`);
    const title = t.tag
      ? h("b.pick-row-name", h("span.tag", t.text))
      : h("b.pick-row-name", t.text);
    // the row itself opens the pitch's card (its facts, follow, the owner's tools);
    // JOIN and WATCH are the action beside it. A house has no card (no pitch record):
    // its row goes in, as JOIN does
    const main =
      openCard && !row.house
        ? h(
            "button.pick-row-main",
            {
              type: "button",
              "data-test": "pick-row-open",
              onclick: () => openCard(row),
            },
            pic(row.scene),
            h("span.pick-row-text", title, lineEl(row)),
          )
        : h(
            "a.pick-row-main",
            { href, "data-test": "pick-row-open" },
            pic(row.scene),
            h("span.pick-row-text", title, lineEl(row)),
          );
    const action =
      act === "join" || act === "watch"
        ? h(
            "a.pick-act",
            {
              href,
              "data-test": `pick-row-${act}`,
              "aria-label": `${act === "join" ? W.join : W.watch}, ${t.text}`,
            },
            act === "join" ? W.join : W.watch,
          )
        : h(
            "button.pick-act.pick-chevron",
            {
              type: "button",
              "data-test": "pick-row-card",
              "aria-label": t.text,
              onclick: () => (openCard ? openCard(row) : go(href)),
            },
            CHEVRON(),
          );
    return h(
      "li.pick-row",
      {
        "data-test": fallbackRow ? "pick-fallback-row" : "pick-row",
        "data-code": row.code,
        "data-why": row.why,
      },
      main,
      action,
    );
  };

  const statusEl = ({ title, text = null, actions = [] }, test) =>
    h(
      "div.pick-state",
      { "data-test": test },
      h("p.pick-state-title", title),
      text ? h("p.pick-state-text", text) : null,
      actions.length ? h("div.pick-state-acts", actions) : null,
    );

  const tryAgain = (go = false) =>
    button(W.tryAgain, () => retry(), go ? "" : "quiet", {
      "data-test": "pick-try-again",
    });

  const draw = () => {
    const searching = !!q;
    if (backyard) backyard.hidden = filter !== "all" || searching;
    for (const el of list.querySelectorAll("li:not([data-backyard])"))
      el.remove();
    status.replaceChildren();
    root.classList.toggle("pick-offline", state === "offline");
    more.hidden = true;
    if (state === "loading") {
      status.append(
        h("p.pick-loading", { "data-test": "pick-loading" }, W.loading),
      );
      return;
    }
    if (state === "offline") {
      status.append(
        statusEl(
          { title: W.offline, text: W.offlineMore, actions: [tryAgain(true)] },
          "pick-offline",
        ),
      );
      return;
    }
    if (state === "failed") {
      status.append(
        statusEl(
          { title: W.failed, text: W.failedMore, actions: [tryAgain(false)] },
          "pick-failed",
        ),
      );
      return;
    }
    if (state === "near-ask") {
      status.append(
        statusEl(
          { title: W.nearAsk, text: W.nearAskMore, actions: [tryAgain(false)] },
          "pick-near-ask",
        ),
      );
      return;
    }
    if (state === "bad-tag") {
      status.append(statusEl({ title: W.badTag }, "pick-bad-tag"));
      return;
    }
    if (state === "signed-out") {
      const e = emptyWords(filter, { signedIn: false });
      status.append(
        statusEl(
          {
            title: e.title,
            actions: [
              button(W.signIn, () => onSignIn?.(), "", {
                "data-test": "pick-sign-in",
              }),
            ],
          },
          "pick-signed-out",
        ),
      );
      return;
    }
    if (filter === "scene" && !scene) return;
    for (const r of rows) list.append(rowEl(r));
    if (!rows.length) {
      const e = emptyWords(filter, { q, scene, sceneName });
      // the line says why first, then the house pitch rows the api sends to fill it
      list.append(
        h(
          "li.pick-state-row",
          statusEl(
            {
              title: e.title,
              text: e.text,
              actions: e.make
                ? [
                    h(
                      "a.btn",
                      {
                        href: link("/p/?make=1"),
                        "data-test": "pick-empty-new",
                      },
                      W.newPitch,
                    ),
                  ]
                : [],
            },
            "pick-empty",
          ),
        ),
      );
      for (const r of fallback) list.append(rowEl(r, { fallbackRow: true }));
      return;
    }
    if (next) {
      more.hidden = false;
      return;
    }
    const count = countWords(filter, total ?? rows.length, { q });
    if (count)
      status.append(h("p.pick-count", { "data-test": "pick-count" }, count));
  };

  // ---- asking ----

  const schedule = () => {
    clearTimeout(timer);
    timer = null;
    if (stopped || !everyMs) return;
    timer = setTimeout(() => {
      // only the first page, only while it is seen
      if (globalThis.document?.hidden || paged) return schedule();
      ask({ quiet: true });
    }, everyMs);
  };

  async function ask({ quiet = false, cursor = null } = {}) {
    const n = ++asking;
    clearTimeout(timer);
    if (!cursor) paged = false;
    if (!online()) {
      state = "offline";
      rows = [];
      draw();
      return;
    }
    if (SIGNED_IN_FILTERS.includes(filter) && you === false) {
      state = "signed-out";
      draw();
      return;
    }
    if (filter === "scene" && !scene) {
      state = "ready";
      rows = [];
      draw();
      return;
    }
    if (!base) {
      state = "failed";
      draw();
      return;
    }
    const query = listQuery({ filter, q, scene, level, point, cursor });
    // a filter's first page as it was last heard, shown at once and asked for again
    // behind it (no search and no place: those are asked each time)
    const key =
      cache && !cursor && !query.q && !query.lat
        ? `pitches/list?${new URLSearchParams(query)}`
        : null;
    const had = key ? cache.peek(key) : undefined;
    if (had && !quiet) {
      show(had, null);
      quiet = true;
    }
    if (!quiet && !cursor) {
      state = "loading";
      draw();
    }
    let answer;
    try {
      answer = await apiCall({
        base,
        call: "pitches/list",
        query,
        credentials: "same-origin",
        fetch,
      });
    } catch (err) {
      if (n !== asking) return;
      if (err?.code === "signed-out" || err?.status === 401) {
        you = false;
        state = "signed-out";
      } else if (err?.code === "bad-place") state = "near-ask";
      else if (!online()) state = "offline";
      else if (!quiet || state !== "ready") state = "failed";
      draw();
      if (state === "ready") schedule();
      return;
    }
    if (n !== asking) return;
    if (key) cache.put(key, answer);
    show(answer, cursor);
    if (!cursor) schedule();
  }

  function show(answer, cursor) {
    const a = readList(answer);
    rows = appendRows(cursor ? rows : [], a.pitches);
    next = a.next;
    total = a.total;
    fallback = a.fallback;
    state = "ready";
    draw();
  }

  // ---- the controls ----

  // MORE (web 3.1.3): the filters past the segmented bar in a centered card; it reads
  // the one picked from there, and is pressed while one is
  const moreBtn = filtersEl?.querySelector("[data-pick-more-open]");
  const moreCard = filtersEl?.querySelector("[data-pick-more-card]");
  const moreWord = moreBtn?.textContent ?? "More";
  const shownFilters = new Set(
    FILTERS.slice(0, FILTERS_SHOWN).map(([id]) => id),
  );
  const moreKey = (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation?.();
    showMore(false);
  };
  function showMore(on) {
    if (!moreCard) return;
    moreCard.hidden = !on;
    moreBtn?.setAttribute("aria-expanded", String(on));
    if (on) {
      globalThis.document?.addEventListener?.("keydown", moreKey, true);
      moreCard
        .querySelector('[aria-pressed="true"], [data-filter]')
        ?.focus?.({ preventScroll: true });
    } else {
      globalThis.document?.removeEventListener?.("keydown", moreKey, true);
      if (moreCard.contains?.(globalThis.document?.activeElement))
        moreBtn?.focus?.({ preventScroll: true });
    }
  }
  moreCard?.addEventListener("pointerdown", (e) => {
    if (e.target === moreCard) showMore(false);
  });
  moreCard
    ?.querySelector("[data-pick-more-close]")
    ?.addEventListener("click", () => showMore(false));
  moreBtn?.addEventListener("click", () => showMore(moreCard?.hidden ?? false));

  const pressFilter = (id) => {
    filter = id;
    for (const b of filtersEl.querySelectorAll("[data-filter]"))
      b.setAttribute("aria-pressed", String(b.dataset.filter === id));
    if (moreBtn) {
      const extra = !shownFilters.has(id);
      moreBtn.setAttribute("aria-pressed", String(extra));
      moreBtn.textContent = extra
        ? (FILTERS.find(([f]) => f === id)?.[1] ?? moreWord)
        : moreWord;
    }
    if (scenesEl) scenesEl.hidden = id !== "scene";
    if (id !== "near") point = null;
  };
  // Near me asks for the device's place each time it is pressed or tried again
  // (a player may have allowed it since)
  async function askNear() {
    state = "loading";
    draw();
    try {
      point = await locate();
    } catch {
      point = null; // the api may still have the player's card's place
    }
    if (filter === "near") ask();
  }
  function retry() {
    if (filter === "near" && !point) return askNear();
    return ask();
  }
  filtersEl?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-filter]");
    if (b && moreCard?.contains?.(b)) showMore(false);
    if (!b || b.dataset.filter === filter) return;
    pressFilter(b.dataset.filter);
    if (filter === "near") askNear();
    else ask();
  });

  // By scene: the nine as tiles, one press picks
  if (scenesEl) {
    scenesEl.replaceChildren(
      ...SCENE_ORDER.map((id) =>
        h(
          "button.pick-scene",
          {
            type: "button",
            "data-scene": id,
            "aria-pressed": "false",
            "data-test": `pick-scene-${id}`,
            onclick: () => {
              scene = id;
              for (const b of scenesEl.querySelectorAll("[data-scene]"))
                b.setAttribute("aria-pressed", String(b.dataset.scene === id));
              ask();
            },
          },
          pic(id),
          h("span.pick-scene-name", sceneName(id)),
        ),
      ),
    );
  }

  more?.addEventListener("click", () => {
    if (!next) return;
    paged = true;
    more.disabled = true;
    ask({ cursor: next }).finally(() => (more.disabled = false));
  });

  field?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const text = searchText(field.value);
      if (text === q) return;
      q = text;
      ask();
    }, SEARCH_MS);
  });
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    const typed = field.value;
    const text = searchText(typed);
    const intent = fieldIntent(typed, {
      rows: text && text === q && state === "ready" ? rows : null,
    });
    if (intent.kind === "tag") return go(link(`/t/${tagCode(intent.tag)}`));
    if (intent.kind === "bad-tag") {
      state = "bad-tag";
      draw();
      return;
    }
    if (intent.kind === "code") {
      // a word that could be either: search first (unless this text's search has
      // already answered), and join only if no pitch has it
      if (text && (text !== q || state !== "ready")) {
        q = text;
        return ask().then(() => {
          if (q !== text || field.value !== typed) return;
          // joins only once a search answered with no pitch of that name (or the
          // filter on asks to sign in, so nothing was searched); a failed search stays,
          // with its TRY AGAIN
          if (state !== "ready" && state !== "signed-out") return;
          const found = state === "ready" ? rows : [];
          if (fieldIntent(typed, { rows: found }).kind === "code")
            go(link(`/p/${intent.code}`));
        });
      }
      return go(link(`/p/${intent.code}`));
    }
    if (intent.q !== q) {
      q = intent.q;
      ask();
    }
  });

  const onVisible = () => {
    if (!globalThis.document?.hidden && !paged) ask({ quiet: true });
  };
  globalThis.document?.addEventListener?.("visibilitychange", onVisible);
  const onOnline = () => ask();
  globalThis.addEventListener?.("online", onOnline);
  globalThis.addEventListener?.("offline", onOnline);

  ask();

  return {
    setSignedIn(v) {
      const was = you;
      you = !!v;
      // a sign-in here (or out) asks again: the list is ranked for the player
      if (was !== null && was !== you) ask();
      else if (state === "signed-out" && you) ask();
    },
    setHouse(names) {
      house = names ?? {};
      if (state === "ready") draw();
    },
    refresh: () => ask(),
    filters: () => FILTERS,
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(searchTimer);
      globalThis.document?.removeEventListener?.("visibilitychange", onVisible);
      globalThis.removeEventListener?.("online", onOnline);
      globalThis.removeEventListener?.("offline", onOnline);
    },
  };
}
