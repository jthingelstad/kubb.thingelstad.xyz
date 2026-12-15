// How fast the api answers, from its logs: read-only Logs Insights queries on the api's
// log group (/aws/lambda/throwing-wood-api, where both api functions and the Web
// Function write). Run as the cloud-engineer identity; it starts queries and reads
// their results, nothing else.
//
//   node tools/api-latency.mjs [--since <ISO time>] [--until <ISO time>] [--hours 24]
//                              [--group /aws/lambda/throwing-wood-api] [--json]
//
// It prints, for the window:
//   - each route's requests and their time inside the api (the `request` line's `ms`,
//     API.md "Logs"): count, p50, p95, max;
//   - for the Lambda functions (throwing-wood-api, throwing-wood-site-api): invocations,
//     cold starts, init time (p50, p95, max), and what the first request in a cold
//     environment took in all (init plus its own time);
//   - for the Web Function (platform.initReport and platform.invokeSummary): environments
//     started, their init time and the requests they served.
// Kept so the numbers can be taken again after a change (API.md "Logs").
import {
  CloudWatchLogsClient,
  GetQueryResultsCommand,
  StartQueryCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const GROUP = "/aws/lambda/throwing-wood-api";

// The queries, by name. Each is one Logs Insights query over the window.
export const QUERIES = {
  // every request's route and time inside the api, from core.mjs's `request` line
  routes: `filter message.event = "request"
| stats count(*) as n, pct(message.ms, 50) as p50, pct(message.ms, 95) as p95, max(message.ms) as max by message.route as route
| sort n desc`,
  // which function each Lambda environment (log stream) belongs to
  streams: `filter type = "platform.initStart"
| stats count(*) as n by @logStream as stream, record.functionName as fn`,
  // each Lambda environment's invocations and init time (platform.report, JSON logs)
  reports: `filter type = "platform.report"
| stats count(*) as invocations, max(record.metrics.initDurationMs) as init by @logStream as stream`,
  // each environment's first request: what a cold start's player waited for, with init
  first: `filter message.event = "request"
| stats earliest(message.ms) as ms, earliest(message.route) as route by @logStream as stream`,
  // the Web Function: environments started and their init time
  webInit: `filter type = "platform.initReport"
| stats count(*) as n, pct(record.metrics.totalDurationMs, 50) as p50, pct(record.metrics.totalDurationMs, 95) as p95, max(record.metrics.totalDurationMs) as max`,
  // the Web Function: requests served, environments seen, most at once
  webServe: `filter type = "platform.invokeSummary"
| stats sum(record.requests) as requests, count_distinct(record.instanceId) as environments, max(record.concurrentRequests) as concurrent, max(record.maxMemoryUsageMb) as memory`,
};

// Logs Insights rows ([{ field, value }]) as plain objects, numbers where they are.
export function rowsOf(results = []) {
  return results.map((row) =>
    Object.fromEntries(
      row
        .filter((c) => c.field !== "@ptr")
        .map(({ field, value }) => [
          field,
          value !== "" && value != null && Number.isFinite(Number(value))
            ? Number(value)
            : value,
        ]),
    ),
  );
}

// The p-th percentile (0-100) of numbers, nearest rank; null for none.
export function percentile(values, p) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return null;
  const rank = Math.ceil((p / 100) * list.length);
  return list[Math.min(list.length, Math.max(1, rank)) - 1];
}

const round = (x) => (Number.isFinite(x) ? Math.round(x) : null);

// The per-function summary from the per-stream rows: streams (stream -> fn), reports
// (stream -> invocations, init) and first (stream -> first request's ms and route).
export function functionSummary({ streams, reports, first }) {
  const fnOf = new Map(streams.map((r) => [r.stream, r.fn]));
  const firstOf = new Map(first.map((r) => [r.stream, r]));
  const by = new Map();
  for (const r of reports) {
    const fn = fnOf.get(r.stream) ?? "unknown (started before the window)";
    const s = by.get(fn) ?? { invocations: 0, inits: [], coldRequests: [] };
    s.invocations += r.invocations || 0;
    if (Number.isFinite(r.init) && r.init > 0) {
      s.inits.push(r.init);
      const f = firstOf.get(r.stream);
      if (f && Number.isFinite(f.ms)) s.coldRequests.push(r.init + f.ms);
    }
    by.set(fn, s);
  }
  return [...by]
    .map(([fn, s]) => ({
      function: fn,
      invocations: s.invocations,
      coldStarts: s.inits.length,
      initMs: {
        p50: round(percentile(s.inits, 50)),
        p95: round(percentile(s.inits, 95)),
        max: round(percentile(s.inits, 100)),
      },
      coldRequestMs: {
        p50: round(percentile(s.coldRequests, 50)),
        p95: round(percentile(s.coldRequests, 95)),
        max: round(percentile(s.coldRequests, 100)),
      },
    }))
    .sort((a, b) => b.invocations - a.invocations);
}

async function runQuery(client, { group, query, start, end }) {
  const { queryId } = await client.send(
    new StartQueryCommand({
      logGroupName: group,
      queryString: query,
      startTime: Math.floor(start / 1000),
      endTime: Math.ceil(end / 1000),
      limit: 10_000,
    }),
  );
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    const out = await client.send(new GetQueryResultsCommand({ queryId }));
    if (out.status === "Complete") return rowsOf(out.results);
    if (["Failed", "Cancelled", "Timeout", "Unknown"].includes(out.status))
      throw new Error(`query ${out.status}: ${query.split("\n")[0]}`);
  }
}

function argsOf(argv) {
  const args = { hours: 24, group: GROUP, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") args.json = true;
    else if (["--since", "--until", "--hours", "--group"].includes(a))
      args[a.slice(2)] = argv[++i];
    else throw new Error(`Unknown option: ${a}`);
  }
  const end = args.until ? Date.parse(args.until) : Date.now();
  const start = args.since
    ? Date.parse(args.since)
    : end - Number(args.hours) * 3_600_000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
    throw new Error("Give a window: --since before --until, or --hours");
  return { ...args, start, end };
}

async function main(argv) {
  const { start, end, group, json } = argsOf(argv);
  const config = JSON.parse(
    await fs.readFile(
      new URL("../infra/deployment.json", import.meta.url),
      "utf8",
    ),
  );
  const client = new CloudWatchLogsClient({ region: config.region });
  const ask = (query, from = start) =>
    runQuery(client, { group, query, start: from, end });
  // an environment may have started up to a day before the window: look back for it
  const [routes, streams, reports, first, webInit, webServe] =
    await Promise.all([
      ask(QUERIES.routes),
      ask(QUERIES.streams, start - 86_400_000),
      ask(QUERIES.reports),
      ask(QUERIES.first),
      ask(QUERIES.webInit),
      ask(QUERIES.webServe),
    ]);
  const out = {
    window: {
      since: new Date(start).toISOString(),
      until: new Date(end).toISOString(),
    },
    routes,
    functions: functionSummary({ streams, reports, first }),
    webFunction: { init: webInit[0] ?? null, serve: webServe[0] ?? null },
  };
  if (json) return console.log(JSON.stringify(out, null, 2));
  console.log(`${out.window.since} to ${out.window.until} (UTC), ${group}`);
  console.log("\nRoutes (ms inside the api)");
  for (const r of routes)
    console.log(
      `  ${String(r.route).padEnd(24)} ${String(r.n).padStart(6)}  p50 ${round(r.p50)}  p95 ${round(r.p95)}  max ${round(r.max)}`,
    );
  console.log("\nLambda functions");
  for (const f of out.functions)
    console.log(
      `  ${f.function}: ${f.invocations} invocations, ${f.coldStarts} cold starts; init p50 ${f.initMs.p50} p95 ${f.initMs.p95} max ${f.initMs.max}; cold request p50 ${f.coldRequestMs.p50} p95 ${f.coldRequestMs.p95} max ${f.coldRequestMs.max}`,
    );
  console.log("\nWeb Function");
  console.log(`  init: ${JSON.stringify(out.webFunction.init)}`);
  console.log(`  serve: ${JSON.stringify(out.webFunction.serve)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
