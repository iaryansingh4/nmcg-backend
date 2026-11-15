export const USER_ROLES = Object.freeze({
  SUPERADMIN: "superadmin",
  ADMIN: "admin",
  USER: "user",
});

export const USER_ROLE_VALUES = Object.freeze(Object.values(USER_ROLES));

/** Roles with administrative rights (user management, data layers). */
export const ADMIN_ROLES = Object.freeze([USER_ROLES.SUPERADMIN, USER_ROLES.ADMIN]);

export const isAdminRole = (role) => ADMIN_ROLES.includes(role);
