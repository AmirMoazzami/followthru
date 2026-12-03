import "server-only";
import http2 from "node:http2";
import { importPKCS8, SignJWT } from "jose";
import { sql } from "./db";

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

type SendResult = "ok" | "invalid" | "error";

interface FcmAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let fcmAccessToken: { value: string; expiresAt: number } | null = null;
let apnsToken: { value: string; issuedAt: number } | null = null;

function fcmAccount(): FcmAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FcmAccount>;
    if (parsed.project_id && parsed.client_email && parsed.private_key) return parsed as FcmAccount;
  } catch {
    // invalid JSON: treat as not configured
  }
  return null;
}

function apnsConfig() {
  const key = process.env.APNS_KEY_P8?.trim();
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  if (!key || !keyId || !teamId) return null;
  return {
    key: key.replace(/\\n/g, "\n"),
    keyId,
    teamId,
    topic: process.env.APNS_BUNDLE_ID?.trim() || "com.advizion.followthru",
    host: process.env.APNS_PRODUCTION === "true" ? "https://api.push.apple.com" : "https://api.sandbox.push.apple.com",
  };
}

export function pushConfigured(): { android: boolean; ios: boolean } {
  return { android: fcmAccount() !== null, ios: apnsConfig() !== null };
}

export function validPushToken(platform: string, token: string): boolean {
  if (platform === "ios") return /^[a-f0-9]{32,200}$/i.test(token);
  if (platform === "android") return /^[\w:-]{20,4096}$/.test(token);
  return false;
}

async function getFcmAccessToken(account: FcmAccount): Promise<string> {
  if (fcmAccessToken && fcmAccessToken.expiresAt > Date.now() + 60_000) return fcmAccessToken.value;
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setSubject(account.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`FCM auth failed with status ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  fcmAccessToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return fcmAccessToken.value;
}

async function sendFcm(token: string, message: PushMessage): Promise<SendResult> {
  const account = fcmAccount();
  if (!account) return "error";
  const accessToken = await getFcmAccessToken(account);
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: message.title, body: message.body },
        data: message.data ?? {},
        android: { priority: "HIGH", notification: { channel_id: "followthru-alerts", sound: "default" } },
      },
    }),
  });
  if (res.ok) return "ok";
  const text = await res.text();
  return text.includes("UNREGISTERED") || text.includes("registration token is not a valid") ? "invalid" : "error";
}

async function getApnsToken(config: NonNullable<ReturnType<typeof apnsConfig>>): Promise<string> {
  if (apnsToken && Date.now() - apnsToken.issuedAt < 40 * 60_000) return apnsToken.value;
  const key = await importPKCS8(config.key, "ES256");
  const value = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: config.keyId })
    .setIssuer(config.teamId)
    .setIssuedAt()
    .sign(key);
  apnsToken = { value, issuedAt: Date.now() };
  return value;
}

async function sendApns(token: string, message: PushMessage): Promise<SendResult> {
  const config = apnsConfig();
  if (!config) return "error";
  const auth = await getApnsToken(config);
  return new Promise((resolve) => {
    const client = http2.connect(config.host);
    const finish = (result: SendResult) => {
      client.close();
      resolve(result);
    };
    client.on("error", () => finish("error"));
    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${token}`,
      authorization: `bearer ${auth}`,
      "apns-topic": config.topic,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    let status = 0;
    let body = "";
    req.setEncoding("utf8");
    req.on("response", (headers) => {
      status = Number(headers[":status"]);
    });
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => {
      if (status === 200) return finish("ok");
      const invalid = status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(body);
      finish(invalid ? "invalid" : "error");
    });
    req.on("error", () => finish("error"));
    req.setTimeout(10_000, () => {
      req.close();
      finish("error");
    });
    req.end(
      JSON.stringify({
        aps: { alert: { title: message.title, body: message.body }, sound: "default" },
        ...(message.data ?? {}),
      }),
    );
  });
}

export async function sendPushToUser(userId: string, message: PushMessage): Promise<number> {
  const configured = pushConfigured();
  if (!configured.android && !configured.ios) return 0;
  const tokens = await sql<{ token: string; platform: string }>(
    "select token, platform from push_tokens where user_id = $1",
    [userId],
  );
  let delivered = 0;
  for (const { token, platform } of tokens) {
    try {
      const result =
        platform === "ios" && configured.ios
          ? await sendApns(token, message)
          : platform === "android" && configured.android
            ? await sendFcm(token, message)
            : "error";
      if (result === "ok") delivered += 1;
      if (result === "invalid") await sql("delete from push_tokens where token = $1", [token]);
    } catch (error) {
      console.error(`[push] ${platform} delivery failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return delivered;
}
