// The score strip's plate, the throw's steps and the hint of the match screens (web
// 3.1.8; the GScore, MReady and WPower boards) as Preact components (docs/CLIENT.md "Preact"). src/game/hud.js gives them to
// the h()-built HUD through element() (src/ui/preact/bridge.js), places them from the
// layout (their style alone) and renders them again when the throw's state changes:
//
//   <ol class="hud look-steps [row]" data-test="look-steps">
//     <li class="look-step [is-done|is-now]" data-step="throw">
//       <span class="look-step-n">1</span><span class="look-step-w">THROW</span></li> ...
//   <button class="hud look-hint [gold] [act]" data-test="look-hint">POWER</button>
//
// Both are words a screen reader already has from the spoken line, so aria-hidden.
//
//   <div class="strip" data-test="strip">
//     <span class="strip-face us" data-team="A"><img class="avatar face"></span>
//     <div class="strip-side us" data-team="A" data-test="strip-us">
//       <span class="strip-name">Ole</span><span class="strip-pips"><i class="pip on">...
//     <span class="strip-vs">vs</span> <div class="strip-side them" ...> <span ...face them>
//     <div class="rail-score" role="img" aria-label="Kubbs standing: ..." data-test="rail-score">
//       <span class="rail-n team-a" data-test="rail-n-A">5</span> ...
//
// The counts as numbers are the screen reader's (the pips are aria-hidden).

import { faceAttrs } from "../ui/art.js";

// The pips for one side of the strip: the kubbs standing in its half, filled, in at
// least five places (a field kubb adds one).
export function pipsFor(n) {
  if (!Number.isInteger(n) || n < 0) return [];
  return Array.from({ length: Math.max(5, n) }, (_, i) => i < n);
}

function StripFace({ who, side, team }) {
  return (
    <span
      class={`strip-face ${side}`}
      data-team={team}
      aria-hidden="true"
      hidden={!who}
    >
      {who ? <img {...faceAttrs(who, 40)} /> : null}
    </span>
  );
}

function StripSide({ side, team, name, pips, shown, adv }) {
  const p = pipsFor(pips);
  return (
    <div
      class={`strip-side ${side}`}
      data-team={team}
      data-test={`strip-${side}`}
      hidden={!shown}
    >
      <span class="strip-name">{name || ""}</span>
      {adv && <span class="strip-adv">{adv}</span>}
      <span
        class={`strip-pips${p.length > 5 ? " many" : ""}`}
        aria-hidden="true"
        hidden={!p.length}
      >
        {p.map((on, i) => (
          <i key={i} class={on ? "pip on" : "pip"} />
        ))}
      </span>
    </div>
  );
}

// us: { face, name, team, pips, adv } (your side, at the left); them: the same, or null
// (practice has no opponent); face: art.js faceImg's `who` (an empty
// object is the guest's mark). score: { A, B, label } for the screen reader, or null.
export function LookStrip({ us = null, them = null, score = null }) {
  const u = us ?? { face: {}, name: "", team: "A", pips: null };
  const otherTeam = u.team === "B" ? "A" : "B";
  return (
    <div class="strip" data-test="strip">
      <StripFace who={u.face ?? {}} side="us" team={u.team} />
      <StripSide
        side="us"
        team={u.team}
        name={u.name}
        pips={u.pips}
        adv={u.adv}
        shown
      />
      <span class="strip-vs" aria-hidden="true" hidden={!them}>
        vs
      </span>
      <StripSide
        side="them"
        team={them?.team ?? otherTeam}
        name={them?.name}
        pips={them?.pips}
        shown={!!them}
      />
      <StripFace
        who={them ? (them.face ?? {}) : null}
        side="them"
        team={them?.team ?? otherTeam}
      />
      <div
        class="rail-score"
        role="img"
        aria-label={score?.label}
        data-test="rail-score"
        hidden={!score}
      >
        <span class="rail-n team-a" data-test="rail-n-A">
          {score ? String(score.A) : ""}
        </span>
        <span class="rail-n team-b" data-test="rail-n-B">
          {score ? String(score.B) : ""}
        </span>
      </div>
    </div>
  );
}

export const STEPS = ["THROW", "POWER", "RELEASE"];

// shown: the steps show (the thrower's own aim, before a verdict); now: the step now
// ("throw", "power" or "release"); row: two rows in the rail, else a column.
export function LookSteps({ shown = false, now = "throw", row = false }) {
  const at = STEPS.indexOf(String(now || "throw").toUpperCase());
  return (
    <ol
      class={`hud look-steps${row ? " row" : ""}`}
      data-test="look-steps"
      aria-hidden="true"
      hidden={!shown}
    >
      {STEPS.map((w, i) => (
        <li
          key={w}
          class={`look-step${i < at ? " is-done" : ""}${i === at ? " is-now" : ""}`}
          data-step={w.toLowerCase()}
        >
          <span class="look-step-n">{String(i + 1)}</span>
          <span class="look-step-w">{w}</span>
        </li>
      ))}
    </ol>
  );
}

// text: hud.js hintFor's words ("" hides it); gold while POWER and RELEASE run.
// act: it is the THROW button (web 3.1.15; Jamie, 2026-12-14: "I think the throw
// button should do it"): a press is THROW, then POWER, then RELEASE (hud.js listens,
// Game.throwButton). Out of the tab order: Space throws from anywhere. press: the idle
// ghost's tap on it (Game.drawGhostOn), drawn pressed in.
export function LookHint({
  text = "",
  gold = false,
  act = false,
  press = false,
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      class={`hud look-hint${gold ? " gold" : ""}${act ? " act" : ""}${press ? " ghost-press" : ""}`}
      data-test="look-hint"
      aria-hidden={act ? undefined : "true"}
      disabled={!act}
      hidden={!text}
    >
      {text}
    </button>
  );
}
