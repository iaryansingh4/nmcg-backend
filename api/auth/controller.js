import bcrypt from "bcrypt";
import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";
import audit from "#utils/audit-log.js";
import { createAccessToken, revokeToken } from "#services/auth/token.service.js";
import { isLocked, failureCount, recordFailure, recordSuccess } from "#services/auth/login-guard.js";
import { createChallenge, verifyChallenge } from "#services/auth/captcha.service.js";
import AuthModel from "./model.js";

// Compared against when the username does not exist, so response time does not
// reveal whether an account exists.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", 12);
const GENERIC_FAILURE = "Invalid username or password";

/** Audit-safe username: anything that does not look like a username (e.g. a password
 *  typed into the wrong field) is not written to the logs. */
const loggableUsername = (u) => (/^[\w.@-]{1,64}$/.test(u) ? u : "<redacted>");

function captchaRequired(username, ip) {
  if (env.LOGIN_CAPTCHA === "always") return true;
  if (env.LOGIN_CAPTCHA === "after_failures") return failureCount(username, ip) >= env.CAPTCHA_AFTER_FAILURES;
  return false;
}

class AuthCtl {
  /** New CAPTCHA challenge; `required` tells the form whether to show it up front. */
  static async captcha(_req, res) {
    if (env.LOGIN_CAPTCHA === "off") return res.json({ required: false });
    res.json({ required: env.LOGIN_CAPTCHA === "always", ...createChallenge() });
  }

  static async login(req, res) {
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : undefined;
    const password = typeof req.body?.password === "string" ? req.body.password : undefined;

    const missing = [];
    if (!username) missing.push("username");
    if (password === undefined) missing.push("password");
    if (missing.length) {
      throw new HttpError(422, missing.map((f) => ({ type: "missing", loc: ["body", f], msg: "Field required" })));
    }
    if (username.length > 128 || password.length > 1024) throw new HttpError(401, GENERIC_FAILURE);

    if (isLocked(username, req.ip)) {
      audit(req, "auth.login", { outcome: "denied", reason: "locked", username: loggableUsername(username) });
      throw new HttpError(429, "Too many failed login attempts. Try again later.");
    }

    if (captchaRequired(username, req.ip) && !verifyChallenge(req.body.captcha_id, req.body.captcha_answer)) {
      audit(req, "auth.login", { outcome: "denied", reason: "captcha", username: loggableUsername(username) });
      throw new HttpError(400, "Invalid or missing CAPTCHA.", {
        body: { detail: "Invalid or missing CAPTCHA.", captcha_required: true },
      });
    }

    const user = await AuthModel.findByUsername(username);
    const passwordOk = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
    const active = user && user.is_deleted !== true && user.is_activated !== false;

    if (!user || !passwordOk || !active) {
      const lockedNow = recordFailure(username, req.ip);
      audit(req, "auth.login", {
        outcome: "failure",
        reason: !user ? "unknown_user" : !passwordOk ? "bad_password" : "inactive",
        username: loggableUsername(username),
        locked: lockedNow,
      });
      const body = { detail: GENERIC_FAILURE, ...(captchaRequired(username, req.ip) && { captcha_required: true }) };
      throw new HttpError(401, GENERIC_FAILURE, { body });
    }

    recordSuccess(username, req.ip);
    audit(req, "auth.login", { outcome: "success", target: user.user_id });
    res.json({ access_token: createAccessToken(user), token_type: "bearer" });
  }

  static async logout(req, res) {
    revokeToken(req.auth.token, req.auth.exp);
    audit(req, "auth.logout", { outcome: "success" });
    res.status(204).end();
  }
}

export default AuthCtl;
