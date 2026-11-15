import path from "path";
import dotenv from "dotenv";

dotenv.config();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function list(name) {
  return (process.env[name] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function int(name, fallback) {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) ? n : fallback;
}

function oneOf(name, values, fallback) {
  const v = (process.env[name] || "").trim();
  return values.includes(v) ? v : fallback;
}

const MB = 1024 * 1024;

const env = Object.freeze({
  NODE_ENV: process.env.NODE_ENV || "development",
  // Bind to loopback: nginx is the only client. Set HOST=0.0.0.0 only with a firewall.
  HOST: process.env.HOST || "127.0.0.1",
  PORT: int("PORT", 8082),
  API_PREFIX: process.env.API_PREFIX || "/v1",

  DATABASE_URL: required("DATABASE_URL"),
  DATABASE_SSL: process.env.DATABASE_SSL === "true",
  DATABASE_SSL_REJECT_UNAUTHORIZED: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
  DATABASE_POOL_MAX: int("DATABASE_POOL_MAX", 10),

  // Must equal the FastAPI service's SECRET_KEY so sessions survive the cutover.
  SECRET_KEY: required("SECRET_KEY"),
  // Absolute session lifetime. 8 h covers a working day; the legacy service used 12 h.
  ACCESS_TOKEN_EXPIRE_MINUTES: int("ACCESS_TOKEN_EXPIRE_MINUTES", 480),
  // true once SECRET_KEY has been rotated after cutover: tokens must then carry iat
  // (legacy FastAPI tokens without iat are refused).
  STRICT_TOKEN_CLAIMS: process.env.STRICT_TOKEN_CLAIMS === "true",
  // Brute-force protection: failed logins per (username, client IP) before a temporary lock.
  LOGIN_MAX_FAILURES: int("LOGIN_MAX_FAILURES", 5),
  LOGIN_LOCK_MINUTES: int("LOGIN_LOCK_MINUTES", 15),
  // Per-IP failed login attempts per 15 minutes, and all attempts (incl. successful).
  LOGIN_RATE_LIMIT_PER_15_MIN: int("LOGIN_RATE_LIMIT_PER_15_MIN", 20),
  LOGIN_TOTAL_PER_15_MIN: int("LOGIN_TOTAL_PER_15_MIN", 60),
  // Login CAPTCHA: "always" (recommended for STH), "after_failures", or "off".
  LOGIN_CAPTCHA: oneOf("LOGIN_CAPTCHA", ["always", "after_failures", "off"], "always"),
  CAPTCHA_AFTER_FAILURES: int("CAPTCHA_AFTER_FAILURES", 3),
  // How long a looked-up user (active/role) is cached by the auth middleware.
  AUTH_USER_CACHE_SECONDS: int("AUTH_USER_CACHE_SECONDS", 15),
  JSON_BODY_LIMIT: process.env.JSON_BODY_LIMIT || "1mb",

  ALLOWED_ORIGINS: list("ALLOWED_ORIGINS"),
  // Number of reverse-proxy hops in front of the app (nginx = 1). Used for req.ip.
  TRUST_PROXY: int("TRUST_PROXY", 1),
  RATE_LIMIT_PER_MINUTE: int("RATE_LIMIT_PER_MINUTE", 100),

  // Root of the raster files (the FastAPI container mounted it at /app/data_layers).
  DATA_DIR: path.resolve(required("DATA_DIR")),
  // Largest raster window one analysis request may read (pixels), protects memory.
  MAX_RASTER_WINDOW_PIXELS: int("MAX_RASTER_WINDOW_PIXELS", 25_000_000),

  // GeoServer root, e.g. http://host:8080/geoserver (WCS raster downloads).
  GEOSERVER_URL: (process.env.GEOSERVER_URL || "").replace(/\/+$/, ""),
  // Workspace the downloadable coverages live in (coverage ids are pinned to it).
  GEOSERVER_WORKSPACE: process.env.GEOSERVER_WORKSPACE || "NMCG_Prototype",
  // Read-only GeoServer service account (e.g. nmcg_viewer). Used server-side only:
  // raster downloads and the authenticated map proxy. Never sent to browsers.
  GEOSERVER_USER: process.env.GEOSERVER_USER || "",
  GEOSERVER_PASSWORD: process.env.GEOSERVER_PASSWORD || "",
  // Map proxy (/v1/geoserver/*): per-IP request budget (a map view loads many tiles)
  // and upstream timeout.
  GEOSERVER_PROXY_PER_MINUTE: int("GEOSERVER_PROXY_PER_MINUTE", 1500),
  GEOSERVER_PROXY_TIMEOUT_MS: int("GEOSERVER_PROXY_TIMEOUT_MS", 30000),
  // Browser cache lifetime for proxied tiles/legends (private: per-user cache only).
  GEOSERVER_TILE_CACHE_SECONDS: int("GEOSERVER_TILE_CACHE_SECONDS", 300),
  GEOSERVER_TIMEOUT_MS: int("GEOSERVER_TIMEOUT_MS", 120000),
  // Upper bound for one downloaded coverage and for one whole download request.
  GEOSERVER_MAX_BYTES: int("GEOSERVER_MAX_BYTES", 512 * MB),
  EXPORT_MAX_TOTAL_BYTES: int("EXPORT_MAX_TOTAL_BYTES", 2048 * MB),
  // Concurrent export (download) requests across all users, and features per layer.
  EXPORT_MAX_CONCURRENT: int("EXPORT_MAX_CONCURRENT", 2),
  EXPORT_MAX_FEATURES: int("EXPORT_MAX_FEATURES", 200_000),
});

const KNOWN_PLACEHOLDER_SECRETS = new Set(["change-me", "changeme", "secret", "your_secret_key"]);

/** Configuration weaknesses an AppSec / STH audit would flag. Logged at startup. */
export function configWarnings() {
  const warnings = [];
  if (env.SECRET_KEY.length < 32) {
    warnings.push("SECRET_KEY is shorter than 32 characters; rotate it to a random 64-char value");
  }
  if (env.GEOSERVER_URL && (!env.GEOSERVER_USER || !env.GEOSERVER_PASSWORD)) {
    warnings.push("GEOSERVER_USER/GEOSERVER_PASSWORD not set: map proxy and raster downloads will fail against a secured GeoServer");
  }
  if (env.GEOSERVER_URL.startsWith("http://") && !/\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.GEOSERVER_URL)) {
    warnings.push("GEOSERVER_URL is plain HTTP to a remote host: the GeoServer password travels unencrypted; use https or 127.0.0.1");
  }
  if (!env.STRICT_TOKEN_CLAIMS) warnings.push("STRICT_TOKEN_CLAIMS=false: legacy tokens without iat are accepted; enable after key rotation");
  if (env.LOGIN_CAPTCHA !== "always") warnings.push(`LOGIN_CAPTCHA=${env.LOGIN_CAPTCHA}; STH audits expect a CAPTCHA on the login form`);
  if (env.ALLOWED_ORIGINS.includes("*")) warnings.push("ALLOWED_ORIGINS contains '*'; list the dashboard origins explicitly");
  if (env.NODE_ENV === "production" && !env.DATABASE_SSL) {
    warnings.push("DATABASE_SSL=false in production; database traffic is unencrypted unless the DB is on localhost/private network");
  }
  if (env.NODE_ENV === "production" && env.ALLOWED_ORIGINS.some((o) => o.startsWith("http://") && !o.includes("localhost"))) {
    warnings.push("ALLOWED_ORIGINS contains a non-HTTPS origin");
  }
  return warnings;
}

/** Settings that are never acceptable in production: refuse to start. */
export function assertSafeProductionConfig() {
  if (env.NODE_ENV !== "production") return;
  const problems = [];
  if (env.SECRET_KEY.length < 16 || KNOWN_PLACEHOLDER_SECRETS.has(env.SECRET_KEY.toLowerCase())) {
    problems.push("SECRET_KEY is a placeholder or shorter than 16 characters");
  }
  if (env.ALLOWED_ORIGINS.includes("*")) problems.push("ALLOWED_ORIGINS must not contain '*'");
  if (env.ALLOWED_ORIGINS.length === 0) problems.push("ALLOWED_ORIGINS is empty");
  if (problems.length) throw new Error(`Refusing to start in production: ${problems.join("; ")}`);
}

export default env;
