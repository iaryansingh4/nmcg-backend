import prisma, { Prisma } from "#config/db.config.js";

class SurveyResponsesModel {
  /** All survey response rows, optionally filtered by survey name and phase. */
  static async findResponses({ surveyNames, phase } = {}) {
    const where = [Prisma.sql`TRUE`];
    if (surveyNames?.length) where.push(Prisma.sql`survey_name IN (${Prisma.join(surveyNames)})`);
    if (phase != null) where.push(Prisma.sql`phase = ${phase}`);

    return await prisma.$queryRaw`
      SELECT survey_name,
             phase,
             sector_number::float8   AS sector_number,
             responses::float8       AS responses,
             "date"::timestamp       AS date,
             age,
             gender,
             socioeconomic_status
      FROM tbl_survey_responses
      WHERE ${Prisma.join(where, " AND ")}`;
  }
}

export default SurveyResponsesModel;
