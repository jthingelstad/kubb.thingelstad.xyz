// News for the signed-in player (web 3.2; backend/api/API.md "Gifts"): the gifts of
// chips and emotes the api has paid the account and the player has not seen yet. The
// home shows them once in the gift card (src/ui/look/gift.jsx); seen on any device, they
// are seen on every one.
//
//   const n = newsApi({ base })
//   await n.mine()        { news: [{ id, kind, chips, emote, title, message, at }],
//                         balance }, or null signed out
//   await n.seen(ids)     the same answer, those gifts marked seen
//   giftsOf(answer)       the answer's gifts, in its order (oldest first), only those
//                         this page can show
import { apiCall, ApiError } from "./api.js";

export function newsApi({ base, fetch = globalThis.fetch }) {
  const call = (path, opts = {}) =>
    apiCall({ base, call: path, fetch, credentials: "same-origin", ...opts });
  return {
    async mine() {
      try {
        return await call("account/news");
      } catch (err) {
        if (err instanceof ApiError && err.code === "signed-out") return null;
        throw err;
      }
    },
    seen: (ids) =>
      call("account/news/seen", { method: "POST", body: { ids: [...ids] } }),
  };
}

// backend/api/gifts.mjs GIFT_ID
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;

// A gift the card can show: an id, and chips or an emote to show
export function giftsOf(answer) {
  const list = Array.isArray(answer?.news) ? answer.news : [];
  return list.filter(
    (n) =>
      n &&
      n.kind === "gift" &&
      typeof n.id === "string" &&
      ID.test(n.id) &&
      ((Number.isSafeInteger(n.chips) && n.chips > 0) ||
        (typeof n.emote === "string" && n.emote)),
  );
}
