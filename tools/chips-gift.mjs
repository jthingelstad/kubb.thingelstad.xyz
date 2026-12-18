// A gift of chips (and an emote) for one account, and a count of who received a gift
// (API.md "Gifts"). A gift for every account is a config entry in src/chips/chips.json,
// merged and deployed; this tool is for one player (support, or a few people).
//
//   node tools/chips-gift.mjs --tag <TAG> --id <slug> --chips <n> [--emote <id>] \
//     --title "<words>" --message "<words>" [--from <ISO>] [--until <ISO>]
//                                   a dry run: finds the account by its player tag,
//                                   checks the gift and prints what would be written
//   ... --apply                     writes it (acct#<id> / gift#<slug>); the account
//                                   receives it the next time its chips settle
//   node tools/chips-gift.mjs --report <giftId>
//                                   how many accounts received that gift, and how many
//                                   have seen it (a read-only scan; counts only)
//
// Run as AWS_PROFILE=cloud-engineer. It never prints an address or an account id: the
// account is the tag you gave. The pure parts (planGift, writeGift, reportOf) are tested
// in tests/api/gifts.test.mjs.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { GIFT_ID, GOT, OWN, giftProblems } from "../backend/api/gifts.mjs";
import { openGate } from "../backend/api/social-writes.mjs";
import { tagOf } from "../backend/api/tags.mjs";
import RULES from "../src/chips/chips.json" with { type: "json" };

// The gift for the account a tag names, checked: { ok: true, tag, gift, row } or
// { ok: false, why }. `row` is the account's gift row as it would be written.
export async function planGift({
  store,
  tags,
  tag,
  gift,
  config = RULES.gifts ?? [],
  now = Date.now,
}) {
  const t = tagOf(tag);
  if (!t) return { ok: false, why: "That is not a player tag." };
  const problems = giftProblems(gift, { own: true });
  if (problems.length) return { ok: false, why: problems.join("; ") };
  if (config.some((g) => g?.id === gift.id))
    return { ok: false, why: `${gift.id} is a config gift's id.` };
  const target = await tags.resolve(t);
  if (target?.kind !== "player" || typeof target.acct !== "string")
    return { ok: false, why: `${t} is no player's tag.` };
  const pk = `acct#${target.acct}`;
  if (await store.get(pk, `${OWN}${gift.id}`))
    return { ok: false, why: `${t} has a gift ${gift.id} already.` };
  if (await store.get(pk, `${GOT}${gift.id}`))
    return { ok: false, why: `${t} received a gift ${gift.id} already.` };
  return {
    ok: true,
    tag: t,
    gift,
    row: { pk, sk: `${OWN}${gift.id}`, ...gift, made: now() },
  };
}

// The planned row written where absent, on an account that is not going: true when it was.
export const writeGift = (store, plan) =>
  store.atomic([
    openGate(plan.row.pk.slice("acct#".length)),
    { put: plan.row, absent: true },
  ]);

// The counts for a gift over the accounts table's rows: { accounts, received, seen,
// chips }, never who.
export async function reportOf(rows, giftId) {
  const out = { accounts: 0, received: 0, seen: 0, chips: 0 };
  for await (const r of rows) {
    if (typeof r?.pk !== "string" || !r.pk.startsWith("acct#")) continue;
    if (r.sk === "email") out.accounts++;
    if (r.sk === `${GOT}${giftId}`) {
      out.received++;
      if (r.seen !== undefined && r.seen !== null) out.seen++;
      if (Number.isSafeInteger(r.chips)) out.chips += r.chips;
    }
  }
  return out;
}

// The command line's words: { flag: value } and the bare flags.
export function argsOf(argv) {
  const out = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") out.apply = true;
    else if (a.startsWith("--")) out[a.slice(2)] = argv[++i];
  }
  return out;
}

// The gift the words describe (numbers as numbers, absent fields left out).
export function giftOf(args) {
  const gift = {
    id: args.id,
    chips: args.chips === undefined ? 0 : Number(args.chips),
    title: args.title,
    message: args.message,
  };
  if (args.emote !== undefined) gift.emote = args.emote;
  if (args.from !== undefined) gift.from = args.from;
  if (args.until !== undefined) gift.until = args.until;
  return gift;
}

async function* scan(client, ScanCommand, table, giftId) {
  let ExclusiveStartKey;
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: "pk, sk, #seen, chips",
        FilterExpression: "sk = :email OR sk = :got",
        ExpressionAttributeNames: { "#seen": "seen" },
        ExpressionAttributeValues: {
          ":email": "email",
          ":got": `${GOT}${giftId}`,
        },
        ExclusiveStartKey,
      }),
    );
    yield* page.Items ?? [];
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
}

async function main(argv) {
  const args = argsOf(argv);
  if (args.report !== undefined && !GIFT_ID.test(args.report ?? ""))
    throw new Error("--report takes a gift's id");
  if (args.report === undefined && !args.tag)
    throw new Error("Give --tag <TAG> and the gift, or --report <giftId>.");
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, ScanCommand } =
    await import("@aws-sdk/lib-dynamodb");
  const { STSClient, GetCallerIdentityCommand } =
    await import("@aws-sdk/client-sts");
  const { dynamoAccountsStore } =
    await import("../backend/api/accounts-store.mjs");
  const { createTags } = await import("../backend/api/tags.mjs");
  const config = JSON.parse(await fs.readFile("infra/deployment.json", "utf8"));
  const settings = { region: config.region, maxAttempts: 5 };
  const identity = await new STSClient(settings).send(
    new GetCallerIdentityCommand({}),
  );
  if (identity.Account !== config.account)
    throw new Error(`Unexpected AWS account ${identity.Account}`);
  const table = "throwing-wood-accounts";
  const client = DynamoDBDocumentClient.from(new DynamoDBClient(settings));

  if (args.report !== undefined) {
    const r = await reportOf(
      scan(client, ScanCommand, table, args.report),
      args.report,
    );
    console.log(
      `${args.report}: ${r.received} of ${r.accounts} accounts received it ` +
        `(${r.chips} chips), ${r.seen} have seen it`,
    );
    return;
  }

  const store = dynamoAccountsStore({ client, table });
  const plan = await planGift({
    store,
    tags: createTags({ store }),
    tag: args.tag,
    gift: giftOf(args),
  });
  if (!plan.ok) throw new Error(plan.why);
  const { pk: _pk, ...shown } = plan.row;
  console.log(`For ${plan.tag}:`, JSON.stringify(shown, null, 2));
  if (!args.apply) {
    console.log("Dry run: nothing written. Add --apply to write it.");
    return;
  }
  if (!(await writeGift(store, plan)))
    throw new Error(
      "Not written: the gift is there already, or the account went.",
    );
  console.log("Written. It is paid the next time the account's chips settle.");
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
