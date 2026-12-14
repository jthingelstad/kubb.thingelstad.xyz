// The api store on DynamoDB: the pitches table (stack throwing-wood-pitches; pk, sk, TTL
// on `exp`). Nothing here reads the old rooms table or its room# items.
//
//   pitch#<code>  state   { made, n, seq, over, z, hash, names?, cpu?, level?, rev,
//                           sealed?, exp }
//                         the pitch's latest match as far as its pushes go: z the latest
//                         snapshot, gzipped. 48 hours after the last push while in play,
//                         a year once over. What the pitch pages show.
//   pitch#<code>  half#<made>#<n>   { made, n, v?, z?, s?, hash?, cpu?, level?, exp }
//                         one finished match's replay as its two pushes come in, in
//                         either order: z its kept replay (JSON text, from `keep`) and s
//                         its final snapshot (from the action that ended it), gzipped; v
//                         the time it ended (epoch ms). One a match, so pushes of
//                         matches in a row may cross; deleted once the replay item holds
//                         its match or a later one. A year at most.
//   pitch#<code>  replay  { made, n, v, z, s, hash, cpu?, level?, sealed?, checked?, exp }
//                         the last finished match whose two halves are both in, copied
//                         from its half item by whichever push brought the second: so a rematch's
//                         first half never hides the last match's replay. A year.
//   pitch#<code>  game#<n>  { made, n, v, z, s, hash, cpu?, level?, accounts?, checked?,
//                             exp }
//                         match n's own replay, written beside `replay` when it is made
//                         whole, so a series' or a rematch's earlier games keep their
//                         link (`replay?pitch=&n=`). `accounts` (on the half and
//                         replay items too) is each seat's account as the keep named
//                         them ({ A: [acct | null], B }, PROTOCOL.md section 3b): kept for
//                         badges, never served; so is `badge` ({ host?, series?, seats? },
//                         push.mjs badgeOf, API.md "Badges"). `emotes` (on all three): the
//                         emotes kept with the match, as served (JSON text without who sent
//                         them, API.md "Emotes"). A pitch made again under its code
//                         replaces an older `made`'s game n, never a newer. A year.
//                         `checked` { v, ok } on both: the verdict on the match's result
//                         (putChecked, API.md "Verified results").
//   pitch#<code>  games   { made, list, c, exp }
//                         the pitch's finished matches, one line each (push.mjs
//                         gameLine: n, v, winner, turn, names, and `checked` once its
//                         result is verified or refused), by n; written with
//                         each game item, `c` counting the writes. A later `made`
//                         starts it afresh. A year from the last.
//   pitch#<code>  open    { made, host, maker?, exp }
//                         the pitch was made, by `host` (a generated player name, or
//                         null): the link's preview before any match ("CHEERFUL CEDAR IS
//                         WAITING FOR PLAYERS"). The latest `made` wins. 30 days.
//                         `maker`: the commitment of the member who made it (API.md
//                         "Pitch places"), from pitch servers that send one.
//   pitch#<code>  reel    { v, tag, job, state, at, tries, tall?, wide?, edit?, seconds?,
//                           done?, why?, exp }   the replay's highlight reel
//   pitch#<code>  reel#<n>  the same, for game n when it is not the pitch's newest
//   reels#<day>   count   { n, exp }    highlight reels started that UTC day
//   share#<sha256> share  { code, exp } the code a shared match is kept under
//   shares#<day>  count   { n, exp }    shares checked that UTC day
//   games#<day>   count   { n, b, exp } one-device matches stored that UTC day, and
//   reports#<day> count   { n, b, exp } reports: n of them, b bytes (as stored)
//
// Pushes and calls for one pitch run in parallel, so every write that depends on what was
// read is conditional. TTL deletes lazily: an item past `exp` is treated as absent here.
//
// `client` is a DynamoDBDocumentClient (or anything with the same `send`).

import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { gunzipSync, gzipSync } from "node:zlib";
import { REEL_TRIES } from "../reels/tag.mjs";
import { gameKey, gameLine, halfKey, reelKey, withSnap } from "./push.mjs";

const lost = (error) => error?.name === "ConditionalCheckFailedException";
const refused = (error) =>
  error?.name === "TransactionCanceledException" &&
  (error.CancellationReasons ?? []).some(
    (r) => r?.Code === "ConditionalCheckFailed",
  );
const zip = (text) => gzipSync(Buffer.from(text));
const unzip = (z) => gunzipSync(Buffer.from(z)).toString();

// The state item from what core.mjs keeps, and back.
function stateItem(code, s) {
  const item = {
    pk: `pitch#${code}`,
    sk: "state",
    made: s.made,
    n: s.n,
    seq: s.seq,
    over: s.over === true,
    z: zip(s.snap),
    hash: s.hash ?? null,
    rev: s.rev,
    exp: s.exp,
  };
  for (const k of ["names", "cpu", "level"]) if (s[k] != null) item[k] = s[k];
  if (s.sealed) item.sealed = true;
  return item;
}

function replayOf(item) {
  if (!item || !item.v || !item.z || !item.s) return null;
  return {
    v: item.v,
    made: item.made,
    n: item.n,
    sealed: !!item.sealed,
    data: withSnap(unzip(item.z), unzip(item.s)),
    cpu: item.cpu ?? null,
    level: item.level ?? null,
    checked: item.checked ?? null,
    // for badges, never served (API.md "Badges")
    accounts: item.accounts ?? null,
    badge: item.badge ?? null,
    // the emotes kept with the match, as served (API.md "Emotes"), or null
    emotes: item.emotes ?? null,
    exp: item.exp,
  };
}

export function dynamoStore({ client, table, now = Date.now }) {
  const seconds = () => Math.floor(now() / 1000);

  async function get(pk, sk, fields = null) {
    const { Item } = await client.send(
      new GetCommand({
        TableName: table,
        Key: { pk, sk },
        ConsistentRead: true,
        ...(fields
          ? {
              ProjectionExpression: fields.map((_, i) => `#f${i}`).join(", "),
              ExpressionAttributeNames: Object.fromEntries(
                fields.map((f, i) => [`#f${i}`, f]),
              ),
            }
          : {}),
      }),
    );
    return Item && Item.exp > seconds() ? Item : null;
  }

  // One more on a day's counter, unless `cap` are counted already.
  async function countDay(pk, cap, exp) {
    try {
      await client.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk, sk: "count" },
          UpdateExpression: "ADD #n :one SET #exp = :exp",
          ConditionExpression: "attribute_not_exists(#n) OR #n < :cap",
          ExpressionAttributeNames: { "#n": "n", "#exp": "exp" },
          ExpressionAttributeValues: { ":one": 1, ":cap": cap, ":exp": exp },
        }),
      );
      return true;
    } catch (error) {
      if (lost(error)) return false;
      throw error;
    }
  }

  // One more record of `bytes` on a day's counter, unless `cap` are counted already or
  // it would take the day past `bytesCap` bytes (either null: no such cap). DynamoDB's
  // conditions do no arithmetic, so the bytes left are worked out here.
  async function countDayBytes(
    pk,
    { cap, bytesCap, bytes },
    exp,
    sk = "count",
  ) {
    if (bytesCap != null && bytes > bytesCap) return false;
    const parts = [];
    const values = { ":one": 1, ":bytes": bytes, ":exp": exp };
    if (cap != null) {
      parts.push("#n < :cap");
      values[":cap"] = cap;
    }
    if (bytesCap != null) {
      parts.push("#b <= :left");
      values[":left"] = bytesCap - bytes;
    }
    try {
      await client.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk, sk },
          UpdateExpression: "ADD #n :one, #b :bytes SET #exp = :exp",
          ...(parts.length
            ? {
                ConditionExpression: `attribute_not_exists(#n) OR (${parts.join(" AND ")})`,
              }
            : {}),
          ExpressionAttributeNames: { "#n": "n", "#b": "b", "#exp": "exp" },
          ExpressionAttributeValues: values,
        }),
      );
      return true;
    } catch (error) {
      if (lost(error)) return false;
      throw error;
    }
  }

  // The half item of match (made, n), one a match: `fields` set on it when it is there
  // and `extra` holds (a condition on the item as it stands), else made with them when it
  // is gone. Twice round, because the two pushes of a match can race to make its item:
  // the loser finds the winner's item and sets its own fields on it. True when this call
  // wrote.
  async function patchHalf(code, match, fields, extra) {
    const Key = { pk: `pitch#${code}`, sk: halfKey(match) };
    const names = Object.keys(fields);
    for (let round = 0; round < 2; round++) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: table,
            Key,
            UpdateExpression:
              "SET " + names.map((_, i) => `#f${i} = :f${i}`).join(", "),
            ConditionExpression: `attribute_exists(pk) AND #exp > :now AND (${extra.condition})`,
            ExpressionAttributeNames: {
              "#exp": "exp",
              ...extra.names,
              ...Object.fromEntries(names.map((f, i) => [`#f${i}`, f])),
            },
            ExpressionAttributeValues: {
              ":now": seconds(),
              ...extra.values,
              ...Object.fromEntries(names.map((f, i) => [`:f${i}`, fields[f]])),
            },
          }),
        );
        return true;
      } catch (error) {
        if (!lost(error)) throw error;
      }
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: { ...Key, made: match.made, n: match.n, ...fields },
            ConditionExpression: "attribute_not_exists(pk) OR #exp < :now",
            ExpressionAttributeNames: { "#exp": "exp" },
            ExpressionAttributeValues: { ":now": seconds() },
          }),
        );
        return true;
      } catch (error) {
        if (!lost(error)) throw error;
      }
    }
    return false; // this match's half is in already
  }

  // The replay of match (made, n), once both its halves are in, copied from its half
  // item (read after this push's own write, so of two racing pushes the later sees both).
  // Never over a later match, a sealed (shared) pitch, or the same replay kept later.
  // Then the half item goes: its match's replay is whole, or a later one is.
  async function promote(code, match) {
    const pk = `pitch#${code}`;
    const sk = halfKey(match);
    const h = await get(pk, sk);
    if (!h || !h.v || !h.z || !h.s) return;
    const { sk: _, ...fields } = h;
    try {
      await client.send(
        new PutCommand({
          TableName: table,
          Item: { ...fields, sk: "replay" },
          ConditionExpression:
            "attribute_not_exists(pk) OR #exp < :now OR (attribute_not_exists(#sealed) AND " +
            "(#made < :made OR (#made = :made AND (#n < :n OR (#n = :n AND #v < :v)))))",
          ExpressionAttributeNames: {
            "#exp": "exp",
            "#sealed": "sealed",
            "#made": "made",
            "#n": "n",
            "#v": "v",
          },
          ExpressionAttributeValues: {
            ":now": seconds(),
            ":made": match.made,
            ":n": match.n,
            ":v": h.v,
          },
        }),
      );
    } catch (error) {
      if (!lost(error)) throw error;
    }
    try {
      await client.send(
        new PutCommand({
          TableName: table,
          Item: { ...fields, sk: gameKey(match.n) },
          ConditionExpression:
            "attribute_not_exists(pk) OR #exp < :now OR #made <= :made",
          ExpressionAttributeNames: { "#exp": "exp", "#made": "made" },
          ExpressionAttributeValues: { ":now": seconds(), ":made": match.made },
        }),
      );
    } catch (error) {
      if (!lost(error)) throw error;
    }
    await listGame(
      code,
      match.made,
      gameLine({ n: match.n, v: h.v, snap: unzip(h.s) }),
      h.exp,
    );
    await client.send(new DeleteCommand({ TableName: table, Key: { pk, sk } }));
  }

  // One more line on the pitch's list of games (its own n replaced), read then written
  // on the count it was read at; a few tries when two pushes cross.
  async function listGame(code, made, line, exp) {
    const pk = `pitch#${code}`;
    for (let tries = 0; tries < 4; tries++) {
      const had = await get(pk, "games");
      if (had && had.made > made) return;
      const keep = had && had.made === made ? had.list : [];
      const list = [...keep.filter((x) => x.n !== line.n), line].sort(
        (a, b) => a.n - b.n,
      );
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: {
              pk,
              sk: "games",
              made,
              list,
              c: (had?.c ?? 0) + 1,
              exp: Math.max(exp, had?.exp ?? 0),
            },
            ConditionExpression: had
              ? "#c = :c"
              : "attribute_not_exists(pk) OR #exp < :now",
            ExpressionAttributeNames: had ? { "#c": "c" } : { "#exp": "exp" },
            ExpressionAttributeValues: had
              ? { ":c": had.c }
              : { ":now": seconds() },
          }),
        );
        return;
      } catch (error) {
        if (!lost(error)) throw error;
      }
    }
  }

  // Whether match (made, n) is whole already, so a half for it is not kept (a push
  // sent again after it was made whole): its own game item holds it (or a later
  // pitch's game n), or the pitch's replay is this very match, or the pitch is sealed.
  // A later match's replay does not cover it: pushes of matches in a row may cross,
  // and each game keeps its own replay (Codex on PR 269).
  async function covered(code, { made, n }) {
    const pk = `pitch#${code}`;
    const fields = ["made", "n", "sealed", "exp"];
    const g = await get(pk, gameKey(n), fields);
    if (g && g.made >= made) return true;
    const r = await get(pk, "replay", fields);
    return !!r && (!!r.sealed || (r.made === made && r.n === n));
  }

  // A half written (or found written: a push sent again), then the replay made whole if
  // it can be. The promotion runs on a duplicate too, in case the first try stopped
  // between the two writes.
  async function half(code, match, fields, extra) {
    if (await covered(code, match)) return false;
    const wrote = await patchHalf(code, match, fields, extra);
    await promote(code, match);
    return wrote;
  }

  return {
    // the pitch was made (an `open` push): kept unless an item for a later `made` is
    // there; true when written
    async putOpen(code, { made, host, maker = null, exp }) {
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: {
              pk: `pitch#${code}`,
              sk: "open",
              made,
              host,
              ...(maker ? { maker } : {}),
              exp,
            },
            ConditionExpression:
              "attribute_not_exists(pk) OR #made < :made OR #exp < :now",
            ExpressionAttributeNames: { "#made": "made", "#exp": "exp" },
            ExpressionAttributeValues: { ":made": made, ":now": seconds() },
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    // the pitch's `open` item: { made, host, maker? }, or null
    async getOpen(code) {
      const item = await get(`pitch#${code}`, "open");
      if (!item) return null;
      const { pk, sk, ...rest } = item;
      return rest;
    },
    async getState(code) {
      const item = await get(`pitch#${code}`, "state");
      if (!item) return null;
      const { pk, sk, z, ...rest } = item;
      return {
        ...rest,
        names: rest.names ?? null,
        cpu: rest.cpu ?? null,
        level: rest.level ?? null,
        snap: unzip(z),
      };
    },
    async putState(code, state, prevRev) {
      const fresh = prevRev === 0;
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: stateItem(code, state),
            ConditionExpression: fresh
              ? "attribute_not_exists(pk) OR #exp < :now"
              : "#rev = :rev",
            ExpressionAttributeNames: fresh
              ? { "#exp": "exp" }
              : { "#rev": "rev" },
            ExpressionAttributeValues: fresh
              ? { ":now": seconds() }
              : { ":rev": prevRev },
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },

    putFinal: (code, { made, n, snap, exp }) =>
      half(
        code,
        { made, n },
        { s: zip(snap), exp },
        {
          condition: "attribute_not_exists(#s)",
          names: { "#s": "s" },
          values: {},
        },
      ),

    putKept: (
      code,
      {
        made,
        n,
        v,
        data,
        hash = null,
        cpu,
        level,
        accounts = null,
        badge = null,
        emotes = null,
        social = false,
        exp,
      },
    ) =>
      half(
        code,
        { made, n },
        {
          v,
          z: zip(data),
          hash,
          exp,
          ...(cpu ? { cpu } : {}),
          ...(level ? { level } : {}),
          ...(accounts ? { accounts } : {}),
          ...(badge ? { badge } : {}),
          ...(emotes ? { emotes } : {}),
          ...(social ? { social: true } : {}),
        },
        {
          condition: "attribute_not_exists(#v) OR #v < :v",
          names: { "#v": "v" },
          values: { ":v": v },
        },
      ),

    // Only resume a duplicate that used transactional social writes. Older
    // keeps have no receipts and must never be counted again.
    async resumeSocial(code, { made, n, v, hash }) {
      const pk = `pitch#${code}`;
      const row =
        (await get(pk, halfKey({ made, n }))) ?? (await get(pk, gameKey(n)));
      return (
        row?.social === true &&
        row.made === made &&
        row.v === v &&
        row.hash === hash
      );
    },
    async getReplay(code) {
      return replayOf(await get(`pitch#${code}`, "replay"));
    },

    // the pitch's finished matches, one line each, by n ([] when none is listed)
    async getGames(code) {
      return (await get(`pitch#${code}`, "games"))?.list ?? [];
    },

    // match n's own replay (`game#<n>`), or the pitch's `replay` when that is match n
    // (a shared match, or one kept before games had items of their own)
    async getGame(code, n) {
      const game = replayOf(await get(`pitch#${code}`, gameKey(n)));
      if (game) return game;
      const last = replayOf(await get(`pitch#${code}`, "replay"));
      return last?.n === n ? last : null;
    },

    // A verified result's verdict (API.md "Verified results"): `checked` { v, ok } on
    // match (made, n)'s own game item and on the pitch's replay, each only while it holds
    // that very match (`made`, `n` and `v`), and `checked` on the match's line in the
    // pitch's list of games. Answers "listed" when the line took it, "unlisted" when the
    // list of this `made` has no line for it yet (the push that made the match whole
    // writes it just after the game item: try again), "gone" when the list is a later
    // pitch's or there is none.
    async putChecked(code, { made, n, v, ok }) {
      const pk = `pitch#${code}`;
      const checked = { v, ok };
      for (const sk of [gameKey(n), "replay"]) {
        try {
          await client.send(
            new UpdateCommand({
              TableName: table,
              Key: { pk, sk },
              UpdateExpression: "SET #checked = :checked",
              ConditionExpression:
                "attribute_exists(pk) AND #made = :made AND #n = :n AND #v = :v",
              ExpressionAttributeNames: {
                "#checked": "checked",
                "#made": "made",
                "#n": "n",
                "#v": "v",
              },
              ExpressionAttributeValues: {
                ":checked": checked,
                ":made": made,
                ":n": n,
                ":v": v,
              },
            }),
          );
        } catch (error) {
          if (!lost(error)) throw error;
        }
      }
      for (let tries = 0; tries < 4; tries++) {
        const had = await get(pk, "games");
        if (!had || had.made !== made) return "gone";
        const line = had.list.find((x) => x.n === n && x.v === v);
        if (!line) return "unlisted";
        try {
          await client.send(
            new PutCommand({
              TableName: table,
              Item: {
                ...had,
                list: had.list.map((x) =>
                  x === line ? { ...x, checked: ok } : x,
                ),
                c: (had.c ?? 0) + 1,
              },
              ConditionExpression: "#c = :c",
              ExpressionAttributeNames: { "#c": "c" },
              ExpressionAttributeValues: { ":c": had.c },
            }),
          );
          return "listed";
        } catch (error) {
          if (!lost(error)) throw error;
        }
      }
      throw new Error("the list of games kept changing");
    },

    // Highlight reels: the reel item's fields are its own, which is what lets the reel
    // function's role update only them (infra/site.json, ReelsRole).
    // `n`: one game's own reel item (`reel#<n>`), else the pitch's `reel`.
    async getReel(code, { n = null } = {}) {
      const item = await get(`pitch#${code}`, reelKey(n));
      if (!item) return null;
      const { pk, sk, ...reel } = item;
      return reel;
    },
    async putReel(
      code,
      { v, tag, job, at, exp, tries = 0 },
      { staleBefore, n = null },
    ) {
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: {
              pk: `pitch#${code}`,
              sk: reelKey(n),
              v,
              tag,
              job,
              state: "rendering",
              at,
              tries,
              exp,
            },
            ConditionExpression:
              "attribute_not_exists(pk) OR #exp < :now OR #v < :v OR " +
              "(#v = :v AND #tag <> :tag) OR " +
              "(#job = :job AND #state = :rendering AND #at < :stale AND " +
              "#tries = :had AND #tries < :tries)",
            ExpressionAttributeNames: {
              "#exp": "exp",
              "#v": "v",
              "#tag": "tag",
              "#job": "job",
              "#state": "state",
              "#at": "at",
              "#tries": "tries",
            },
            ExpressionAttributeValues: {
              ":now": seconds(),
              ":v": v,
              ":tag": tag,
              ":job": job,
              ":rendering": "rendering",
              ":stale": staleBefore,
              ":tries": REEL_TRIES,
              ":had": tries,
            },
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    async dropReel(code, job, { at = null, n = null } = {}) {
      const Key = { pk: `pitch#${code}`, sk: reelKey(n) };
      try {
        if (at != null) {
          await client.send(
            new UpdateCommand({
              TableName: table,
              Key,
              UpdateExpression: "SET #at = :at",
              ConditionExpression: "#job = :job",
              ExpressionAttributeNames: { "#job": "job", "#at": "at" },
              ExpressionAttributeValues: { ":job": job, ":at": at },
            }),
          );
          return;
        }
        await client.send(
          new DeleteCommand({
            TableName: table,
            Key,
            ConditionExpression: "#job = :job",
            ExpressionAttributeNames: { "#job": "job" },
            ExpressionAttributeValues: { ":job": job },
          }),
        );
      } catch (error) {
        if (!lost(error)) throw error;
      }
    },
    countReel: (day, cap, exp) => countDay(`reels#${day}`, cap, exp),

    async getShare(hash) {
      const item = await get(`share#${hash}`, "share");
      return item ? { code: item.code, exp: item.exp } : null;
    },
    // A shared match kept whole: its sealed state, its sealed replay and the key, in ONE
    // transaction of three Puts (so the role's dynamodb:PutItem covers it). The first two
    // only under a code not in use; the key only when there is none (or it still names
    // `stale`). False when a condition failed.
    async keepShare(hash, code, { state, replay }, { stale = null } = {}) {
      const fresh = {
        ConditionExpression: "attribute_not_exists(pk) OR #exp < :now",
        ExpressionAttributeNames: { "#exp": "exp" },
        ExpressionAttributeValues: { ":now": seconds() },
      };
      const put = (Item, condition = fresh) => ({
        Put: { TableName: table, Item, ...condition },
      });
      const kept = {
        pk: `pitch#${code}`,
        sk: "replay",
        made: replay.made,
        n: replay.n,
        v: replay.v,
        z: zip(replay.data),
        s: zip(replay.snap),
        hash: replay.hash ?? null,
        sealed: true,
        exp: replay.exp,
      };
      if (replay.cpu) kept.cpu = replay.cpu;
      if (replay.level) kept.level = replay.level;
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              put(stateItem(code, state)),
              put(kept),
              put(
                { pk: `share#${hash}`, sk: "share", code, exp: state.exp },
                stale
                  ? {
                      ConditionExpression:
                        "attribute_not_exists(pk) OR #exp < :now OR #code = :stale",
                      ExpressionAttributeNames: {
                        "#exp": "exp",
                        "#code": "code",
                      },
                      ExpressionAttributeValues: {
                        ":now": seconds(),
                        ":stale": stale,
                      },
                    }
                  : fresh,
              ),
            ],
          }),
        );
        return true;
      } catch (error) {
        if (refused(error)) return false;
        throw error;
      }
    },
    countShare: (day, cap, exp) => countDay(`shares#${day}`, cap, exp),
    // kind "game" or "report": games#<day>, reports#<day>
    countRecord: (kind, day, caps, exp) =>
      countDayBytes(`${kind}s#${day}`, caps, exp),
    // the web game's error reports: reports#<day> | errors (the role's reports# keys)
    countErrors: (day, caps, exp) =>
      countDayBytes(`reports#${day}`, caps, exp, "errors"),
    // the pitch server's pushes: games#<day> | pushes (the role's games# keys already)
    countPushes: (day, caps, exp) =>
      countDayBytes(`games#${day}`, caps, exp, "pushes"),
  };
}
