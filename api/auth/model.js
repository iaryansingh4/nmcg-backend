import prisma from "#config/db.config.js";

class AuthModel {
  static async findByUsername(username) {
    return await prisma.tbl_users.findUnique({ where: { username } });
  }
}

export default AuthModel;
