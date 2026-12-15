// A merge's deploy of the site api's Web Function (tools/web-api-deploy.mjs) against a
// fake Lambda Web Functions client, and the package it deploys (tools/api-bundle.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleWebApi } from "../../tools/api-bundle.mjs";
import { deployWebApi } from "../../tools/web-api-deploy.mjs";

const NAME = "throwing-wood-web-api";
const OLD = "api-web/" + "a".repeat(64) + ".zip";
const NEW = "api-web/" + "b".repeat(64) + ".zip";
const SERVICE = {
  executionRoleArn: "arn:aws:iam::123456789012:role/web-api",
  timeoutSeconds: 30,
  maxConcurrencyPerEnvironment: 16,
  environmentVariables: { API_ROUTES: "site", ORIGIN_GATE: "on" },
  telemetryConfig: {
    loggingConfig: { logGroup: "/aws/lambda/throwing-wood-api" },
  },
};

// A fake web function: one endpoint on rev-1 (package OLD); new revisions come up
// Active (or `fail`), and the endpoint's update completes on the next read.
function fakeWeb({ fail = false, weights } = {}) {
  const calls = [];
  const revisions = new Map([
    [
      "rev-1",
      {
        revisionId: "rev-1",
        description: OLD,
        state: "Active",
        buildConfig: {
          codeConfig: { s3Object: { bucket: "code", key: OLD } },
          runtimeConfig: { runtime: "nodejs24.x" },
        },
        serviceConfig: SERVICE,
      },
    ],
  ]);
  let endpoint = {
    revisionWeights: weights ?? [{ revisionId: "rev-1", weight: 100 }],
    updateStatus: "Successful",
  };
  return {
    calls,
    revisions,
    endpoint: () => endpoint,
    async send(command) {
      const name = command.constructor.name.replace(/Command$/, "");
      const input = command.input;
      calls.push({ name, input });
      if (name === "GetWebFunctionEndpoint") {
        const now = endpoint;
        if (endpoint.updateStatus === "InProgress")
          endpoint = { ...endpoint, updateStatus: "Successful" };
        return now;
      }
      if (name === "GetWebFunctionRevision")
        return revisions.get(input.revisionId);
      if (name === "CreateWebFunctionRevision") {
        const revisionId = `rev-${revisions.size + 1}`;
        revisions.set(revisionId, {
          ...input,
          revisionId,
          state: fail ? "Failed" : "Active",
          stateReason: fail ? "bad package" : undefined,
        });
        return { revisionId, state: "Pending" };
      }
      if (name === "UpdateWebFunctionEndpoint") {
        endpoint = {
          revisionWeights: input.revisionWeights,
          updateStatus: "InProgress",
        };
        return {};
      }
      throw new Error(`unexpected ${name}`);
    },
  };
}

const run = (client, key, extra = {}) => {
  const order = [];
  return {
    order,
    result: deployWebApi({
      client,
      bundle: { key, zip: Buffer.from("zip") },
      functionName: NAME,
      codeBucket: "code",
      putCode: async (k) => order.push(`put ${k}`),
      beforeChange: async () => order.push("head"),
      wait: { everyMs: 1, maxMs: 1000 },
      ...extra,
    }),
  };
};

test("web api deploy: the same package changes nothing", async () => {
  const client = fakeWeb();
  const { order, result } = run(client, OLD);
  assert.equal(await result, "unchanged");
  assert.deepEqual(order, []);
  assert.deepEqual(
    client.calls.map((c) => c.name),
    ["GetWebFunctionEndpoint", "GetWebFunctionRevision"],
  );
});

test("web api deploy: a new package is a new revision with the live settings, then the endpoint moves to it whole", async () => {
  const client = fakeWeb();
  const { order, result } = run(client, NEW);
  assert.equal(await result, `updated to ${NEW} (rev-2)`);
  assert.deepEqual(order, ["head", `put ${NEW}`]);
  const create = client.calls.find(
    (c) => c.name === "CreateWebFunctionRevision",
  ).input;
  assert.equal(create.functionName, NAME);
  assert.equal(create.description, NEW);
  assert.deepEqual(create.buildConfig, {
    codeConfig: { s3Object: { bucket: "code", key: NEW } },
    runtimeConfig: { runtime: "nodejs24.x" },
  });
  // role, timeout, concurrency, environment and logs exactly as they were
  assert.deepEqual(create.serviceConfig, SERVICE);
  const update = client.calls.find(
    (c) => c.name === "UpdateWebFunctionEndpoint",
  ).input;
  assert.deepEqual(update, {
    functionName: NAME,
    endpointName: "live",
    revisionWeights: [{ revisionId: "rev-2", weight: 100 }],
  });
  // the endpoint moved only after the revision was Active
  const names = client.calls.map((c) => c.name);
  assert.ok(
    names.lastIndexOf("GetWebFunctionRevision") <
      names.indexOf("UpdateWebFunctionEndpoint"),
  );
  assert.equal(client.endpoint().revisionWeights[0].revisionId, "rev-2");
});

test("web api deploy: a revision that fails leaves the endpoint where it was", async () => {
  const client = fakeWeb({ fail: true });
  await assert.rejects(run(client, NEW).result, /rev-2 failed: bad package/);
  assert.ok(!client.calls.some((c) => c.name === "UpdateWebFunctionEndpoint"));
  assert.equal(client.endpoint().revisionWeights[0].revisionId, "rev-1");
});

test("web api deploy: a split endpoint is the stack's to finish, and refused", async () => {
  const client = fakeWeb({
    weights: [
      { revisionId: "rev-1", weight: 90 },
      { revisionId: "rev-0", weight: 10 },
    ],
  });
  await assert.rejects(run(client, NEW).result, /split across 2 revisions/);
  assert.ok(!client.calls.some((c) => c.name === "CreateWebFunctionRevision"));
});

test("web api deploy: a superseded head changes nothing", async () => {
  const client = fakeWeb();
  const { result } = run(client, NEW, {
    beforeChange: async () => {
      throw new Error("Refusing to publish a superseded main revision");
    },
  });
  await assert.rejects(result, /superseded/);
  assert.ok(!client.calls.some((c) => c.name === "CreateWebFunctionRevision"));
});

test("web api package: index.js and package.json, the same bytes each time, named by its contents", async () => {
  const a = await bundleWebApi();
  const b = await bundleWebApi();
  assert.match(a.key, /^api-web\/[0-9a-f]{64}\.zip$/);
  assert.equal(a.key, b.key);
  assert.ok(a.zip.equals(b.zip));
  const text = a.zip.toString("latin1");
  assert.ok(text.includes("index.js"));
  assert.ok(text.includes("package.json"));
});
