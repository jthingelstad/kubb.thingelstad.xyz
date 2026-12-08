// The scenes' colours are the engine's served look (src/render/look.js, engine 1.13.13):
// moving them out of the renderer changed no colour. tests/fixtures/scene-colours.json is
// what web 1.44.8 drew each scene with (its ground, the pieces' paint, the shadow, the
// cone and set, and the palette's scene tables), less the off-surface grounds no scene
// reached, the controls' skins under their new names and Beach's shore, a distance.
// Remake it only for a deliberate recolour: KUBB_PIN=print node --test this file.
import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { madeLook, engineLook } from "../../tools/look.mjs";
import { useLook, lookRevision, scenePaints } from "../../src/render/look.js";
import * as P from "../../src/render/palette.js";
import * as W from "../../src/render/world.js";
import { sceneOf } from "../../src/render/scenes.js";
import { WOODS } from "../../src/render/woods.js";
import { ARENA } from "../../src/render/arena.js";
import { litOf, sparkConfig, NeonFx } from "../../src/render/neon.js";
import { GLOW_SET, dustConfig } from "../../src/render/night.js";
import PINNED from "../fixtures/scene-colours.json" with { type: "json" };

const engine = await Engine.create({ sources: bundleLua() });
test.after(() => engine.lua.global.close());

const OWN = {
  day: "grass",
  beach: "sand",
  night: "grass",
  neon: "grid",
  snow: "snow",
  tournament: "grass",
  court: "foam",
  mars: "regolith",
  bw: "grass",
};
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
function drawn() {
  const scenes = {};
  for (const [id, surface] of Object.entries(OWN)) {
    const sc = id === "day" ? null : sceneOf(id);
    scenes[id] = {
      ground: plain(sc ? sc.groundOf(surface) : P.groundOf(surface)),
      paint: plain(sc?.paint ?? W.DAY_PAINT),
      shadowFill: plain(sc?.light?.shadowFill ?? W.DAYLIGHT.shadowFill),
      cone: plain(sc?.cone),
      set: plain(sc?.setOf?.(sc?.set)),
    };
  }
  const { INK, GROUND, WOOD, NIGHT, NIGHT_SKIN, NEON_SKIN, NEON } = P;
  const { BEACH, MINNESOTA, PARK, TOURNAMENT } = P;
  return {
    scenes,
    palette: plain({
      INK,
      GROUND,
      WOOD,
      NIGHT,
      NIGHT_SKIN,
      NEON_SKIN,
      NEON,
      BEACH,
      MINNESOTA,
      PARK,
      TOURNAMENT,
    }),
    WOODS: plain(WOODS),
    ARENA: plain(ARENA),
  };
}

test("every scene draws the colours it drew before they were served", () => {
  if (process.env.KUBB_PIN === "print")
    console.log(JSON.stringify(drawn(), null, 1));
  assert.deepEqual(drawn(), PINNED);
});

test("a served recolour reaches the scenes in place, and the build's comes back", async () => {
  const revision = lookRevision;
  const neonKing = litOf({ kind: "king", standing: true });
  // effects made before the look arrives (main.js does not wait for it)
  const dust = dustConfig(true);
  const sparks = sparkConfig();
  const fx = new NeonFx();
  useLook(
    madeLook(engine, {
      scenes: {
        day: {
          scenery: { cloud: { face: 0x010203 } },
          cone: { cone: 0x020304 },
        },
        night: {
          scenery: {
            shadow: 0x030405,
            woods: { pine: 0x040506 },
            kingDust: [0x0a0b0c, 0x0a0b0c, 0x0a0b0c, 0x0a0b0c],
          },
        },
        neon: { kingMark: 0x050607 },
        court: { ground: { line: 0x060708 } },
        snow: { scenery: { shadow: 0x070809 } },
      },
    }),
  );
  assert.equal(lookRevision, revision + 1);
  assert.equal(P.PARK.cloud.face, "#010203");
  assert.equal(
    P.PAINTS.day.cone.cone,
    "#020304",
    "the Kid cones (world.js DAY_CONE)",
  );
  assert.match(sceneOf("night").light.shadowFill, /^rgba\(3, 4, 5, /);
  assert.equal(WOODS.pine, "#040506");
  assert.equal(sceneOf("neon").paint.kingMark, "#050607");
  assert.equal(litOf({ kind: "king", standing: true }).ink, "#050607");
  assert.equal(dust.colors[4], "#0a0b0c");
  assert.equal(dust.flashColor, "#0a0b0c");
  assert.equal(dust.trailEvery, 0, "reduced motion kept");
  assert.equal(sparks.flashColor, "#050607");
  assert.equal(fx.rings.colors.king, "#050607");
  assert.notDeepEqual(litOf({ kind: "king", standing: true }), neonKing);
  assert.equal(sceneOf("court").groundOf("foam").line, "#060708");
  assert.match(
    sceneOf("minnesota").light.shadowFill,
    /^(#070809|rgba\(7, 8, 9, )/,
  );
  useLook(await engineLook());
  assert.deepEqual(drawn(), PINNED);
  assert.equal(GLOW_SET.kingMark, P.NIGHT.glowKing.mark);
});

test("an alpha or reflect at 0 or 1 stays a number, not a colour", () => {
  const paints = scenePaints(
    madeLook(engine, {
      scenes: {
        neon: { ground: { gridAlpha: 1, reflect: 0 } },
        day: { scenery: { kite: { lineAlpha: 1 } } },
      },
    }),
  );
  assert.equal(paints.neon.neon.grounds.grid.gridAlpha, 1);
  assert.equal(paints.neon.neon.grounds.grid.reflect, 0);
  assert.equal(paints.day.park.kite.line, "rgba(22, 19, 15, 1)");
});
