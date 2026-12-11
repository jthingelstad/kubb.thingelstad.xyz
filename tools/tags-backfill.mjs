// Tags for what was made before tags (API.md "Tags"): every account, every lasting pitch
// record, every game kept on a pitch and every signed-in player's kept device match gets
// its tag, once. Run after the api with tags is live; running it again gives nothing new
// (each thing that has a tag keeps it).
//
//   node tools/tags-backfill.mjs            a dry run: reads both tables, writes nothing,
//                                           and prints how many of each would get a tag
//   node tools/tags-backfill.mjs --write    gives them their tags
//
// Run as the cloud-engineer identity. It scans the accounts table and the pitches table
// (keys and a few small fields only, never a replay's data), one page at a time.
//
// The pure part (backfillTags) is tested in tests/api/tags-backfill.test.mjs.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isRecord } from "../backend/api/social.mjs";
import {
  createTags,
  deviceGameTarget,
  ownRow,
  pitchGameTarget,
  pitchTarget,
  playerTarget,
} from "../backend/api/tags.mjs";

const GAME = /^game#\d+$/;
const DEVICE = "match#device#";

// The things a row of either table says should have a tag, as tag targets.
export function targetsOf(row, nowSeconds) {
  const { pk, sk } = row;
  if (typeof pk !== "string" || typeof sk !== "string") return [];
  if (Number.isFinite(row.exp) && row.exp <= nowSeconds) return [];
  if (pk.startsWith("acct#")) {
    const acct = pk.slice("acct#".length);
    if (sk === "email") return [playerTarget(acct)];
    if (sk.startsWith(DEVICE))
      return [deviceGameTarget(acct, sk.slice(DEVICE.length))];
    return [];
  }
  if (pk.startsWith("pitch#")) {
    const code = pk.slice("pitch#".length);
    // the accounts table's pitch record, a Quick Pitch's too (2026-12-10: a pitch with
    // no name goes by its tag)
    if (sk === "place") return isRecord(row) ? [pitchTarget(code)] : [];
    // the pitches table's kept games: each game item, and the pitch's replay (a shared
    // match has only that)
    if (
      (GAME.test(sk) || sk === "replay") &&
      Number.isSafeInteger(row.made) &&
      Number.isSafeInteger(row.n)
    )
      return [pitchGameTarget(code, row.made, row.n)];
  }
  return [];
}

const KIND = (t) =>
  t.kind === "player"
    ? "players"
    : t.kind === "pitch"
      ? "pitches"
      : typeof t.mk === "string"
        ? "deviceGames"
        : "pitchGames";

// rows: an async iterable of both tables' rows. Answers the counts by kind: `had` a tag
// already, `given` one now (or, on a dry run, would be), and `failed`. A pitch record's
// tag is kept on the record too (`store`, the accounts table: its `tag`, which the link
// previews read), written where it is missing or differs.
export async function backfillTags({
  rows,
  tags,
  store = null,
  write = false,
  now = Date.now,
  log = () => {},
}) {
  const counts = {};
  for (const k of ["players", "pitches", "pitchGames", "deviceGames"])
    counts[k] = { had: 0, given: 0, failed: 0 };
  const seen = new Set();
  const nowSeconds = Math.floor(now() / 1000);
  for await (const row of rows)
    for (const target of targetsOf(row, nowSeconds)) {
      const own = ownRow(target);
      const key = `${own.pk} ${own.sk}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const c = counts[KIND(target)];
      try {
        let tag = await tags.tagFor(target);
        if (tag) c.had++;
        else {
          if (write) tag = await tags.assign(target);
          c.given++;
        }
        if (
          write &&
          store &&
          tag &&
          row.sk === "place" &&
          row.pk.startsWith("pitch#") &&
          row.tag !== tag
        )
          // only onto the record that is there (never making one)
          await store.edit(
            row.pk,
            "place",
            { set: { tag } },
            { equals: { sk: "place" } },
          );
      } catch (error) {
        c.failed++;
        log(`${KIND(target)}: ${error.message}`);
      }
    }
  return counts;
}

const ROW_FIELDS = [
  "pk",
  "sk",
  "exp",
  "name",
  "made",
  "maker",
  "quick",
  "n",
  "tag",
];

async function* scan(client, ScanCommand, table) {
  let ExclusiveStartKey;
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: ROW_FIELDS.map((_, i) => `#f${i}`).join(", "),
        ExpressionAttributeNames: Object.fromEntries(
          ROW_FIELDS.map((f, i) => [`#f${i}`, f]),
        ),
        ExclusiveStartKey,
      }),
    );
    yield* page.Items ?? [];
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
}

async function main(argv) {
  const write = argv.includes("--write");
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, ScanCommand } =
    await import("@aws-sdk/lib-dynamodb");
  const { STSClient, GetCallerIdentityCommand } =
    await import("@aws-sdk/client-sts");
  const { dynamoAccountsStore } =
    await import("../backend/api/accounts-store.mjs");
  const config = JSON.parse(await fs.readFile("infra/deployment.json", "utf8"));
  const settings = { region: config.region, maxAttempts: 5 };
  const identity = await new STSClient(settings).send(
    new GetCallerIdentityCommand({}),
  );
  if (identity.Account !== config.account)
    throw new Error(`Unexpected AWS account ${identity.Account}`);
  const pitchesTable = config.pitches?.tableName;
  if (!pitchesTable)
    throw new Error("infra/deployment.json names no pitches table");
  const accountsTable = "throwing-wood-accounts";
  const client = DynamoDBDocumentClient.from(new DynamoDBClient(settings));
  const store = dynamoAccountsStore({ client, table: accountsTable });
  const tags = createTags({ store });
  async function* rows() {
    yield* scan(client, ScanCommand, accountsTable);
    yield* scan(client, ScanCommand, pitchesTable);
  }
  const counts = await backfillTags({
    rows: rows(),
    tags,
    store,
    write,
    log: (line) => console.error(line),
  });
  console.log(write ? "Written:" : "Dry run (nothing written):");
  for (const [kind, c] of Object.entries(counts))
    console.log(
      `  ${kind}: ${c.had} had a tag, ${c.given} ${write ? "given one" : "would get one"}, ${c.failed} failed`,
    );
  if (Object.values(counts).some((c) => c.failed)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
