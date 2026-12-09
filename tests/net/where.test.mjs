// The device's location for a pitch's place and Pitches near me (src/net/where.js):
// rounded to 0.01 degree before it goes anywhere, the browser's refusals as codes, and the
// permission read without asking.
import { test } from "node:test";
import assert from "node:assert/strict";
import { locate, locationAllowed, roundPoint } from "../../src/net/where.js";

const geo = (answer) => ({
  getCurrentPosition(ok, fail, opts) {
    geo.opts = opts;
    if (answer.error) fail(answer.error);
    else ok({ coords: answer });
  },
});

test("a point is rounded to 0.01 degree, and nothing off the Earth", () => {
  assert.deepEqual(roundPoint(44.97771, -93.26511), {
    lat: 44.98,
    lon: -93.27,
  });
  assert.deepEqual(roundPoint(-0.001, 0.004), { lat: 0, lon: 0 });
  assert.equal(roundPoint(91, 0), null);
  assert.equal(roundPoint(0, -181), null);
  assert.equal(roundPoint(NaN, 0), null);
  assert.equal(roundPoint("45", 0), null);
});

test("locate: rounded, low accuracy, the browser's refusals as codes", async () => {
  assert.deepEqual(
    await locate({
      geolocation: geo({ latitude: 57.6349, longitude: 18.2948 }),
    }),
    { lat: 57.63, lon: 18.29 },
  );
  assert.equal(geo.opts.enableHighAccuracy, false);
  const code = (p) =>
    p.then(
      () => "ok",
      (e) => e.code,
    );
  assert.equal(
    await code(locate({ geolocation: geo({ error: { code: 1 } }) })),
    "denied",
  );
  assert.equal(
    await code(locate({ geolocation: geo({ error: { code: 3 } }) })),
    "timeout",
  );
  assert.equal(
    await code(locate({ geolocation: geo({ error: { code: 2 } }) })),
    "unavailable",
  );
  assert.equal(await code(locate({ geolocation: null })), "unavailable");
});

test("locationAllowed: only the browser's standing yes, never a question", async () => {
  const perms = (state) => ({ query: async () => ({ state }) });
  assert.equal(await locationAllowed({ permissions: perms("granted") }), true);
  assert.equal(await locationAllowed({ permissions: perms("prompt") }), false);
  assert.equal(await locationAllowed({ permissions: perms("denied") }), false);
  assert.equal(await locationAllowed({ permissions: null }), false);
  assert.equal(
    await locationAllowed({
      permissions: {
        query: async () => {
          throw new Error("no");
        },
      },
    }),
    false,
  );
});
