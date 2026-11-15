import crypto from "crypto";
import svgCaptcha from "svg-captcha";

/**
 * Self-hosted login CAPTCHA (no third-party script or network call).
 * The image is an SVG of glyph *paths* (no <text>), so the answer cannot be read
 * from the markup. Challenges are single-use, expire after 5 minutes, and only a
 * salted hash of the answer is kept in memory.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_PENDING = 20_000;
const pending = new Map(); // id -> { hash, salt, expires }

const hashAnswer = (answer, salt) =>
  crypto.createHash("sha256").update(`${salt}:${String(answer).trim().toLowerCase()}`).digest("hex");

export function createChallenge() {
  const { text, data } = svgCaptcha.create({
    size: 6,
    noise: 3,
    color: false,
    ignoreChars: "0oO1iIlL",
    width: 180,
    height: 56,
  });
  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16).toString("hex");
  if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
  pending.set(id, { hash: hashAnswer(text, salt), salt, expires: Date.now() + TTL_MS });
  return { captcha_id: id, image: `data:image/svg+xml;base64,${Buffer.from(data).toString("base64")}` };
}

/** Consumes the challenge (single use) and reports whether the answer matched. */
export function verifyChallenge(id, answer) {
  if (typeof id !== "string" || typeof answer !== "string" || answer.length > 32) return false;
  const entry = pending.get(id);
  if (!entry) return false;
  pending.delete(id);
  if (entry.expires < Date.now()) return false;
  const expected = Buffer.from(entry.hash, "hex");
  const actual = Buffer.from(hashAnswer(answer, entry.salt), "hex");
  return crypto.timingSafeEqual(expected, actual);
}

setInterval(() => {
  const now = Date.now();
  for (const [id, e] of pending) if (e.expires < now) pending.delete(id);
}, 60 * 1000).unref();
