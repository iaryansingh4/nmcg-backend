import helmet from "helmet";

/**
 * Response headers for a JSON/file API (OWASP Secure Headers):
 * no content may be framed, scripted or embedded from this origin.
 */
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      "default-src": ["'none'"],
      "frame-ancestors": ["'none'"],
      "base-uri": ["'none'"],
      "form-action": ["'none'"],
    },
  },
  strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
  referrerPolicy: { policy: "no-referrer" },
  frameguard: { action: "deny" },
  // Dashboard and API are same-site (e.g. *.guidona.com), so downloads still work.
  crossOriginResourcePolicy: { policy: "same-site" },
  crossOriginOpenerPolicy: { policy: "same-origin" },
  xPoweredBy: false,
});

/** API responses carry user data: never store them in browser or proxy caches. */
export function noStore(_req, res, next) {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
  res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  next();
}
