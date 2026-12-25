import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/email/route";
import { createSession, upsertUser } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";

const issuer = "https://cognito-idp.us-west-2.amazonaws.com/us-west-2_test";
type Reply = { status?: number; body: unknown };
let keyPair: Awaited<ReturnType<typeof generateKeyPair>>;
let replies: Record<string, Reply>;
let calls: { operation: string; body: Record<string, unknown> }[];

async function idToken(claims: Record<string, unknown>, audience = "client") {
  return new SignJWT({ token_use: "id", email_verified: true, name: "Sam", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime("5m")
    .sign(keyPair.privateKey);
}

async function signsInAs(claims: Record<string, unknown>, audience?: string) {
  replies.InitiateAuth = { body: { AuthenticationResult: { IdToken: await idToken(claims, audience) } } };
}

const failure = (code: string): Reply => ({ status: 400, body: { __type: code } });

async function post(body: Record<string, unknown>) {
  const res = await POST(
    new Request("http://localhost/api/auth/email", { method: "POST", body: JSON.stringify(body), headers: { "sec-fetch-site": "same-origin" } }),
    {},
  );
  return { status: res.status, cookie: res.headers.get("set-cookie"), json: await res.json() };
}

beforeAll(async () => {
  keyPair = await generateKeyPair("RS256");
});

beforeEach(async () => {
  replies = {};
  calls = [];
  vi.stubEnv("COGNITO_REGION", "us-west-2");
  vi.stubEnv("COGNITO_USER_POOL_ID", "us-west-2_test");
  vi.stubEnv("COGNITO_CLIENT_ID", "client");
  vi.stubEnv("COGNITO_CLIENT_SECRET", "secret");
  const jwk = { ...(await exportJWK(keyPair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith("jwks.json")) return Response.json({ keys: [jwk] });
    const operation = new Headers(init?.headers).get("x-amz-target")!.split(".")[1];
    calls.push({ operation, body: JSON.parse(String(init?.body)) });
    const reply = replies[operation] ?? { body: {} };
    return Response.json(reply.body, { status: reply.status ?? 200 });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("email accounts", () => {
  it("signs up, confirms the email and signs in", async () => {
    const start = await post({ action: "sign-up", name: "Sam", email: " Sam@Example.com ", password: "long enough pw" });
    expect(start).toMatchObject({ status: 200, cookie: null, json: { status: "confirm" } });
    expect(calls[0]).toMatchObject({ operation: "SignUp", body: { Username: "sam@example.com", ClientId: "client" } });

    await signsInAs({ sub: "c-1", email: "sam@example.com" });
    const done = await post({ action: "confirm", email: "sam@example.com", code: "123456", password: "long enough pw" });
    expect(done.json).toMatchObject({ status: "signed-in", user: { email: "sam@example.com", provider: "email", name: "Sam" } });
    expect(done.cookie).toMatch(/^ft_session=fta/);

    const again = await post({ action: "sign-in", email: "sam@example.com", password: "long enough pw" });
    expect(again.json.user.id).toBe(done.json.user.id);
  });

  it("asks for the code when the email was never confirmed", async () => {
    replies.InitiateAuth = failure("UserNotConfirmedException");
    const res = await post({ action: "sign-in", email: "new@example.com", password: "long enough pw" });
    expect(res).toMatchObject({ status: 200, cookie: null, json: { status: "confirm" } });
  });

  it("rejects a wrong password, a weak one, and tokens it shouldn't trust", async () => {
    replies.InitiateAuth = failure("NotAuthorizedException");
    expect((await post({ action: "sign-in", email: "a@example.com", password: "nope" })).status).toBe(401);
    expect((await post({ action: "sign-up", name: "A", email: "a@example.com", password: "short" })).status).toBe(400);
    await signsInAs({ sub: "c-2", email: "a@example.com", email_verified: false });
    expect((await post({ action: "sign-in", email: "a@example.com", password: "x" })).status).toBe(403);
    await signsInAs({ sub: "c-2", email: "a@example.com" }, "someone-elses-client");
    const res = await post({ action: "sign-in", email: "a@example.com", password: "x" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.cookie).toBeNull();
  });

  it("uses one account for the same email, whichever way they sign in", async () => {
    const google = await upsertUser("google", { sub: "g-1", email: "both@example.com", name: "Both", picture: null }, "UTC");
    await signsInAs({ sub: "c-3", email: "both@example.com" });
    const res = await post({ action: "sign-in", email: "both@example.com", password: "x" });
    expect(res.json.user.id).toBe(google.id);
    expect((await upsertUser("google", { sub: "g-1", email: "both@example.com", name: "Both", picture: null }, "UTC")).id).toBe(google.id);
  });

  it("doesn't reveal whether an email has an account, and a reset signs out every device", async () => {
    replies.ForgotPassword = failure("UserNotFoundException");
    expect((await post({ action: "forgot", email: "ghost@example.com" })).json).toEqual({ status: "reset" });

    const user = await upsertUser("email", { sub: "c-4", email: "reset@example.com", name: "R", picture: null }, "UTC");
    await createSession(user.id, "app");
    await createSession(user.id, "watch");
    await signsInAs({ sub: "c-4", email: "reset@example.com" });
    const res = await post({ action: "reset", email: "reset@example.com", code: "123456", password: "a brand new one" });
    expect(res.json.status).toBe("signed-in");
    expect(await sql("select id from sessions where user_id = $1", [user.id])).toHaveLength(1);
  });

  it("stops flooding one inbox", async () => {
    for (let i = 0; i < 5; i++) expect((await post({ action: "forgot", email: "flood@example.com" })).status).toBe(200);
    expect((await post({ action: "forgot", email: "flood@example.com" })).status).toBe(429);
  });
});
