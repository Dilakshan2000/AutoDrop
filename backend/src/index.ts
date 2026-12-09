import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import apiRoutes from "./routes/api";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
  })
);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

/* Health check */
app.get("/health", (req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

/* API routes */
app.use("/api", apiRoutes);

/* 404 */
app.use((req, res) => res.status(404).json({ error: "Not found" }));

/* Error handler */
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Unhandled error:", err);
  const status = err.status ?? 500;
  res.status(status).json({
    error: err.message ?? "Internal server error",
    ...(env.NODE_ENV === "development" && { stack: err.stack }),
  });
});

app.listen(env.PORT, () => {
  console.log(`🚀 Backend running on http://localhost:${env.PORT}`);
});
