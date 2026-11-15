import bcrypt from "bcrypt";
import HttpError from "#utils/http-error.js";
import { validateBody, intParam } from "#utils/validate.js";
import { formatDateTime } from "#utils/date-format.js";
import { assertPasswordPolicy } from "#utils/password-policy.js";
import audit from "#utils/audit-log.js";
import { invalidateSessionUser } from "#services/auth/session-user.js";
import { USER_ROLE_VALUES, USER_ROLES } from "#constants/user-roles.js";

const isSuperadmin = (req) => req.user?.role === USER_ROLES.SUPERADMIN;
import UsersModel from "./model.js";

const BCRYPT_ROUNDS = 12;
const USERNAME = { type: "string", minLength: 3, maxLength: 64, pattern: /^[\w.-]+$/ };

/** Public representation. password_hash is never returned (the FastAPI service leaked it). */
function serializeUser(u) {
  return {
    user_id: u.user_id,
    email: u.email,
    username: u.username,
    role: u.role,
    created_by: u.created_by,
    updated_by: u.updated_by,
    is_deleted: u.is_deleted,
    created_date: formatDateTime(u.created_date),
    updated_date: formatDateTime(u.updated_date),
    is_activated: u.is_activated,
  };
}

async function getUserOr404(user_id) {
  const user = await UsersModel.findById(user_id);
  if (!user) throw new HttpError(404, `User with id ${user_id} not found`);
  return user;
}

const ci = (value) => ({ equals: value, mode: "insensitive" });

const CREATE_SPEC = {
  username: { ...USERNAME, required: true },
  email: { type: "email", required: true },
  password: { type: "string", required: true, maxLength: 1024 },
  role: { type: "string", default: USER_ROLES.USER, enum: USER_ROLE_VALUES },
};

const UPDATE_SPEC = {
  username: USERNAME,
  email: { type: "email" },
  password: { type: "string", maxLength: 1024 },
  role: { type: "string", enum: USER_ROLE_VALUES },
  is_deleted: { type: "bool" },
  is_activated: { type: "bool" },
};

const CHANGE_PASSWORD_SPEC = {
  current_password: { type: "string", required: true, maxLength: 1024 },
  new_password: { type: "string", required: true, maxLength: 1024 },
  new_password_confirm: { type: "string", required: true, maxLength: 1024 },
};

class UsersCtl {
  static async create(req, res) {
    const body = validateBody(req.body, CREATE_SPEC);
    if (body.role === USER_ROLES.SUPERADMIN && !isSuperadmin(req)) {
      audit(req, "user.create", { outcome: "denied", reason: "superadmin_required" });
      throw new HttpError(403, "Only a superadmin can create superadmin accounts.");
    }
    assertPasswordPolicy(body.password, { username: body.username });

    if (await UsersModel.findFirst({ email: ci(body.email) })) {
      throw new HttpError(400, `User with email '${body.email}' already exists.`);
    }
    if (await UsersModel.findFirst({ username: ci(body.username) })) {
      throw new HttpError(400, `User with username '${body.username}' already exists.`);
    }

    const user = await UsersModel.create({
      user_id: await UsersModel.nextUserId(),
      email: body.email,
      username: body.username,
      password_hash: await bcrypt.hash(body.password, BCRYPT_ROUNDS),
      role: body.role,
      created_by: req.user.user_id,
    });
    audit(req, "user.create", { outcome: "success", target: user.user_id, role: user.role });
    res.status(201).json(serializeUser(user));
  }

  static async getMe(req, res) {
    res.json(serializeUser(await getUserOr404(req.user.user_id)));
  }

  static async getById(req, res) {
    const user = await getUserOr404(intParam(req, "user_id"));
    audit(req, "user.read", { outcome: "success", target: user.user_id });
    res.json(serializeUser(user));
  }

  static async getAll(req, res) {
    const users = await UsersModel.findAll();
    audit(req, "user.list", { outcome: "success", count: users.length });
    res.json(users.map(serializeUser));
  }

  static async update(req, res) {
    const user_id = intParam(req, "user_id");
    const body = validateBody(req.body, UPDATE_SPEC);
    const existing = await getUserOr404(user_id);

    // An admin must not be able to lock themselves (and possibly everyone) out.
    if (user_id === req.user.user_id) {
      if (body.is_activated === false || body.is_deleted === true || (body.role && body.role !== existing.role)) {
        audit(req, "user.update", { outcome: "denied", target: user_id, reason: "self_lockout" });
        throw new HttpError(400, "You cannot deactivate, delete or change the role of your own account.");
      }
    }
    // Superadmin accounts and the superadmin role are managed by superadmins only.
    if (!isSuperadmin(req) && (existing.role === USER_ROLES.SUPERADMIN || body.role === USER_ROLES.SUPERADMIN)) {
      audit(req, "user.update", { outcome: "denied", target: user_id, reason: "superadmin_required" });
      throw new HttpError(403, "Only a superadmin can modify superadmin accounts or assign the superadmin role.");
    }
    // Never leave the system without an active superadmin.
    const losesSuperadmin =
      existing.role === USER_ROLES.SUPERADMIN &&
      ((body.role && body.role !== USER_ROLES.SUPERADMIN) || body.is_activated === false || body.is_deleted === true);
    if (losesSuperadmin && (await UsersModel.countActiveSuperadmins(user_id)) === 0) {
      throw new HttpError(400, "This is the last active superadmin account and cannot be demoted or deactivated.");
    }

    if (body.email != null && (await UsersModel.findFirst({ email: ci(body.email), NOT: { user_id } }))) {
      throw new HttpError(400, "Email already exists, please use a different one.");
    }
    if (body.username != null && (await UsersModel.findFirst({ username: ci(body.username), NOT: { user_id } }))) {
      throw new HttpError(400, "Username already exists, please use a different one.");
    }

    const data = {};
    for (const key of ["username", "email", "role", "is_deleted", "is_activated"]) {
      if (body[key] !== undefined && body[key] !== null) data[key] = body[key];
    }
    if (body.password) {
      assertPasswordPolicy(body.password, { username: body.username || existing.username });
      data.password_hash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
    }
    data.updated_by = req.user.user_id;
    // Changing updated_date also ends the user's existing sessions (see auth middleware).
    data.updated_date = new Date();

    const updated = await UsersModel.update(user_id, data);
    invalidateSessionUser(user_id);
    audit(req, "user.update", {
      outcome: "success",
      target: user_id,
      fields: Object.keys(data).filter((k) => !["updated_by", "updated_date", "password_hash"].includes(k)),
      password_reset: Boolean(body.password),
    });
    res.json(serializeUser(updated));
  }

  static async delete(req, res) {
    const user_id = intParam(req, "user_id");
    if (user_id === req.user.user_id) {
      audit(req, "user.delete", { outcome: "denied", target: user_id, reason: "self" });
      throw new HttpError(400, "You cannot delete your own account.");
    }
    const target = await getUserOr404(user_id);
    if (target.role === USER_ROLES.SUPERADMIN) {
      if (!isSuperadmin(req)) {
        audit(req, "user.delete", { outcome: "denied", target: user_id, reason: "superadmin_required" });
        throw new HttpError(403, "Only a superadmin can delete superadmin accounts.");
      }
      if ((await UsersModel.countActiveSuperadmins(user_id)) === 0) {
        throw new HttpError(400, "The last active superadmin account cannot be deleted.");
      }
    }
    await UsersModel.delete(user_id);
    invalidateSessionUser(user_id);
    audit(req, "user.delete", { outcome: "success", target: user_id });
    res.status(204).end();
  }

  static async changePassword(req, res) {
    const body = validateBody(req.body, CHANGE_PASSWORD_SPEC);
    const user = await getUserOr404(req.user.user_id);

    if (!(await bcrypt.compare(body.current_password, user.password_hash))) {
      audit(req, "user.change_password", { outcome: "failure", reason: "bad_current_password" });
      // 400 rather than the legacy 401: a 401 makes the dashboard log the user out.
      throw new HttpError(400, "Current password is incorrect");
    }
    if (body.new_password !== body.new_password_confirm) throw new HttpError(400, "New passwords do not match");
    if (body.new_password === body.current_password) throw new HttpError(400, "New password must differ from the current one");
    assertPasswordPolicy(body.new_password, { username: user.username });

    await UsersModel.update(user.user_id, {
      password_hash: await bcrypt.hash(body.new_password, BCRYPT_ROUNDS),
      updated_by: user.user_id,
      updated_date: new Date(),
    });
    invalidateSessionUser(user.user_id);
    audit(req, "user.change_password", { outcome: "success" });
    // All sessions, including this one, end; the client must sign in again.
    res.json({ message: "Password updated successfully" });
  }
}

export default UsersCtl;
