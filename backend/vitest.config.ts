import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globals: false,
    // Set required env vars so config/env.ts loads without throwing
    setupFiles: ["./src/__tests__/setup.ts"],
  },
});
