// A pitch's place and FOLLOW, in its lobby (Throwing Wood 2.1, the plan's
// "Pitches near me" and "Watch a pitch"; Jamie, 2026-12-08), shown only while
// socialOn("pitches") (src/net/social.js); docs/MULTIPLAYER.md "Finding a game".
//
//   pitchPlace({ code, api, signedIn, house, access, pin })
//     -> { el, refresh(), update() }
//
// Everyone sees the pitch's place when it has one (its name), who can find it and its
// PIN row. All three are the pitch's, chosen once when it is made (2.1.2; Jamie,
// 2026-12-10: "The pitch is the scene, its mode, a possible PIN code. Those are not
// changeable."; src/ui/make-pitch.js), so here they are read only, the host's too. A
// signed-in player may FOLLOW the pitch (their iPhone says when it is playing; the web
// sends no alerts yet). A house pitch has no place and no Who can find it.
import { h, button, clear } from "./dom.js";
import { FIND_WORDS as W } from "../net/finding.js";

// Who can find it (2.1.2, the canvas's Lobby board; Jamie, 2026-12-09): one choice in
// place of Who can join and Listed. Invite only: the document invite only, the place
// unlisted. Open: the document open (Playing now), the place unlisted. Open, nearby:
// open and the place listed for Pitches near me, which only its maker can set, with a
// place (where it is). Picked when the pitch is made (src/ui/make-pitch.js).
export const VISIBILITY = [
  ["invite", W.visInvite],
  ["open", W.visOpen],
  ["nearby", W.visNearby],
];
export const visibilityOf = (open, place) =>
  !open ? "invite" : place?.listed ? "nearby" : "open";

export function placeLine(place) {
  if (!place) return W.placeNone;
  // its name, or its tag for a pitch with none (3.0: an unnamed pitch goes by its tag,
  // as the iPhone shows it); whether it is listed is Who can find it's
  return place.name || place.tag || W.placeNone;
}

export function pitchPlace({
  code,
  api,
  signedIn = false,
  house = false,
  // the document's side of Who can find it: { open() }, or null
  access = null,
  // the PIN row (src/ui/pin.js pinRow), or null
  pin = null,
}) {
  let place = null;
  let watching = false;
  // counts reads of the place, newest last
  let placeSeq = 0;
  const line = h("p.pitch-place-line", { "data-test": "pitch-place" });
  const said = h("p.pitch-place-status", {
    role: "status",
    "data-test": "pitch-place-status",
  });
  const watchBtn = button(W.watchPitch, () => toggleWatch(), "small", {
    "data-test": "pitch-watch",
    "aria-pressed": "false",
    hidden: !signedIn,
  });
  const watchNote = h(
    "p.opt-note",
    { "data-test": "pitch-watch-note", hidden: house },
    signedIn ? W.watchPitchNote : W.followSignedOut,
  );
  // Who can find it, the same read-only row for everyone
  const visBox = h("div.opt.pitch-vis", {
    "data-test": "pitch-visibility",
    hidden: !access || house,
  });
  const visNote = h("p.opt-note", { "data-test": "pitch-visibility-note" });
  let visKey = null;
  const el = h(
    "div.pitch-place",
    h("span.opt-label", W.placeTitle),
    line,
    visBox,
    visNote,
    pin?.el ?? null,
    h("div.row", watchBtn),
    watchNote,
    said,
  );

  function drawVisibility() {
    if (!access || house) return;
    const value = visibilityOf(access.open(), place);
    visNote.textContent = W.visNote[value];
    if (value === visKey) return;
    visKey = value;
    clear(visBox);
    visBox.append(
      h("span.opt-label", W.visTitle),
      h(
        "span.opt-value",
        { "data-test": "pitch-visibility-value" },
        VISIBILITY.find(([v]) => v === value)?.[1] ?? "",
      ),
    );
  }

  function draw() {
    // a place is made only with Open, nearby: none, no line
    line.textContent = placeLine(place);
    line.hidden = !place;
    drawVisibility();
    // FOLLOW, or FOLLOWING (pressed) whose press unfollows
    watchBtn.textContent = watching ? `${W.watchingPitch} ✓` : W.watchPitch;
    watchBtn.setAttribute("aria-pressed", watching ? "true" : "false");
    if (watching) watchBtn.setAttribute("aria-label", W.unfollowPitch);
    else watchBtn.removeAttribute("aria-label");
  }

  async function refresh() {
    // only the newest look counts
    const mine = ++placeSeq;
    try {
      const got = await api.place(code);
      if (mine === placeSeq) place = got;
    } catch {
      // not known: the last place read stays
    }
    if (signedIn) {
      try {
        watching = (await api.watching()).some((w) => w.code === code);
      } catch {
        // the list could not be read: the button stays as it was
      }
    }
    draw();
  }

  async function toggleWatch() {
    watchBtn.disabled = true;
    said.textContent = "";
    try {
      if (watching) await api.unwatch(code);
      else await api.watch(code);
      watching = !watching;
    } catch (err) {
      said.textContent =
        W.placeWords[err?.code] ??
        "Could not reach the server. Check the connection and try again.";
    } finally {
      watchBtn.disabled = false;
      draw();
    }
  }

  draw();
  // update(): the document changed (its open or invite only)
  return {
    el,
    refresh,
    update: () => {
      drawVisibility();
      pin?.update();
    },
  };
}
