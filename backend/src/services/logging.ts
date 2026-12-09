import { prisma } from "../lib/prisma";
import { LogLevel } from "../types";

export async function createSystemLog({
  userId,
  apiConfigId,
  level = LogLevel.INFO,
  message,
  meta,
  source,
}: {
  userId?: string;
  apiConfigId?: string;
  level?: LogLevel;
  message: string;
  meta?: any;
  source?: string;
}) {
  try {
    return await prisma.systemLog.create({
      data: {
        id: crypto.randomUUID(),
        userId,
        apiConfigId,
        level,
        message,
        meta: meta ? JSON.stringify(meta) : undefined,
        source,
      },
    });
  } catch (err) {
    // Logging must never break the main flow
    console.error("Failed to write system log:", err);
  }
}

export async function getSystemLogs({
  limit = 100,
  offset = 0,
  level,
  source,
  userId,
}: {
  limit?: number;
  offset?: number;
  level?: LogLevel;
  source?: string;
  userId?: string;
}) {
  const where: any = {};
  if (level) where.level = level;
  if (source) where.source = source;
  if (userId) where.userId = userId;

  const [logs, total] = await Promise.all([
    prisma.systemLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.systemLog.count({ where }),
  ]);
  return { logs, total };
}

export const SystemLogLevel = LogLevel;
