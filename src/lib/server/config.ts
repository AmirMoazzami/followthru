import "server-only";
import { APP_NAME, PLATFORM_FEE_PERCENT } from "@/lib/catalog";
import type { PublicConfig } from "@/lib/types";

function env(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export const serverConfig = {
  googleWebClientId: () => env("GOOGLE_WEB_CLIENT_ID"),
  googleIosClientId: () => env("GOOGLE_IOS_CLIENT_ID"),
  googleAndroidClientId: () => env("GOOGLE_ANDROID_CLIENT_ID"),
  /** FollowThru's own Cognito user pool. Never AdVizion's. */
  cognito: () => {
    const region = env("COGNITO_REGION");
    const userPoolId = env("COGNITO_USER_POOL_ID");
    const clientId = env("COGNITO_CLIENT_ID");
    const clientSecret = env("COGNITO_CLIENT_SECRET");
    return region && userPoolId && clientId && clientSecret ? { region, userPoolId, clientId, clientSecret } : null;
  },
  stripeSecretKey: () => env("STRIPE_SECRET_KEY"),
  stripePublishableKey: () => env("STRIPE_PUBLISHABLE_KEY"),
  stripeWebhookSecret: () => env("STRIPE_WEBHOOK_SECRET"),
  /** Tag that keeps this app's Stripe objects separate from Advizion's other products. */
  stripeCategory: () => env("STRIPE_CATEGORY") ?? "followthru",
  openaiKey: () => env("OPENAI_API_KEY"),
  openaiModel: () => env("OPENAI_MODEL") ?? "gpt-5-mini",
  anthropicKey: () => env("ANTHROPIC_API_KEY"),
  anthropicModel: () => env("ANTHROPIC_MODEL") ?? "claude-haiku-4-5",
  cronSecret: () => env("CRON_SECRET"),
  adminEmails: () =>
    (env("ADMIN_EMAILS") ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  demoLoginEnabled: () => (env("DEMO_LOGIN") ?? "on").toLowerCase() !== "off",
};

export function googleAudiences(): string[] {
  return [serverConfig.googleWebClientId(), serverConfig.googleIosClientId(), serverConfig.googleAndroidClientId()].filter(
    (v): v is string => v !== null,
  );
}

export function stripeEnabled(): boolean {
  return serverConfig.stripeSecretKey() !== null;
}

export function coachProvider(): PublicConfig["coachProvider"] {
  if (serverConfig.openaiKey()) return "openai";
  if (serverConfig.anthropicKey()) return "anthropic";
  return "builtin";
}

export function publicConfig(): PublicConfig {
  return {
    appName: APP_NAME,
    googleWebClientId: serverConfig.googleWebClientId(),
    googleIosClientId: serverConfig.googleIosClientId(),
    stripePublishableKey: stripeEnabled() ? serverConfig.stripePublishableKey() : null,
    paymentsLive: stripeEnabled() && serverConfig.stripePublishableKey() !== null,
    emailLoginEnabled: serverConfig.cognito() !== null,
    demoLoginEnabled: serverConfig.demoLoginEnabled(),
    coachProvider: coachProvider(),
    platformFeePercent: PLATFORM_FEE_PERCENT,
  };
}
