import prisma from "#config/db.config.js";
import env from "#config/env.config.js";

/**
 * Short-lived cache of the account state the auth middleware needs on every request,
 * so deactivation, deletion and role changes take effect within
 * AUTH_USER_CACHE_SECONDS instead of only at token expiry.
 */
const cache = new Map(); // user_id -> { at, user }

export async function getSessionUser(userId) {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < env.AUTH_USER_CACHE_SECONDS * 1000) return hit.user;
  const user = await prisma.tbl_users.findUnique({
    where: { user_id: userId },
    select: { user_id: true, username: true, role: true, is_deleted: true, is_activated: true, updated_date: true },
  });
  cache.set(userId, { at: Date.now(), user });
  return user;
}

/** Call after any change to a user so the next request re-reads it. */
export function invalidateSessionUser(userId) {
  cache.delete(userId);
}
