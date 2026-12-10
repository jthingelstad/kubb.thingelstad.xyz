// /tv/ (src/ui/tv-signin.js): a phone signs in an Apple TV by the code the TV shows
// (backend/api/API.md "Signing in a TV"), drawn into the stand-in DOM over a fake api.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

const {
  bootTvSignIn,
  tvCode,
  tvCodeShown,
  TV_TEXT: T,
} = await import("../../src/ui/tv-signin.js");
const { body } = fakeDom();
const text = (el) => el?.textContent ?? null;
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeApi({
  me = { card: { name: "Mighty Maple" } },
  refuse = null,
} = {}) {
  const sent = [];
  return {
    sent,
    me: async () => me,
    confirmDevice: async (code) => {
      sent.push(code);
      if (refuse) {
        const e = new Error(refuse);
        e.code = refuse;
        throw e;
      }
      return { confirmed: true };
    },
  };
}

async function page(opts) {
  const root = document.createElement("div");
  body.append(root);
  const went = [];
  const shown = await bootTvSignIn(root, {
    on: true,
    home: () => went.push("home"),
    history: { replaceState() {} },
    ...opts,
  });
  return { root, shown, went };
}

test("tv code: the tags' letters, as typed or scanned", () => {
  assert.equal(tvCode("#K7QM3RXT"), "K7QM3RXT");
  assert.equal(tvCode("k7qm-3rxt"), "K7QM3RXT");
  assert.equal(tvCode("K7QM 3RXT"), "K7QM3RXT");
  assert.equal(tvCode("K7QM3RX"), null);
  assert.equal(tvCode("K7QM3RX0"), null); // no 0
  assert.equal(tvCode(""), null);
  assert.equal(tvCodeShown("K7QM3RXT"), "K7QM 3RXT");
});

test("tv page: signed in, the code from the address, asked, then confirmed", async () => {
  const api = fakeApi();
  const { root, shown } = await page({ api, hash: "#K7QM3RXT" });
  assert.equal(shown.state, "asked");
  assert.equal(text(byTest(root, "tv-page-lead")), T.ask("Mighty Maple"));
  assert.equal(text(byTest(root, "tv-page-shown")), "K7QM 3RXT");
  byTest(root, "tv-page-go").dispatch("click");
  await tick();
  assert.deepEqual(api.sent, ["K7QM3RXT"]);
  assert.equal(text(byTest(root, "tv-page-status")), T.done);
  assert.ok(byTest(root, "tv-page-home"));
});

test("tv page: a code run out says so in the game's words", async () => {
  const api = fakeApi({ refuse: "expired" });
  const { root } = await page({ api, hash: "#K7QM3RXT" });
  byTest(root, "tv-page-go").dispatch("click");
  await tick();
  assert.match(text(byTest(root, "tv-page-status")), /start again on the TV/);
});

test("tv page: signed out, sign in first; no code, type it", async () => {
  const out = await page({ api: fakeApi({ me: null }), hash: "#K7QM3RXT" });
  assert.equal(out.shown.state, "signed-out");
  assert.ok(byTest(out.root, "tv-page-signin"));
  const typed = await page({ api: fakeApi(), hash: "" });
  assert.equal(typed.shown.state, "typing");
  assert.ok(byTest(typed.root, "tv-page-code"));
});

test("tv page: accounts off asks the api nothing", async () => {
  const { root, shown } = await page({
    on: false,
    api: null,
    hash: "#K7QM3RXT",
  });
  assert.equal(shown.state, "off");
  assert.equal(text(byTest(root, "tv-page-lead")), T.off);
});
