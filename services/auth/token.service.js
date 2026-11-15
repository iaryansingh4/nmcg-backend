import crypto from "crypto";
import jwt from "jsonwebtoken";
import env from "#config/env.config.js";

/**
 * Access tokens: HS256 JWT {sub, user_id: "<id>", role, iat, exp, jti}.
 * `sub`, `user_id`, `role` and `exp` are what the legacy service issued and what the
 * dashboard decodes; `iat` (session invalidation) and `jti` are additions.
 */
export function createAccessToken(user) {
  const nowMs = Date.now();
  const now = Math.floor(nowMs / 1000);
  return jwt.sign(
    {
      sub: user.username,
      user_id: String(user.user_id),
      role: user.role,
      iat: now,
      // Millisecond issue time: lets account changes end sessions without a 1 s blind spot.
      iat_ms: nowMs,
      exp: now + env.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
      jti: crypto.randomUUID(),
    },
    env.SECRET_KEY,
    { algorithm: "HS256" },
  );
}

/** Verify signature + expiry with a pinned algorithm. Throws on any problem. */
export function verifyAccessToken(token) {
  return jwt.verify(token, env.SECRET_KEY, { algorithms: ["HS256"] });
}

// ---- Revocation (logout) ----
// In-memory denylist keyed by the token's SHA-256, kept until the token would
// expire anyway. Correct for the single PM2 instance this service runs as.
// Accepted residual risk (SECURITY.md): a process restart forgets revocations;
// such tokens still expire within ACCESS_TOKEN_EXPIRE_MINUTES.
const revoked = new Map(); // hash -> exp (ms)

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

export function revokeToken(token, expSeconds) {
  revoked.set(hashToken(token), (expSeconds || 0) * 1000);
}

export function isTokenRevoked(token) {
  return revoked.has(hashToken(token));
}

setInterval(() => {
  const now = Date.now();
  for (const [hash, exp] of revoked) if (exp <= now) revoked.delete(hash);
}, 10 * 60 * 1000).unref();
