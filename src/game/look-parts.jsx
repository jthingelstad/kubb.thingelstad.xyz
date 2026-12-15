// The throw's steps and the hint of the match screens (web 3.1.3; the MReady and WPower
// boards) as Preact components (docs/CLIENT.md "Preact"). src/game/hud.js gives them to
// the h()-built HUD through element() (src/ui/preact/bridge.js), places them from the
// layout (their style alone) and renders them again when the throw's state changes:
//
//   <ol class="hud look-steps [row]" data-test="look-steps">
//     <li class="look-step [is-done|is-now]" data-step="throw">
//       <span class="look-step-n">1</span><span class="look-step-w">THROW</span></li> ...
//   <div class="hud look-hint [gold]" data-test="look-hint">POWER</div>
//
// Both are words a screen reader already has from the spoken line, so aria-hidden.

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
export function LookHint({ text = "", gold = false }) {
  return (
    <div
      class={`hud look-hint${gold ? " gold" : ""}`}
      data-test="look-hint"
      aria-hidden="true"
      hidden={!text}
    >
      {text}
    </div>
  );
}
