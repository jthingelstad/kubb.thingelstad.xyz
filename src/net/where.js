// Where this device is, for a pitch's place and Pitches near me (Throwing Wood 2.1; Jamie,
// 2026-12-09: a player's card keeps its city, a pitch is "location based using
// coordinates"). Asked only when the player taps USE MY LOCATION, or silently when the
// browser already has their yes for this site. Rounded here to 0.01 degree (about 1 km)
// before it goes anywhere, as the api keeps it (backend/api/API.md "Pitch places"), and
// never kept on the device.
//
//   locate({ geolocation, timeoutMs }) -> Promise<{ lat, lon }>; rejects with an Error
//     whose `code` is "denied", "unavailable" or "timeout"
//   locationAllowed({ permissions }) -> Promise<boolean>: the browser says yes already
//   roundPoint(lat, lon) -> { lat, lon } to 0.01 degree, or null

export const POINT_STEP = 100; // 1 / 0.01 degree

export function roundPoint(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const r = (v) => Math.round(v * POINT_STEP) / POINT_STEP || 0;
  return { lat: r(lat), lon: r(lon) };
}

const failed = (code) => Object.assign(new Error(code), { code });

export function locate({
  geolocation = globalThis.navigator?.geolocation,
  timeoutMs = 15000,
} = {}) {
  return new Promise((resolve, reject) => {
    if (!geolocation?.getCurrentPosition) return reject(failed("unavailable"));
    geolocation.getCurrentPosition(
      (pos) => {
        const p = roundPoint(pos?.coords?.latitude, pos?.coords?.longitude);
        if (p) resolve(p);
        else reject(failed("unavailable"));
      },
      (err) =>
        reject(
          failed(
            err?.code === 1
              ? "denied"
              : err?.code === 3
                ? "timeout"
                : "unavailable",
          ),
        ),
      // a town's worth is enough: no GPS, a fix up to ten minutes old will do
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 600000 },
    );
  });
}

export async function locationAllowed({
  permissions = globalThis.navigator?.permissions,
} = {}) {
  try {
    const s = await permissions?.query?.({ name: "geolocation" });
    return s?.state === "granted";
  } catch {
    return false;
  }
}
