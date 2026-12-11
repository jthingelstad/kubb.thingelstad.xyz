// Playing now, pitches near me and the pitches you follow, on the game's home (#online;
// Throwing Wood 2.1, the plan's "Finding a game"; Jamie, 2026-12-08), shown only while
// socialOn("pitches") (src/net/social.js); docs/MULTIPLAYER.md "Finding a game". It takes
// the place of the open games list there (public/js/open-games.js), which the reading
// page keeps.
//
//   playingNow(root, { pitchUrl, carry, engine, api, signedIn, fetch, locate,
//                      locationAllowed, sheetRoot })
//     -> { el, refresh(), setEngine(engine), stop() }
//
// - The house pitches first: Beginner, Club and Pro, each with its name (the engine's
//   pitch.houseNames) and how many are on it now; OPEN goes to the copy GET /open names.
// - Join: open games waiting for players, with the bots' level, the seats free and the
//   host's country when the host is signed in. JOIN opens the pitch.
// - Watch: open games under way, with the score so far. WATCH opens it as an observer
//   (?observe=1, docs/OBSERVER.md).
// - Pitches near me: listed pitches nearest this device (src/net/where.js: asked only on
//   USE MY LOCATION, or at once when the browser already allows it for this site), else
//   nearest the signed-in player's card's city; with neither, USE MY LOCATION alone.
// - Your pitches (signed in; Throwing Wood 3.0): one list of the pitches you made, play on
//   and follow (GET /api/account/pitches), the latest game first, at most 50, the ones you
//   made marked YOURS; faded pitches are not in it. The name opens the pitch's card
//   (src/ui/pitch-card.js); OPEN goes to it, UNFOLLOW stops following one you did not
//   make. Signed out there is no list. It took the place of Pitches you follow.
// GET /open is asked again every 30 seconds while the page is in view.
import { lockIcon, PIN_WORDS } from "./pin.js";
import { openPitchCard } from "./pitch-card.js";
import { h, clear } from "./dom.js";
import { SCENE_INFO, sceneThumb } from "./scene-tiles.js";
import { sceneName } from "../render/scenes.js";
import {
  FIND_WORDS as W,
  OPEN_EVERY_MS,
  fetchOpen,
  houseNames,
  pitchTitle,
} from "../net/finding.js";
import {
  locate as deviceLocation,
  locationAllowed as allowedHere,
} from "../net/where.js";

const link = (text, href, test, cls = "btn small") =>
  h(`a.${cls.split(" ").join(".")}`, { href, "data-test": test }, text);

// Which line the list shows (the States board, the same on the web and iPhone): rows
// shaped like real ones while the first answer is out; the list; "empty" when nobody
// is on a pitch to join or watch (the house pitches still show); "offline" when the
// device is, with nothing kept; "failed" when a load failed, the last good list kept
// and dimmed.
export function listState({ open = null, failed = false, online = true } = {}) {
  if (failed) return open ? "stale" : online ? "failed" : "offline";
  if (!open) return "loading";
  const join = open.join ?? [];
  const watch = open.watch ?? [];
  if (
    open.join !== null &&
    open.watch !== null &&
    !join.length &&
    !watch.length
  )
    return "empty";
  return "list";
}

export function playingNow(
  root,
  {
    pitchUrl,
    carry = "",
    engine = null,
    api = null,
    signedIn = false,
    fetch = globalThis.fetch,
    locate = deviceLocation,
    locationAllowed = allowedHere,
    // where a pitch's card opens (the page's #ui)
    sheetRoot = globalThis.document?.body ?? null,
  },
) {
  const href = (code, observe = false) => {
    const q = [observe ? "observe=1" : "", carry].filter(Boolean).join("&");
    return `/p/${code}${q ? `?${q}` : ""}`;
  };
  let names = houseNames(engine);
  // the game behind the home, which draws the scenes' pictures (setGame)
  let game = null;
  let last = null;
  let lastAt = null;
  let timer = null;
  let busy = false;

  const houseList = h("ul.find-list.find-house", { "data-test": "find-house" });
  const joinList = h("ul.find-list", { "data-test": "find-join" });
  const watchList = h("ul.find-list", { "data-test": "find-watch" });
  const statusText = h("span.find-status-text");
  const again = h(
    "button.btn.small",
    { type: "button", "data-test": "find-again", hidden: true },
    W.tryAgain,
  );
  const status = h(
    "div.find-status",
    {
      role: "status",
      hidden: true,
      "data-test": "find-status",
    },
    statusText,
    again,
  );
  // three grey rows the shape of real ones, until the first answer
  const ghost = h(
    "ul.find-list.find-ghost",
    { role: "progressbar", "aria-label": W.looking, "data-test": "find-ghost" },
    [0, 1, 2].map(() => h("li.find-row.find-ghost-row")),
  );
  const emptyBox = h(
    "div.find-section.find-empty",
    { hidden: true, "data-test": "find-empty" },
    h("p.find-none", W.nobodyOn),
    link(W.startPitch, "/p/?make=1", "find-empty-start", "btn small go"),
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
  const nearHow = h("p.find-lead", { "data-test": "find-near-how" });
  const nearUse = h(
    "button.btn.small",
    { type: "button", "data-test": "find-near-use", hidden: true },
    W.nearUse,
  );
  const nearStart = h(
    "a.btn.small",
    { href: "/p/?make=1", "data-test": "find-near-start", hidden: true },
    W.startPitch,
  );
  const nearBox = h(
    "div.find-section",
    { "data-test": "find-near-box", hidden: !api },
    h("h3.find-title", W.nearTitle),
    h("p.find-lead", W.nearLead),
    nearHow,
    nearList,
    nearSaid,
    nearUse,
    nearStart,
  );
  // the device's point, once the player has shared it (never kept past the page)
  let here = null;
  nearUse.addEventListener("click", async () => {
    nearUse.disabled = true;
    try {
      here = await locate();
      await near();
    } catch (err) {
      nearSaid.textContent =
        err?.code === "denied" ? W.nearDenied : W.nearNoFix;
    } finally {
      nearUse.disabled = false;
    }
  });
  const watchingList = h("ul.find-list", { "data-test": "find-yours" });
  const watchingSaid = h("p.find-none", { "data-test": "find-yours-status" });
  const watchingBox = h(
    "div.find-section",
    { "data-test": "find-yours-box", hidden: !signedIn },
    h("h3.find-title", W.yourTitle),
    h("p.find-lead", W.yourLead),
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
    ghost,
    houseBox,
    emptyBox,
    joinBox,
    watchBox,
    status,
    nearBox,
    watchingBox,
  );

  // a row: the pitch's scene as a picture (2.1.2, scene first) when it is known, its
  // words, its buttons. House pitches stay on Park (Jamie, 2026-12-09).
  function row(text, acts, scene = null, pin = false) {
    const known = scene && Object.hasOwn(SCENE_INFO, scene);
    const thumb = known
      ? sceneThumb(game, scene, { width: 128, height: 74 })
      : null;
    if (thumb) thumb.setAttribute("title", sceneName(scene));
    return h(
      "li.find-row",
      known ? { "data-scene": scene } : {},
      thumb,
      h(
        "span.find-text",
        known ? [`${sceneName(scene)} · `, text] : text,
        // a pitch with a PIN (2.1.2, the Pin board): a lock and "PIN"
        pin
          ? h(
              "span.find-pin",
              { "data-test": "find-pin" },
              " · ",
              lockIcon(),
              PIN_WORDS.playingNow,
            )
          : null,
      ),
      h("span.find-acts", ...acts),
    );
  }

  function draw(open) {
    last = open;
    lastAt = new Date();
    clear(houseList);
    for (const x of open.house ?? []) {
      const li = row(
        [W.houseLine(names[x.level] ?? null, x.level), W.onNow(x.players)].join(
          " · ",
        ),
        // JOIN, to play (the Words board: OPEN before on house pitch rows)
        [link(W.join, href(x.pitch), `house-${x.level}`)],
        "day",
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
          [link(W.join, href(g.pitch), "find-join-go")],
          g.scene,
          g.pin,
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
          [
            link(
              W.watch,
              href(g.pitch, true),
              "find-watch-go",
              "btn small quiet",
            ),
          ],
          g.scene,
          g.pin,
        ),
      );
    watchBox.hidden = open.watch === null;
    watchNone.hidden = !!(open.watch ?? []).length;
    if (listState({ open }) === "empty") {
      joinBox.hidden = true;
      watchBox.hidden = true;
      emptyBox.hidden = false;
    } else emptyBox.hidden = true;
    ghost.hidden = true;
    el.classList.remove("find-stale");
    say(null);
  }

  // the status line under the list, with TRY AGAIN, or nothing
  function say(text) {
    statusText.textContent = text || "";
    status.hidden = !text;
    again.hidden = !text;
  }
  again.addEventListener("click", () => refresh());

  async function look() {
    if (busy || globalThis.document?.hidden) return;
    busy = true;
    try {
      draw(await fetchOpen({ pitchUrl, fetch }));
    } catch {
      const state = listState({
        open: last,
        failed: true,
        online: globalThis.navigator?.onLine !== false,
      });
      ghost.hidden = true;
      // a failed reload keeps the last good list, dimmed, with its time
      el.classList.toggle("find-stale", state === "stale");
      say(
        state === "offline"
          ? W.offlineNow
          : state === "stale"
            ? W.staleSince(lastAt)
            : W.offline,
      );
    } finally {
      busy = false;
    }
  }

  async function near() {
    clear(nearList);
    nearStart.hidden = true;
    nearHow.textContent = "";
    if (!api) return;
    // the browser already allows it: no question, the device's point
    if (!here && (await locationAllowed()))
      try {
        here = await locate();
      } catch {
        here = null;
      }
    nearUse.hidden = !!here;
    if (!here && !signedIn) {
      nearSaid.textContent = W.nearAsk;
      return;
    }
    try {
      const list = await api.near(here);
      nearHow.textContent = here ? W.nearByHere : W.nearByCity;
      for (const p of list)
        nearList.append(
          row([pitchTitle(p), W.nearLine(p)].join(" · "), [
            link(W.open, href(p.code), "find-near-go"),
          ]),
        );
      nearSaid.textContent = list.length ? "" : W.nearNone;
      nearStart.hidden = !!list.length;
    } catch (err) {
      nearHow.textContent = "";
      nearSaid.textContent =
        err?.code === "bad-place" || err?.code === "signed-out"
          ? W.nearAsk
          : W.offline;
    }
  }

  // Your pitches: the name is a button that opens the pitch's card
  async function watching() {
    if (!signedIn || !api) {
      clear(watchingList);
      watchingBox.hidden = true;
      return;
    }
    watchingBox.hidden = false;
    try {
      const list = await api.myPitches();
      clear(watchingList);
      for (const p of list) {
        const acts = [link(W.open, href(p.code), "find-yours-go")];
        if (p.followed && !p.mine) {
          const stop = h(
            "button.btn.small.quiet",
            { type: "button", "data-test": "find-unwatch" },
            W.unwatch,
          );
          stop.addEventListener("click", async () => {
            stop.disabled = true;
            try {
              await api.unwatch(p.code);
              watching();
            } catch {
              stop.disabled = false;
            }
          });
          acts.push(stop);
        }
        const name = h(
          "button.find-name",
          {
            type: "button",
            "data-test": "find-yours-card",
            onclick: () =>
              sheetRoot &&
              openPitchCard(sheetRoot, {
                code: p.code,
                api,
                game,
                href: href(p.code),
                onFaded: () => watching(),
                onChanged: () => watching(),
              }),
          },
          pitchTitle(p),
        );
        const li = row(
          [
            name,
            p.mine
              ? h(
                  "span.tag.find-mine",
                  { "data-test": "find-mine" },
                  W.yourMade,
                )
              : null,
            h("span.find-sub", " · ", W.yourLine(p)),
          ],
          acts,
          p.scene,
          p.pin,
        );
        li.dataset.code = p.code;
        watchingList.append(li);
      }
      watchingSaid.textContent = list.length ? "" : W.yourNone;
    } catch (err) {
      clear(watchingList);
      if (err?.code === "signed-out") {
        watchingBox.hidden = true;
        return;
      }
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
    setGame(g) {
      game = g;
      if (last) draw(last);
    },
    stop() {
      clearInterval(timer);
      globalThis.document?.removeEventListener?.("visibilitychange", onVisible);
    },
  };
}
