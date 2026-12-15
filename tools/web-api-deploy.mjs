// A merge's deploy of the site api's Web Function code (throwing-wood-web-api), for
// tools/deploy.mjs. A Web Function's revision is immutable and names its package, so a
// new package is a new revision: the live one's settings (role, timeout, concurrency,
// environment, logging) copied with only the code changed, then the endpoint moved to
// it whole. Nothing else about the function changes here; its settings are the pitches
// stack's (infra/pitches.json), and an infra:apply from the same commit builds the same
// package (the same key), so the stack leaves the endpoint where the deploy put it.
//
// `client` is a LambdaWebClient (or a fake with `send`), `bundle` tools/api-bundle.mjs's
// bundleWebApi(), `putCode(key, zip)` uploads the package to the code bucket,
// `beforeChange()` runs once before anything is changed (deploy.mjs: is this still the
// head of main?).
import {
  CreateWebFunctionRevisionCommand,
  GetWebFunctionEndpointCommand,
  GetWebFunctionRevisionCommand,
  UpdateWebFunctionEndpointCommand,
} from "@aws-sdk/client-lambda-web";

export const ENDPOINT = "live";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Asks `get` every `everyMs` until `done(answer)`, at most `maxMs`.
async function until(get, done, { everyMs = 3000, maxMs = 300_000 } = {}) {
  const deadline = Date.now() + maxMs;
  for (;;) {
    const answer = await get();
    const verdict = done(answer);
    if (verdict === true) return answer;
    if (verdict instanceof Error) throw verdict;
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await sleep(everyMs);
  }
}

export async function deployWebApi({
  client,
  bundle,
  functionName,
  codeBucket,
  putCode,
  beforeChange = async () => {},
  endpointName = ENDPOINT,
  wait = {},
}) {
  const endpoint = await client.send(
    new GetWebFunctionEndpointCommand({ functionName, endpointName }),
  );
  const weights = endpoint.revisionWeights ?? [];
  if (weights.length !== 1)
    throw new Error(
      `${functionName}'s endpoint is split across ${weights.length} revisions: finish that in the pitches stack first`,
    );
  const live = await client.send(
    new GetWebFunctionRevisionCommand({
      functionName,
      revisionId: weights[0].revisionId,
    }),
  );
  if (live.description === bundle.key) return "unchanged";

  await beforeChange();
  await putCode(bundle.key, bundle.zip);
  const created = await client.send(
    new CreateWebFunctionRevisionCommand({
      functionName,
      description: bundle.key,
      ...(live.kmsKeyArn ? { kmsKeyArn: live.kmsKeyArn } : {}),
      buildConfig: {
        codeConfig: { s3Object: { bucket: codeBucket, key: bundle.key } },
        runtimeConfig: live.buildConfig.runtimeConfig,
      },
      serviceConfig: live.serviceConfig,
    }),
  );
  const revisionId = created.revisionId;
  await until(
    () =>
      client.send(
        new GetWebFunctionRevisionCommand({ functionName, revisionId }),
      ),
    (r) =>
      r.state === "Active" ||
      (r.state === "Failed" &&
        new Error(
          `revision ${revisionId} failed: ${r.stateReason ?? ""} ${JSON.stringify(r.errors ?? [])}`,
        )),
    wait,
  );
  await client.send(
    new UpdateWebFunctionEndpointCommand({
      functionName,
      endpointName,
      revisionWeights: [{ revisionId, weight: 100 }],
    }),
  );
  await until(
    () =>
      client.send(
        new GetWebFunctionEndpointCommand({ functionName, endpointName }),
      ),
    (e) =>
      e.updateStatus === "Failed"
        ? new Error(
            `the endpoint did not move to ${revisionId}: ${e.updateStatusReason ?? ""}`,
          )
        : e.updateStatus !== "InProgress" &&
          (e.revisionWeights ?? []).some(
            (w) => w.revisionId === revisionId && w.weight === 100,
          ),
    wait,
  );
  return `updated to ${bundle.key} (${revisionId})`;
}
