import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../services/logging", () => ({
  createSystemLog: vi.fn(),
}));

import {
  hashPassword,
  comparePassword,
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  authenticateUser,
  createSession,
  revokeSession,
  getUserFromSession,
} from "../services/auth";
import { prisma } from "../lib/prisma";
import { createSystemLog } from "../services/logging";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

const USER_ID = "user-123";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createSystemLog).mockResolvedValue({ id: "log-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hashPassword / comparePassword", () => {
  it("hashes and verifies a password", async () => {
    const hash = await hashPassword("secret123");
    expect(typeof hash).toBe("string");
    expect(hash.length).toBeGreaterThan(0);
    expect(await comparePassword("secret123", hash)).toBe(true);
    expect(await comparePassword("wrong", hash)).toBe(false);
  });
});

describe("generateAccessToken / generateRefreshToken", () => {
  it("signs tokens with the correct type and sub", () => {
    const access = generateAccessToken(USER_ID);
    const refresh = generateRefreshToken(USER_ID);

    expect(typeof access).toBe("string");
    expect(typeof refresh).toBe("string");
    expect(access).not.toBe(refresh);

    const decodedAccess = jwt.verify(access, env.JWT_SECRET) as {
      sub?: string;
      type?: string;
    };
    const decodedRefresh = jwt.verify(refresh, env.JWT_SECRET) as {
      sub?: string;
      type?: string;
    };

    expect(decodedAccess.sub).toBe(USER_ID);
    expect(decodedAccess.type).toBe("access");
    expect(decodedRefresh.sub).toBe(USER_ID);
    expect(decodedRefresh.type).toBe("refresh");
  });
});

describe("verifyAccessToken", () => {
  it("returns the user id for a valid access token", async () => {
    const token = generateAccessToken(USER_ID);
    const sub = await verifyAccessToken(token);
    expect(sub).toBe(USER_ID);
  });

  it("returns null for a refresh token (wrong type)", async () => {
    const token = generateRefreshToken(USER_ID);
    const sub = await verifyAccessToken(token);
    expect(sub).toBeNull();
  });

  it("returns null for a garbage token", async () => {
    expect(await verifyAccessToken("not-a-real.token")).toBeNull();
  });
});

describe("authenticateUser", () => {
  it("returns the user when credentials are valid", async () => {
    const hash = await hashPassword("pw");
    const user = { id: USER_ID, email: "a@b.com", password: hash };
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as any);

    const result = await authenticateUser("a@b.com", "pw");
    expect(result?.id).toBe(USER_ID);
    expect(vi.mocked(prisma.user.findUnique)).toHaveBeenCalledWith({
      where: { email: "a@b.com" },
    });
  });

  it("returns null when user does not exist", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    expect(await authenticateUser("nope@x.com", "pw")).toBeNull();
  });

  it("returns null when password is wrong", async () => {
    const hash = await hashPassword("pw");
    const user = { id: USER_ID, email: "a@b.com", password: hash };
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as any);
    vi.spyOn(require("bcryptjs"), "compare").mockResolvedValue(false);
    expect(await authenticateUser("a@b.com", "wrong")).toBeNull();
  });
});

describe("createSession", () => {
  it("creates a session and returns session + token", async () => {
    const created = { id: "sess-1", userId: USER_ID, expiresAt: new Date() };
    vi.mocked(prisma.session.create).mockResolvedValue(created as any);

    const result = await createSession({
      userId: USER_ID,
      ipAddress: "1.2.3.4",
      userAgent: "test",
    });

    expect(typeof result.token).toBe("string");
    expect(result.session.id).toBe("sess-1");
    expect(vi.mocked(prisma.session.create)).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_ID,
        token: result.token,
        ipAddress: "1.2.3.4",
        userAgent: "test",
      }),
    });
  });
});

describe("revokeSession", () => {
  it("deletes the session by token", async () => {
    vi.mocked(prisma.session.deleteMany).mockResolvedValue({ count: 1 });
    await revokeSession("tok-xyz");
    expect(vi.mocked(prisma.session.deleteMany)).toHaveBeenCalledWith({
      where: { token: "tok-xyz" },
    });
  });
});

describe("getUserFromSession", () => {
  it("returns the user for a valid, non-expired session", async () => {
    const token = generateAccessToken(USER_ID);
    const user = { id: USER_ID, email: "a@b.com", name: "A", role: "USER" };
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      userId: USER_ID,
      token,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      user,
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as any);

    const result = await getUserFromSession(token);
    expect(result?.id).toBe(USER_ID);
    expect(result?.email).toBe("a@b.com");
    expect(vi.mocked(prisma.session.findUnique)).toHaveBeenCalledWith({
      where: { token },
    });
    expect(vi.mocked(prisma.user.findUnique)).toHaveBeenCalledWith({
      where: { id: USER_ID },
      select: { id: true, email: true, name: true, role: true },
    });
  });

  it("returns null when the token is invalid", async () => {
    vi.spyOn(jwt, "verify").mockImplementation(() => {
      throw new Error("invalid");
    });
    expect(await getUserFromSession("bad.token")).toBeNull();
  });

  it("returns null when no session exists", async () => {
    const token = generateAccessToken(USER_ID);
    vi.mocked(prisma.session.findUnique).mockResolvedValue(null);
    expect(await getUserFromSession(token)).toBeNull();
  });

  it("returns null when the session is expired", async () => {
    const token = generateAccessToken(USER_ID);
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "sess-1",
      userId: USER_ID,
      token,
      expiresAt: new Date(0),
    } as any);
    expect(await getUserFromSession(token)).toBeNull();
  });
});
