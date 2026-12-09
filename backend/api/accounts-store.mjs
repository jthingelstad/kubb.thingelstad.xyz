// The accounts table's few operations, in memory (the tests and the local api stand-in)
// and on DynamoDB (throwing-wood-accounts, stack throwing-wood-pitches: pk, sk, TTL on
// `exp`). The rules are accounts.mjs's; these are only the reads and writes it makes, with
// the same conditions in both. The rows are API.md "The accounts table".
//
//   get(pk, sk) -> item | null            a row past its `exp` is no row (TTL is lazy)
//   put(item, { ifAbsent, ifPresent })    ifAbsent: false when a live row is there;
//     -> bool                             ifPresent: false unless a live row is there
//                                         (a refresh never brings back a deleted row)
//   take(pk, sk) -> item | null           delete a live row and answer what it held;
//                                         null when there was none (so only one caller
//                                         of two at once gets it)
//   del(pk, sk)                           delete, whatever is there
//   query(pk) -> [item]                   every live row of one pk, by sk
//   count(pk, sk, cap, exp) -> bool       one more on a counter unless `cap` are in
//   addTry(pk, sk, max) -> number | null  one more wrong try on a live row whose tries
//                                         are under `max`: the new count, or null
//
// Rows without `exp` never expire.

import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

const alive = (item, seconds) =>
  !!item && (item.exp === undefined || item.exp === null || item.exp > seconds);

export function memoryAccountsStore({ now = Date.now } = {}) {
  const items = new Map();
  const seconds = () => Math.floor(now() / 1000);
  const k = (pk, sk) => `${pk}|${sk}`;
  const live = (pk, sk) => {
    const item = items.get(k(pk, sk));
    return alive(item, seconds()) ? item : null;
  };
  return {
    items,
    async get(pk, sk) {
      const item = live(pk, sk);
      return item ? structuredClone(item) : null;
    },
    async put(item, { ifAbsent = false, ifPresent = false } = {}) {
      if (ifAbsent && live(item.pk, item.sk)) return false;
      if (ifPresent && !live(item.pk, item.sk)) return false;
      items.set(k(item.pk, item.sk), structuredClone(item));
      return true;
    },
    async take(pk, sk) {
      const item = live(pk, sk);
      items.delete(k(pk, sk));
      return item ? structuredClone(item) : null;
    },
    async del(pk, sk) {
      items.delete(k(pk, sk));
    },
    async query(pk) {
      return [...items.values()]
        .filter((x) => x.pk === pk && alive(x, seconds()))
        .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0))
        .map((x) => structuredClone(x));
    },
    async count(pk, sk, cap, exp) {
      const had = live(pk, sk);
      if (had && had.n >= cap) return false;
      items.set(k(pk, sk), { pk, sk, n: (had?.n ?? 0) + 1, exp });
      return true;
    },
    async addTry(pk, sk, max) {
      const had = live(pk, sk);
      if (!had || (had.tries ?? 0) >= max) return null;
      had.tries = (had.tries ?? 0) + 1;
      return had.tries;
    },
  };
}

export function dynamoAccountsStore({ client, table, now = Date.now }) {
  const seconds = () => Math.floor(now() / 1000);
  const lost = (error) => error?.name === "ConditionalCheckFailedException";
  // a row that is there and not past its `exp`
  const LIVE =
    "attribute_exists(pk) AND (attribute_not_exists(#exp) OR #exp > :now)";
  return {
    async get(pk, sk) {
      const { Item } = await client.send(
        new GetCommand({
          TableName: table,
          Key: { pk, sk },
          ConsistentRead: true,
        }),
      );
      return alive(Item, seconds()) ? Item : null;
    },
    async put(item, { ifAbsent = false, ifPresent = false } = {}) {
      const condition = ifAbsent
        ? "attribute_not_exists(pk) OR #exp < :now"
        : ifPresent
          ? LIVE
          : null;
      try {
        await client.send(
          new PutCommand({
            TableName: table,
            Item: item,
            ...(condition
              ? {
                  ConditionExpression: condition,
                  ExpressionAttributeNames: { "#exp": "exp" },
                  ExpressionAttributeValues: { ":now": seconds() },
                }
              : {}),
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    async take(pk, sk) {
      try {
        const out = await client.send(
          new DeleteCommand({
            TableName: table,
            Key: { pk, sk },
            ConditionExpression: LIVE,
            ExpressionAttributeNames: { "#exp": "exp" },
            ExpressionAttributeValues: { ":now": seconds() },
            ReturnValues: "ALL_OLD",
          }),
        );
        return out.Attributes ?? null;
      } catch (error) {
        if (lost(error)) return null;
        throw error;
      }
    },
    async del(pk, sk) {
      await client.send(
        new DeleteCommand({ TableName: table, Key: { pk, sk } }),
      );
    },
    async query(pk) {
      const out = [];
      let start;
      do {
        const page = await client.send(
          new QueryCommand({
            TableName: table,
            KeyConditionExpression: "pk = :pk",
            ExpressionAttributeValues: { ":pk": pk },
            ConsistentRead: true,
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        );
        out.push(...(page.Items ?? []));
        start = page.LastEvaluatedKey;
      } while (start);
      return out.filter((x) => alive(x, seconds()));
    },
    async count(pk, sk, cap, exp) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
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
    },
    async addTry(pk, sk, max) {
      try {
        const out = await client.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
            UpdateExpression: "ADD #t :one",
            ConditionExpression: `${LIVE} AND (attribute_not_exists(#t) OR #t < :max)`,
            ExpressionAttributeNames: { "#t": "tries", "#exp": "exp" },
            ExpressionAttributeValues: {
              ":one": 1,
              ":max": max,
              ":now": seconds(),
            },
            ReturnValues: "UPDATED_NEW",
          }),
        );
        return out.Attributes?.tries ?? null;
      } catch (error) {
        if (lost(error)) return null;
        throw error;
      }
    },
  };
}
