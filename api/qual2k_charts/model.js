import prisma, { Prisma } from "#config/db.config.js";

class Qual2kChartsModel {
  static async findByParameters(parameters) {
    if (!parameters.length) return [];
    return await prisma.$queryRaw`
      SELECT "Distance"::float8 AS distance,
             "Value"::float8    AS value,
             "Parameter"        AS parameter,
             layer_name
      FROM tbl_qual2k_pram
      WHERE "Parameter" IN (${Prisma.join(parameters)})`;
  }
}

export default Qual2kChartsModel;
