// The engines the reel function carries, as the api function (which asks it) and the
// reel function (which answers) both name them. Pure: no engine, no AWS. The function's
// name is from the highlight reels it once rendered (docs/CHECKS.md).

// "0.7.1" -> "0.7"; anything else -> null.
export function majorMinor(version) {
  if (typeof version !== "string") return null;
  const m = /^(\d{1,4})\.(\d{1,4})(?:[.+-]|$)/.exec(version);
  return m ? `${Number(m[1])}.${Number(m[2])}` : null;
}

// The engines the function carries, from its REEL_ENGINES ("0.7" or "0.7,0.8"): the
// major.minors it checks on. Empty when unset.
export function parseEngines(text) {
  return String(text ?? "")
    .split(",")
    .map((s) => majorMinor(s.trim()))
    .filter(Boolean);
}

// Whether an engine major.minor has badges (engine 2.1.0, the social release: its
// badges.* calls; backend/api/API.md "Badges"). Pure, for the api function too.
export function hasBadges(mm) {
  const m = /^(\d+)\.(\d+)$/.exec(String(mm ?? ""));
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a > 2 || (a === 2 && b >= 1);
}
