// The new look's small parts (the canvas's GSystem board, "The parts and the rules";
// docs/CLIENT.md "The new look"): every screen of the redesign is built from these and
// the bars (src/ui/look/bars.jsx). Their styles are public/game.css "the new look",
// every class `lk-`; the tokens are the 1.0 system's (public/style.css: --ink, --paper,
// --wood, --marigold, --muted, --display), 3 px ink lines and hard ink shadows.
//
//   <PopTitle as="h1" size={44}>Pitches</PopTitle>
//       the outlined display title (`.pop` on the canvas): paper Londrina Solid with a
//       3 px ink outline and a 4,5 ink drop
//   <BigButton kind="go"|"plain" size="md"|"lg"|"xl" href onClick test>PLAY</BigButton>
//       marigold (go, one a screen) or white (plain); an <a> with href, else a <button>
//   <Card title sub onClose test label wide>...</Card>
//       one centered card over a dim, max 420 px (440 on a wide screen), the close X
//       at its top right; Escape and a tap on the dim close it too
//   <RoundButton label onClick href test>{icon}</RoundButton>
//       the 44 px round paper control (the gear, back, the pitch menu)
//   <GearIcon/>, <CloseIcon/>, <BackIcon/>   the canvas's glyphs (Lucide 1.91.0 gear,
//       ISC licence; the X and the chevron drawn as 3 px ink strokes)
//   <PitchArt h={36}/>   the Pitches tab's art: a small pitch, as the minimap draws one
import { useLayoutEffect } from "preact/hooks";

export const PARTS_TEXT = {
  close: "Close",
};

export function PopTitle({ as: Tag = "h1", size = 44, children, test, id }) {
  return (
    <Tag
      class="lk-pop"
      style={{ fontSize: `${size}px` }}
      data-test={test}
      id={id}
    >
      {children}
    </Tag>
  );
}

export function BigButton({
  kind = "go",
  size = "md",
  href = null,
  onClick = null,
  children,
  test,
  label,
  disabled = false,
  pitch,
}) {
  const cls = `lk-big lk-big-${kind === "plain" ? "plain" : "go"} lk-big-${size}`;
  if (href)
    return (
      <a
        class={cls}
        href={href}
        onClick={onClick}
        data-test={test}
        aria-label={label}
        data-pitch={pitch}
      >
        {children}
      </a>
    );
  return (
    <button
      class={cls}
      type="button"
      onClick={onClick}
      data-test={test}
      aria-label={label}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function RoundButton({ label, onClick, href, test, children, size }) {
  const cls = `lk-round${size === "lg" ? " lk-round-lg" : ""}`;
  if (href)
    return (
      <a
        class={cls}
        href={href}
        aria-label={label}
        onClick={onClick}
        data-test={test}
      >
        {children}
      </a>
    );
  return (
    <button
      class={cls}
      type="button"
      aria-label={label}
      onClick={onClick}
      data-test={test}
    >
      {children}
    </button>
  );
}

export function Card({
  title = null,
  sub = null,
  onClose = null,
  children,
  test = "lk-card",
  label = null,
}) {
  // a layout effect: the Escape key is the card's the moment it is drawn, not a frame
  // later (a key pressed at once went past it)
  useLayoutEffect(() => {
    if (!onClose) return undefined;
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation?.();
      onClose("escape");
    };
    globalThis.document?.addEventListener?.("keydown", key, true);
    return () =>
      globalThis.document?.removeEventListener?.("keydown", key, true);
  }, [onClose]);
  return (
    <div
      class="lk-scrim"
      data-test={`${test}-scrim`}
      onPointerDown={(e) => {
        if (onClose && e.target === e.currentTarget) onClose("scrim");
      }}
    >
      <div
        class="lk-card"
        role="dialog"
        aria-modal="true"
        aria-label={label ?? title ?? undefined}
        data-test={test}
      >
        {onClose ? (
          <button
            class="lk-close"
            type="button"
            aria-label={PARTS_TEXT.close}
            data-test={`${test}-close`}
            onClick={() => onClose("close")}
          >
            <CloseIcon />
          </button>
        ) : null}
        {title ? <h2 class="lk-card-title">{title}</h2> : null}
        {sub ? <p class="lk-card-sub">{sub}</p> : null}
        {children}
      </div>
    </div>
  );
}

export function GearIcon({ size = 22 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="2.25"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function CloseIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <path
        d="M4 4l10 10M14 4 4 14"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
      />
    </svg>
  );
}

export function BackIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <path
        d="M14 4 7 11l7 7"
        fill="none"
        stroke="currentColor"
        stroke-width="3.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

// A small pitch as the minimap draws one: the grass, the two baselines, the middle line,
// five kubbs on each baseline and the King in the middle. Width is 0.68 of the height.
export function PitchArt({ h = 36 }) {
  const w = Math.round(h * 0.68);
  const kubbs = [];
  for (let i = 0; i < 5; i++) {
    const x = 3.5 + i * 4.25;
    kubbs.push(<rect x={x} y="3" width="2.6" height="3.4" />);
    kubbs.push(<rect x={x} y="29.6" width="2.6" height="3.4" />);
  }
  return (
    <svg
      class="lk-pitch-art"
      width={w}
      height={h}
      viewBox="0 0 24.5 36"
      aria-hidden="true"
    >
      <rect
        x="0.75"
        y="0.75"
        width="23"
        height="34.5"
        rx="4"
        fill="#4f9a3b"
        stroke="#16130f"
        stroke-width="1.5"
      />
      <path
        d="M2.5 4.7h19.5M2.5 18h19.5M2.5 31.3h19.5"
        stroke="#f7f0de"
        stroke-width="1"
        stroke-dasharray="0"
      />
      <g fill="#ecd09a" stroke="#16130f" stroke-width="0.6">
        {kubbs}
        <rect x="10.6" y="15.4" width="3.3" height="5.2" />
      </g>
    </svg>
  );
}
