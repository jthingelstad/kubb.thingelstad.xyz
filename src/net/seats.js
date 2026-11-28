// Who acts in a shared match (docs/DESIGN.md 4.3, docs/MULTIPLAYER.md "Who acts"):
// the engine's rules (vendor/engine/pitch/seats.lua), thin wrappers over `pitch.<name>`.
//
// ctx = {
//   players:   { A: [{ id, name }], B: [...] }   the match's players (doc.match.players)
//   cpu:       "A" | "B" | null                  the computer's side
//   host:      memberId                          the room's host now
//   connected: [memberId, ...]                   the members connected now
// }
//
// The render loop asks mayAct and shownActor every frame (game.mayAct, the HUD's
// line), and the controller's clock five times a second: each answer is kept until
// the need, the ctx object or the member changes, so the bridge is crossed only when
// one does. The Pitch keeps one ctx object while nothing in it changes (Pitch.ctx).
import { roomCall } from "./room-engine.js";

function kept(fn) {
  let last = null;
  return (...keys) => {
    if (
      last &&
      last.keys.length === keys.length &&
      last.keys.every((k, i) => k === keys[i])
    )
      return last.value;
    const value = fn(...keys);
    last = { keys, value };
    return value;
  };
}

export const teamIds = (ctx, side) => roomCall("teamIds", { ctx, side });

// The members who may act for `need` now (an array; [] for nobody).
export const actorsFor = kept((need, ctx) =>
  roomCall("actorsFor", { need, ctx }),
);

// May member `me` act for `need`? Never for the computer's throw.
export const mayAct = kept((need, ctx, me) =>
  roomCall("mayAct", { need, ctx, me }),
);

// The member shown as the one acting (the first who may), "cpu", or null.
export const shownActor = kept((need, ctx) =>
  roomCall("shownActor", { need, ctx }),
);

// The engine's control for this browser (engine.setControl): { sides, cpu }, and
// (engine 1.4) given a throw to go's need, `togo`: the sides whose baton this browser
// throws. Any other need, or none, is left out.
export const controlFor = kept((ctx, me, need = null) =>
  roomCall(
    "controlFor",
    need?.kind === "togo" ? { ctx, me, need } : { ctx, me },
  ),
);

export const sameControl = (a, b) =>
  a === b ? !!a : roomCall("sameControl", { a, b });

// The side member `me` plays for in this match, or null (watching).
export const playingSide = kept((ctx, me) =>
  roomCall("playingSide", { ctx, me }),
);

// The next host when the host has gone: the earliest-joined connected member.
// members: the room's list in joined order (a new array on every change).
export const nextHost = kept((members, host) =>
  roomCall("nextHost", { members, host }),
);

// May member `from` have sent `action` for `need` (the match's need before it)? For a
// match on an engine before 1.5.0, which has no applyFrom: the same rule as 1.5's
// (docs/SESSION.md "The checked apply"), from what those engines have, on the match's
// own engine `mm`. `pitch.mayAct` with only the sender connected answers "a person of
// that side, or a host", so presence, which two browsers can see a moment apart, never
// decides it. A resignation is only for the sender's own side; the computer's throw is
// a host's. `ctx.host` may be every host of the match (a list).
export function senderMay(action, need, ctx, from, mm) {
  if (!from || !need || !action) return false;
  const hosts = [].concat(ctx.host ?? []).filter(Boolean);
  if (action.type === "resign") {
    const side = action.side ?? need.side;
    return roomCall("teamIds", { ctx, side }, mm).includes(from);
  }
  if (need.kind === "throw" && (need.cpu || need.side === ctx.cpu))
    return hosts.includes(from);
  // a baton to go is for its own side (the need owes both at once)
  const n =
    need.kind === "togo" && action.side
      ? { ...need, owe: (need.owe || []).filter((s) => s === action.side) }
      : need;
  return (hosts.length ? hosts : [null]).some((host) =>
    roomCall(
      "mayAct",
      { need: n, ctx: { ...ctx, host, connected: [from] }, me: from },
      mm,
    ),
  );
}
