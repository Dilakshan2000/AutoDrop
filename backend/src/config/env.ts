import dotenv from "dotenv";
import path from "path";

// Load .env from the backend package root regardless of the current working dir.
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

function optionalInt(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function detectNodeEnv(): string {
  const explicit = process.env.NODE_ENV?.trim();
  if (explicit) return explicit;
  // Render and Vercel set platform markers. Default to production on either so
  // secure cookies/CORS behave correctly even if NODE_ENV is not set.
  if (process.env.RENDER || process.env.VERCEL) return "production";
  return "development";
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export const env = {
  NODE_ENV: detectNodeEnv(),
  PORT: optionalInt("PORT", 4000),
  DATABASE_URL: required("DATABASE_URL"),
  JWT_SECRET: required("JWT_SECRET"),
  JWT_EXPIRES_IN: optional("JWT_EXPIRES_IN", "7d"),
  ENCRYPTION_KEY: required("ENCRYPTION_KEY"),
  FRONTEND_URL: trimTrailingSlash(
    optional("FRONTEND_URL", "http://localhost:5173"),
  ),
  // AliExpress Open Platform (Dropshipping)
  ALIEXPRESS_API_BASE: optional(
    "ALIEXPRESS_API_BASE",
    "https://api-sg.aliexpress.com/sync",
  ),
  ALIEXPRESS_OAUTH_BASE: optional(
    "ALIEXPRESS_OAUTH_BASE",
    "https://api-sg.aliexpress.com/oauth",
  ),
  // Must match the "Callback URL" saved in the AliExpress app console exactly.
  // On Render, fall back to the service's public URL (RENDER_EXTERNAL_URL) so a
  // missing variable never produces a localhost redirect in production.
  ALIEXPRESS_REDIRECT_URI:
    process.env.ALIEXPRESS_REDIRECT_URI?.trim() ||
    (process.env.RENDER_EXTERNAL_URL ?
      `${trimTrailingSlash(process.env.RENDER_EXTERNAL_URL)}/api/auth/aliexpress/callback`
    : "http://localhost:4000/api/auth/aliexpress/callback"),
  // Defaults for dropshipping research
  ALIEXPRESS_DEFAULT_COUNTRY: optional("ALIEXPRESS_DEFAULT_COUNTRY", "US"),
  ALIEXPRESS_DEFAULT_CURRENCY: optional("ALIEXPRESS_DEFAULT_CURRENCY", "USD"),
  ALIEXPRESS_DEFAULT_LOCALE: optional("ALIEXPRESS_DEFAULT_LOCALE", "en_US"),
  ALIEXPRESS_DEFAULT_SHIPPING_TYPE: optional(
    "ALIEXPRESS_DEFAULT_SHIPPING_TYPE",
    "free",
  ),
  ALIEXPRESS_DEFAULT_MIN_RATING: optional(
    "ALIEXPRESS_DEFAULT_MIN_RATING",
    "4.5",
  ),
  ALIEXPRESS_DEFAULT_PAGE_SIZE: optionalInt("ALIEXPRESS_DEFAULT_PAGE_SIZE", 50),
  ALIEXPRESS_MAX_IMPORT_COUNT: optionalInt("ALIEXPRESS_MAX_IMPORT_COUNT", 100),
  // Rate limiting
  RATE_LIMIT_WINDOW_MS: optionalInt("RATE_LIMIT_WINDOW_MS", 60_000),
  RATE_LIMIT_MAX_REQUESTS: optionalInt("RATE_LIMIT_MAX_REQUESTS", 100),
  // OAuth state HMAC secret (used to sign/verify the state param)
  // Optional in tests; defaults to a test secret if not provided
  OAUTH_STATE_HMAC_SECRET: optional(
    "OAUTH_STATE_HMAC_SECRET",
    "test-oauth-state-hmac-secret-do-not-use-in-production",
  ),
};

if (
  env.NODE_ENV === "production" &&
  /(^|[/:])localhost([/:]|$)|127\.0\.0\.1/i.test(env.FRONTEND_URL)
) {
  console.warn(
    `[config] FRONTEND_URL is still "${env.FRONTEND_URL}" in production. ` +
      "Set FRONTEND_URL to the deployed frontend origin or CORS and cookies will fail.",
  );
}

if (
  env.NODE_ENV === "production" &&
  /(^|[/:])localhost([/:]|$)|127\.0\.0\.1/i.test(env.ALIEXPRESS_REDIRECT_URI)
) {
  console.warn(
    `[config] ALIEXPRESS_REDIRECT_URI is still "${env.ALIEXPRESS_REDIRECT_URI}". ` +
      "Set it to the public backend callback URL or the AliExpress OAuth flow will fail.",
  );
}
