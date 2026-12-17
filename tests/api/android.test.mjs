import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { buildChannel, isBetaBuild } from "../../backend/api/accounts.mjs";
import { fcmSender } from "../../backend/api/fcm.mjs";
import { androidLinks } from "../../tools/build.mjs";

test("links require the release fingerprint and never authorize debug", () => {
  assert.deepEqual(androidLinks(""), []);
  assert.throws(() => androidLinks("debug"));
  const hash = Array(32).fill("AB").join(":");
  const [{ target }] = androidLinks(hash);
  assert.equal(target.package_name, "com.throwingwood.app");
  assert.deepEqual(target.sha256_cert_fingerprints, [hash]);
});

test("Play test track is an app beta only", () => {
  const headers = { "x-throwing-wood-channel": "play-beta" };
  assert.equal(buildChannel({ headers }), "play-beta");
  assert.equal(isBetaBuild({ headers }), true);
  assert.equal(
    isBetaBuild({ headers: { ...headers, origin: "http://127.0.0.1" } }),
    false,
  );
});

test("FCM transport preserves case, reuses authorization and retires only UNREGISTERED tokens", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let requests = 0;
  const payload = { token: "AbC:123-X", text: "New game", pitch: "abc23456" };
  const sender = fcmSender({
    keys: async () => ({
      FCM_SERVICE_ACCOUNT: {
        project_id: "demo",
        private_key: privateKey,
        client_email: "local-test",
      },
    }),
    fetch: async (url, req) => {
      requests++;
      if (url.endsWith("/token"))
        return Response.json({ access_token: "local", expires_in: 3600 });
      assert.equal(req.headers.Authorization, "Bearer local");
      const { message } = JSON.parse(req.body);
      assert.equal(message.token, payload.token);
      assert.deepEqual(message.data, {
        pitch: payload.pitch,
        text: payload.text,
      });
      return requests === 2
        ? Response.json({})
        : Response.json(
            {
              error: {
                details: [
                  { errorCode: requests === 3 ? "OTHER" : "UNREGISTERED" },
                ],
              },
            },
            { status: 404 },
          );
    },
  });
  assert.ok((await sender.send(payload)).ok);
  assert.equal((await sender.send(payload)).gone, false);
  assert.equal((await sender.send(payload)).gone, true);
  assert.equal(requests, 4);
});
