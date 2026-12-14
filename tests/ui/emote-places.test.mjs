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
