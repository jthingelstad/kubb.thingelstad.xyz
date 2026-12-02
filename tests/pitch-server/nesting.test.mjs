// How deep a client's JSON may nest (PROTOCOL.md section 9, "nesting"). A lobby document
// thousands of levels deep fits in 64 KB; the pitch took it, and a later `joined` could
// not be written out again (the Durable Object's JSON.stringify overflowed its stack), so
// nobody could join or rejoin the pitch. The iPhone app reads nothing past 512 levels, so
// one such document or action also stalled every iPhone on the pitch. Every value a
// client hands the pitch to keep or relay is held to LIMITS.nestMax.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, start, act } from "./harness.mjs";
import { LIMITS, tooDeep } from "../../backend/pitch-server/core.mjs";

// A value `depth` objects and arrays deep, as text and parsed: { x: [[ ... 0 ... ]] }.
const nestedText = (depth) =>
  `{"x":${"[".repeat(depth - 1)}0${"]".repeat(depth - 1)}}`;
const nested = (depth) => JSON.parse(nestedText(depth));
const errorOf = (frames) => frames.find((f) => f.t === "error");

test("tooDeep counts objects and arrays, and walks a value of any depth", () => {
  assert.equal(tooDeep(0, 1), false);
  assert.equal(tooDeep({}, 1), false);
  assert.equal(tooDeep({ a: {} }, 1), true);
  assert.equal(tooDeep(nested(32), 32), false);
  assert.equal(tooDeep(nested(33), 32), true);
  // far past what a recursive walk could take
  assert.equal(tooDeep(nested(200_000), 32), true);
});

function pitch() {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.take("a");
  h.take("b");
  return h;
}

test("a lobby document nested past nestMax is refused and changes nothing", () => {
  const h = pitch();
  h.send("b", { t: "set", id: "w1", base: 0, doc: nested(LIMITS.nestMax) });
  assert.equal(h.take("b").find((f) => f.t === "ok")?.v, 1, "32 deep is taken");
  h.take("a");
  const deep = `{"t":"set","id":"w2","base":1,"doc":${nestedText(20_000)}}`;
  h.send("b", deep);
  const e = errorOf(h.take("b"));
  assert.equal(e?.code, "bad-message");
  assert.equal(e?.re, "set");
  assert.equal(h.state.doc.v, 1, "the document is as it was");
  assert.deepEqual(h.take("a"), [], "nothing was relayed");
  // and the pitch can still be joined: the joined frame is written out as before
  const c = h.join("c", "cara");
  assert.equal(c.t, "joined");
});

test("`me`, a start's meta, an action and a cast are held to nestMax too", () => {
  const h = pitch();
  h.send("b", { t: "me", me: { x: nested(LIMITS.nestMax) } });
  assert.equal(errorOf(h.take("b"))?.code, "bad-message", "me");
  const j = h.join("c", "cara", { me: { x: nested(LIMITS.nestMax) } });
  assert.equal(j.code, "bad-message", "me on join");

  h.send("a", start(0, 1, { meta: nested(LIMITS.nestMax + 1) }));
  assert.equal(errorOf(h.take("a"))?.code, "bad-message", "meta");
  assert.equal(h.state.match, null);
  h.send("a", start(0, 1, { doc: nested(LIMITS.nestMax + 1) }));
  assert.equal(errorOf(h.take("a"))?.code, "bad-message", "start doc");

  h.send("a", start(0));
  h.take("a");
  h.take("b");
  h.send("b", act(1, { a: nested(LIMITS.nestMax + 1) }));
  assert.equal(errorOf(h.take("b"))?.code, "bad-message", "act");
  assert.equal(h.state.match.seq, 0, "nothing stored");
  assert.deepEqual(h.take("a"), [], "nothing relayed");
  h.send("b", act(1));
  assert.equal(h.take("b").find((f) => f.t === "ok")?.seq, 1, "an honest act");
  h.take("a");

  h.send("b", { t: "cast", d: nested(LIMITS.nestMax + 1) });
  assert.equal(errorOf(h.take("b"))?.code, "bad-message", "cast");
  assert.deepEqual(h.take("a"), [], "the cast was not relayed");
  h.send("b", { t: "cast", d: { t: "aim", s: { x: 1 } } });
  assert.equal(h.take("a")[0]?.t, "cast", "an honest cast");
});
