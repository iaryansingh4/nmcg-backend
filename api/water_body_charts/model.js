import prisma, { Prisma } from "#config/db.config.js";

class WaterBodyChartsModel {
  /**
   * Water-quality readings joined with their parameter name.
   * Every filter is optional; `null`/`undefined` means "no filter".
   */
  static async findReadings({ spId, spIds, parameterId, parameterIds, phase } = {}) {
    const where = [Prisma.sql`TRUE`];
    if (spId != null) where.push(Prisma.sql`w.sp_id = ${spId}`);
    if (spIds?.length) where.push(Prisma.sql`w.sp_id IN (${Prisma.join(spIds)})`);
    if (parameterId != null) where.push(Prisma.sql`w.parameter_id = ${parameterId}`);
    if (parameterIds?.length) where.push(Prisma.sql`w.parameter_id IN (${Prisma.join(parameterIds)})`);
    if (phase != null) where.push(Prisma.sql`w.phase = ${phase}`);

    return await prisma.$queryRaw`
      SELECT w.sampling_dates::timestamp AS date,
             w.value::float8             AS value,
             w.phase                     AS phase,
             w.sp_id                     AS sp_id,
             p.name                      AS parameter_name,
             p.id::int                   AS parameter_id
      FROM tbl_water_quality_parameters_data w
      JOIN tbl_sp_parameters p ON p.id = w.parameter_id
      WHERE ${Prisma.join(where, " AND ")}`;
  }
}

export default WaterBodyChartsModel;
