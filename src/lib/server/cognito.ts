import "server-only";
import { createHmac } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { SignInProfile } from "./auth";
import { serverConfig } from "./config";
import { HttpError } from "./http";

/*
 * Email and password accounts live in FollowThru's own Cognito user pool. The browser only talks
 * to this server: the app client has a secret, and Cognito's tokens never leave here.
 */

type CognitoConfig = NonNullable<ReturnType<typeof serverConfig.cognito>>;

class CognitoError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const MESSAGES: Record<string, [status: number, message: string]> = {
  NotAuthorizedException: [401, "That email and password don't match."],
  UserNotFoundException: [401, "That email and password don't match."],
  UsernameExistsException: [409, "You already have an account with this email. Sign in instead."],
  InvalidPasswordException: [400, "Use a password with at least 10 characters."],
  InvalidParameterException: [400, "Check your email and password and try again."],
  CodeMismatchException: [400, "That code isn't right. Check the email and try again."],
  ExpiredCodeException: [400, "That code expired. Ask for a new one."],
  LimitExceededException: [429, "Too many tries. Wait a while and try again."],
  TooManyRequestsException: [429, "Too many tries. Wait a while and try again."],
  TooManyFailedAttemptsException: [429, "Too many tries. Wait a while and try again."],
  PasswordResetRequiredException: [403, "Reset your password to sign in."],
};

let keys: { url: string; get: JWTVerifyGetKey } | null = null;

function config(): CognitoConfig {
  const found = serverConfig.cognito();
  if (!found) throw new HttpError(503, "Email sign-in isn't set up yet.");
  return found;
}

function secretHash(c: CognitoConfig, email: string): string {
  return createHmac("sha256", c.clientSecret).update(email + c.clientId).digest("base64");
}

async function call<T>(c: CognitoConfig, operation: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://cognito-idp.${c.region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": `AWSCognitoIdentityProviderService.${operation}`,
    },
    body: JSON.stringify({ ClientId: c.clientId, ...body }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { __type?: string };
  if (!res.ok) throw new CognitoError(json.__type?.split("#").pop() ?? `status ${res.status}`);
  return json;
}

function friendly(error: unknown): never {
  if (error instanceof CognitoError) {
    const known = MESSAGES[error.code];
    if (known) throw new HttpError(known[0], known[1]);
    console.error(`[cognito] ${error.code}`);
    throw new HttpError(502, "Sign-in is having trouble. Please try again.");
  }
  throw error;
}

export async function signUp(input: { email: string; password: string; name: string }): Promise<void> {
  const c = config();
  await call(c, "SignUp", {
    SecretHash: secretHash(c, input.email),
    Username: input.email,
    Password: input.password,
    UserAttributes: [
      { Name: "email", Value: input.email },
      { Name: "name", Value: input.name },
    ],
  }).catch(friendly);
}

export async function confirmSignUp(email: string, code: string): Promise<void> {
  const c = config();
  await call(c, "ConfirmSignUp", { SecretHash: secretHash(c, email), Username: email, ConfirmationCode: code }).catch(friendly);
}

export async function resendCode(email: string): Promise<void> {
  const c = config();
  await call(c, "ResendConfirmationCode", { SecretHash: secretHash(c, email), Username: email }).catch(quietly);
}

export async function forgotPassword(email: string): Promise<void> {
  const c = config();
  await call(c, "ForgotPassword", { SecretHash: secretHash(c, email), Username: email }).catch(quietly);
}

/** Don't tell a stranger whether an email has an account: only rate limits and outages surface. */
function quietly(error: unknown) {
  if (error instanceof CognitoError && ["UserNotFoundException", "InvalidParameterException", "NotAuthorizedException"].includes(error.code)) return;
  friendly(error);
}

export async function resetPassword(email: string, code: string, password: string): Promise<void> {
  const c = config();
  await call(c, "ConfirmForgotPassword", {
    SecretHash: secretHash(c, email),
    Username: email,
    ConfirmationCode: code,
    Password: password,
  }).catch((error: unknown) => {
    if (error instanceof CognitoError && error.code === "UserNotFoundException") throw new HttpError(400, MESSAGES.CodeMismatchException[1]);
    friendly(error);
  });
}

/** Returns null when the password is right but the email was never confirmed. */
export async function signIn(email: string, password: string): Promise<SignInProfile | null> {
  const c = config();
  let token: string | undefined;
  try {
    const res = await call<{ AuthenticationResult?: { IdToken?: string } }>(c, "InitiateAuth", {
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: email, PASSWORD: password, SECRET_HASH: secretHash(c, email) },
    });
    token = res.AuthenticationResult?.IdToken;
  } catch (error) {
    if (error instanceof CognitoError && error.code === "UserNotConfirmedException") return null;
    friendly(error);
  }
  if (!token) throw new HttpError(403, "This account needs a step FollowThru doesn't support yet.");
  return verifyIdToken(c, token);
}

/** Checks the password now and returns what removes the sign-in once the account itself is gone. */
export async function passwordDeletion(email: string, password: string): Promise<() => Promise<void>> {
  if (password === "") throw new HttpError(400, "Enter your password to delete your account.");
  const c = config();
  const res = await call<{ AuthenticationResult?: { AccessToken?: string } }>(c, "InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: email, PASSWORD: password, SECRET_HASH: secretHash(c, email) },
  }).catch((error: unknown) => {
    // Not a 401: the app would take that for being signed out.
    if (error instanceof CognitoError && error.code === "NotAuthorizedException") throw new HttpError(403, "That password isn't right.");
    return friendly(error);
  });
  const token = res.AuthenticationResult?.AccessToken;
  if (!token) throw new HttpError(403, "This account needs a step FollowThru doesn't support yet.");
  return async () => {
    const gone = await fetch(`https://cognito-idp.${c.region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "AWSCognitoIdentityProviderService.DeleteUser" },
      body: JSON.stringify({ AccessToken: token }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!gone.ok) throw new Error(`Cognito answered ${gone.status}`);
  };
}

async function verifyIdToken(c: CognitoConfig, token: string): Promise<SignInProfile> {
  const issuer = `https://cognito-idp.${c.region}.amazonaws.com/${c.userPoolId}`;
  if (keys?.url !== issuer) keys = { url: issuer, get: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)) };
  const { payload } = await jwtVerify(token, keys.get, { issuer, audience: c.clientId });
  if (payload.token_use !== "id" || typeof payload.sub !== "string" || typeof payload.email !== "string") {
    throw new HttpError(401, "Sign-in failed. Please try again.");
  }
  if (payload.email_verified !== true) throw new HttpError(403, "Confirm your email address first.");
  const email = payload.email.toLowerCase();
  const name = typeof payload.name === "string" && payload.name ? payload.name : email.split("@")[0];
  return { sub: payload.sub, email, name, picture: null };
}
