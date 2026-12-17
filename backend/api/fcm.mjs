// FCM HTTP v1. No Firebase dependency in the game API. Provider response bodies,
// device tokens, registration credentials and message text never enter logs.
import { sign } from "node:crypto";

const audience = "https://oauth2.googleapis.com/token";
const encoded = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
export function fcmSender({ keys, fetch = globalThis.fetch, now = Date.now }) {
  let bearer,
    expires = 0,
    project;
  async function authorize(service) {
    const iat = Math.floor(now() / 1000);
    if (bearer && expires > iat + 60 && service.project_id === project) return;
    const data =
      encoded({ alg: "RS256", typ: "JWT" }) +
      "." +
      encoded({
        iss: service.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: audience,
        iat,
        exp: iat + 3600,
      });
    const assertion =
      data +
      "." +
      sign("sha256", Buffer.from(data), service.private_key).toString(
        "base64url",
      );
    const res = await fetch(audience, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!res.ok) throw new Error("authorization");
    const body = await res.json();
    if (!body.access_token) throw new Error("authorization");
    project = service.project_id;
    bearer = body.access_token;
    expires = iat + Math.min(3600, Number(body.expires_in) || 0);
  }
  return {
    async send({ token, pitch, text }) {
      try {
        const service = (await keys())?.FCM_SERVICE_ACCOUNT;
        if (!service?.project_id)
          return { ok: false, status: 503, reason: "unconfigured" };
        await authorize(service);
        const res = await fetch(
          "https://fcm.googleapis.com/v1/projects/" +
            encodeURIComponent(service.project_id) +
            "/messages:send",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(4000),
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + bearer,
            },
            body: JSON.stringify({
              message: {
                token,
                data: { pitch, text },
                android: { priority: "high", ttl: "600s", collapse_key: pitch },
              },
            }),
          },
        );
        if (res.ok) return { ok: true };
        if (res.status === 401) expires = 0;
        const gone =
          res.status === 404 &&
          (await res.json())?.error?.details?.some(
            (d) => d.errorCode === "UNREGISTERED",
          );
        return {
          ok: false,
          status: res.status,
          gone: !!gone,
          reason: gone ? "unregistered" : "refused",
        };
      } catch {
        return { ok: false, status: 503, reason: "unavailable" };
      }
    },
  };
}
