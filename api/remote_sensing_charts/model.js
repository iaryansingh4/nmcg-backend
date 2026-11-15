import prisma, { Prisma } from "#config/db.config.js";

class RemoteSensingChartsModel {
  /**
   * Index values. `spIds` / `indexNames`: undefined or null = no filter;
   * pass `{ strictSpIds: true }` to make an empty spIds list match nothing
   * (legacy by_sp_ids behaviour).
   */
  static async findIndices({ spIds, indexNames, strictSpIds = false } = {}) {
    if (strictSpIds && !spIds?.length) return [];
    const where = [Prisma.sql`TRUE`];
    if (spIds?.length) where.push(Prisma.sql`"SP_ID" IN (${Prisma.join(spIds)})`);
    if (indexNames?.length) where.push(Prisma.sql`"Index" IN (${Prisma.join(indexNames)})`);

    return await prisma.$queryRaw`
      SELECT "Date"::timestamp AS date,
             "Value"::float8   AS value,
             "Index"           AS index_name,
             "SP_ID"           AS sp_id
      FROM tbl_remote_sensing_indices
      WHERE ${Prisma.join(where, " AND ")}`;
  }
}

export default RemoteSensingChartsModel;
