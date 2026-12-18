// What the api function keeps in the private games bucket, for good. Nothing in it is
// ever served; tools/games.mjs and tools/reports.mjs pull it.
//
//   games/pitch/<code>/<made>/<n>-<seq>.json.gz   every push of a pitch's start and actions,
//                                                 the signed envelope byte for byte
//                                                 (backend/api/push.mjs pushKey)
//   games/dev/pitch/...                           the retired dev Worker's test play, no
//                                                 longer written (2026-12-02); what is
//                                                 left expires 14 days after it was
//                                                 written (infra/pitches.json)
//   games/browser/<yyyy-mm-dd>/<ms>-<random>.json.gz   a match played on one device:
//                                                 { t, game }, as the rooms function kept it
//   reports/<yyyy-mm-dd>/<ms>-<random>.json.gz    a player's report: { t, report }, the same
//                                                 (its key is on the account's log row
//                                                 for a signed-in player's match: read
//                                                 back for its score sheet)
//   errors/<yyyy-mm-dd>/<ms>-<random>.json.gz     an error report from a client: { t, error },
//                                                 the scrubbed fields its `client-error`
//                                                 log line carries and nothing more (no
//                                                 name, member id, address, pitch code or
//                                                 user agent), a year (the bucket's
//                                                 lifecycle rule; API.md "An error report")
//   replays/<code>/<made>/<n>.json.gz             a backup of every kept replay, a year
//                                                 (the bucket's lifecycle rule): a pitch's
//                                                 match from its `keep` push, a shared
//                                                 match when its share is kept;
//                                                 { code, made, n, v, hash, replay }, the
//                                                 replay the engine plays (replayText)
//
// The players' names are in them. Nothing names the sender: no address, browser
// string or member id is added here (a push's actions carry the pitch's member ids, as
// the rooms function's records did).

import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export function randomTail(n = 8) {
  let out = "";
  for (const b of randomBytes(n)) out += ALPHABET[b % ALPHABET.length];
  return out;
}

const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const stamp = (t) => String(t).padStart(13, "0");

export const reportKey = ({ t, tail = randomTail() }) =>
  `reports/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;
export const errorKey = ({ t, tail = randomTail() }) =>
  `errors/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;
export const gameKey = ({ t, tail = randomTail() }) =>
  `games/browser/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;

// `report` and `game` arrive as ASCII JSON text and go in as they are.
export const reportText = ({ t, report }) =>
  `{"t":${Number(t)},"report":${report}}`;
export const errorText = ({ t, error }) =>
  `{"t":${Number(t)},"error":${error}}`;
export const gameText = ({ t, game }) => `{"t":${Number(t)},"game":${game}}`;
// A kept replay's backup: one object a match, so a pitch's rematches each keep theirs.
export const replayKey = ({ code, made, n }) =>
  `replays/${code}/${String(made).padStart(13, "0")}/${String(n).padStart(4, "0")}.json.gz`;
// `data` is the replay's JSON text as the table keeps it, put in as it is.
export const replayText = ({ code, made, n, v, hash = null, data }) =>
  `{"code":${JSON.stringify(code)},"made":${Number(made)},"n":${Number(n)},"v":${Number(v)},"hash":${JSON.stringify(hash)},"replay":${data}}`;

const put = (client, bucket, key, body, extra = {}) =>
  client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: gzipSync(body),
      ContentType: "application/json",
      ContentEncoding: "gzip",
      ...extra,
    }),
  );

// A push recorded once: S3's conditional write (If-None-Match: *) refuses a second object
// under the same key, so a retried push is "had" and the first copy stays.
export function s3Pushes({ client, bucket }) {
  return async function recordPush({ key, raw }) {
    if (!key.startsWith("games/pitch/"))
      throw new Error(`not a push key: ${key}`);
    try {
      await put(client, bucket, key, raw, { IfNoneMatch: "*" });
      return "kept";
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 412) return "had";
      throw error; // 409 (the same key being written at once) is retried by the pitch
    }
  };
}

export function s3Reports({ client, bucket }) {
  return async (entry) => {
    const key = reportKey(entry);
    await put(client, bucket, key, reportText(entry));
    return key;
  };
}

export function s3Errors({ client, bucket }) {
  return async (entry) => {
    const key = errorKey(entry);
    await put(client, bucket, key, errorText(entry));
    return key;
  };
}

export function s3Games({ client, bucket }) {
  return async (entry) => {
    const key = gameKey(entry);
    await put(client, bucket, key, gameText(entry));
    return key;
  };
}

// A one-device match's recording read back (its score sheet, API.md "A game's score
// sheet"): the text gameText wrote, or null when nothing is under the key. Only keys
// under games/browser/ are read.
export function s3GameReader({ client, bucket }) {
  return async function readGame(key) {
    if (typeof key !== "string" || !key.startsWith("games/browser/"))
      return null;
    let out;
    try {
      out = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
    } catch (error) {
      if (
        error?.name === "NoSuchKey" ||
        error?.$metadata?.httpStatusCode === 404
      )
        return null;
      throw error;
    }
    const bytes = Buffer.from(await out.Body.transformToByteArray());
    // kept gzipped (ContentEncoding gzip); S3 hands back the stored bytes
    return (
      bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes
    ).toString("utf8");
  };
}

// A replay backed up once a match: a second write of the same key (a `keep` push sent
// again) is refused by S3 and the first copy stays.
export function s3Replays({ client, bucket }) {
  return async function backupReplay(entry) {
    const key = replayKey(entry);
    try {
      await put(client, bucket, key, replayText(entry), { IfNoneMatch: "*" });
      return "kept";
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 412) return "had";
      throw error;
    }
  };
}

// For the tests: the same keys and texts, kept in `kept` (key -> Buffer or text).
export function memoryRecords() {
  const kept = new Map();
  return {
    kept,
    async recordPush({ key, raw }) {
      if (kept.has(key)) return "had";
      kept.set(key, Buffer.from(raw));
      return "kept";
    },
    async keepReport(entry) {
      const key = reportKey(entry);
      kept.set(key, reportText(entry));
      return key;
    },
    async keepError(entry) {
      const key = errorKey(entry);
      kept.set(key, errorText(entry));
      return key;
    },
    async recordGame(entry) {
      const key = gameKey(entry);
      kept.set(key, gameText(entry));
      return key;
    },
    async readGame(key) {
      const v = kept.get(key);
      return v == null ? null : String(v);
    },
    async backupReplay(entry) {
      const key = replayKey(entry);
      if (kept.has(key)) return "had";
      kept.set(key, replayText(entry));
      return "kept";
    },
  };
}
