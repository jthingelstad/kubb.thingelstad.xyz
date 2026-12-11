// The pages function's entry, on Lambda Web Functions and on this Mac alike: an
// ordinary Node HTTP server on AWS_LAMBDA_HTTP_ENDPOINT (127.0.0.1:8789 locally).
//
//   TABLE           the pitches table (stack throwing-wood-pitches), read with GetItem only
//   ACCOUNTS_TABLE  the accounts table, where a pitch's record (sk "place") lives: its
//                   name, tag, scene and fading; GetItem only, pitch#* keys only
//   SITE    the site it serves pages for (https://throwingwood.com)
//
// tools/pages-bundle.mjs packages this with resvg's WebAssembly and the display
// face beside it.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { pitchLoader } from "./pitch.mjs";
import { renderer } from "./render.mjs";
import { createPages, siteBase } from "./server.mjs";

const site = (process.env.SITE || "https://throwingwood.com").replace(
  /\/$/,
  "",
);
const table = process.env.TABLE;
if (!table) throw new Error("TABLE is not set");
const accounts = process.env.ACCOUNTS_TABLE || null;
const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// One item's fields the preview needs, nothing else, from one table.
async function get(tableName, key, fields) {
  const { Item } = await client.send(
    new GetCommand({
      TableName: tableName,
      Key: key,
      ProjectionExpression: fields.map((_, i) => `#f${i}`).join(", "),
      ExpressionAttributeNames: Object.fromEntries(
        fields.map((f, i) => [`#f${i}`, f]),
      ),
    }),
  );
  return Item;
}
const load = pitchLoader({ get, table, accounts });

// Beside this file in the package; from node_modules when run from the repository.
async function asset(name, fallback) {
  try {
    return await fs.readFile(new URL(`./${name}`, import.meta.url));
  } catch {
    return fs.readFile(createRequire(import.meta.url).resolve(fallback));
  }
}
const render = renderer({
  wasm: await asset("resvg.wasm", "@resvg/resvg-wasm/index_bg.wasm"),
  font: await fs.readFile(
    new URL("./LondrinaSolid-Black.ttf", import.meta.url),
  ),
});

const handle = createPages({
  load,
  base: siteBase({ site }),
  render,
  site,
  log: (entry) => console.log(JSON.stringify(entry)),
});

const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT || "127.0.0.1:8789";
const match = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(endpoint);
if (!match) throw new Error(`Invalid AWS_LAMBDA_HTTP_ENDPOINT: ${endpoint}`);
const server = createServer({ requestTimeout: 15_000 }, (req, res) => {
  handle(req, res).catch((error) => {
    console.log(JSON.stringify({ event: "failed", error: String(error) }));
    if (!res.headersSent) res.writeHead(502, { "cache-control": "no-store" });
    res.end();
  });
});
server.keepAliveTimeout = 65_000;
server.listen(Number(match[2]), match[1].replace(/^\[|\]$/g, ""), () =>
  console.log(JSON.stringify({ event: "listening", endpoint })),
);

const stop = () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
