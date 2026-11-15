import logger from "#utils/logger.js";

/**
 * Security audit trail (who did what, from where, outcome). One JSON line per event
 * with `audit: true` so it can be filtered from the access log. Never include
 * passwords, tokens or request bodies.
 *
 *   audit(req, "user.create", { target: 42 })
 *   audit(req, "auth.login", { outcome: "failure", username })
 */
export default function audit(req, event, details = {}) {
  const level = details.outcome === "failure" || details.outcome === "denied" ? "warn" : "info";
  logger[level]("audit", {
    audit: true,
    event,
    actor: req.user?.user_id ?? null,
    ip: req.ip,
    ua: String(req.headers["user-agent"] || "").slice(0, 200),
    ...details,
  });
}
