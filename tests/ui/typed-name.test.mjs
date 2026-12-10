// The typed name field's words (src/ui/typed-name.js; 3.0, behind social.typedNames):
// a refusal's why says the api's own words (backend/api/typed-names.mjs TYPED_WORDS),
// and the longest name is the engine's. The pitch-making card keeps a refusal's why,
// suggestions and picker (makeError), so the field can say them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TYPED_WORDS, TYPED_MAX } from "../../src/ui/typed-name.js";
import { TYPED_WORDS as API_WORDS } from "../../backend/api/typed-names.mjs";
import { makeError } from "../../src/net/pitch.js";
import { ApiError } from "../../src/net/api.js";

test("every why the api sends has the api's own words here", () => {
  assert.deepEqual({ ...TYPED_WORDS.why }, { ...API_WORDS });
});

test("the longest typed name is the engine's", () => {
  assert.equal(TYPED_MAX, 24);
});

test("a pitch name's refusal keeps the api's why, suggestions and picker", () => {
  const body = {
    why: "judged",
    suggestions: ["Sunny Meadow", "Oak Hollow", "Birch Bend"],
    picker: false,
  };
  const e = makeError(new ApiError("bad-name", "no", 400, body));
  assert.equal(e.code, "bad-name");
  assert.deepEqual(e.body, body);
  // any other refusal carries no body
  assert.equal(
    makeError(new ApiError("bad-pin", "no", 400, {})).body,
    undefined,
  );
});
