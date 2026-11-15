import env from "#config/env.config.js";

/**
 * Brute-force tracking (OWASP ASVS 2.2.1).
 *
 * Failures are counted per (username, client IP). After LOGIN_MAX_FAILURES failures the
 * pair is locked for LOGIN_LOCK_MINUTES, whether or not the account exists (no user
 * enumeration). Keying on the pair means an attacker cannot lock a legitimate user out
 * from another address; distributed guessing is covered by the CAPTCHA and the per-IP
 * rate limits. In-memory: correct for the single PM2 instance this service runs as.
 */
const MAX_TRACKED = 50_000; // memory bound against floods of random usernames
const attempts = new Map(); // "user\u0000ip" -> { failures, first, lockedUntil }
const windowMs = () => env.LOGIN_LOCK_MINUTES * 60 * 1000;

export const normaliseUsername = (username) => String(username).normalize("NFKC").trim().toLowerCase().slice(0, 128);
const keyOf = (username, ip) => `${normaliseUsername(username)}\u0000${ip || "?"}`;

function current(username, ip) {
  const entry = attempts.get(keyOf(username, ip));
  if (!entry) return null;
  if (Date.now() - entry.first > windowMs() && entry.lockedUntil <= Date.now()) {
    attempts.delete(keyOf(username, ip));
    return null;
  }
  return entry;
}

export function isLocked(username, ip) {
  const entry = current(username, ip);
  return Boolean(entry?.lockedUntil && entry.lockedUntil > Date.now());
}

export function failureCount(username, ip) {
  return current(username, ip)?.failures ?? 0;
}

/** Records a failure; returns true when this failure locks the pair. */
export function recordFailure(username, ip) {
  const key = keyOf(username, ip);
  const now = Date.now();
  let entry = current(username, ip);
  if (!entry) {
    if (attempts.size >= MAX_TRACKED) attempts.delete(attempts.keys().next().value); // evict oldest
    entry = { failures: 0, first: now, lockedUntil: 0 };
  }
  entry.failures += 1;
  if (entry.failures >= env.LOGIN_MAX_FAILURES) entry.lockedUntil = now + windowMs();
  attempts.set(key, entry);
  return entry.lockedUntil > now;
}

export function recordSuccess(username, ip) {
  attempts.delete(keyOf(username, ip));
}

setInterval(() => {
  const now = Date.now();
  for (const [key, e] of attempts) if (now - e.first > windowMs() && e.lockedUntil <= now) attempts.delete(key);
}, 5 * 60 * 1000).unref();
