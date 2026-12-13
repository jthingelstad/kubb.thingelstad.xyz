// A deletion and a late game must serialize on the same item. Keep a one-way
// fingerprint outside the partition erased by DELETE. Only the closed flag
// survives deletion. An open write touches that key inside the same transaction.
import { createHash } from "node:crypto";
const digest = (value) => createHash("sha256").update(value).digest("hex");
export const gate = (id) => ({ pk: "acct#gate#" + digest(id), sk: "state" });
export const openGate = (id) => ({
  ...gate(id),
  missing: ["closed"],
  set: { open: true },
});
export const closed = async (store, id) =>
  !!(await store.get(gate(id).pk, "state"))?.closed;
export const closeGate = (store, id) =>
  store.put({ ...gate(id), closed: true });

// A receipt and the changes it counts are one commit. A redelivered match
// can repair an interrupted operation without repeating an earlier one.
function marker(match, part) {
  return {
    pk: match.pk,
    sk: match.sk + "#" + digest(part),
    exp: match.exp,
  };
}
export function once(store, match, part, writes, ids = []) {
  return store.atomic([
    { put: marker(match, part), absent: true },
    ...ids.map(openGate),
    ...writes,
  ]);
}
export const receipt = (code, made, n, at) => ({
  pk: "pitch#" + code,
  sk: "count#" + made + "#" + n,
  exp: Math.floor(at / 1000) + 366 * 86400,
});

// End times can arrive out of order. Compare the count observed before the
// write, so a delayed game can move first earlier but never last backwards.
export async function countGame(store, match, at, code, id = null) {
  const pk = match.pk,
    sk = id ? "player#" + id : "place";
  for (let attempt = 0; attempt < 6; attempt++) {
    const prior = await store.get(pk, sk);
    if (!id && !prior) return;
    const first = Math.min(at, prior?.first ?? at);
    if (
      await once(
        store,
        match,
        sk,
        [
          {
            pk,
            sk,
            add: { games: 1 },
            set: {
              last: Math.max(at, prior?.last ?? 0),
              ...(id ? { first } : {}),
            },
            ...(!prior
              ? { absent: true }
              : prior.games === undefined
                ? { present: true, missing: ["games"] }
                : { equals: { games: prior.games } }),
          },
          ...(id
            ? [{ pk: "acct#" + id, sk: "played#" + code, set: { at: first } }]
            : []),
        ],
        id ? [id] : [],
      )
    )
      return;
    if (
      (await store.get(pk, marker(match, sk).sk)) ||
      (id && (await closed(store, id)))
    )
      return;
  }
  throw new Error("game count changed during keep");
}
