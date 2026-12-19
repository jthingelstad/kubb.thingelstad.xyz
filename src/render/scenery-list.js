// Where every scene's scenery stands, as data: one list both renderers draw from
// (the review, 2026-12-04: "each scene's props as a table of kind, place, size and
// seed, drawn by both renderers"). The web's drawing reads these tables from each
// scene's file; tests/render/scenery-list.test.mjs writes them to
// tests/fixtures/scenery.json and fails when the two disagree, and the iPhone app
// copies that file into its own test fixtures and holds its Swift tables to it
// (throwingwood-apple docs/RENDER.md "Scenery"). A place is metres in Team A's frame
// (x across, y up the pitch from Team A's baseline); sizes are metres; angles degrees.
// Drawing only: none of it is in the engine or the physics.
import { tune as park, THINGS as parkThings, BLANKET } from "./park.js";
import { tune as beach } from "./beach.js";
import { tune as snow } from "./minnesota.js";
import { marsTune } from "./mars.js";
import { landTune } from "./mono.js";
import { tune as tournament } from "./tournament.js";
import { BANNERS, BENCHES, BOARDS, COURT_NEIGHBOURS, HALL } from "./court.js";
import { tune as arena } from "./arena.js";
import { tune as woods } from "./woods.js";

const plain = (v) => JSON.parse(JSON.stringify(v));

export function sceneryList() {
  return plain({
    day: { tune: park, things: parkThings, blanket: BLANKET },
    beach: {
      umbrellas: beach.umbrellas,
      towels: beach.towels,
      sail: beach.sail,
      lifeguard: beach.lifeguard,
      castle: beach.castle,
      gulls: beach.gulls,
    },
    snow: {
      trees: snow.trees,
      hut: snow.hut,
      fishHouse: snow.fishHouse,
      sled: snow.sled,
    },
    mars: marsTune,
    bw: landTune,
    tournament: {
      tent: tournament.tent,
      tents: tournament.tents,
      flags: tournament.flags,
      flagsY: tournament.flagsY,
      flagH: tournament.flagH,
    },
    court: {
      hall: HALL,
      boards: BOARDS,
      neighbours: COURT_NEIGHBOURS.map(({ id, x, y }) => ({ id, x, y })),
      benches: BENCHES,
      banners: BANNERS,
    },
    neon: arena,
    night: woods,
  });
}
