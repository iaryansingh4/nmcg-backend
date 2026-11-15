import logger from "#utils/logger.js";

/** Access log: method, path (no query string), status, duration. No bodies or headers. */
export default function requestLogger(req, res, next) {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.info("request", {
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      ms: Math.round(ms),
      ip: req.ip,
    });
  });
  next();
}
