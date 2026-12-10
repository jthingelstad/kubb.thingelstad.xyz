// The badge list the site serves at /badges.json (docs/VERSIONS.md "/badges.json"): the newest vendored
// engine's badges.list with src/badges/badges-over.json laid over it (src/badges/served.js).
// Written by the build, never by hand; validate:site holds the served file to this, and
// tests/badges/served.test.mjs holds the over file to its rules.
import fs from "node:fs";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";
import { checkOver, servedList } from "../src/badges/served.js";

export const BADGES_PATH = "/badges.json";
export const BADGES_OVER = new URL(
  "../src/badges/badges-over.json",
  import.meta.url,
);

export const badgesOver = () =>
  JSON.parse(fs.readFileSync(BADGES_OVER, "utf8"));

// The engine's list and scene ids, from the newest vendored engine.
export async function engineBadges() {
  const e = await Engine.create({ sources: bundleLua() });
  try {
    const list = e.call("badges.list", {});
    const scenes = JSON.parse(
      await e.lua.doString(
        "local o = {} for i, s in ipairs(tw.scenes.list) do o[i] = s.id end return tw.web.json.encode(o)",
      ),
    );
    return { list, scenes };
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}

// The served list; throws when the over file breaks a rule.
export async function engineServed(over = badgesOver()) {
  const { list, scenes } = await engineBadges();
  const bad = checkOver(over, list, { scenes });
  if (bad.length)
    throw new Error(`src/badges/badges-over.json: ${bad.join("; ")}`);
  return servedList(list, over);
}

export const badgesText = (list) => `${JSON.stringify(list, null, 2)}\n`;
