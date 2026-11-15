import express from "express";
import { rateLimit } from "express-rate-limit";
import env from "#config/env.config.js";
import authMiddleware from "#middleware/auth-middleware.js";
import { isLegendRequest } from "#services/geo/geoserver-proxy.service.js";
import GeoserverCtl from "./controller.js";

const router = express.Router();

// Own budget: one map view loads dozens of tiles, so the general 100/min API limit
// would break the map. Mounted before the general limiter in server.js.
export const geoserverRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: env.GEOSERVER_PROXY_PER_MINUTE,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  ipv6Subnet: 56,
  message: { detail: "Too many map requests. Please slow down." },
});

// Legend images are plain <img> tags (no Authorization header possible) and only show
// symbology, so GetLegendGraphic is the one request allowed without a session.
const sessionUnlessLegend = (req, res, next) => (isLegendRequest(req.query) ? next() : authMiddleware(req, res, next));

router.get("/:workspace/:service", sessionUnlessLegend, GeoserverCtl.proxy);

export default router;
