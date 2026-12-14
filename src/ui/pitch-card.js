// A pitch's card (Throwing Wood 3.0 polish, 2026-12-11: the canvas's PitchCard board,
// with its faded state from States and its ask from Confirms; docs/MULTIPLAYER.md "Your
// pitches and a pitch's card"). One entry point wherever a pitch is tapped (Pick a
// pitch's rows, Your pitches, a player's pitches, the lobby's head):
//
//   openPitchCard(root, { code, api, game, href, onFaded, onChanged }) -> { el, close() }
//
// built from GET /api/pitch/<code> (backend/api/API.md "The pitch record") and the first
// page of GET pitch/<code>/players. Top to bottom:
//
// - The head: "Pitch" and DONE; the pitch's flat picture, its name (else its tag), the
//   line "Beach · Nearby · PIN"; the tag chip with COPY and SHARE (the pitch's link; a
//   Quick Pitch shows no tag); the facts, "27 games · last one today · 2 on now" (or
//   "you played 4" in place of the last game when you played there and did not make it).
// - A faded pitch says so in a wood box, "This pitch has faded." and why.
// - Made by (not on your own pitch): the maker's face and name, "made it in March"; a
//   tap opens their profile (src/ui/you.js openPlayer).
// - Played here: "28 players", the top 4 (the maker first), your own row "You"; each
//   other row opens the player; SEE ALL 28 opens who played here, Most games or Last
//   played, 20 more at a time.
// - Following (signed in only, Jamie 2026-12-11: "you can only follow a pitch if you have
//   an account"; not on your own pitch, not on a Quick Pitch or a faded one): FOLLOW, or
//   "Following. Find it under Following." with UNFOLLOW (account/watch PUT / DELETE).
//   A guest sees neither. Whether the player follows it comes from GET account/watch,
//   which answers 401 signed out: that is how the card knows a guest.
// - The owner's wood band: "You made this pitch", the scene with CHANGE SCENE (on a pitch
//   made with 3.0), the PIN's digits ("Only you see it."), what is fixed and when a
//   pitch fades, PULL UP STAKES (quiet). It asks first (src/ui/you.js confirmSheet):
//   CANCEL quiet, PULL UP STAKES plain, never marigold. onFaded(code) runs after.
// - The foot: OPEN, the go button; on a faded pitch OPEN AGAIN for its maker alone
//   (POST pitch/<code>/open-again), and nothing for anyone else.
//
// A code with no record is a 404 (which may be CloudFront's HTML): the status decides
// (findingApi pitchRecord answers null).
import { h, button, clear } from "./dom.js";
import { lockIcon } from "./pin.js";
import { SCENE_INFO, SCENE_TEXT, openScenePicker } from "./scene-tiles.js";
import { sceneName } from "../render/scenes.js";
import { pitchTitle, tagUnderTitle } from "../net/finding.js";
import { readTag } from "../net/tags.js";
import { linkOrigin } from "../site/config.js";
import { tagLine } from "./tag-line.js";
import { segBar } from "./seg.js";
import {
  YOU_TEXT,
  agoWords,
  confirmSheet,
  openPlayer,
  personRow,
  scenePic,
  sceneWord,
  sectionHead,
  youSheet,
} from "./you.js";
import { emotesOn } from "../net/emotes.js";
import { EMOTES_TEXT, mostUsedSection } from "./emotes.js";

export const PITCH_CARD_TEXT = {
  kicker: "Pitch",
  done: "DONE",
  open: "OPEN",
  openAgain: "OPEN AGAIN",
  share: "SHARE",
  shared: "LINK COPIED",
  loading: "Loading the pitch...",
  none: "This pitch was made before pitches kept a record, so there is nothing to show.",
  failed: "Couldn't load this pitch.",
  tryAgain: "TRY AGAIN",
  modes: { invite: "Invite", open: "Open", nearby: "Nearby" },
  quick: "Quick Pitch",
  pin: "PIN",
  // the facts: "27 games · last one today · 2 on now"
  games: (n) => (n === 1 ? "1 game" : `${n} games`),
  lastOne: (when) => `last one ${when}`,
  youPlayed: (n) => `you played ${n}`,
  on: (n) => (n === 0 ? "nobody on now" : `${n} on now`),
  madeBy: "Made by",
  madeIt: (when) => (when ? `made it ${when}` : "made it"),
  playedHere: "Played here",
  players: (n) => (n === 1 ? "1 player" : `${n} players`),
  playedNone: "Nobody signed in has played here yet.",
  you: "You",
  seeAll: (n) => `SEE ALL ${n}`,
  // who played here, all of them
  playedTitle: (name) => `${name} · played here`,
  playedFacts: (players, games) =>
    `${PITCH_CARD_TEXT.players(players)} · ${PITCH_CARD_TEXT.games(games)}`,
  sortGames: "Most games",
  sortLast: "Last played",
  madeItRow: "Made it",
  showMore: (n) => `SHOW ${n} MORE`,
  back: "BACK",
  // following
  following: "Following",
  followingNote: "Find it under Following.",
  notFollowing: "Follow this pitch",
  notFollowingNote: "Find it under Following on Pick a pitch.",
  follow: "FOLLOW",
  unfollow: "UNFOLLOW",
  followTooMany:
    "You follow 50 pitches, the most there can be. Unfollow one first.",
  followFailed: "Couldn't do that. Try again.",
  // the owner's band
  yours: "You made this pitch",
  scene: (name) => `Scene: ${name}`,
  sceneNote: "A new scene starts with the next game.",
  changeScene: "CHANGE SCENE",
  pinDigits: (d) => `PIN ${d}`,
  pinNote: "Only you see it.",
  fixed:
    "Who can find it and the PIN were set when you made it. A pitch fades after 90 days without a game.",
  stakes: "PULL UP STAKES",
  // asking first (the Confirms board)
  stakesTitle: (name) => `Pull up stakes at ${name}?`,
  stakesStops:
    "The pitch, its link and its tag stop working. Nobody can join or watch.",
  stakesStays: (n) =>
    n === 1
      ? "The 1 game played here stays in each player's game log."
      : n > 0
        ? `The ${n} games played here stay in each player's game log.`
        : "Nothing is lost from anyone's game log.",
  stakesFailed: "Couldn't pull up stakes. Try again.",
  stakesNotOwner: "Only the player who made this pitch can pull up stakes.",
  stakesDone: "You pulled up stakes. Its games stay in each player's game log.",
  // faded
  fadedTitle: "This pitch has faded.",
  fadedText: "Nobody played here for 90 days.",
  againFailed: "Couldn't open it again. Try again.",
};
const T = PITCH_CARD_TEXT;

// How many players the card names before SEE ALL
export const CARD_PLAYERS = 4;

// "Beach · Nearby · PIN": the scene, the mode (Quick Pitch for one), the lock when it
// has a PIN; any part left out when unknown
export function pitchLine(p) {
  const scene = sceneWord(p?.scene);
  const mode = p?.quick ? T.quick : (T.modes[p?.mode] ?? null);
  return [scene, mode].filter(Boolean).join(" · ");
}

// "27 games · last one today · 2 on now"
export function pitchFacts(p, now = Date.now()) {
  const games = Number.isSafeInteger(p?.games) ? p.games : 0;
  const yours = Number.isSafeInteger(p?.you?.games) ? p.you.games : 0;
  const second =
    !p?.mine && yours > 0
      ? T.youPlayed(yours)
      : p?.last
        ? T.lastOne(agoWords(p.last, now))
        : null;
  const on = Number.isSafeInteger(p?.on) && p.faded == null ? T.on(p.on) : null;
  return { games: T.games(games), rest: [second, on].filter(Boolean) };
}

export function openPitchCard(
  root,
  {
    code,
    api,
    game = null,
    onFaded = null,
    onChanged = null,
    href = `/p/${code}`,
  },
) {
  const sheet = youSheet(root, {
    kicker: T.kicker,
    close: [T.done, "pitch-card-done"],
    test: "pitch-card",
    labelledBy: "pitch-card-name",
    // a page of its own, with its own history entry (Jamie, 2026-12-11)
    page: () =>
      openPitchCard(root, { code, api, game, onFaded, onChanged, href }),
  });
  sheet.el.classList.add("pitch-card-scrim");
  sheet.sheet.classList.add("pitch-card");
  const closed = () => sheet.closed;
  const open = (r) =>
    readTag(r?.tag) && api?.lookup
      ? openPlayer(root, { tag: r.tag, api, game })
      : null;

  // while it loads, when it has no record, or when the api did not answer
  function plain(text, again = false) {
    clear(sheet.body);
    sheet.head.querySelector(".you-card-top")?.remove();
    sheet.foot?.remove();
    sheet.body.append(
      h(
        "p.you-empty",
        { id: "pitch-card-name", "data-test": "pitch-card-said" },
        text,
      ),
      again
        ? button(T.tryAgain, load, "small", { "data-test": "pitch-card-again" })
        : "",
    );
  }

  // the state the card draws from
  let p = null;
  let first = null; // the first page of who played here, or null
  let follows = null; // true / false signed in, null for a guest (or not known)
  let said = "";
  let sceneSaid = "";
  let followSaid = "";

  function draw() {
    const faded = p.faded != null;
    sheet.head.querySelector(".you-card-top")?.remove();
    const tag = p.quick ? null : readTag(p.tag);
    const facts = pitchFacts(p);
    const line = [pitchLine(p)];
    if (p.pin) line.push(" · ", lockIcon(), " ", T.pin);
    sheet.head.append(
      h(
        "div.you-card-top",
        h(
          "div.you-who",
          scenePic(p.scene),
          h(
            "div.you-who-words",
            h(
              "h2.display.you-card-name",
              { id: "pitch-card-name", "data-test": "pitch-card-name" },
              pitchTitle(p),
            ),
            h("p.you-muted", { "data-test": "pitch-card-line" }, line),
          ),
        ),
        // its tag under a name (one known by its tag shows it once, as its title),
        // and SHARE
        tag && (!faded || tagUnderTitle(p))
          ? h(
              "div.you-tag-row",
              tagUnderTitle(p)
                ? tagLine(tag, { test: "pitch-card-tag" })
                : null,
              faded ? null : shareButton(),
            )
          : null,
        h(
          "p.you-facts",
          { "data-test": "pitch-card-games" },
          h("b", facts.games),
          ...facts.rest.map((x) => ` · ${x}`),
        ),
        faded
          ? h(
              "div.you-faded",
              { "data-test": "pitch-card-faded" },
              h("p.display", T.fadedTitle),
              h("p", said || T.fadedText),
            )
          : null,
      ),
    );
    clear(sheet.body);
    if (!p.mine && p.maker && typeof p.maker.name === "string")
      sheet.body.append(
        h(
          "section.you-section",
          { "data-test": "pitch-card-maker" },
          sectionHead(T.madeBy),
          h(
            "ul.you-rows",
            personRow(p.maker, {
              line: T.madeIt(p.made ? agoWords(p.made) : ""),
              open: readTag(p.maker.tag) ? open : null,
              test: "pitch-card-maker-row",
            }),
          ),
        ),
      );
    if (!p.quick) sheet.body.append(playedHere());
    // the pitch's three most used emotes (3.0), while emotes are shown
    const used =
      !p.quick && emotesOn()
        ? mostUsedSection(p.emotes, {
            title: EMOTES_TEXT.mostUsedHere,
            test: "pitch-card-emotes",
          })
        : null;
    if (used) sheet.body.append(used);
    const band = followBand(faded);
    if (band) sheet.body.append(band);
    if (p.mine && !faded) sheet.body.append(ownerBand());
    sheet.foot?.remove();
    const foot = faded
      ? p.mine
        ? button(T.openAgain, () => openAgain(), "go", {
            "data-test": "pitch-card-reopen",
          })
        : null
      : h("a.btn.go", { href, "data-test": "pitch-card-open" }, T.open);
    if (foot) {
      sheet.foot = h(
        "div.you-sheet-foot",
        faded && said && p.mine
          ? h("p.you-said", { role: "status" }, said)
          : null,
        foot,
      );
      sheet.sheet.append(sheet.foot);
    } else sheet.foot = null;
  }

  function shareButton() {
    const b = button(
      T.share,
      async () => {
        const url = `${linkOrigin()}/p/${p.code ?? code}`;
        try {
          if (navigator.share) {
            await navigator.share({ title: pitchTitle(p), url });
            return;
          }
        } catch (err) {
          if (err?.name === "AbortError") return;
        }
        try {
          await navigator.clipboard.writeText(url);
          b.textContent = T.shared;
          setTimeout(() => (b.textContent = T.share), 2000);
        } catch {
          /* nothing to say: COPY beside it still works */
        }
      },
      "quiet small",
      { "data-test": "pitch-card-share" },
    );
    b.classList.add("you-push");
    return b;
  }

  // Played here: the top 4, maker first, then SEE ALL
  function playedHere() {
    const rows =
      first?.players ??
      (Array.isArray(p.players) ? p.players.map((r) => ({ ...r })) : []);
    const total = first?.total ?? rows.length;
    return h(
      "section.you-section",
      { "data-test": "pitch-card-regulars" },
      sectionHead(T.playedHere, total ? T.players(total) : null),
      rows.length
        ? h(
            "ul.you-rows",
            rows.slice(0, CARD_PLAYERS).map((r) =>
              personRow(
                { ...r, name: r.you ? T.you : r.name },
                {
                  note: T.games(r.games ?? 0),
                  open: r.you || !readTag(r.tag) ? null : open,
                  test: "pitch-card-regular",
                  you: !!r.you,
                  chevron: false,
                },
              ),
            ),
          )
        : h("p.you-empty", T.playedNone),
      total > CARD_PLAYERS
        ? button(T.seeAll(total), () => allPlayers(), "quiet small", {
            "data-test": "pitch-card-players-all",
          })
        : null,
    );
  }

  // Following: signed in only; a guest (follows null) sees nothing here
  function followBand(faded) {
    if (follows == null || p.mine || p.quick || faded) return null;
    const act = button(
      follows ? T.unfollow : T.follow,
      async () => {
        act.disabled = true;
        followSaid = "";
        try {
          if (follows) await api.unwatch(p.code ?? code);
          else await api.watch(p.code ?? code);
          follows = !follows;
          onChanged?.(code);
        } catch (err) {
          followSaid =
            err?.code === "too-many" ? T.followTooMany : T.followFailed;
        }
        if (!closed()) draw();
      },
      "",
      { "data-test": "pitch-card-follow" },
    );
    return h(
      "section.you-section.you-band-row",
      {
        "data-test": "pitch-card-following",
        "data-following": follows ? "1" : "0",
      },
      h(
        "span.you-row-words",
        h("b", follows ? T.following : T.notFollowing),
        h("span.you-muted", follows ? T.followingNote : T.notFollowingNote),
        followSaid ? h("span.you-said", { role: "status" }, followSaid) : null,
      ),
      act,
    );
  }

  function ownerBand() {
    const made3 = !p.quick && Number.isSafeInteger(p.made);
    return h(
      "section.you-owner",
      { "data-test": "pitch-card-owner" },
      h("p.you-label.you-ink", T.yours),
      made3 && sceneWord(p.scene)
        ? h(
            "div.you-band-row",
            h(
              "span.you-row-words",
              h("b", T.scene(sceneWord(p.scene))),
              h("span.you-muted", T.sceneNote),
              sceneSaid
                ? h(
                    "span.you-said",
                    { role: "status", "data-test": "pitch-card-scene-said" },
                    sceneSaid,
                  )
                : null,
            ),
            button(T.changeScene, () => pickScene(), "", {
              "data-test": "pitch-card-scene",
              "aria-haspopup": "dialog",
            }),
          )
        : null,
      typeof p.pinCode === "string"
        ? h(
            "div.you-row-words",
            { "data-test": "pitch-card-pin" },
            h("b", T.pinDigits(p.pinCode)),
            h("span.you-muted", T.pinNote),
          )
        : null,
      h("p.you-muted", T.fixed),
      button(T.stakes, () => confirmStakes(), "quiet small", {
        "data-test": "pitch-card-stakes",
      }),
    );
  }

  // CHANGE SCENE: the picker, then the api
  function pickScene() {
    const choices = Object.keys(SCENE_INFO).map((id) => [id, sceneName(id)]);
    openScenePicker(root, {
      choices,
      value: p.scene,
      game,
      go: () => SCENE_TEXT.done,
      test: "pitch-card-scene-picker",
      onPick: async (v) => {
        if (v === p.scene) return;
        try {
          const got = await api.setScene(p.code ?? code, v);
          if (closed()) return;
          p = { ...p, scene: got?.scene ?? v };
          sceneSaid = SCENE_TEXT.changed(sceneName(p.scene));
          onChanged?.(code);
        } catch (err) {
          if (closed()) return;
          sceneSaid =
            err?.code === "not-owner"
              ? SCENE_TEXT.changeNotOwner
              : SCENE_TEXT.changeFailed;
        }
        draw();
      },
    });
  }

  // PULL UP STAKES asks first (the Confirms board)
  function confirmStakes() {
    confirmSheet(root, {
      title: T.stakesTitle(pitchTitle(p)),
      lines: [T.stakesStops, T.stakesStays(p.games ?? 0)],
      act: T.stakes,
      test: "stakes",
      sayFail: (err) =>
        err?.code === "not-owner" ? T.stakesNotOwner : T.stakesFailed,
      onAct: async () => {
        await api.pullUpStakes(p.code ?? code);
        onFaded?.(code);
        if (closed()) return;
        p = { ...p, faded: Date.now() };
        said = T.stakesDone;
        draw();
      },
    });
  }

  async function openAgain() {
    const b = sheet.foot?.querySelector("[data-test=pitch-card-reopen]");
    if (b) b.disabled = true;
    try {
      const got = await api.openAgain(p.code ?? code);
      if (closed()) return;
      p = { ...p, ...(got ?? {}), faded: null };
      said = "";
      onChanged?.(code);
    } catch {
      if (closed()) return;
      said = T.againFailed;
    }
    draw();
  }

  // who played here, all of them: Most games or Last played, 20 at a time
  function allPlayers() {
    let sort = "games";
    let next = null;
    let rows = [];
    let total = first?.total ?? 0;
    const list = h("ul.you-rows", { "data-test": "pitch-players-list" });
    const more = button("", () => page(), "wide", {
      "data-test": "pitch-players-more",
    });
    const status = h("p.you-empty", { role: "status" });
    const factsEl = h("p.you-facts");
    const setFacts = () => {
      clear(factsEl);
      factsEl.append(h("b", T.playedFacts(total, p.games ?? 0)));
    };
    setFacts();
    const lineOf = (r) =>
      [
        r.maker ? T.madeItRow : null,
        T.games(r.games ?? 0),
        r.last && !(r.maker && !r.games) ? agoWords(r.last) : null,
      ]
        .filter(Boolean)
        .join(" · ");
    const paint = () => {
      list.replaceChildren(
        ...rows.map((r) =>
          personRow(
            { ...r, name: r.you ? T.you : r.name },
            {
              line: lineOf(r),
              open: r.you || !readTag(r.tag) ? null : open,
              test: "pitch-players-row",
              you: !!r.you,
            },
          ),
        ),
      );
      more.hidden = !next;
      more.textContent = T.showMore(
        Math.min(20, Math.max(0, total - rows.length)) || 20,
      );
    };
    // a newer sort (or a reset) wins: an answer for an older ask is dropped
    let asked = 0;
    async function page(reset = false) {
      const ask = ++asked;
      if (reset) {
        rows = [];
        next = null;
        paint();
      }
      status.textContent = T.loading;
      more.disabled = true;
      try {
        const got = await api.pitchPlayers(p.code ?? code, {
          sort,
          cursor: reset ? null : next,
        });
        if (all.closed || ask !== asked) return;
        rows = rows.concat(got.players);
        next = got.next;
        total = got.total;
        setFacts();
        status.textContent = "";
      } catch {
        if (all.closed || ask !== asked) return;
        status.textContent = T.failed;
      }
      more.disabled = false;
      paint();
    }
    const all = youSheet(root, {
      kicker: T.playedTitle(pitchTitle(p)),
      close: [T.back, "pitch-players-back"],
      test: "pitch-players",
      // a page under the card's, BACK (or the browser's back) to the card
      page: allPlayers,
      head: [
        factsEl,
        segBar({
          choices: [
            ["games", T.sortGames],
            ["last", T.sortLast],
          ],
          value: sort,
          key: "pitch-players-sort",
          label: T.playedHere,
          onPick: (v) => {
            if (v === sort) return;
            sort = v;
            page(true);
          },
        }).el,
      ],
      body: [list, status, more],
    });
    all.sheet.classList.add("you-tall");
    if (first && sort === "games") {
      rows = first.players.slice();
      next = first.next;
      paint();
    } else page(true);
  }

  async function load() {
    plain(T.loading);
    let rec;
    try {
      rec = await api.pitchRecord(code);
    } catch {
      if (!closed()) plain(T.failed, true);
      return;
    }
    if (closed()) return;
    if (!rec) return plain(T.none);
    p = rec;
    // who played here (with "you" and the maker marked) and whether you follow it, side
    // by side; either may fail and the card still draws from the record
    const [players, watching] = await Promise.all([
      !rec.quick && api.pitchPlayers
        ? api.pitchPlayers(code, { sort: "games" }).catch(() => null)
        : null,
      api.watching
        ? api
            .watching()
            .then((l) => l.some((w) => w.code === (rec.code ?? code)))
            .catch(() => null)
        : null,
    ]);
    if (closed()) return;
    first = players;
    follows = watching;
    draw();
    sheet.focus();
  }

  load();
  return { el: sheet.el, close: () => sheet.close() };
}
