import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("../services/logging", () => ({
  createSystemLog: vi.fn(),
}));

// Use the real auth service (jwt + mocked prisma), so cookies AUTH_COOKIE /
// REFRESH_COOKIE resolve to their real values.
import {
  login,
  me,
  logout,
  refresh,
} from "../controllers/auth.controller";
import { AUTH_COOKIE, REFRESH_COOKIE } from "../services/auth";
import { prisma } from "../lib/prisma";
import { generateAccessToken, generateRefreshToken } from "../services/auth";

// --- Test helpers --------------------------------------------------------
function makeReq(cookies: Record<string, string>, body: any = {}) {
  return {
    cookies,
    body,
    ip: "1.2.3.4",
    get: vi.fn((name: string) => (name === "user-agent" ? "test-agent" : undefined)),
  } as any;
}

function makeRes() {
  const res: any = {
    status: vi.fn(() => res),
    json: vi.fn(() => res),
    cookie: vi.fn(() => res),
    clearCookie: vi.fn(() => res),
  };
  return res;
}

const USER_ID = "user-123";
const USER = { id: USER_ID, email: "a@b.com", name: "Alice", role: "USER" };
const REFRESH_TOKEN = "refresh-token-1";

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /auth/me (me controller)", () => {
  it("returns the user when a valid session cookie is present", async () => {
    const accessToken = generateAccessToken(USER_ID);
    vi.mocked(prisma.session.findUnique).mockResolvedValue({
      id: "s-1",
      userId: USER_ID,
      token: accessToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      user: USER,
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(USER as any);

    const req = makeReq({ [AUTH_COOKIE]: accessToken });
    const res = makeRes();

    await me(req, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ user: USER });
  });

  it("returns 401 when no session cookie is present", async () => {
    const req = makeReq({});
    const res = makeRes();

    await me(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Not authenticated" });
  });

  it("returns 401 when the session is invalid", async () => {
    const accessToken = generateAccessToken(USER_ID);
    vi.mocked(prisma.session.findUnique).mockResolvedValue(null);

    const req = makeReq({ [AUTH_COOKIE]: accessToken });
    const res = makeRes();

    await me(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Not authenticated" });
  });
});

describe("POST /auth/login (login controller)", () => {
  it("logs the user in and sets both cookies", async () => {
    const { hashPassword } = await import("../services/auth");
    const hash = await hashPassword("pw");
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      email: "a@b.com",
      name: "Alice",
      role: "USER",
      password: hash,
    } as any);
    vi.mocked(prisma.session.create).mockResolvedValue({
      id: "s-1",
      userId: USER_ID,
      token: generateAccessToken(USER_ID),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    } as any);
    vi.mocked(prisma.refreshToken.create).mockResolvedValue({ id: "rt-1" });

    const req = makeReq({}, { email: "a@b.com", password: "pw" });
    const res = makeRes();

    await login(req, res);

    expect(vi.mocked(prisma.user.findUnique)).toHaveBeenCalledWith({
      where: { email: "a@b.com" },
    });
    expect(vi.mocked(prisma.session.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: USER_ID,
          ipAddress: "1.2.3.4",
          userAgent: "test-agent",
        }),
      })
    );
    expect(vi.mocked(prisma.refreshToken.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: USER_ID }),
      })
    );
    expect(res.cookie).toHaveBeenCalledWith(
      AUTH_COOKIE,
      expect.any(String),
      expect.any(Object)
    );
    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.any(String),
      expect.any(Object)
    );
    expect(res.json).toHaveBeenCalledWith({
      user: { id: USER_ID, email: "a@b.com", name: "Alice", role: "USER" },
      token: expect.any(String),
    });
  });

  it("returns 401 for invalid credentials", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    const req = makeReq({}, { email: "a@b.com", password: "pw" });
    const res = makeRes();

    await login(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid email or password" });
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it("returns 400 when email or password is missing", async () => {
    const req = makeReq({}, { email: "", password: "" });
    const res = makeRes();

    await login(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Email and password are required" });
  });
});

describe("POST /auth/logout (logout controller)", () => {
  it("revokes the session and clears both cookies", async () => {
    const accessToken = generateAccessToken(USER_ID);
    vi.mocked(prisma.session.deleteMany).mockResolvedValue({ count: 1 });
    const req = makeReq({
      [AUTH_COOKIE]: accessToken,
      [REFRESH_COOKIE]: REFRESH_TOKEN,
    });
    const res = makeRes();

    await logout(req, res);

    expect(vi.mocked(prisma.session.deleteMany)).toHaveBeenCalledWith({
      where: { token: accessToken },
    });
    expect(res.clearCookie).toHaveBeenCalledWith(AUTH_COOKIE, expect.any(Object));
    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.any(Object)
    );
    expect(res.json).toHaveBeenCalledWith({ ok: true });
  });

  it("still clears cookies when there is no session cookie", async () => {
    const req = makeReq({});
    const res = makeRes();

    await logout(req, res);

    expect(vi.mocked(prisma.session.deleteMany)).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalledWith(AUTH_COOKIE, expect.any(Object));
    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.any(Object)
    );
    expect(res.json).toHaveBeenCalledWith({ ok: true });
  });
});

describe("POST /auth/refresh (refresh controller)", () => {
  it("issues a new access + refresh token pair", async () => {
    const realRefresh = generateRefreshToken(USER_ID);
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: "rt-1",
      userId: USER_ID,
      token: realRefresh,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    } as any);
    vi.mocked(prisma.refreshToken.update).mockResolvedValue({ id: "rt-1" });
    vi.mocked(prisma.session.create).mockResolvedValue({
      id: "s-2",
      userId: USER_ID,
      token: generateAccessToken(USER_ID),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    } as any);
    vi.mocked(prisma.refreshToken.create).mockResolvedValue({ id: "rt-2" });

    const req = makeReq({ [REFRESH_COOKIE]: realRefresh });
    const res = makeRes();

    await refresh(req, res);

    expect(vi.mocked(prisma.refreshToken.findUnique)).toHaveBeenCalledWith({
      where: { token: realRefresh },
    });
    expect(vi.mocked(prisma.refreshToken.update)).toHaveBeenCalledWith({
      where: { token: realRefresh },
      data: { revokedAt: expect.any(Date) },
    });
    expect(vi.mocked(prisma.session.create)).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: USER_ID }) })
    );
    expect(vi.mocked(prisma.refreshToken.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: USER_ID }),
      })
    );
    expect(res.cookie).toHaveBeenCalledWith(
      AUTH_COOKIE,
      expect.any(String),
      expect.any(Object)
    );
    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.any(String),
      expect.any(Object)
    );
    expect(res.json).toHaveBeenCalledWith({ ok: true });
  });

  it("returns 401 when no refresh cookie is present", async () => {
    const req = makeReq({});
    const res = makeRes();

    await refresh(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "No refresh token" });
  });

  it("returns 401 when the refresh token is invalid/expired", async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(null);
    const req = makeReq({ [REFRESH_COOKIE]: "not-a-valid-jwt" });
    const res = makeRes();

    await refresh(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Refresh token invalid" });
  });
});
