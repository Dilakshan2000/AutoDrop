import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import apiRoutes from "./routes/api";

const app = express();

// Render (and most PaaS providers) terminate TLS at a proxy. Trust the first
// hop so req.ip and secure cookies behave correctly.
app.set("trust proxy", 1);

app.use(
  helmet({
    // This is a JSON API consumed cross-origin by the Vite SPA.
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

const allowedOrigins = env.FRONTEND_URL.split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

// Vercel deployment patterns for this project/team:
// - Production: https://auto-drop-mql6.vercel.app (handled by FRONTEND_URL)
// - Git deployments: https://auto-drop-mql6-git-<branch>-dilakshan2000s-projects.vercel.app
// - Preview deployments: https://auto-drop-mql6-<deployment-id>-dilakshan2000s-projects.vercel.app
// Both patterns are anchored to the exact project name and team slug.
const vercelDeploymentPattern =
  /^https:\/\/auto-drop-mql6-(?:git-[a-z0-9-]+|[a-z0-9]+)-dilakshan2000s-projects\.vercel\.app$/i;

function isAllowedOrigin(origin?: string): boolean {
  // Same-origin and server-to-server requests have no Origin header.
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, "");
  // Allow exact matches from FRONTEND_URL.
  if (allowedOrigins.includes(normalized)) return true;
  // Allow Vercel deployments (Git branch + preview) for this project/team.
  if (vercelDeploymentPattern.test(normalized)) return true;
  return false;
}

// Reject disallowed browser origins before they reach a route. CORS alone
// blocks reading the response, but the request (and its side effects) would
// still be processed, which matters now that cookies use SameSite=None.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  next();
});

app.use(
  cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "Origin",
      "X-Requested-With",
    ],
    exposedHeaders: [
      "Content-Disposition",
      "X-Skipped-Products",
      "X-Export-Filename",
      "X-Export-Total-Scanned",
      "X-Export-Unique-Products",
      "X-Export-Duplicates-Removed",
      "X-Export-Exported-Products",
      "X-Export-Skipped-Non-Jpg",
      "X-Export-Unverified-Identity",
      "X-Export-Invalid-Urls",
      "X-Export-File-Size",
    ],
    optionsSuccessStatus: 204,
  }),
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

/* Health check: liveness + database readiness */
app.get("/health", async (_req, res) => {
  const dbUp = await pingDatabase();
  return res.status(dbUp ? 200 : 503).json({
    status: dbUp ? "ok" : "error",
    service: "autodrop-backend",
    db: dbUp ? "up" : "down",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

/* API routes */
app.use("/api", apiRoutes);

/* 404 */
app.use((req, res) => res.status(404).json({ error: "Not found" }));

/* Error handler */
app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    console.error("Unhandled error:", err);
    const status = err.status ?? 500;
    res.status(status).json({
      error: err.message ?? "Internal server error",
      ...(env.NODE_ENV === "development" && { stack: err.stack }),
    });
  },
);

async function pingDatabase(timeoutMs = 5000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Database health check timed out")),
          timeoutMs,
        );
      }),
    ]);
    return true;
  } catch (err) {
    console.error("Database health check failed:", (err as Error).message);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function start() {
  try {
    await prisma.$connect();
    console.log("✅ Database connection established");
    // Jobs left PENDING/RUNNING by a crash or redeploy can never finish: close them
    // so they do not stay "RUNNING" forever in the Importer table.
    try {
      const stale = await prisma.importJob.updateMany({
        where: { status: { in: ["PENDING", "RUNNING"] } },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          errorMessage:
            "Interrupted by a server restart. Please run the import again.",
        },
      });
      if (stale.count > 0)
        console.log(`Closed ${stale.count} interrupted import job(s)`);
    } catch (e) {
      console.error(
        "Could not clean up interrupted import jobs:",
        (e as Error).message,
      );
    }
  } catch (err) {
    console.error("❌ Database connection failed:", (err as Error).message);
    process.exit(1);
  }

  // Render assigns the port via PORT. Bind to 0.0.0.0 so the platform proxy
  // can reach the process.
  const server = app.listen(env.PORT, "0.0.0.0", () => {
    console.log(
      `🚀 Backend listening on 0.0.0.0:${env.PORT} (${env.NODE_ENV})`,
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}; shutting down gracefully...`);
    server.close(async () => {
      await prisma
        .$disconnect()
        .catch((err) => console.error("Prisma disconnect failed:", err));
      process.exit(0);
    });
    // Force-exit if connections do not drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void start();
