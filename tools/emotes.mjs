#!/usr/bin/env node
// The emote animations and sounds live in the site bucket, not in git (docs/EMOTES.md
// "Where the art lives"). The catalog, the sound index, stills, bubbles and button are
// in git and go out with the site's deploy; the animations (about 1.5 MB each) and the
// sounds (WAVs, about 240 KB each) go out with this tool, by their content-addressed
// names, before a catalog or sound index that names them is merged.
//
//   node tools/emotes.mjs check     every animation and sound named is live (reads only)
//   node tools/emotes.mjs pull      fetch the missing ones from the live site, for local play
//   node tools/emotes.mjs publish   upload the missing ones to the site bucket (cloud-engineer)
//
// Nothing is ever deleted: an older catalog's files stay for the clients that hold it.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { prepareObject } from "./delivery-plan.mjs";

export const ART = "public/art/emotes";
export const LIVE = "https://throwingwood.com/art/emotes/";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The animations a catalog names: [{ id, file, key, sha256 }], file relative to ART.
export function animations(catalog) {
  return catalog.emotes.map((e) => {
    if (!/^animations\/[a-z0-9-]+\.[0-9a-f]{12}\.png$/.test(e.asset))
      throw new Error(
        `${e.id}: asset ${e.asset} is not a content-addressed animation`,
      );
    if (!e.sha256.startsWith(e.asset.split(".").at(-2)))
      throw new Error(`${e.id}: asset name does not match its sha256`);
    return {
      id: e.id,
      file: e.asset,
      key: `art/emotes/${e.asset}`,
      sha256: e.sha256,
    };
  });
}

export const SOUND_SCHEMA = 1;
const SOUND_ASSET = /^sounds\/[a-z0-9-]+\.[0-9a-f]{12}\.wav$/;

// The sounds a sound index names, checked against the catalog as every client checks
// them (art/emotes/README.md "Emote sound standard"): the index is for this catalog
// revision, each id is the catalog's, each sound was made for the animation the catalog
// names now, and each file is content-addressed by its sha256. [{ id, file, key, sha256 }]
export function sounds(index, catalog) {
  if (index?.schemaVersion !== SOUND_SCHEMA)
    throw new Error(`sound index: schemaVersion ${index?.schemaVersion}`);
  if (index.catalogRevision !== catalog.catalogRevision)
    throw new Error(
      `sound index: catalogRevision ${index.catalogRevision} is not the catalog's ${catalog.catalogRevision}`,
    );
  const byId = new Map(catalog.emotes.map((e) => [e.id, e]));
  return Object.entries(index.emotes ?? {}).map(([id, s]) => {
    const e = byId.get(id);
    if (!e) throw new Error(`sound index: ${id} is not in the catalog`);
    if (s.animationRevision !== e.revision)
      throw new Error(
        `${id}: the sound was made for animation ${s.animationRevision}, the catalog's is ${e.revision}`,
      );
    if (!SOUND_ASSET.test(s.asset ?? ""))
      throw new Error(
        `${id}: asset ${s.asset} is not a content-addressed sound`,
      );
    if (
      !/^[0-9a-f]{64}$/.test(s.sha256 ?? "") ||
      !s.sha256.startsWith(s.asset.split(".").at(-2))
    )
      throw new Error(`${id}: asset name does not match its sha256`);
    return {
      id,
      file: s.asset,
      key: `art/emotes/${s.asset}`,
      sha256: s.sha256,
    };
  });
}

// Everything in a folder's art/emotes (public/ or a built dist/) that lives in the bucket
// rather than in git: the catalog's animations, then the sound index's sounds. [] with
// no catalog; the animations alone with no sound index.
export async function deliveries(dir = ART) {
  let catalog;
  try {
    catalog = JSON.parse(
      await fs.readFile(path.join(dir, "catalog.json"), "utf8"),
    );
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let index = null;
  try {
    index = JSON.parse(
      await fs.readFile(path.join(dir, "sound-index.json"), "utf8"),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return [...animations(catalog), ...(index ? sounds(index, catalog) : [])];
}

// A deploy goes out only once every file its catalog and sound index name is published:
// has(item) says whether it is (in the bucket, or going up with this deploy). Throws for
// the first that is not, naming it.
export async function refuseUnpublished(items, has) {
  for (const item of items)
    if (!(await has(item)))
      throw new Error(
        `${item.key} is not published: run node tools/emotes.mjs publish first`,
      );
}

async function localBytes(item, dir = ART) {
  try {
    const bytes = await fs.readFile(path.join(dir, item.file));
    return sha256(bytes) === item.sha256 ? bytes : null;
  } catch {
    return null;
  }
}

async function check(list) {
  let missing = 0;
  for (const item of list) {
    const res = await fetch(LIVE + item.file, { method: "HEAD" });
    if (!res.ok) {
      missing++;
      console.log(`missing ${item.file} (${res.status})`);
    }
  }
  console.log(`${list.length - missing} of ${list.length} files are live`);
  return missing === 0;
}

async function pull(list) {
  for (const dir of new Set(list.map((item) => path.dirname(item.file))))
    await fs.mkdir(path.join(ART, dir), { recursive: true });
  let fetched = 0;
  for (const item of list) {
    if (await localBytes(item)) continue;
    const res = await fetch(LIVE + item.file);
    if (!res.ok) throw new Error(`${item.file}: ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (sha256(bytes) !== item.sha256)
      throw new Error(`${item.file}: the live file does not match the catalog`);
    await fs.writeFile(path.join(ART, item.file), bytes);
    fetched++;
  }
  console.log(`fetched ${fetched}, ${list.length - fetched} already here`);
}

async function publish(list) {
  const { S3Client, HeadObjectCommand, PutObjectCommand } =
    await import("@aws-sdk/client-s3");
  const { STSClient, GetCallerIdentityCommand } =
    await import("@aws-sdk/client-sts");
  const config = JSON.parse(await fs.readFile("infra/deployment.json", "utf8"));
  const settings = { region: config.region, maxAttempts: 5 };
  const identity = await new STSClient(settings).send(
    new GetCallerIdentityCommand({}),
  );
  if (identity.Account !== config.account)
    throw new Error("Unexpected AWS account");
  if (!identity.Arn.includes(":assumed-role/ProjectsCloudEngineer/"))
    throw new Error("Emotes are published as the cloud-engineer identity");
  const s3 = new S3Client(settings);
  let uploaded = 0;
  for (const item of list) {
    try {
      const head = await s3.send(
        new HeadObjectCommand({ Bucket: config.siteBucket, Key: item.key }),
      );
      if (head.Metadata?.sha256 === item.sha256) continue;
    } catch (error) {
      if (error.$metadata?.httpStatusCode !== 404) throw error;
    }
    const bytes = await localBytes(item);
    if (!bytes)
      throw new Error(
        `${item.file} is not here or does not match the catalog: build it first (art/emotes/tools/build.mjs, build-sounds.mjs)`,
      );
    await s3.send(
      new PutObjectCommand({
        Bucket: config.siteBucket,
        Key: item.key,
        ...prepareObject(item.key, bytes),
      }),
    );
    uploaded++;
    console.log(`uploaded ${item.file}`);
  }
  console.log(`uploaded ${uploaded}, ${list.length - uploaded} already live`);
}

const isMain =
  process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]));
if (isMain) {
  const verb = process.argv[2];
  const list = await deliveries(ART);
  if (verb === "check") process.exitCode = (await check(list)) ? 0 : 1;
  else if (verb === "pull") await pull(list);
  else if (verb === "publish") await publish(list);
  else {
    console.error("usage: node tools/emotes.mjs check|pull|publish");
    process.exitCode = 2;
  }
}
