// Where emotes play (src/ui/emotes.js EmotePlaces): each play gets its own address for
// the animation, and every one goes when its emote is replaced, cleared or too late.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "./fake-dom.mjs";
import { EmotePlaces } from "../../src/ui/emotes.js";

fakeDom();

const settle = () => new Promise((r) => setTimeout(r, 0));

test("an animation's address goes when its emote is replaced or too late", async () => {
  const made = [];
  const revoked = [];
  const images = [];
  const wasRevoke = URL.revokeObjectURL;
  const wasImage = globalThis.Image;
  URL.revokeObjectURL = (u) => revoked.push(u);
  // an <img> of the fake DOM, loaded when the test says
  globalThis.Image = function Image() {
    const img = document.createElement("img");
    images.push(img);
    return img;
  };
  let wait = null;
  const e = { id: "ready", name: "Ready", still: "ready.png", ms: 2500 };
  const cat = { byId: new Map([["ready", e]]), shells: {}, playMs: 2500 };
  const catalog = {
    current: () => cat,
    load: async () => cat,
    art: () => {
      const url = `blob:${made.length + 1}`;
      made.push(url);
      return {
        still: e.still,
        anim: wait ? wait.then(() => url) : Promise.resolve(url),
      };
    },
  };
  try {
    const places = new EmotePlaces({ catalog, reducedMotion: () => false });
    places.play("near", "ready");
    await settle();
    images[0].onload();
    // a second at the same place before the first is done: the first's address goes
    places.play("near", "ready");
    assert.deepEqual(revoked, ["blob:1"]);
    await settle();
    images[1].onload();
    // a third whose animation comes after a fourth has started: it goes at once
    let go;
    wait = new Promise((r) => (go = r));
    places.play("near", "ready");
    assert.deepEqual(revoked, ["blob:1", "blob:2"]);
    wait = null;
    places.play("near", "ready");
    await settle();
    go();
    await settle();
    assert.ok(revoked.includes("blob:3"), "the late one");
    // and the last goes with the places
    places.destroy();
    assert.deepEqual([...revoked].sort(), made.slice().sort());
  } finally {
    URL.revokeObjectURL = wasRevoke;
    globalThis.Image = wasImage;
  }
});

test("each place draws its tail in the emote's tier's outline", async () => {
  const wasImage = globalThis.Image;
  globalThis.Image = function Image() {
    return document.createElement("img");
  };
  const pro = { id: "rally", name: "Rally", tier: "pro", still: "r.png" };
  const flag = { id: "flag-se", name: "Sweden", tier: null, still: "f.png" };
  const cat = {
    byId: new Map([
      [pro.id, pro],
      [flag.id, flag],
    ]),
    shells: { far: "/opponent.png", near: "/you.png", crowd: "/spectator.png" },
    tierShells: {
      pro: {
        far: "/opponent-pro.png",
        near: "/you-pro.png",
        crowd: "/spectator-pro.png",
      },
    },
  };
  const catalog = {
    current: () => cat,
    load: async () => cat,
    art: (id) => ({
      still: cat.byId.get(id).still,
      anim: new Promise(() => {}),
    }),
  };
  try {
    const places = new EmotePlaces({ catalog, reducedMotion: () => true });
    const shellAt = (place) =>
      places.places[place].shell.getAttribute("src") ??
      places.places[place].shell.src;
    places.play("far", "rally");
    places.play("crowd", "rally");
    places.play("near", "flag-se");
    assert.equal(shellAt("far"), "/opponent-pro.png");
    assert.equal(shellAt("crowd"), "/spectator-pro.png");
    assert.equal(shellAt("near"), "/you.png");
    places.destroy();
  } finally {
    globalThis.Image = wasImage;
  }
});

// The far place keeps below the header and its pills (web 3.1.22: on a phone on its
// side the sender's name sat over the THROW TO GO line), when there is room below.
test("the far place plays below the header when it would land on it", () => {
  const rect = (left, top, right, bottom) => ({
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  });
  const fit = (far, rail, screen) => {
    const box = { style: {}, getBoundingClientRect: () => far };
    const root = {
      getBoundingClientRect: () => screen,
      querySelectorAll: (sel) =>
        sel === ".hud-rail" ? [{ getBoundingClientRect: () => rail }] : [],
    };
    EmotePlaces.prototype.fit.call({ el: { parentNode: root } }, "far", box);
    return box.style;
  };
  const phoneSide = rect(0, 0, 750, 342);
  // over the pills: moved to just below them
  assert.equal(
    fit(rect(293, 84, 457, 208), rect(76, 10, 448, 107), phoneSide).top,
    "113px",
  );
  // clear of the header already: where it always plays
  assert.equal(
    fit(rect(113, 207, 277, 331), rect(12, 10, 378, 107), rect(0, 0, 390, 664))
      .top,
    "",
  );
  // no room below: where it always plays
  assert.equal(
    fit(rect(293, 84, 457, 208), rect(76, 10, 448, 220), phoneSide).top,
    "",
  );
});
