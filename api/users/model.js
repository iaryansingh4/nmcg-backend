import prisma from "#config/db.config.js";

class UsersModel {
  static async findById(user_id) {
    return await prisma.tbl_users.findUnique({ where: { user_id } });
  }

  static async findFirst(where) {
    return await prisma.tbl_users.findFirst({ where });
  }

  static async findAll() {
    return await prisma.tbl_users.findMany({ orderBy: { user_id: "asc" } });
  }

  /** The legacy table takes its key from `users_id_seq` (no column default). */
  static async nextUserId() {
    const [row] = await prisma.$queryRaw`SELECT nextval('users_id_seq')::int AS id`;
    return row.id;
  }

  /** Active (not deleted, activated) superadmins, optionally excluding one user. */
  static async countActiveSuperadmins(excludeUserId) {
    return await prisma.tbl_users.count({
      where: {
        role: "superadmin",
        is_activated: true,
        // is_deleted is nullable: NULL counts as "not deleted".
        OR: [{ is_deleted: false }, { is_deleted: null }],
        ...(excludeUserId && { NOT: { user_id: excludeUserId } }),
      },
    });
  }

  static async create(data) {
    return await prisma.tbl_users.create({ data });
  }

  static async update(user_id, data) {
    return await prisma.tbl_users.update({ where: { user_id }, data });
  }

  static async delete(user_id) {
    return await prisma.tbl_users.delete({ where: { user_id } });
  }
}

export default UsersModel;
