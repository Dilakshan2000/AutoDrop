import { Request, Response, NextFunction } from "express";
import { verifyAccessToken, getTokenFromRequest } from "../services/auth";
import { prisma } from "../lib/prisma";

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const token = getTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }
    const userId = await verifyAccessToken(token);
    if (!userId) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
    // The JWT is only valid while its server-side session exists. This makes
    // logout revoke access immediately instead of waiting for token expiry.
    const session = await prisma.session.findUnique({
      where: { token },
      include: {
        user: { select: { id: true, email: true, name: true, role: true } },
      },
    });
    if (
      !session ||
      session.userId !== userId ||
      session.expiresAt < new Date()
    ) {
      return res.status(401).json({ error: "Session expired or revoked" });
    }
    (req as any).user = session.user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }
    next();
  };
}
