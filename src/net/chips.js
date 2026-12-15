// Chips on the web (3.0; Jamie, 2026-12-13): what a signed-in player earns by playing.
// The api keeps and pays them (backend/api/API.md "Chips"), from the day it went out
// and whatever the switch says; the page shows them only while socialOn("chips"), or
// to an account the api says may see them first (`preview`). Today they are only a
// balance; later they buy looks.
//
//   const c = chipsApi({ base })
//   await c.mine()       { balance, today: { paid, of, until }, streak, zone, recent,
//                        preview }, or null signed out
//   (every signed-in call to the page's /api carries the player's time zone:
//   src/net/api.js zoneHeaders; the day of chips runs midnight to midnight there)
//   chipsShown(answer, on)  whether the profile shows them
import {
  apiCall,
  ApiError,
  zoneHeaders,
  localZone,
  ZONE_HEADER,
} from "./api.js";
import { reads } from "./read-cache.js";

export { zoneHeaders, localZone, ZONE_HEADER };

export function chipsApi({ base, fetch = globalThis.fetch }) {
  return {
    // { cached: true, onFresh }: the kept answer at once (src/net/read-cache.js)
    async mine({ cached = false, onFresh = null, cache = reads() } = {}) {
      const ask = async () => {
        try {
          return await apiCall({
            base,
            call: "account/chips",
            fetch,
            credentials: "same-origin",
          });
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account/chips", ask, { onFresh, wait: !cached });
    },
  };
}

// The profile shows chips while the switch is on, or for a preview account.
export function chipsShown(answer, on) {
  return (
    !!answer && typeof answer === "object" && (on || answer.preview === true)
  );
}
