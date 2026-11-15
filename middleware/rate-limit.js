import { rateLimit } from "express-rate-limit";
import env from "#config/env.config.js";

/**
 * Per-IP limit, same budget as the FastAPI service (slowapi "100/minute").
 * IPv6 clients are grouped by /56 so address rotation inside one allocation does
 * not bypass it. In-memory store: correct for a single PM2 process. If the app is
 * ever run in PM2 cluster mode, switch to a shared store (e.g. rate-limit-redis).
 */
const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: env.RATE_LIMIT_PER_MINUTE,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  ipv6Subnet: 56,
  message: { error: `Rate limit exceeded: ${env.RATE_LIMIT_PER_MINUTE} per 1 minute` },
});

export default apiRateLimit;
