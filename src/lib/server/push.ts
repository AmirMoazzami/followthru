import "server-only";
import http2 from "node:http2";
import { importPKCS8, SignJWT } from "jose";
import { sql } from "./db";

export interface PushMessage {
  title: string;
  body: string;
  /** Which set of buttons the iPhone shows under it. */
  category?: string;
  data?: Record<string, string>;
}

type SendResult = "ok" | "invalid" | "error";

let apnsToken: { value: string; issuedAt: number } | null = null;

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

/** Push is iPhone only, straight to Apple. Android phones ring from reminders set on the device. */
export function pushConfigured(): boolean {
  return apnsConfig() !== null;
}

export function validPushToken(token: string): boolean {
  return /^[a-f0-9]{32,200}$/i.test(token);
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
        aps: { alert: { title: message.title, body: message.body }, sound: "default", ...(message.category ? { category: message.category } : {}) },
        ...(message.data ?? {}),
      }),
    );
  });
}

export async function sendPushToUser(userId: string, message: PushMessage): Promise<number> {
  if (!pushConfigured()) return 0;
  const tokens = await sql<{ token: string }>(
    "select token from push_tokens where user_id = $1 and platform = 'ios'",
    [userId],
  );
  let delivered = 0;
  for (const { token } of tokens) {
    try {
      const result = await sendApns(token, message);
      if (result === "ok") delivered += 1;
      if (result === "invalid") await sql("delete from push_tokens where token = $1", [token]);
    } catch (error) {
      console.error(`[push] delivery failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return delivered;
}
