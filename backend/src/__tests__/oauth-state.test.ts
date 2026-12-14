import { describe, it, expect } from "vitest";
import crypto from "crypto";

// Replicate the signState/verifyState logic for testing
function signState(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function verifyState(state: string, secret: string): { valid: boolean; payload?: any; reason?: string } {
  const parts = state.split(".");
  if (parts.length !== 2) return { valid: false, reason: "invalid format" };

  const [payloadB64, signature] = parts;
  const payload = Buffer.from(payloadB64, "base64url").toString("utf8");
  const expectedSig = signState(payload, secret);

  // Timing-safe comparison
  try {
    const sigBuf = Buffer.from(signature, "hex");
    const expBuf = Buffer.from(expectedSig, "hex");
    if (sigBuf.length !== expBuf.length) return { valid: false, reason: "signature length mismatch" };
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return { valid: false, reason: "signature mismatch" };
  } catch {
    return { valid: false, reason: "signature comparison failed" };
  }

  try {
    const data = JSON.parse(payload);
    const now = Date.now();
    if (data.ts && now - data.ts > 10 * 60 * 1000) {
      return { valid: false, reason: "state expired" };
    }
    return { valid: true, payload: data };
  } catch {
    return { valid: false, reason: "invalid payload JSON" };
  }
}

describe("OAuth state HMAC", () => {
  const secret = "test-secret-key-32-chars-minimum!!";

  it("signs and verifies a valid state", () => {
    const payload = JSON.stringify({ ts: Date.now(), uid: "user-1", appKey: "key123" });
    const b64 = Buffer.from(payload).toString("base64url");
    const sig = signState(payload, secret);
    const state = `${b64}.${sig}`;

    const result = verifyState(state, secret);
    expect(result.valid).toBe(true);
    expect(result.payload.uid).toBe("user-1");
    expect(result.payload.appKey).toBe("key123");
  });

  it("rejects tampered payload", () => {
    const payload = JSON.stringify({ ts: Date.now(), uid: "user-1" });
    const b64 = Buffer.from(payload).toString("base64url");
    const sig = signState(payload, secret);
    // Tamper with payload
    const tampered = JSON.stringify({ ts: Date.now(), uid: "user-2" });
    const tamperedB64 = Buffer.from(tampered).toString("base64url");
    const state = `${tamperedB64}.${sig}`;

    const result = verifyState(state, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("signature mismatch");
  });

  it("rejects tampered signature", () => {
    const payload = JSON.stringify({ ts: Date.now(), uid: "user-1" });
    const b64 = Buffer.from(payload).toString("base64url");
    const state = `${b64}.${"0".repeat(64)}`;

    const result = verifyState(state, secret);
    expect(result.valid).toBe(false);
  });

  it("rejects expired state (>10 min)", () => {
    const payload = JSON.stringify({ ts: Date.now() - 11 * 60 * 1000, uid: "user-1" });
    const b64 = Buffer.from(payload).toString("base64url");
    const sig = signState(payload, secret);
    const state = `${b64}.${sig}`;

    const result = verifyState(state, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("state expired");
  });

  it("rejects malformed state", () => {
    const result = verifyState("not-a-valid-state", secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("invalid format");
  });

  it("rejects wrong secret", () => {
    const payload = JSON.stringify({ ts: Date.now(), uid: "user-1" });
    const b64 = Buffer.from(payload).toString("base64url");
    const sig = signState(payload, "wrong-secret");
    const state = `${b64}.${sig}`;

    const result = verifyState(state, secret);
    expect(result.valid).toBe(false);
  });
});
