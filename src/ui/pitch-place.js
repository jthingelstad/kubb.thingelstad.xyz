// A pitch's place and FOLLOW, in its lobby (Throwing Wood 2.1, the plan's
// "Pitches near me" and "Watch a pitch"; Jamie, 2026-12-08), shown only while
// socialOn("pitches") (src/net/social.js); docs/MULTIPLAYER.md "Finding a game".
//
//   pitchPlace({ code, api, places, engine, signedIn, house, scene, key, locate })
//     -> { el, refresh() }
//
// Everyone sees the pitch's place when it has one (its name, listed or not); only its
// maker is told its point.
// A signed-in player may FOLLOW it (their iPhone says when it is playing; the web sends no
// alerts yet). A signed-in player may SET ITS PLACE: a generated name (the engine's
// pitch.name for the pitch's scene, SHUFFLE for another), where it is (a point: USE MY
// LOCATION, or a town from the city search, whose point it takes; Jamie, 2026-12-09:
// pitches are "location based using coordinates", src/net/where.js) and whether it is
// listed for Pitches near me. The api takes it only from the
// pitch's maker, proved by the maker's member key (API.md "Pitch places"): the proof is
// computed here (makerProof) and the key never leaves this device. A house pitch has no
// place to set.
import { h, button, clear } from "./dom.js";
import { segBar } from "./seg.js";
import { citySearch } from "./account.js";
import { FIND_WORDS as W, makerProof, pitchName } from "../net/finding.js";
import { locate as deviceLocation } from "../net/where.js";

// Who can find it (2.1.2, the canvas's Lobby board; Jamie, 2026-12-09): one choice in
// place of Who can join and Listed. Invite only: the document invite only, the place
// unlisted. Open: the document open (Playing now), the place unlisted. Open, nearby:
// open and the place listed for Pitches near me, which only its maker can set, with a
// place (where it is).
export const VISIBILITY = [
  ["invite", W.visInvite],
  ["open", W.visOpen],
  ["nearby", W.visNearby],
];
export const visibilityOf = (open, place) =>
  !open ? "invite" : place?.listed ? "nearby" : "open";

// A whole number for pitch.name's seed, from the browser's random source.
function seed() {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0];
}

export function placeLine(place) {
  if (!place) return W.placeNone;
  // its name; whether it is listed is Who can find it's
  return place.name || W.placeNone;
}

export function pitchPlace({
  code,
  api,
  places,
  engine,
  signedIn = false,
  house = false,
  scene = () => "day",
  key = () => null,
  locate = deviceLocation,
  // the document's side of Who can find it: { open(), host(), set(open) }, or null
  access = null,
  // the PIN row (src/ui/pin.js pinRow), or null
  pin = null,
}) {
  let place = null;
  let watching = false;
  let editing = null;
  // Open, nearby asked for before the pitch had a place: the editor lists it on save
  let wantNearby = false;
  // the place was read (none is an answer too): visibility changes wait for it
  let placeKnown = false;
  // counts reads and writes of the place, newest last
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
  const editBtn = button(W.placeEdit, () => edit(), "small quiet", {
    "data-test": "pitch-place-edit",
    hidden: !signedIn || house,
  });
  const editor = h("div.pitch-place-editor", {
    "data-test": "pitch-place-editor",
    hidden: true,
  });
  // Who can find it: the host's to pick, everyone else's to read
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
    h("div.row", watchBtn, editBtn),
    watchNote,
    editor,
    said,
  );

  function drawVisibility() {
    if (!access || house) return;
    const value = visibilityOf(access.open(), place);
    const host = access.host();
    // all three, as the board draws them: Open, nearby asks a signed-out host to sign
    // in first (the api takes a listing from the maker, signed in)
    const choices = VISIBILITY;
    const key = JSON.stringify([value, host, signedIn]);
    visNote.textContent = W.visNote[value];
    if (key === visKey) return;
    visKey = key;
    clear(visBox);
    visBox.append(
      h("span.opt-label", { id: "pitch-vis-label" }, W.visTitle),
      host
        ? segBar({
            choices,
            value,
            key: "visibility",
            labelledBy: "pitch-vis-label",
            onPick: (v) => queueVisibility(v),
          }).el
        : h(
            "span.opt-value",
            { "data-test": "pitch-visibility-value" },
            VISIBILITY.find(([v]) => v === value)?.[1] ?? "",
          ),
    );
  }

  // the place's listing to match: the maker's own write (proved as setPlace is)
  async function setListed(on) {
    if (!place || !!place.listed === on) return;
    const proof = place.mine ? null : await makerProof(code, key());
    place = await api.setPlace(code, {
      name: place.name,
      scene: place.scene ?? scene() ?? "day",
      point: place.point,
      listed: on,
      proof,
    });
    placeKnown = true;
    placeSeq++;
  }

  // one write at a time, visibility choices and the editor's SAVE alike: each waits
  // for the one before and reads the place it left (never Invite only over a late
  // listing)
  let writes = Promise.resolve();
  function serially(fn) {
    const run = writes.then(fn);
    writes = run.catch(() => {});
    return run;
  }
  const queueVisibility = (v) => serially(() => pickVisibility(v));

  // the document to open or invite only: done once the pitch reads it back
  async function setOpen(open) {
    await access.set(open);
    if (access.open() !== open) {
      const err = new Error("access");
      err.code = "access";
      throw err;
    }
  }

  async function pickVisibility(v) {
    said.textContent = "";
    try {
      if (v === "nearby" && !signedIn) {
        said.textContent = W.visSignIn;
        return;
      }
      // whether it is listed now, read before anything changes (a place not yet
      // loaded, or one that failed to load, is looked up again first). Invite only
      // must take it off the list, and nearby must put it on; plain Open hides
      // nothing, so it goes ahead without the api
      if (!placeKnown && v !== "open") await refresh();
      if (!placeKnown && v !== "open") {
        said.textContent = W.visUnknown;
        return;
      }
      // a choice made now replaces one waiting on the place editor
      wantNearby = false;
      if (v === "nearby") {
        // open first, and listed only once the pitch says it is open
        await setOpen(true);
        if (!place?.point) {
          // where it is first: the place editor, which lists it once saved
          wantNearby = true;
          edit();
          return;
        }
        await setListed(true);
      } else {
        // off the nearby list first: a pitch still listed is never shown as
        // Invite only or Open (the listing, not the document, is what nearby reads).
        // Only where this member made the place (the api tells its point only to its
        // maker): a host who did not still sets who can join, as before 2.1.2, and the
        // listing stays its maker's
        if (placeKnown && place?.point) await setListed(false);
        await setOpen(v !== "invite");
      }
    } catch (err) {
      said.textContent =
        err?.code === "access"
          ? W.visFailed
          : (W.placeWords[err?.code] ??
            "Could not reach the server. Check the connection and try again.");
    } finally {
      visKey = null;
      draw();
    }
  }

  function draw() {
    line.textContent = placeLine(place);
    drawVisibility();
    // FOLLOW, or FOLLOWING (pressed) whose press unfollows
    watchBtn.textContent = watching ? `${W.watchingPitch} ✓` : W.watchPitch;
    watchBtn.setAttribute("aria-pressed", watching ? "true" : "false");
    if (watching) watchBtn.setAttribute("aria-label", W.unfollowPitch);
    else watchBtn.removeAttribute("aria-label");
    // anyone signed in may try: the api takes it only from the maker (403 not-maker),
    // and a place whose maker deleted their account may be claimed again
    editBtn.hidden = !signedIn || house;
  }

  async function refresh() {
    // only the newest look counts: a read that a later read or write overtook is
    // dropped, so a slow first look never undoes a listing written since
    const mine = ++placeSeq;
    try {
      const got = await api.place(code);
      if (mine === placeSeq) {
        place = got;
        placeKnown = true;
      }
    } catch {
      // not known: the last place read stays, and a visibility change looks again
      if (mine === placeSeq) placeKnown = false;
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

  function edit() {
    if (editing) return;
    const sc = place?.scene ?? scene() ?? "day";
    let named = place?.name
      ? { name: place.name, parts: null }
      : pitchName(engine, { scene: sc, seed: seed() });
    const nameText = h(
      "span.pitch-place-name",
      { "data-test": "pitch-place-name" },
      named?.name ?? "",
    );
    const shuffle = button(
      W.placeShuffle,
      () => {
        const next = pitchName(engine, {
          scene: sc,
          seed: seed(),
          parts: named?.parts ?? null,
        });
        if (next) named = next;
        nameText.textContent = named?.name ?? "";
      },
      "small quiet",
      { "data-test": "pitch-place-shuffle" },
    );
    // where it is: the point it has (its maker is told it), the device's, or a town's
    let point = place?.point ?? null;
    const whereSaid = h(
      "p.pitch-place-where",
      { role: "status", "data-test": "pitch-place-where" },
      point ? W.placeHereSet : "",
    );
    const here = button(W.placeUseHere, () => useHere(), "small", {
      "data-test": "pitch-place-here",
    });
    async function useHere() {
      here.disabled = true;
      whereSaid.textContent = "";
      try {
        point = await locate();
        whereSaid.textContent = W.placeHereSet;
      } catch (err) {
        whereSaid.textContent =
          err?.code === "denied" ? W.placeWords.denied : W.placeWords.noFix;
      } finally {
        here.disabled = false;
      }
    }
    const town = citySearch({
      api: places,
      onPick: (c) => {
        point = { lat: c.lat, lon: c.lon };
        whereSaid.textContent = "";
      },
    });
    const save = button(W.placeSave, () => submit(), "go small", {
      "data-test": "pitch-place-save",
    });
    const cancel = button(W.placeCancel, () => close(), "quiet small", {
      "data-test": "pitch-place-cancel",
    });
    clear(editor);
    editor.append(
      h("p.opt-note", W.placeLead),
      h("div.opt", h("span.opt-label", W.placeName), nameText, shuffle),
      h("div.opt", h("span.opt-label", W.placeWhere), here, whereSaid),
      h("div.opt", h("span.opt-label", W.placeOrTown), town.el),
      h("p.opt-note", W.placeKept),
      h("div.row", cancel, save),
    );
    editor.hidden = false;
    editing = { close };

    async function submit() {
      said.textContent = "";
      if (!named?.name || !point) {
        said.textContent = W.placeWords["bad-point"];
        return;
      }
      save.disabled = true;
      try {
        await serially(async () => {
          place = await api.setPlace(code, {
            name: named.name,
            scene: sc,
            point,
            // listed is Who can find it's, read when this write's turn comes:
            // Open, nearby (or asked for it just now and not changed since)
            listed: access
              ? access.open() && (wantNearby || !!place?.listed)
              : !!place?.listed,
            proof: place?.mine ? null : await makerProof(code, key()),
          });
          placeKnown = true;
          placeSeq++;
        });
        said.textContent = W.placeSaved;
        close();
      } catch (err) {
        said.textContent =
          W.placeWords[err?.code] ??
          "Could not reach the server. Check the connection and try again.";
      } finally {
        save.disabled = false;
      }
    }
    function close() {
      wantNearby = false;
      editing = null;
      editor.hidden = true;
      clear(editor);
      draw();
    }
  }

  draw();
  // update(): the document changed (Who can find it's open or invite only)
  return {
    el,
    refresh,
    update: () => {
      drawVisibility();
      pin?.update();
    },
  };
}
