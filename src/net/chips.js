// Chips on the web (3.0; Jamie, 2026-12-13): what a signed-in player earns by playing.
// The api keeps and pays them (backend/api/API.md "Chips"), from the day it went out
// and whatever the switch says; the page shows them only while socialOn("chips"), or
// to an account the api says may see them first (`preview`). Today they are only a
// balance; later they buy looks.
//
//   const c = chipsApi({ base })
//   await c.mine()       { balance, today: { paid, of, until }, streak, zone, recent,
//                        preview }, or null signed out
//   zoneHeaders()        the player's time zone as the api reads it, for a signed-in
//                        call: the day of chips runs midnight to midnight there
//   chipsShown(answer, on)  whether the profile shows them
import { apiCall, ApiError } from "./api.js";

export const ZONE_HEADER = "x-throwing-wood-tz";

// The browser's IANA zone ("America/Chicago"), or null where it cannot say.
export function localZone(intl = globalThis.Intl) {
  try {
    const z = intl?.DateTimeFormat?.().resolvedOptions?.().timeZone;
    return typeof z === "string" && z.length > 0 && z.length <= 64 ? z : null;
  } catch {
    return null;
  }
}

export function zoneHeaders(intl = globalThis.Intl) {
  const z = localZone(intl);
  return z ? { [ZONE_HEADER]: z } : {};
}

export function chipsApi({ base, fetch = globalThis.fetch }) {
  return {
    async mine() {
      try {
        return await apiCall({
          base,
          call: "account/chips",
          fetch,
          credentials: "same-origin",
          headers: zoneHeaders(),
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === "signed-out") return null;
        throw err;
      }
    },
  };
}

// The profile shows chips while the switch is on, or for a preview account.
export function chipsShown(answer, on) {
  return (
    !!answer && typeof answer === "object" && (on || answer.preview === true)
  );
}
