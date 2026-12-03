import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { googleAudiences } from "./config";
import { HttpError } from "./http";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

/** Verifies an ID token from Google Sign-In on the web, iOS or Android against this app's own OAuth clients. */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const audience = googleAudiences();
  if (audience.length === 0) {
    throw new HttpError(503, "Google sign-in isn't set up yet. Try the demo instead.");
  }
  let payload;
  try {
    ({ payload } = await jwtVerify(idToken, googleKeys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience,
    }));
  } catch {
    throw new HttpError(401, "Google sign-in failed. Please try again.");
  }
  if (typeof payload.sub !== "string" || typeof payload.email !== "string" || payload.email_verified !== true) {
    throw new HttpError(401, "Your Google account needs a verified email address.");
  }
  const email = payload.email.toLowerCase();
  return {
    sub: payload.sub,
    email,
    name: typeof payload.name === "string" && payload.name ? payload.name : email.split("@")[0],
    picture: typeof payload.picture === "string" && payload.picture.startsWith("https://") ? payload.picture : null,
  };
}
