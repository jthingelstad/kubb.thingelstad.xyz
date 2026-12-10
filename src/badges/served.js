// The badge list every client draws from (Throwing Wood 3.0; Jamie, 2026-12-10: "badges be
// server focused so that we can add new badges WITHOUT an App Store release cycle"). The
// site serves the newest engine's `badges.list` with src/badges/badges-over.json laid over
// it at /badges.json (tools/build.mjs), as it serves the engine's look at /look.json. The
// api counts the over file's kinds (backend/api/badges.mjs); the engine still counts its
// own ("play"). docs/VERSIONS.md "/badges.json" is the contract, and what the Apple apps mirror.
//
//   servedList(engineList, over?)   the list /badges.json holds: the engine's badges as
//                                   kind "play", then the over file's, each with its icon
//   checkOver(over, engineList)     what is wrong with an over file ([] when nothing)
//   stepsOf(def)                    a badge's levels in order: ["beginner", "club", "pro"],
//                                   or ["one"] for a badge with one level
//   rankOf(def, level)              1 for its first level, 2, 3; 0 for none or unknown
//   levelAt(def, count)             the rank a count reaches
//   iconFile(def, level, size)      the icon's path for a level at a size (px)
//
// Pure: no DOM, no node modules (the page, the tools and the api take it).

export const LIST_VERSION = 1;
// every level a badge can have, in order; a badge has a run of them
export const LEVEL_ORDER = ["beginner", "club", "pro", "one"];
export const LEVEL_NAMES = {
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
  one: "Got it",
};
export const KINDS = ["play", "count", "event", "first", "build"];
// what a count badge counts, what a first badge lines up, what a build badge needs
export const COUNTS = ["pitchesMade", "pitchesPlayed"];
export const FIRSTS = ["accounts", "pitchMakers"];
export const CHANNELS = ["testflight"];
export const ICON_SIZES = [64, 128, 256, 512];
// the pitch server's card rules (backend/pitch-server/card.mjs badgesOf): letters only,
// at most 24, at most 40 badges on a card
export const BADGE_ID = /^[A-Za-z]{1,24}$/;
export const BADGES_MAX = 40;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function stepsOf(def) {
  const lv = def?.levels;
  if (!lv || typeof lv !== "object") return [];
  return LEVEL_ORDER.filter((l) => Number.isFinite(lv[l]));
}

export function rankOf(def, level) {
  return stepsOf(def).indexOf(level) + 1;
}

export function levelAt(def, count) {
  let r = 0;
  stepsOf(def).forEach((l, i) => {
    if (Number.isFinite(count) && count >= def.levels[l]) r = i + 1;
  });
  return r;
}

// "/art/badges/<id>-{level}-{size}.png": the client puts in the level and a size from
// `icons.sizes`, against the list's own address
export const iconTemplate = (id) => `/art/badges/${id}-{level}-{size}.png`;
export const iconFile = (def, level, size) =>
  String(def?.icon ?? iconTemplate(def?.id))
    .replace("{level}", level)
    .replace("{size}", String(size));

const plain = (b, kind) => {
  const out = {
    id: b.id,
    kind,
    family: b.family,
    name: b.name,
    words: b.words,
    levels: { ...b.levels },
    icon: iconTemplate(b.id),
  };
  if (b.season) out.season = b.season;
  return out;
};

export function servedList(engineList, over = null) {
  const engine = Array.isArray(engineList?.badges) ? engineList.badges : [];
  const extra = Array.isArray(over?.badges) ? over.badges : [];
  const families = [...(engineList?.families ?? [])];
  const familyNames = { ...(engineList?.familyNames ?? {}) };
  for (const [id, name] of Object.entries(over?.families ?? {})) {
    if (!families.includes(id)) families.push(id);
    familyNames[id] = name;
  }
  return {
    v: LIST_VERSION,
    badges: [
      ...engine.map((b) => plain(b, "play")),
      ...extra.map((b) => plain(b, b.kind)),
    ],
    families,
    familyNames,
    levels: LEVEL_ORDER,
    levelNames: {
      ...LEVEL_NAMES,
      ...(engineList?.levelNames ?? {}),
      ...(over?.levelNames ?? {}),
    },
    adornments: engineList?.adornments ?? [10, 30, 60],
    icons: { sizes: ICON_SIZES },
  };
}

// An over file's problems, in words; [] when it is good.
export function checkOver(over, engineList, { scenes = null } = {}) {
  const bad = [];
  const engineIds = new Set((engineList?.badges ?? []).map((b) => b.id));
  const families = new Set([
    ...(engineList?.families ?? []),
    ...Object.keys(over?.families ?? {}),
  ]);
  const list = Array.isArray(over?.badges) ? over.badges : null;
  if (!list) return ["badges must be a list"];
  if (engineIds.size + list.length > BADGES_MAX)
    bad.push(`at most ${BADGES_MAX} badges in all (a card holds no more)`);
  const seen = new Set();
  for (const b of list) {
    const at = `badge ${b?.id ?? "?"}`;
    if (!BADGE_ID.test(b?.id ?? ""))
      bad.push(`${at}: an id is 1 to 24 letters`);
    if (engineIds.has(b?.id)) bad.push(`${at}: the engine has this id`);
    if (seen.has(b?.id)) bad.push(`${at}: listed twice`);
    seen.add(b?.id);
    if (!KINDS.includes(b?.kind) || b.kind === "play")
      bad.push(`${at}: kind is count, event, first or build`);
    if (!families.has(b?.family)) bad.push(`${at}: no family ${b?.family}`);
    if (typeof b?.name !== "string" || !b.name || b.name.length > 32)
      bad.push(`${at}: a name of 1 to 32 characters`);
    if (typeof b?.words !== "string" || !b.words || b.words.length > 140)
      bad.push(`${at}: words of 1 to 140 characters`);
    const steps = stepsOf(b);
    const keys = Object.keys(b?.levels ?? {});
    if (keys.length !== steps.length) bad.push(`${at}: unknown level`);
    if (b?.kind === "count") {
      const ok =
        steps.length >= 1 &&
        !steps.includes("one") &&
        steps.every((l, i) => l === LEVEL_ORDER[i]) &&
        steps.every(
          (l, i) =>
            Number.isSafeInteger(b.levels[l]) &&
            b.levels[l] >= 1 &&
            (i === 0 || b.levels[l] > b.levels[steps[i - 1]]),
        );
      if (!ok) bad.push(`${at}: levels from beginner, counts going up`);
      if (!COUNTS.includes(b.count))
        bad.push(`${at}: count is ${COUNTS.join(" or ")}`);
    } else if (KINDS.includes(b?.kind)) {
      if (steps.length !== 1 || steps[0] !== "one" || b.levels.one !== 1)
        bad.push(`${at}: one level, { "one": 1 }`);
    }
    if (b?.kind === "event") {
      const e = b.event ?? {};
      if (typeof e.scene !== "string" || (scenes && !scenes.includes(e.scene)))
        bad.push(`${at}: event.scene is a scene id`);
      if (!DAY.test(e.from ?? "") || !DAY.test(e.to ?? "") || e.from > e.to)
        bad.push(`${at}: event.from and event.to are days, from first`);
    }
    if (b?.kind === "first") {
      const f = b.first ?? {};
      if (!FIRSTS.includes(f.of))
        bad.push(`${at}: first.of is ${FIRSTS.join(" or ")}`);
      if (!Number.isSafeInteger(f.n) || f.n < 1)
        bad.push(`${at}: first.n is a whole number`);
    }
    if (b?.kind === "build" && !CHANNELS.includes(b.build?.channel))
      bad.push(`${at}: build.channel is ${CHANNELS.join(" or ")}`);
  }
  return bad;
}
