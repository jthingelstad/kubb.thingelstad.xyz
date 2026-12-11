// The list index for pitches made before it (API.md "The list of pitches"): every lasting
// Open and Open nearby pitch record that has not been pulled up gets its `list#open` row.
// Run once after the api with the list is live; running it again writes the same rows.
// It only adds rows to the new `list#open` partition: it never changes a pitch's record
// or deletes anything.
//
//   node tools/list-backfill.mjs            a dry run: reads the accounts table, writes
//                                           nothing, and prints how many would be listed
//   node tools/list-backfill.mjs --write    writes the index rows
//
// Run as the cloud-engineer identity. It scans the accounts table for pitch records
// (`sk` "place"), one page at a time.
//
// The pure part (backfillList) is tested in tests/api/list-backfill.test.mjs.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { indexRow } from "../backend/api/pitch-list.mjs";
import { listedMode } from "../backend/api/social.mjs";
import { shownPitchName } from "../backend/pitch-shown.mjs";

// rows: an async iterable of the accounts table's pitch records. Answers the counts:
// `listed` (written, or on a dry run would be), `skipped` (Invite only, a Quick Pitch,
// a place from before 3.0 that is not listed, or pulled up) and `failed`.
export async function backfillList({
  rows,
  store,
  write = false,
  log = () => {},
}) {
  const counts = { listed: 0, skipped: 0, failed: 0 };
  for await (const row of rows) {
    if (
      typeof row?.pk !== "string" ||
      !row.pk.startsWith("pitch#") ||
      row.sk !== "place"
    )
      continue;
    const code = row.pk.slice("pitch#".length);
    const mode = listedMode(row);
    if (!mode || Number.isSafeInteger(row.faded)) {
      counts.skipped++;
      continue;
    }
    try {
      if (write)
        await store.put(
          indexRow(code, row, { shownName: shownPitchName, mode }),
        );
      counts.listed++;
    } catch (error) {
      counts.failed++;
      log(`${code.slice(0, 3)}…: ${error.message}`);
    }
  }
  return counts;
}

async function* scanPlaces(client, ScanCommand, table) {
  let ExclusiveStartKey;
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        FilterExpression: "#sk = :place",
        ExpressionAttributeNames: { "#sk": "sk" },
        ExpressionAttributeValues: { ":place": "place" },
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
  const table = "throwing-wood-accounts";
  const client = DynamoDBDocumentClient.from(new DynamoDBClient(settings));
  const store = dynamoAccountsStore({ client, table });
  const counts = await backfillList({
    rows: scanPlaces(client, ScanCommand, table),
    store,
    write,
    log: (line) => console.error(line),
  });
  console.log(write ? "Written:" : "Dry run (nothing written):");
  console.log(
    `  ${counts.listed} ${write ? "listed" : "would be listed"}, ${counts.skipped} not listed, ${counts.failed} failed`,
  );
  if (counts.failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
