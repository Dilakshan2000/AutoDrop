// Required env vars so config/env.ts loads without throwing in tests.
process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/test?schema=public";
process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-chars-long!!";
process.env.ENCRYPTION_KEY ??= "test-encryption-key-at-least-32-chars!!";
process.env.NODE_ENV ??= "test";
process.env.FRONTEND_URL ??= "http://localhost:5173";
