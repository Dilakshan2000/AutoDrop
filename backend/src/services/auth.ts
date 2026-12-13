import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { createSystemLog } from "./logging";

export const AUTH_COOKIE = "ali_ds_session";
export const REFRESH_COOKIE = "ali_ds_refresh";

export function getTokenFromRequest(req: {
  cookies?: Record<string, string>;
  headers: Record<string, any>;
}): string | null {
  const cookieToken = req.cookies?.[AUTH_COOKIE];
  if (cookieToken) return cookieToken;
  const header = req.headers?.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim() || null;
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function comparePassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function generateAccessToken(userId: string): string {
  return jwt.sign(
    // `jti` keeps tokens unique even when two logins happen in the same second
    // (Session.token is UNIQUE).
    { sub: userId, type: "access", jti: crypto.randomUUID() },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] },
  );
}

export function generateRefreshToken(userId: string): string {
  return jwt.sign(
    { sub: userId, type: "refresh", jti: crypto.randomUUID() },
    env.JWT_SECRET,
    { expiresIn: "30d" },
  );
}

export async function verifyAccessToken(token: string): Promise<string | null> {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as {
      sub?: string;
      type?: string;
    };
    if (payload.type !== "access") return null;
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return null;
  const valid = await comparePassword(password, user.password);
  if (!valid) return null;
  return user;
}

export async function createSession({
  userId,
  ipAddress,
  userAgent,
}: {
  userId: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const token = generateAccessToken(userId);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const session = await prisma.session.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      token,
      expiresAt,
      ipAddress,
      userAgent,
    },
  });
  await createSystemLog({
    userId,
    level: "INFO",
    message: "User session created",
    source: "auth",
  });
  return { session, token };
}

export async function revokeSession(token: string) {
  await prisma.session.deleteMany({ where: { token } });
}

export async function getUserFromSession(token: string) {
  const userId = await verifyAccessToken(token);
  if (!userId) return null;
  const session = await prisma.session.findUnique({ where: { token } });
  if (!session || session.expiresAt < new Date()) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true },
  });
  return user;
}

export interface AliExpressOAuthTokens {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  expire_time?: number;
  user_id?: string;
  user_nick?: string;
}
