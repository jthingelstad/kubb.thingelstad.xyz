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
//   query(pk, prefix?) -> [item]                   every live row of one pk, by sk
//   page(pk, prefix, { before, limit }) -> [item]
//                                         at most `limit` live rows of one pk whose sk
//                                         starts with `prefix`, the highest sk first,
//                                         and only those below `before` when it is
//                                         given (a games log's next page)
//   count(pk, sk, cap, exp) -> bool       one more on a counter unless `cap` are in
//   takePlace({ mark, line, cap, award }) -> bool
//                                         a first-N badge, all or nothing in one write:
//                                         `mark` and `award` put where absent, one more
//                                         on `line` (n) unless `cap` are in; false and
//                                         nothing written when any of them fails
//   addTry(pk, sk, max) -> number | null  one more wrong try on a live row whose tries
//                                         are under `max`: the new count, or null
//   tally(pk, sk, { add, set }, { ifPresent, atLeast }) -> bool
//                                         numbers added (a missing one counts from 0)
//                                         and fields set, in one write; ifPresent: false
//                                         unless a live row is there (else the row is
//                                         made); atLeast { field: n }: false unless each
//                                         field is at least n (so a count taken back
//                                         never goes below none); a place's games and
//                                         regulars
//   countOnce({ pk, sk, flag }, { pk, sk, field }) -> bool
//                                         in one transaction: set `flag` true on a live
//                                         row that has none, and add 1 to `field` on
//                                         another live row; false, and neither written,
//                                         when either is missing or the flag is set (a
//                                         regular counted on a place once)
//   edit(pk, sk, { set, unset }, { equals, missing, ifPresent }) -> { old } | null
//                                         set and remove only the named fields, leaving
//                                         the rest (a place's counts) as they are, the
//                                         row made when it is not there; equals
//                                         { field: value } and missing [field] are its
//                                         conditions; null when they fail, else the row
//                                         as it was (null when there was none)
//   claim(pk, sk, field, notAfter, value) -> bool
//                                         set `field` to `value` on a live row whose
//                                         `field` is missing or at most `notAfter`:
//                                         false otherwise (so of two pushes at once to
//                                         one watcher, one goes)
//
//   atomic(operations) -> bool   apply distinct conditional puts, edits and
//     deletes together. A failed condition writes nothing. Other errors throw.
// Rows without `exp` never expire.

import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

// above every character a key here holds: a prefix's last possible key is the prefix
// and this
const LAST = String.fromCharCode(0xffff);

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
    async atomic(ops) {
      const changes = ops.map((op) => {
        const { pk, sk } = op.put ?? op;
        const had = items.get(k(pk, sk));
        if (
          Object.entries(op.below ?? {}).some(([f, v]) => had?.[f] >= v) ||
          (op.absent && had) ||
          (op.present && !had) ||
          op.missing?.some((f) => had?.[f] !== undefined) ||
          Object.entries(op.equals ?? {}).some(([f, v]) => had?.[f] !== v)
        )
          return null;
        const next = structuredClone(op.put ?? had ?? { pk, sk });
        for (const [f, n] of Object.entries(op.add ?? {}))
          next[f] = (next[f] ?? 0) + n;
        Object.assign(next, structuredClone(op.set ?? {}));
        for (const f of op.unset ?? []) delete next[f];
        return { key: k(pk, sk), next, remove: op.remove };
      });
      if (changes.some((x) => !x)) return false;
      for (const { key, next, remove } of changes)
        if (remove) items.delete(key);
        else items.set(key, next);
      return true;
    },
    items,
    async get(pk, sk) {
      const item = live(pk, sk);
      return item ? structuredClone(item) : null;
    },
    async put(
      item,
      { ifAbsent = false, ifPresent = false, guard = null } = {},
    ) {
      if (guard)
        return this.atomic([
          guard,
          { put: item, absent: ifAbsent, present: ifPresent },
        ]);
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
    async query(pk, prefix = "") {
      return [...items.values()]
        .filter(
          (x) => x.pk === pk && x.sk.startsWith(prefix) && alive(x, seconds()),
        )
        .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0))
        .map((x) => structuredClone(x));
    },
    async page(pk, prefix, { before = null, limit = 20 } = {}) {
      return [...items.values()]
        .filter(
          (x) =>
            x.pk === pk &&
            x.sk.startsWith(prefix) &&
            (before === null || x.sk < before) &&
            alive(x, seconds()),
        )
        .sort((a, b) => (a.sk < b.sk ? 1 : a.sk > b.sk ? -1 : 0))
        .slice(0, limit)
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
    async tally(
      pk,
      sk,
      { add = {}, set = {} } = {},
      { ifPresent = false, atLeast = {} } = {},
    ) {
      const had = live(pk, sk);
      if (ifPresent && !had) return false;
      for (const [f, n] of Object.entries(atLeast))
        if (!(typeof had?.[f] === "number" && had[f] >= n)) return false;
      const next = had ?? { pk, sk };
      for (const [f, n] of Object.entries(add)) next[f] = (next[f] ?? 0) + n;
      Object.assign(next, set);
      items.set(k(pk, sk), next);
      return true;
    },
    async claim(pk, sk, field, notAfter, value) {
      const had = live(pk, sk);
      if (!had || (had[field] !== undefined && had[field] > notAfter))
        return false;
      had[field] = value;
      return true;
    },
    async takePlace({ mark, line, cap, award, guard }) {
      return this.atomic([
        ...(guard ? [guard] : []),
        { put: mark, absent: true },
        { ...line, below: { n: cap }, add: { n: 1 } },
        { put: award, absent: true },
      ]);
    },
    async countOnce(mark, counter) {
      const marked = live(mark.pk, mark.sk);
      const counted = live(counter.pk, counter.sk);
      if (!marked || !counted || marked[mark.flag] !== undefined) return false;
      marked[mark.flag] = true;
      counted[counter.field] = (counted[counter.field] ?? 0) + 1;
      return true;
    },
    async edit(
      pk,
      sk,
      { set = {}, unset = [] } = {},
      { equals = {}, missing = [], ifPresent = false } = {},
    ) {
      const had = live(pk, sk);
      if (ifPresent && !had) return null;
      for (const [f, v] of Object.entries(equals))
        if (had?.[f] === undefined || had[f] !== v) return null;
      for (const f of missing) if (had && had[f] !== undefined) return null;
      const old = had ? structuredClone(had) : null;
      const next = had ?? { pk, sk };
      Object.assign(next, structuredClone(set));
      for (const f of unset) delete next[f];
      items.set(k(pk, sk), next);
      return { old };
    },
  };
}

export function dynamoAccountsStore({ client, table, now = Date.now }) {
  const seconds = () => Math.floor(now() / 1000);
  const lost = (error) =>
    error?.name === "ConditionalCheckFailedException" ||
    (error?.name === "TransactionCanceledException" &&
      (error.CancellationReasons ?? []).every(
        (r) => r.Code === "None" || r.Code === "ConditionalCheckFailed",
      ));
  // a row that is there and not past its `exp`
  const LIVE =
    "attribute_exists(pk) AND (attribute_not_exists(#exp) OR #exp > :now)";
  return {
    async atomic(ops) {
      const TransactItems = ops.map((op) => {
        const names = {},
          values = {};
        const field = (f) => {
          const k = "#f" + Object.keys(names).length;
          names[k] = f;
          return k;
        };
        const value = (v) => {
          const k = ":v" + Object.keys(values).length;
          values[k] = v;
          return k;
        };
        const conditions = [
          ...(op.absent ? ["attribute_not_exists(pk)"] : []),
          ...(op.present ? ["attribute_exists(pk)"] : []),
          ...Object.entries(op.below ?? {}).map(([f, v]) => {
            const k = field(f);
            return `(attribute_not_exists(${k}) OR ${k} < ${value(v)})`;
          }),
          ...(op.missing ?? []).map((f) => `attribute_not_exists(${field(f)})`),
          ...Object.entries(op.equals ?? {}).map(
            ([f, v]) => `${field(f)} = ${value(v)}`,
          ),
        ];
        let expression = ["SET", "ADD"]
          .map((verb) => {
            const list = Object.entries(
              verb === "SET" ? (op.set ?? {}) : (op.add ?? {}),
            ).map(
              ([f, v]) => field(f) + (verb === "SET" ? " = " : " ") + value(v),
            );
            return list.length ? verb + " " + list.join(", ") : "";
          })
          .filter(Boolean)
          .join(" ");
        if (op.unset?.length)
          expression += " REMOVE " + op.unset.map(field).join(", ");
        const base = {
          TableName: table,
          ...(conditions.length
            ? { ConditionExpression: conditions.join(" AND ") }
            : {}),
          ...(Object.keys(names).length
            ? { ExpressionAttributeNames: names }
            : {}),
          ...(Object.keys(values).length
            ? { ExpressionAttributeValues: values }
            : {}),
        };
        if (op.put) return { Put: { ...base, Item: op.put } };
        const Key = { pk: op.pk, sk: op.sk };
        return op.remove
          ? { Delete: { ...base, Key } }
          : { Update: { ...base, Key, UpdateExpression: expression } };
      });
      for (let attempt = 0; ; attempt++)
        try {
          await client.send(new TransactWriteCommand({ TransactItems }));
          return true;
        } catch (error) {
          if (
            attempt < 4 &&
            error.CancellationReasons?.some(
              (r) => r.Code === "TransactionConflict",
            )
          ) {
            await new Promise((resolve) =>
              setTimeout(resolve, Math.random() * 25 * 2 ** attempt),
            );
            continue;
          }
          if (
            lost(error) &&
            error.CancellationReasons?.some(
              (r) => r.Code === "ConditionalCheckFailed",
            )
          )
            return false;
          throw error;
        }
    },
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
    async put(
      item,
      { ifAbsent = false, ifPresent = false, guard = null } = {},
    ) {
      if (guard)
        return this.atomic([
          guard,
          { put: item, absent: ifAbsent, present: ifPresent },
        ]);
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
    async query(pk, prefix = "") {
      const out = [];
      let start;
      do {
        const page = await client.send(
          new QueryCommand({
            TableName: table,
            KeyConditionExpression: prefix
              ? "pk = :pk AND sk BETWEEN :lo AND :hi"
              : "pk = :pk",
            ExpressionAttributeValues: {
              ":pk": pk,
              ...(prefix ? { ":lo": prefix, ":hi": prefix + LAST } : {}),
            },
            ConsistentRead: true,
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        );
        out.push(...(page.Items ?? []));
        start = page.LastEvaluatedKey;
      } while (start);
      return out.filter((x) => alive(x, seconds()));
    },
    // sk BETWEEN the prefix and `before` (or the prefix's last possible key), the
    // highest first; `before` itself, which BETWEEN takes in, is left out
    async page(pk, prefix, { before = null, limit = 20 } = {}) {
      const out = [];
      let start;
      do {
        const page = await client.send(
          new QueryCommand({
            TableName: table,
            KeyConditionExpression: "pk = :pk AND sk BETWEEN :lo AND :hi",
            ExpressionAttributeValues: {
              ":pk": pk,
              ":lo": prefix,
              ":hi": before ?? prefix + LAST,
            },
            ScanIndexForward: false,
            Limit: limit + 1,
            ConsistentRead: true,
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        );
        for (const x of page.Items ?? [])
          if (x.sk !== before && alive(x, seconds())) out.push(x);
        start = page.LastEvaluatedKey;
      } while (start && out.length < limit);
      return out.slice(0, limit);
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
    async tally(
      pk,
      sk,
      { add = {}, set = {} } = {},
      { ifPresent = false, atLeast = {} } = {},
    ) {
      const names = {};
      const values = {};
      const adds = Object.entries(add).map(([f, n], i) => {
        names[`#a${i}`] = f;
        values[`:a${i}`] = n;
        return `#a${i} :a${i}`;
      });
      const sets = Object.entries(set).map(([f, v], i) => {
        names[`#s${i}`] = f;
        values[`:s${i}`] = v;
        return `#s${i} = :s${i}`;
      });
      const parts = [
        ...(adds.length ? [`ADD ${adds.join(", ")}`] : []),
        ...(sets.length ? [`SET ${sets.join(", ")}`] : []),
      ];
      if (!parts.length) return true;
      const conditions = Object.entries(atLeast).map(([f, n], i) => {
        names[`#l${i}`] = f;
        values[`:l${i}`] = n;
        return `#l${i} >= :l${i}`;
      });
      if (ifPresent) {
        names["#exp"] = "exp";
        values[":now"] = seconds();
        conditions.unshift(`(${LIVE})`);
      }
      try {
        await client.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
            UpdateExpression: parts.join(" "),
            ...(conditions.length
              ? { ConditionExpression: conditions.join(" AND ") }
              : {}),
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    async claim(pk, sk, field, notAfter, value) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
            UpdateExpression: "SET #f = :v",
            ConditionExpression: `${LIVE} AND (attribute_not_exists(#f) OR #f <= :before)`,
            ExpressionAttributeNames: { "#f": field, "#exp": "exp" },
            ExpressionAttributeValues: {
              ":v": value,
              ":before": notAfter,
              ":now": seconds(),
            },
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    async takePlace({ mark, line, cap, award, guard }) {
      return this.atomic([
        ...(guard ? [guard] : []),
        { put: mark, absent: true },
        { ...line, below: { n: cap }, add: { n: 1 } },
        { put: award, absent: true },
      ]);
    },
    async countOnce(mark, counter) {
      const live = { "#exp": "exp" };
      const now = { ":now": seconds() };
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: table,
                  Key: { pk: mark.pk, sk: mark.sk },
                  UpdateExpression: "SET #f = :yes",
                  ConditionExpression: `${LIVE} AND attribute_not_exists(#f)`,
                  ExpressionAttributeNames: { ...live, "#f": mark.flag },
                  ExpressionAttributeValues: { ...now, ":yes": true },
                },
              },
              {
                Update: {
                  TableName: table,
                  Key: { pk: counter.pk, sk: counter.sk },
                  UpdateExpression: "ADD #f :one",
                  ConditionExpression: LIVE,
                  ExpressionAttributeNames: { ...live, "#f": counter.field },
                  ExpressionAttributeValues: { ...now, ":one": 1 },
                },
              },
            ],
          }),
        );
        return true;
      } catch (error) {
        if (lost(error)) return false;
        throw error;
      }
    },
    async edit(
      pk,
      sk,
      { set = {}, unset = [] } = {},
      { equals = {}, missing = [], ifPresent = false } = {},
    ) {
      const names = {};
      const values = {};
      const sets = Object.entries(set).map(([f, v], i) => {
        names[`#s${i}`] = f;
        values[`:s${i}`] = v;
        return `#s${i} = :s${i}`;
      });
      const removes = unset.map((f, i) => {
        names[`#r${i}`] = f;
        return `#r${i}`;
      });
      const conditions = [
        ...Object.entries(equals).map(([f, v], i) => {
          names[`#e${i}`] = f;
          values[`:e${i}`] = v;
          return `#e${i} = :e${i}`;
        }),
        ...missing.map((f, i) => {
          names[`#m${i}`] = f;
          return `attribute_not_exists(#m${i})`;
        }),
      ];
      if (ifPresent) {
        conditions.push(LIVE);
        names["#exp"] = "exp";
        values[":now"] = seconds();
      }
      const parts = [
        ...(sets.length ? [`SET ${sets.join(", ")}`] : []),
        ...(removes.length ? [`REMOVE ${removes.join(", ")}`] : []),
      ];
      try {
        const out = await client.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
            UpdateExpression: parts.join(" "),
            ...(conditions.length
              ? { ConditionExpression: conditions.join(" AND ") }
              : {}),
            ExpressionAttributeNames: names,
            ...(Object.keys(values).length
              ? { ExpressionAttributeValues: values }
              : {}),
            ReturnValues: "ALL_OLD",
          }),
        );
        return { old: out.Attributes ?? null };
      } catch (error) {
        if (lost(error)) return null;
        throw error;
      }
    },
  };
}
