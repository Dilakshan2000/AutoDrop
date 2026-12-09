import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../services/auth";
import { prisma } from "../lib/prisma";

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.ali_ds_session;
  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const userId = await verifyAccessToken(token);
  if (!userId) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user) {
    return res.status(401).json({ error: "User not found" });
  }
  (req as any).user = user;
  next();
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
