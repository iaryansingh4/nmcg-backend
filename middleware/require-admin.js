import HttpError from "#utils/http-error.js";
import { isAdminRole } from "#constants/user-roles.js";

/** Admin or superadmin. Must run after authMiddleware (role is read from the DB there). */
const requireAdmin = (req, _res, next) => {
  if (!isAdminRole(req.user?.role)) {
    return next(new HttpError(403, "You do not have permission to access this resource"));
  }
  return next();
};

export default requireAdmin;
