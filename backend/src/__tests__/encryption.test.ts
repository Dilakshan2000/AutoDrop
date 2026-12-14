import { describe, it, expect } from "vitest";
import { encrypt, decrypt } from "../lib/encryption";

describe("encryption", () => {
  it("round-trips a simple string", () => {
    const plain = "secret-token-123";
    const enc = encrypt(plain);
    expect(enc).not.toBe(plain);
    expect(decrypt(enc)).toBe(plain);
  });

  it("round-trips empty string", () => {
    const enc = encrypt("");
    expect(decrypt(enc)).toBe("");
  });

  it("round-trips unicode", () => {
    const plain = "token-🔐-test";
    const enc = encrypt(plain);
    expect(decrypt(enc)).toBe(plain);
  });

  it("produces different ciphertext for same input (IV random)", () => {
    const plain = "same-token";
    const a = encrypt(plain);
    const b = encrypt(plain);
    expect(a).not.toBe(b);
    expect(decrypt(a)).toBe(plain);
    expect(decrypt(b)).toBe(plain);
  });

  it("throws on malformed encrypted text", () => {
    expect(() => decrypt("not-encrypted")).toThrow();
  });
});
