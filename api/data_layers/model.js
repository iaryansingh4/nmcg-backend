import prisma from "#config/db.config.js";

class DataLayersModel {
  static async findAll() {
    return await prisma.tbl_file_metadata.findMany();
  }

  static async findLive(where = {}) {
    return await prisma.tbl_file_metadata.findMany({ where: { is_deleted: false, ...where }, orderBy: { id: "asc" } });
  }

  /** Applies a filesystem sync atomically. */
  static async applySync({ toCreate, toReactivate, toMarkDeleted, typeChanges }) {
    const now = new Date();
    return await prisma.$transaction([
      prisma.tbl_file_metadata.createMany({ data: toCreate }),
      prisma.tbl_file_metadata.updateMany({ where: { id: { in: toReactivate } }, data: { is_deleted: false, updated_date: now } }),
      prisma.tbl_file_metadata.updateMany({ where: { id: { in: toMarkDeleted } }, data: { is_deleted: true, updated_date: now } }),
      ...typeChanges.map(({ id, file_type }) =>
        prisma.tbl_file_metadata.update({ where: { id }, data: { file_type, updated_date: now } }),
      ),
    ]);
  }

  static async purgeDeleted() {
    const { count } = await prisma.tbl_file_metadata.deleteMany({ where: { is_deleted: true } });
    return count;
  }
}

export default DataLayersModel;
