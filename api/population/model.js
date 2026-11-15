import prisma, { Prisma } from "#config/db.config.js";

class PopulationModel {
  /**
   * Sector density rows; `sectorNos` null/empty means all sectors.
   * `date_is_date` tells the controller how the legacy service serialised the column:
   * a SQL `date` came out as "YYYY-MM-DD", a `timestamp` (production) as
   * "YYYY-MM-DDTHH:MM:SS".
   */
  static async findDensity({ sectorNos } = {}) {
    const filter = sectorNos?.length
      ? Prisma.sql`WHERE "Sector Number" IN (${Prisma.join(sectorNos)})`
      : Prisma.empty;

    return await prisma.$queryRaw`
      SELECT "Sector Number"::int                 AS sector_no,
             "date"::timestamp                    AS date,
             pg_typeof("date") = 'date'::regtype  AS date_is_date,
             "Density"::float8                    AS density,
             "Population Estimate"::float8        AS population_estimate
      FROM gtbl_population_density
      ${filter}`;
  }
}

export default PopulationModel;
