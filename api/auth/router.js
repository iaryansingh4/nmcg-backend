import express from "express";
import { rateLimit } from "express-rate-limit";
import env from "#config/env.config.js";
import authMiddleware from "#middleware/auth-middleware.js";
import AuthCtl from "./controller.js";

const router = express.Router();

const tooMany = { detail: "Too many login attempts. Try again later." };
const common = { windowMs: 15 * 60 * 1000, standardHeaders: "draft-7", legacyHeaders: false, ipv6Subnet: 56, message: tooMany };

// Per-IP limit on failed logins, plus a cap on all attempts (bcrypt is CPU-heavy, so
// even valid-credential floods are bounded). Per-account lockout is in the controller.
const failedLoginLimiter = rateLimit({ ...common, limit: env.LOGIN_RATE_LIMIT_PER_15_MIN, skipSuccessfulRequests: true });
const totalLoginLimiter = rateLimit({ ...common, limit: env.LOGIN_TOTAL_PER_15_MIN });

// Self-hosted CAPTCHA challenge for the login form.
router.get("/captcha", AuthCtl.captcha);

// OAuth2 password grant (application/x-www-form-urlencoded: username, password,
// plus captcha_id/captcha_answer when a CAPTCHA is required).
// The legacy public POST /register was intentionally not ported: it let anyone create
// an account with role "admin". Admins create users through POST /v1/users/.
router.post("/token", totalLoginLimiter, failedLoginLimiter, AuthCtl.login);

// Server-side session termination: the presented token stops working immediately.
router.post("/logout", authMiddleware, AuthCtl.logout);

export default router;
