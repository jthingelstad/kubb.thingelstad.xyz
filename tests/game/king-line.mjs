// The new player who only swings with the aim the game offers (engine 1.13.0, its
// docs/SESSION.md "The king out of the line"; the iPhone QA of 2026-12-02 found such a
// player losing on the second baton of a first match, "KING TOO EARLY: GAME OVER"). A
// match against the computer played here in Node on this checkout's engine, as the page
// plays it: the person's every throw a swing on the dial through the bars at the aim
// offered (the circle and the stance never touched), the computer's its own. Shared by
// tests/engine/king-line.test.mjs (the scripted turns) and
// tests/game/king-line-client.test.mjs (a position to adopt in the page).
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

export const START = { year: 2026, month: 12, day: 2, hour: 10, min: 0 };

// A solo match as the page starts one (src/main.js play): the person is Team A and
// throws first, the computer Team B; PLAY NOW's options (src/ui/cards.js FIRST_MATCH)
// but the throw to go, which the browser tests leave out.
export const matchOptions = ({
  seed,
  scene = "day",
  computer = "beginner",
}) => ({
  seed,
  scene,
  cpu: "B",
  computer,
  first: "A",
  opening: "2-4-6",
  raising: "hand",
  wind: "off",
  togo: false,
  start: START,
  teams: {
    A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
    B: { name: "Computer", players: [{ name: "Computer", level: computer }] },
  },
});

// The arm angles of a swing as a pointer gives them (the engine's
// tests/golden/drive.lua swingArms): back to `back`, then the flick to `stop`.
export function swingArms(back, stop) {
  const arms = [0, -5];
  let a = -5;
  while (a > -back) arms.push((a = Math.max(-back, a - 400 / 60)));
  while (a < stop) arms.push((a = Math.min(stop, a + 2400 / 60)));
  for (let i = 0; i < 6; i++) arms.push(stop);
  return arms;
}

export const newEngine = () => Engine.create({ sources: bundleLua() });

// The person's throw: at `power` and `release` across the bars (0 the near end, 1 the
// far), with the aim as offered.
export function personThrow(e, { power = 0.5, release = 0.5 } = {}) {
  const p = e.aim().aim.plan;
  const back = p.powerLo + power * (p.powerHi - p.powerLo);
  const stop = p.releaseLo + release * (p.releaseHi - p.releaseLo);
  for (const arm of swingArms(back, stop))
    if (e.frame({ dt: 1 / 60, arm }).action) return;
  e.frame({ dt: 1 / 60 });
}

export function computerThrow(e) {
  for (let i = 0; i < 900; i++) if (e.frame({ dt: 1 / 60 }).action) return;
  throw new Error("the computer did not throw");
}

const kingOf = (e) => e.view().items.find((it) => it.kind === "king");

// Play the match until `stop(e, need)` says so, the person's side has had `turns`
// turns, or it is over. onAim(aim, need) sees every aim the person is offered before
// the throw. Returns { need, kingEarly }: kingEarly when a throw felled the king before
// the match could end on it (the engine's "KING TOO EARLY" ruling).
export function play(e, { turns = 2, swing, stop, onAim } = {}) {
  for (let step = 0; step < 400; step++) {
    const need = e.need();
    if (need.kind === "over") return { need, kingEarly: false };
    if (need.turn > 2 * turns) return { need, kingEarly: false };
    if (need.kind === "raise") e.apply({ type: "raise" });
    else if (need.kind === "punish")
      e.apply({ type: "punish", x: need.cursor.x, y: need.cursor.y });
    else if (need.kind !== "throw") e.frame({ dt: 1 / 60 });
    else if (stop?.(e, need)) return { need, kingEarly: false };
    else if (need.cpu) computerThrow(e);
    else {
      onAim?.(e.aim().aim, need);
      personThrow(e, swing?.(step) ?? {});
      // the person's throw ended the match and the person did not win it: the king
      // fell too early
      const after = e.need();
      if (after.kind === "over" && after.winner?.winner !== need.side)
        return { need: after, kingEarly: true };
    }
    // the king down with the match going on (a Kid match stands it back up)
    if (kingOf(e).toppled && e.need().kind !== "over")
      return { need: e.need(), kingEarly: true };
  }
  throw new Error("the match did not finish its turns");
}

// The person's baton at a field kubb past the king: the circle on it, where a stance
// along the line can put the king in the way. Returns the engine there (a match of
// `seed` on `scene` against `computer`; "kid" is a Kid match), or null.
export async function fieldBaton({
  seed,
  scene = "day",
  computer = "beginner",
}) {
  const e = await newEngine();
  e.newMatch(matchOptions({ seed, scene, computer }));
  const { need } = play(e, {
    turns: 3,
    stop: (e2, n) => {
      if (n.cpu || n.setup?.projectile !== "baton") return false;
      const a = e2.aim().aim;
      return a.marker.kind === "field" && a.marker.y > 4.6;
    },
  });
  if (need.kind !== "throw" || need.cpu) return null;
  return e;
}

// Where on the throwing line the line to the circle passes through the king's middle
// (the thrower's view frame: the line at aim.lineY), or null when that is off the line.
export function stanceThroughKing(aim, king) {
  const { x: mx, y: my } = aim.marker;
  const y0 = aim.lineY;
  const t = (king.y - y0) / (my - y0);
  if (!(t > 0 && t < 1)) return null;
  const x = (king.x - mx * t) / (1 - t);
  return Math.abs(x) <= aim.halfWidth ? x : null;
}
