import HttpError from "#utils/http-error.js";
import logger, { errorSummary } from "#utils/logger.js";

/** 404 for unknown routes, FastAPI-shaped. */
export function notFoundHandler(_req, res) {
  res.status(404).json({ detail: "Not Found" });
}

/**
 * Central error handler. Responses keep FastAPI's `{"detail": ...}` shape.
 * Internal errors are logged (without request bodies) and never echoed to clients.
 */
// eslint-disable-next-line no-unused-vars
export default function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    logger.error("error after response started", { path: req.path, error: errorSummary(err) });
    res.destroy(err);
    return;
  }

  if (err instanceof HttpError) {
    if (err.headers) res.set(err.headers);
    res.status(err.status).json(err.body ?? { detail: err.detail });
    return;
  }

  // Malformed JSON body (express.json) -> FastAPI answers 422 json_invalid.
  if (err?.type === "entity.parse.failed") {
    res.status(422).json({
      detail: [{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error", input: {} }],
    });
    return;
  }
  if (err?.type === "entity.too.large") {
    res.status(413).json({ detail: "Request body too large" });
    return;
  }

  // Other client errors raised by body parsing (too many fields, bad charset, …).
  if (err?.expose && err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ detail: "Bad request" });
    return;
  }

  // Prisma: unique violation / record vanished between check and write.
  if (err?.code === "P2002") {
    res.status(409).json({ detail: "A record with these values already exists." });
    return;
  }
  if (err?.code === "P2025") {
    res.status(404).json({ detail: "Not Found" });
    return;
  }

  logger.error("unhandled error", { method: req.method, path: req.path, error: errorSummary(err) });
  res.status(500).json({ detail: "Internal Server Error" });
}
