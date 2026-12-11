// A pitch's card (Throwing Wood 3.0, the plan's "A pitch's card"; docs/MULTIPLAYER.md
// "Your pitches and a pitch's card"): from Your pitches on the home, a sheet over the
// game built from GET /api/pitch/<code> (backend/api/API.md "The pitch record"). The
// sheet is the player profile's (src/ui/player-sheet.js, the Player board): a wood band
// with the pitch's scene, name and how it is found, then its regulars as rows with
// hairlines between them.
//
//   openPitchCard(root, { code, api, game, sceneNames, onFaded })
//     -> { el, close() }
//
// - Everyone: the name, the scene, the mode (Invite only, Open, Open, nearby), how many
//   games were played there and its regulars (up to 12, most games first), OPEN.
// - The owner alone (the api's `mine`): the PIN's digits when it has one, and PULL UP
//   STAKES, and CHANGE SCENE (3.0, server 32): the scene picker, then
//   PUT /api/pitch/<code>/scene; the pitch takes it for its next game. onChanged(code)
//   runs after. PULL UP STAKES asks first, with KEEP IT the go button and PULL UP STAKES quiet (the You
//   board's rule for a risky choice); then DELETE /api/pitch/<code>, and the pitch fades
//   at once. Its games and everyone's history stay. onFaded(code) runs after.
// - A code with no record is a 404 (which may be CloudFront's HTML): the status decides
//   (findingApi pitchRecord answers null).
import { h, button, clear } from "./dom.js";
import { avatarImg } from "./art.js";
import { lockIcon } from "./pin.js";
import {
  SCENE_INFO,
  SCENE_TEXT,
  openScenePicker,
  sceneThumb,
} from "./scene-tiles.js";
import { sceneName } from "../render/scenes.js";
import { FIND_WORDS as W, pitchTitle, tagUnderTitle } from "../net/finding.js";
import { FADED_WORDS } from "../net/pitch.js";
import { tagLine } from "./tag-line.js";

export const PITCH_CARD_TEXT = {
  kicker: "PITCH",
  done: "DONE",
  open: "OPEN",
  loading: "Loading the pitch...",
  none: "This pitch was made before pitches kept a record, so there is nothing to show.",
  failed: "Couldn't load this pitch.",
  tryAgain: "TRY AGAIN",
  modes: { invite: W.visInvite, open: W.visOpen, nearby: W.visNearby },
  games: (n) =>
    n === 0
      ? "No games played here yet"
      : n === 1
        ? "1 game played here"
        : `${n} games played here`,
  quick: "Quick Pitch",
  regulars: "REGULARS",
  regularsNone:
    "No regulars yet. Signed-in players who play here show up here.",
  regularGames: (n) => (n === 1 ? "1 game" : `${n} games`),
  pin: "PIN",
  pinNote: "Only you see it. Tell the players you invite.",
  yours: "You made this pitch.",
  changeScene: "CHANGE SCENE",
  stakes: "PULL UP STAKES",
  stakesTitle: (name) => `Pull up stakes on ${name}?`,
  stakesLead:
    "It fades at once: it leaves every list, and no new game starts on it. Its games are kept, and so is everything players earned there.",
  keep: "KEEP IT",
  stakesFailed: "Couldn't pull up stakes. Try again.",
  stakesNotOwner: "Only the player who made this pitch can pull up stakes.",
  stakesDone: (name) => `${name} has faded. Its games are kept.`,
};
const T = PITCH_CARD_TEXT;

// "Beach · Open, nearby": the scene and the mode, either left out when unknown
export function pitchLine(p) {
  const scene =
    p?.scene && Object.hasOwn(SCENE_INFO, p.scene) ? sceneName(p.scene) : null;
  const mode = p?.quick ? T.quick : (T.modes[p?.mode] ?? null);
  return [scene, mode].filter(Boolean).join(" · ");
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
  const opener = document.activeElement;
  const body = h("div.player-sheet.full.pitch-card", {
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "pitch-card-name",
    "data-test": "pitch-card",
  });
  const scrim = h("div.scrim.player-scrim.pitch-card-scrim", body);
  const quieted = [...root.children].filter((el) => !el.inert);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  const focusDefault = () =>
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );

  const head = () =>
    h(
      "div.player-band-head",
      h("span.opt-label", T.kicker),
      button(T.done, close, "quiet small", {
        "data-test": "pitch-card-done",
        "data-default": true,
      }),
    );

  // while it loads, when it has no record, or when the api did not answer
  function plain(text, again = false) {
    clear(body);
    body.append(
      h(
        "div.player-band",
        head(),
        h(
          "p.pitch-card-said",
          { id: "pitch-card-name", "data-test": "pitch-card-said" },
          text,
        ),
        again
          ? button(T.tryAgain, load, "small", {
              "data-test": "pitch-card-again",
            })
          : null,
      ),
    );
    focusDefault();
  }

  function draw(p, said = "", sceneSaid = "") {
    clear(body);
    const known = p.scene && Object.hasOwn(SCENE_INFO, p.scene);
    const thumb = known
      ? sceneThumb(game, p.scene, { width: 128, height: 74 })
      : null;
    const faded = p.faded != null;
    const band = h(
      "div.player-band",
      head(),
      h(
        "div.player-who",
        thumb,
        h(
          "span.player-words",
          h(
            "span.display.player-name",
            { id: "pitch-card-name", "data-test": "pitch-card-name" },
            pitchTitle(p),
          ),
          // the pitch's tag (3.0) under its name; with no name the tag is its title
          tagLine(tagUnderTitle(p), { test: "pitch-card-tag" }),
          h(
            "span.player-line",
            { "data-test": "pitch-card-line" },
            pitchLine(p),
          ),
          h(
            "span.player-line",
            { "data-test": "pitch-card-games" },
            T.games(p.games ?? 0),
          ),
        ),
      ),
    );
    if (faded)
      band.append(
        h(
          "p.pitch-card-faded",
          { "data-test": "pitch-card-faded" },
          h("strong", FADED_WORDS.title),
          " ",
          said || FADED_WORDS.text,
        ),
      );
    // the owner's PIN: theirs alone to read
    if (p.mine && typeof p.pinCode === "string")
      band.append(
        h(
          "div.pitch-card-pin",
          { "data-test": "pitch-card-pin" },
          lockIcon(),
          h("span.opt-label", T.pin),
          h("span.display.pitch-card-digits", p.pinCode),
          h("span.muted", T.pinNote),
        ),
      );
    // the owner changes the scene (Jamie, 2026-12-11), on a pitch made with 3.0 (a
    // place from before has no integer `made`, and the api refuses it: not-made)
    if (p.mine && !faded && !p.quick && Number.isSafeInteger(p.made))
      band.append(
        h(
          "div.pitch-card-scene",
          button(T.changeScene, () => pickScene(p), "quiet small", {
            "data-test": "pitch-card-scene",
            "aria-haspopup": "dialog",
          }),
          h(
            "p.muted",
            { role: "status", "data-test": "pitch-card-scene-said" },
            sceneSaid,
          ),
        ),
      );
    const players = Array.isArray(p.players) ? p.players : [];
    const regulars = p.quick
      ? null
      : h(
          "div.pitch-card-section",
          { "data-test": "pitch-card-regulars" },
          h("span.opt-label", T.regulars),
          players.length
            ? h(
                "ul.find-list",
                players.map((r) => {
                  const king = avatarImg(r.king, 32);
                  king.classList.add("player-king");
                  return h(
                    "li.find-row",
                    { "data-test": "pitch-card-regular" },
                    king,
                    h("span.find-text", r.name),
                    h("span.muted", T.regularGames(r.games ?? 0)),
                  );
                }),
              )
            : h("p.muted", T.regularsNone),
        );
    const stakes =
      p.mine && !faded
        ? button(T.stakes, () => confirm(p), "quiet", {
            "data-test": "pitch-card-stakes",
          })
        : null;
    const foot = h(
      "div.player-foot.pitch-card-foot",
      stakes,
      faded
        ? null
        : h("a.btn.go", { href, "data-test": "pitch-card-open" }, T.open),
    );
    body.append(
      ...[
        band,
        p.mine ? h("p.pitch-card-yours.muted", T.yours) : null,
        regulars,
        foot,
      ].filter(Boolean),
    );
    focusDefault();
  }

  // CHANGE SCENE: the picker, then the api
  function pickScene(p) {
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
          if (closed) return;
          const next = { ...p, scene: got?.scene ?? v };
          draw(next, "", SCENE_TEXT.changed(sceneName(next.scene)));
          onChanged?.(code);
        } catch (err) {
          if (closed) return;
          draw(
            p,
            "",
            err?.code === "not-owner"
              ? SCENE_TEXT.changeNotOwner
              : SCENE_TEXT.changeFailed,
          );
        }
      },
    });
  }

  // PULL UP STAKES asks first
  function confirm(p) {
    const said = h("p.muted", { role: "status", "data-test": "stakes-said" });
    const yes = button(
      T.stakes,
      async () => {
        yes.disabled = true;
        said.textContent = "";
        try {
          await api.pullUpStakes(p.code ?? code);
          onFaded?.(code);
          draw({ ...p, faded: Date.now() }, T.stakesDone(pitchTitle(p)));
        } catch (err) {
          yes.disabled = false;
          said.textContent =
            err?.code === "not-owner" ? T.stakesNotOwner : T.stakesFailed;
        }
      },
      "quiet",
      { "data-test": "stakes-yes" },
    );
    clear(body);
    body.append(
      h(
        "div.player-band",
        { role: "alertdialog", "aria-labelledby": "pitch-card-name" },
        head(),
        h(
          "h2.display",
          { id: "pitch-card-name", "data-test": "stakes-title" },
          T.stakesTitle(pitchTitle(p)),
        ),
        h("p", T.stakesLead),
        said,
        h(
          "div.card-foot",
          button(T.keep, () => draw(p), "go", {
            "data-default": true,
            "data-test": "stakes-no",
          }),
          yes,
        ),
      ),
    );
    // KEEP IT, not DONE, is where the focus goes
    body
      .querySelector(".player-band-head [data-default]")
      ?.removeAttribute("data-default");
    focusDefault();
  }

  async function load() {
    plain(T.loading);
    try {
      const p = await api.pitchRecord(code);
      if (closed) return;
      if (!p) plain(T.none);
      else draw(p);
    } catch {
      if (!closed) plain(T.failed, true);
    }
  }

  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  load();
  return { el: scrim, close };
}
