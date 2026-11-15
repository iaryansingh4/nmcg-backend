import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";
import { verifyAccessToken, isTokenRevoked } from "#services/auth/token.service.js";
import { getSessionUser } from "#services/auth/session-user.js";

const unauthenticated = () =>
  new HttpError(401, "Not authenticated", { headers: { "WWW-Authenticate": "Bearer" } });
const invalid = () => new HttpError(401, "Could not validate user", { headers: { "WWW-Authenticate": "Bearer" } });

/**
 * Bearer-token authentication.
 *  - HS256 signature + expiry (algorithm pinned, no "none").
 *  - Logged-out (revoked) tokens are refused.
 *  - The account must still exist, be active and not soft-deleted.
 *  - The role comes from the database, so demotions apply immediately.
 *  - Tokens issued before the account was last changed (password reset, role change,
 *    deactivation) are refused. Legacy FastAPI tokens carry no `iat` and are accepted
 *    until they expire.
 * Sets req.user = { user_id, username, role } and req.auth = { token, exp }.
 */
const authMiddleware = async (req, _res, next) => {
  const header = req.headers.authorization || "";
  const [scheme, token, extra] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token || extra !== undefined) return next(unauthenticated());

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(invalid());
  }
  if (isTokenRevoked(token)) return next(invalid());
  // `exp` is mandatory (jsonwebtoken only checks it when present).
  if (typeof payload.exp !== "number") return next(invalid());
  if (env.STRICT_TOKEN_CLAIMS && typeof payload.iat !== "number") return next(invalid());

  const rawUserId = payload?.user_id;
  if (rawUserId === undefined || rawUserId === null || !/^\d{1,10}$/.test(String(rawUserId).trim())) return next(invalid());
  const userId = Number.parseInt(String(rawUserId), 10);

  const user = await getSessionUser(userId);
  if (!user || user.is_deleted === true || user.is_activated === false) return next(invalid());
  if (typeof payload.iat === "number" && user.updated_date) {
    // Clamp so a future-dated updated_date cannot lock the user out indefinitely.
    const changedAtMs = Math.min(new Date(user.updated_date).getTime(), Date.now());
    const issuedAtMs = typeof payload.iat_ms === "number" ? payload.iat_ms : payload.iat * 1000;
    if (issuedAtMs < changedAtMs) return next(invalid());
  }

  req.user = { user_id: user.user_id, username: user.username, role: user.role };
  req.auth = { token, exp: payload.exp };
  return next();
};

export default authMiddleware;
