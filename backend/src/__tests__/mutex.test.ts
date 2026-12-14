import { describe, it, expect } from "vitest";

// Test the mutex concurrency pattern used in aliexpress-client.ts
describe("refresh mutex pattern", () => {
  it("deduplicates concurrent refreshes", async () => {
    const mutex = new Map<string, Promise<string>>();
    let callCount = 0;

    async function performRefresh(id: string): Promise<string> {
      callCount++;
      await new Promise((r) => setTimeout(r, 50));
      return `token-${id}-${callCount}`;
    }

    async function getAccessToken(id: string): Promise<string> {
      const existing = mutex.get(id);
      if (existing) {
        try {
          return await existing;
        } catch {
          // fall through
        }
      }

      const promise = performRefresh(id);
      mutex.set(id, promise);

      try {
        return await promise;
      } finally {
        if (mutex.get(id) === promise) {
          mutex.delete(id);
        }
      }
    }

    // Fire 3 concurrent requests for the same id
    const results = await Promise.all([
      getAccessToken("config-1"),
      getAccessToken("config-1"),
      getAccessToken("config-1"),
    ]);

    // All should get the same token (only 1 refresh performed)
    expect(callCount).toBe(1);
    expect(results[0]).toBe(results[1]);
    expect(results[1]).toBe(results[2]);
  });

  it("allows sequential refreshes after mutex cleanup", async () => {
    const mutex = new Map<string, Promise<string>>();
    let callCount = 0;

    async function performRefresh(id: string): Promise<string> {
      callCount++;
      await new Promise((r) => setTimeout(r, 10));
      return `token-${callCount}`;
    }

    async function getAccessToken(id: string): Promise<string> {
      const existing = mutex.get(id);
      if (existing) {
        try {
          return await existing;
        } catch {
          // fall through
        }
      }

      const promise = performRefresh(id);
      mutex.set(id, promise);

      try {
        return await promise;
      } finally {
        if (mutex.get(id) === promise) {
          mutex.delete(id);
        }
      }
    }

    const r1 = await getAccessToken("config-1");
    const r2 = await getAccessToken("config-1");
    expect(callCount).toBe(2);
    expect(r1).not.toBe(r2);
  });

  it("handles different configs independently", async () => {
    const mutex = new Map<string, Promise<string>>();
    const calls: string[] = [];

    async function performRefresh(id: string): Promise<string> {
      calls.push(id);
      await new Promise((r) => setTimeout(r, 50));
      return `token-${id}`;
    }

    async function getAccessToken(id: string): Promise<string> {
      const existing = mutex.get(id);
      if (existing) {
        try {
          return await existing;
        } catch {
          // fall through
        }
      }

      const promise = performRefresh(id);
      mutex.set(id, promise);

      try {
        return await promise;
      } finally {
        if (mutex.get(id) === promise) {
          mutex.delete(id);
        }
      }
    }

    const results = await Promise.all([
      getAccessToken("config-A"),
      getAccessToken("config-B"),
      getAccessToken("config-A"),
    ]);

    // 2 unique refreshes (A and B)
    expect(calls.length).toBe(2);
    expect(results[0]).toBe("token-config-A");
    expect(results[1]).toBe("token-config-B");
    expect(results[2]).toBe("token-config-A");
  });
});
