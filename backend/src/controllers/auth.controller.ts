import { Request, Response } from "express";
import crypto from "crypto";
import {
  authenticateUser,
  createSession,
  generateAccessToken,
  generateRefreshToken,
  revokeSession,
  verifyAccessToken,
  getTokenFromRequest,
} from "../services/auth";
import { prisma } from "../lib/prisma";
import { encrypt, decrypt } from "../lib/encryption";
import { createSystemLog } from "../services/logging";
import { LogLevel } from "../types";
import { AliExpressClient } from "../services/aliexpress-client";
import { env } from "../config/env";

const isProduction = env.NODE_ENV === "production";

/**
 * Sign the OAuth state payload with HMAC-SHA256 using the configured secret.
 * Returns base64url-encoded payload + "." + base64url-encoded signature.
 */
function signState(payload: object): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", env.OAUTH_STATE_HMAC_SECRET)
    .update(data, "utf8")
    .digest("base64url");
  return `${data}.${sig}`;
}

/**
 * Verify the HMAC signature on a signed state string.
 * Returns the parsed payload if valid, null otherwise.
 */
function verifyState(signed: string | undefined): { userId: string; appKey: string; ts: number } | null {
  if (!signed) return null;
  const parts = signed.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto
    .createHmac("sha256", env.OAUTH_STATE_HMAC_SECRET)
    .update(data, "utf8")
    .digest("base64url");
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString());
    if (!payload.userId || !payload.appKey || !payload.ts) return null;
    // Optional: reject states older than 10 minutes
    if (Date.now() - payload.ts > 10 * 60 * 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * In production the SPA is served from a different origin (Vercel) than the
 * API (Render), so auth cookies must be SameSite=None; Secure. Local dev keeps
 * SameSite=Lax over http.
 */
function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: (isProduction ? "none" : "lax") as "none" | "lax",
    maxAge,
    path: "/",
  };
}

const clearCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: (isProduction ? "none" : "lax") as "none" | "lax",
  path: "/",
};

export async function register(req: Request, res: Response) {
  const { email, password, name } = req.body as {
    email: string;
    password: string;
    name?: string;
  };
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ error: "Email already registered" });
  }
  const { hashPassword } = await import("../services/auth");
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { id: crypto.randomUUID(), email, password: passwordHash, name },
    select: { id: true, email: true, name: true, role: true },
  });
  await createSystemLog({
    userId: user.id,
    level: LogLevel.INFO,
    message: "User registered",
    source: "auth",
  });
  return res.status(201).json({ user });
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.body as { email: string; password: string };
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  const { authenticateUser: au } = await import("../services/auth");
  const user = await au(email, password);
  if (!user) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  const { session, token } = await createSession({
    userId: user.id,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  });
  const refreshToken = generateRefreshToken(user.id);
  const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      id: crypto.randomUUID(),
      userId: user.id,
      token: refreshToken,
      expiresAt: refreshExpiresAt,
    },
  });

  res.cookie(AUTH_COOKIE, token, sessionCookieOptions(7 * 24 * 60 * 60 * 1000));
  res.cookie(
    REFRESH_COOKIE,
    refreshToken,
    sessionCookieOptions(30 * 24 * 60 * 60 * 1000),
  );

  await createSystemLog({
    userId: user.id,
    level: LogLevel.INFO,
    message: "User logged in",
    source: "auth",
  });
  return res.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    // Fallback for browsers that block cross-site cookies (sent as a Bearer header).
    token,
  });
}

export async function logout(req: Request, res: Response) {
  const token = getTokenFromRequest(req);
  if (token) await revokeSession(token);
  res.clearCookie(AUTH_COOKIE, clearCookieOptions);
  res.clearCookie(REFRESH_COOKIE, clearCookieOptions);
  return res.json({ ok: true });
}

export async function me(req: Request, res: Response) {
  const token = getTokenFromRequest(req);
  const { getUserFromSession } = await import("../services/auth");
  const user = token ? await getUserFromSession(token) : null;
  if (!user) return res.status(401).json({ error: "Not authenticated" });
  return res.json({ user });
}

export async function refresh(req: Request, res: Response) {
  const refreshToken = req.cookies?.[REFRESH_COOKIE];
  if (!refreshToken) return res.status(401).json({ error: "No refresh token" });
  const rt = await prisma.refreshToken.findUnique({
    where: { token: refreshToken },
  });
  if (!rt || rt.revokedAt || rt.expiresAt < new Date()) {
    return res.status(401).json({ error: "Refresh token invalid" });
  }
  // The refresh token is signed with type "refresh" and the user id as `sub`.
  let decoded: { sub?: string; type?: string } | null = null;
  try {
    decoded = (await import("jsonwebtoken")).default.verify(
      refreshToken,
      env.JWT_SECRET,
    ) as { sub?: string; type?: string };
  } catch {
    return res.status(401).json({ error: "Refresh token invalid" });
  }
  if (decoded?.type !== "refresh" || decoded?.sub !== rt.userId) {
    return res.status(401).json({ error: "Refresh token invalid" });
  }

  await prisma.refreshToken.update({
    where: { token: refreshToken },
    data: { revokedAt: new Date() },
  });
  const { session, token } = await createSession({
    userId: rt.userId,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  });
  const newRefresh = generateRefreshToken(rt.userId);
  await prisma.refreshToken.create({
    data: {
      id: crypto.randomUUID(),
      userId: rt.userId,
      token: newRefresh,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  res.cookie(AUTH_COOKIE, token, sessionCookieOptions(7 * 24 * 60 * 60 * 1000));
  res.cookie(
    REFRESH_COOKIE,
    newRefresh,
    sessionCookieOptions(30 * 24 * 60 * 60 * 1000),
  );
  return res.json({ ok: true });
}

const AUTH_COOKIE = "ali_ds_session";
const REFRESH_COOKIE = "ali_ds_refresh";

export async function aliExpressAuthorizeUrl(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  const appKey = (
    (req.body as { appKey?: string })?.appKey ||
    config?.appKey ||
    ""
  ).trim();
  if (!appKey) {
    return res
      .status(400)
      .json({
        error: "Save your App Key (and App Secret) before authorizing.",
      });
  }

  const redirectUri = env.ALIEXPRESS_REDIRECT_URI;
  const state = signState({ userId, appKey, ts: Date.now() });
  const url =
    `${env.ALIEXPRESS_OAUTH_BASE}/authorize?response_type=code` +
    `&force_auth=true` +
    `&client_id=${encodeURIComponent(appKey)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`;
  return res.json({ authorizeUrl: url, state, redirectUri });
}

export async function aliExpressCallback(req: Request, res: Response) {
  const { code, state } = req.query as { code?: string; state?: string };
  const back = (params: string) =>
    res.redirect(`${env.FRONTEND_URL}/settings?${params}`);
  const fail = (msg: string) =>
    back(`connect_error=${encodeURIComponent(msg)}`);

  if (!code) return fail("Missing authorization code");

  const decoded = verifyState(state);
  if (!decoded) {
    return fail("Invalid or expired authorization state. Please try again.");
  }

  const userId = decoded.userId;
  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config || !config.appSecret) {
    return fail(
      "Save your App Key and App Secret first, then authorize again.",
    );
  }

  // Verify the appKey matches what we sent (prevents substitution attacks)
  if (config.appKey !== decoded.appKey) {
    return fail("Authorization state mismatch. Please try again.");
  }

  try {
    const appSecret = decrypt(config.appSecret);
    const client = new AliExpressClient({
      appKey: config.appKey,
      appSecret,
      accessToken: null,
    });
    const tokens = await client.exchangeCodeForToken(
      code,
      env.ALIEXPRESS_REDIRECT_URI,
    );

    if (!tokens?.access_token) {
      return fail("AliExpress did not return an access token.");
    }

    const expiresIn = Number(tokens.expires_in ?? tokens.expire_in ?? 0);
    const tokenExpiresAt =
      tokens.expire_time ? new Date(tokens.expire_time)
      : expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000)
      : null;
    const refreshExpiresIn = Number(tokens.refresh_expires_in ?? 0);

    await prisma.apiConfig.update({
      where: { id: config.id },
      data: {
        accessToken: encrypt(tokens.access_token),
        refreshToken:
          tokens.refresh_token ?
            encrypt(tokens.refresh_token)
          : config.refreshToken,
        tokenExpiresAt,
        refreshExpiresAt:
          refreshExpiresIn > 0 ?
            new Date(Date.now() + refreshExpiresIn * 1000)
          : config.refreshExpiresAt,
        isAuthorized: true,
        apiStatus: "AUTHORIZED",
        lastSuccessfulRequest: new Date(),
        updatedAt: new Date(),
      },
    });

    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.INFO,
      message: "AliExpress OAuth completed",
      source: "auth",
    });

    return back("connected=1");
  } catch (err: any) {
    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.ERROR,
      message: `AliExpress OAuth failed: ${err?.message}`,
      source: "auth",
      meta: { error: err?.message },
    });
    return fail(err?.message ?? "Token exchange failed");
  }
}

export async function saveApiConfig(req: Request, res: Response) {
  // Protected route - userId from auth middleware
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { appKey, appSecret, accessToken, refreshToken } = req.body as {
    appKey: string;
    appSecret?: string;
    accessToken?: string;
    refreshToken?: string;
  };
  if (!appKey) {
    return res.status(400).json({ error: "App Key is required" });
  }

  let config = await prisma.apiConfig.findFirst({ where: { userId } });

  // If updating existing config and no new appSecret provided, keep the existing one
  const hasExistingSecret = config?.appSecret;
  const shouldUpdateSecret = appSecret && appSecret.length > 0;

  if (!config && !shouldUpdateSecret) {
    return res
      .status(400)
      .json({ error: "App Secret is required for initial configuration" });
  }

  const data: any = {
    appKey,
    accessToken: accessToken ? encrypt(accessToken) : undefined,
    refreshToken: refreshToken ? encrypt(refreshToken) : undefined,
    isAuthorized: accessToken ? true : (config?.isAuthorized ?? false),
    apiStatus: accessToken ? "AUTHORIZED" : (config?.apiStatus ?? "CONFIGURED"),
    updatedAt: new Date(),
  };

  if (shouldUpdateSecret) {
    data.appSecret = encrypt(appSecret);
  }

  if (config) {
    config = await prisma.apiConfig.update({ where: { id: config.id }, data });
  } else {
    config = await prisma.apiConfig.create({
      data: { id: crypto.randomUUID(), userId, ...data },
    });
  }
  await createSystemLog({
    userId,
    apiConfigId: config.id,
    level: LogLevel.INFO,
    message: "API config saved",
    source: "settings",
  });
  return res.json({
    id: config.id,
    appKey: config.appKey,
    isAuthorized: config.isAuthorized,
    apiStatus: config.apiStatus,
    lastSuccessfulRequest: config.lastSuccessfulRequest,
    tokenExpiresAt: config.tokenExpiresAt,
  });
}

export async function getApiConfig(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config) return res.json({ configured: false });
  return res.json({
    configured: true,
    id: config.id,
    appKey: config.appKey,
    redirectUri: env.ALIEXPRESS_REDIRECT_URI,
    appSecretSet: !!config.appSecret,
    accessTokenSet: !!config.accessToken,
    refreshTokenSet: !!config.refreshToken,
    isAuthorized: config.isAuthorized,
    apiStatus: config.apiStatus,
    lastSuccessfulRequest: config.lastSuccessfulRequest,
    tokenExpiresAt: config.tokenExpiresAt,
    refreshExpiresAt: config.refreshExpiresAt,
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
  });
}

export async function testApiConnection(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config) return res.status(400).json({ error: "No API config found. Please save your App Key and App Secret first." });

  // Check if credentials are configured
  if (!config.appKey) {
    return res.status(400).json({ error: "App Key is not configured." });
  }
  if (!config.appSecret) {
    return res.status(400).json({ error: "App Secret is not configured." });
  }

  // Check authorization status
  if (!config.isAuthorized || !config.accessToken) {
    return res.status(400).json({
      error: "Not authorized. Please click 'Save & Connect to AliExpress' to complete OAuth authorization.",
      requiresAuthorization: true,
    });
  }

  // Decrypt credentials safely
  let appSecret: string;
  let accessToken: string | null = null;
  try {
    const { decrypt } = await import("../lib/encryption");
    appSecret = decrypt(config.appSecret);
    if (config.accessToken) {
      accessToken = decrypt(config.accessToken);
    }
  } catch (err: any) {
    return res.status(400).json({ error: `Credential decryption failed: ${err.message}` });
  }

  const { AliExpressClient } = await import("../services/aliexpress-client");
  const client = new AliExpressClient({
    appKey: config.appKey,
    appSecret,
    accessToken,
  });
  try {
    await client.searchProducts(config.id, {
      keyword: "test",
      pageSize: 1,
      pageIndex: 1,
    });
    await prisma.apiConfig.update({
      where: { id: config.id },
      data: {
        apiStatus: "AUTHORIZED",
        isAuthorized: true,
        lastSuccessfulRequest: new Date(),
        updatedAt: new Date(),
      },
    });
    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.INFO,
      message: "API connection test succeeded",
      source: "settings",
    });
    return res.json({ ok: true, message: "API connection successful" });
  } catch (err: any) {
    // Preserve original error details for diagnostics
    const errorMessage = err?.message ?? "Unknown error";
    const errorCode = err?.code ?? err?.subCode ?? null;
    const statusCode = err?.status ?? null;

    await prisma.apiConfig.update({
      where: { id: config.id },
      data: { apiStatus: "ERROR", updatedAt: new Date() },
    });
    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.ERROR,
      message: `API connection test failed: ${errorMessage}`,
      source: "settings",
      meta: { code: errorCode, status: statusCode },
    });
    return res.status(400).json({
      ok: false,
      error: errorMessage,
      code: errorCode,
      status: statusCode,
    });
  }
}

/**
 * Get the current AliExpress connection status for the authenticated user.
 * Returns detailed status including token expiry, refresh state, and connection state.
 */
export async function getAliExpressStatus(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config) {
    return res.json({
      state: "not_configured",
      message: "No API configuration found",
      configured: false,
    });
  }

  const now = Date.now();
  const tokenExpiresAt = config.tokenExpiresAt?.getTime() ?? 0;
  const refreshExpiresAt = config.refreshExpiresAt?.getTime() ?? 0;

  // Determine connection state
  let state: "not_authorized" | "authorized" | "expired" | "refresh_failed" | "connection_failed" = "not_authorized";
  let message = "Not connected to AliExpress";

  if (!config.isAuthorized) {
    state = "not_authorized";
    message = "App Key/Secret saved but not authorized";
  } else if (tokenExpiresAt > now + 5 * 60 * 1000) {
    // Token valid with >5 min margin
    state = "authorized";
    message = "Connected to AliExpress";
  } else if (tokenExpiresAt <= now && refreshExpiresAt > now) {
    // Access token expired but refresh token still valid
    state = "expired";
    message = "Access token expired, refresh available";
  } else if (refreshExpiresAt > 0 && refreshExpiresAt <= now) {
    // Both tokens expired
    state = "refresh_failed";
    message = "Refresh token expired, re-authorization required";
  } else if (config.apiStatus === "ERROR") {
    state = "connection_failed";
    message = "Last connection attempt failed";
  } else if (config.accessToken) {
    // Has token but no clear expiry, assume authorized
    state = "authorized";
    message = "Connected to AliExpress";
  }

  return res.json({
    state,
    message,
    configured: true,
    appKey: config.appKey,
    isAuthorized: config.isAuthorized,
    apiStatus: config.apiStatus,
    tokenExpiresAt: config.tokenExpiresAt,
    refreshExpiresAt: config.refreshExpiresAt,
    lastSuccessfulRequest: config.lastSuccessfulRequest,
  });
}

/**
 * Manually trigger a token refresh. Useful when the frontend detects
 * an expired token and wants to attempt refresh before prompting re-auth.
 */
export async function refreshAliExpressToken(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config) {
    return res.status(400).json({ error: "No API config found" });
  }
  if (!config.refreshToken) {
    return res.status(400).json({ error: "No refresh token available. Please re-authorize." });
  }

  try {
    const { AliExpressClient } = await import("../services/aliexpress-client");
    const client = new AliExpressClient({
      appKey: config.appKey,
      appSecret:
        config.appSecret ?
          (await import("../lib/encryption")).decrypt(config.appSecret)
        : "",
      accessToken: null, // Will be fetched/refreshed by getAccessToken
    });

    // This will trigger a refresh if the token is expired
    const newToken = await client.getAccessToken(config.id);

    return res.json({
      ok: true,
      message: "Token refreshed successfully",
      tokenExpiresAt: config.tokenExpiresAt, // Updated by getAccessToken
    });
  } catch (err: any) {
    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.ERROR,
      message: `Manual token refresh failed: ${err.message}`,
      source: "settings",
      meta: { error: err.message },
    });
    return res.status(400).json({ ok: false, error: err.message });
  }
}
