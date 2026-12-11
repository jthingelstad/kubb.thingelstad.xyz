// Tags (Throwing Wood 3.0, the plan's "Tags"; backend/api/API.md "Tags"): the IDs people
// see. A tag is "#" and 8 characters of TAG_RULES.alphabet (#K7QM3RXT), and names one
// player, lasting pitch or kept game for good. The api and the pitch server carry it
// with its "#" (engine 3.0.2's contract) and a page shows it as it comes; an address
// carries the 8 characters alone (play.throwingwood.com/t/K7QM3RXT, /api/tag/K7QM3RXT).
//
// TAG_RULES is the engine's names.tagRules (kubb-engine 3.0.2), written out here so the
// page can check a typed tag before the engine is loaded (and on an engine before 3.0.2).
//
//   readTag(" #k7qm3rxt ")      -> "#K7QM3RXT" (with or without "#", any case, spaces
//                                  at the ends trimmed), else null
//   tagCode("#K7QM3RXT")        -> "K7QM3RXT", for an address
//   tagLink(origin, "#K7QM3RXT") -> "<origin>/t/K7QM3RXT", null for no tag
//   tagInPath("/t/k7qm3rxt/")   -> "#K7QM3RXT" (the same rule as infra/viewer-request.js)
//   tagApi({ base }).lookup(tag) -> { kind: "found", answer } | { kind: "none" }
//                                   | { kind: "slow" } | { kind: "off" } | { kind: "failed" }
import { apiCall } from "./api.js";

export const TAG_RULES = Object.freeze({
  alphabet: "23456789ABCDEFGHJKMNPQRSTVWXYZ",
  length: 8,
  prefix: "#",
});

const CODE = new RegExp(`^[${TAG_RULES.alphabet}]{${TAG_RULES.length}}$`);

export function readTag(text) {
  if (typeof text !== "string") return null;
  let t = text.trim();
  if (t.startsWith(TAG_RULES.prefix)) t = t.slice(TAG_RULES.prefix.length);
  t = t.toUpperCase();
  return CODE.test(t) ? `${TAG_RULES.prefix}${t}` : null;
}

export const tagCode = (tag) =>
  readTag(tag)?.slice(TAG_RULES.prefix.length) ?? null;

export function tagLink(origin, tag) {
  const code = tagCode(tag);
  return code ? `${origin}/t/${code}` : null;
}

export function tagInPath(pathname = globalThis.location?.pathname ?? "") {
  const m = /^\/t\/([^/]+)\/?$/.exec(pathname);
  return m ? readTag(m[1]) : null;
}

// GET tag/<TAG>. Unknown is a 404 that through CloudFront arrives as the site's HTML
// /404.html, so the status decides, never the body.
// credentials: "same-origin" where the answer differs for the signed-in viewer (Your
// games' one game: "14 games with you"), else "omit".
export function tagApi({
  base,
  fetch = globalThis.fetch,
  credentials = "omit",
}) {
  return {
    async lookup(tag) {
      const code = tagCode(tag);
      if (!code) return { kind: "none" };
      try {
        const answer = await apiCall({
          base,
          call: `tag/${code}`,
          fetch,
          credentials,
        });
        if (!["player", "pitch", "game"].includes(answer?.kind))
          return { kind: "failed" };
        return { kind: "found", answer };
      } catch (err) {
        if (err?.status === 404 || err?.code === "no-tag")
          return { kind: "none" };
        if (err?.code === "slow-down" || err?.code === "too-many")
          return { kind: "slow" };
        if (err?.code === "accounts-off") return { kind: "off" };
        return { kind: "failed" };
      }
    },
  };
}
