// Must stay the first import: pins the process timezone to UTC.
import "./boot/tz.js";
import express from "express";
import cors from "cors";
import compression from "compression";
import env, { configWarnings, assertSafeProductionConfig } from "#config/env.config.js";
import { securityHeaders, noStore } from "#middleware/security-headers.js";
import prisma, { checkDbConnection } from "#config/db.config.js";
import apiRoutes from "./api/index.js";
import geoserverRoutes, { geoserverRateLimit } from "./api/geoserver/router.js";
import apiRateLimit from "#middleware/rate-limit.js";
import requestLogger from "#middleware/request-logger.js";
import errorHandler, { notFoundHandler } from "#middleware/error-handler.js";
import logger, { errorSummary } from "#utils/logger.js";

assertSafeProductionConfig();

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", env.TRUST_PROXY);

app.use(requestLogger);
app.use(securityHeaders);
app.use(noStore);

// Browser access only from the dashboard origins. Auth uses a bearer header, not
// cookies, so credentials are not needed. "*" in ALLOWED_ORIGINS allows any origin.
const anyOrigin = env.ALLOWED_ORIGINS.includes("*");
app.use(
  cors({
    origin: (origin, cb) => cb(null, anyOrigin || !origin || env.ALLOWED_ORIGINS.includes(origin)),
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "Accept"],
    exposedHeaders: ["Content-Disposition"],
    maxAge: 600,
  }),
);

app.use(compression());
app.use(express.json({ limit: env.JSON_BODY_LIMIT, strict: true }));
app.use(express.urlencoded({ extended: false, limit: "10kb", parameterLimit: 20 }));

// Liveness (same body as the FastAPI root endpoint).
app.get("/", (_req, res) => res.json({ version: "v1", detail: "NMCG DashBoard API" }));

// Readiness: confirms the database is reachable.
app.get("/health", apiRateLimit, async (_req, res) => {
  try {
    await checkDbConnection();
    res.json({ status: "ok" });
  } catch (err) {
    logger.error("health check failed", { error: errorSummary(err) });
    res.status(503).json({ status: "unavailable" });
  }
});

// Map proxy first: it has its own (higher) rate budget and must not consume the API one.
app.use(`${env.API_PREFIX}/geoserver`, geoserverRateLimit, geoserverRoutes);
app.use(env.API_PREFIX, apiRateLimit, apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(env.PORT, env.HOST, async () => {
  logger.info("server listening", { host: env.HOST, port: env.PORT, prefix: env.API_PREFIX, env: env.NODE_ENV });
  for (const warning of configWarnings()) logger.warn("insecure configuration", { warning });
  try {
    await checkDbConnection();
    logger.info("database connection ok");
  } catch (err) {
    logger.error("database connection failed", { error: errorSummary(err) });
  }
  // Tells PM2 (wait_ready: true) the app is ready to receive traffic.
  if (process.send) process.send("ready");
});

server.requestTimeout = 5 * 60 * 1000; // large exports / time-series analysis

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutting down", { signal });
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.error("unhandled rejection", { error: errorSummary(reason instanceof Error ? reason : new Error(String(reason))) });
});
