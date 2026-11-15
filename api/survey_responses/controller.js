import { validateBody } from "#utils/validate.js";
import { notFound } from "#utils/http-error.js";
import { groupBy, round, mean, mode } from "#utils/data-frame.js";
import { formatDateTime } from "#utils/date-format.js";
import SurveyResponsesModel from "./model.js";

const SURVEY_NAMES_SPEC = { survey_names: { type: "string", list: true, nullable: true } };

const VALID_AGE_GROUPS = ["15-19", "20-24", "25-29", "30-34", "35-39", "40-49", "50-59", "60-69", "70-79", "80+"];

/** survey_name -> { <category>: avg response } for one categorical column. */
function averageByColumn(rows, column) {
  return groupBy(rows, ["survey_name"]).map(({ keys: [survey_name], rows: group }) => {
    const byValue = {};
    for (const g of groupBy(group, [column])) {
      byValue[g.keys[0]] = round(mean(g.rows.map((r) => r.responses)), 2);
    }
    return { survey_name, values: byValue };
  });
}

class SurveyResponsesCtl {
  /** Pie-chart data: response-value counts per (survey, sector). */
  static async sectorWiseDistribution(req, res) {
    const body = validateBody(req.body, {
      ...SURVEY_NAMES_SPEC,
      phase: { type: "string", nullable: true },
    });
    // Legacy rule: any phase string containing "overall" means all phases.
    const phase = body.phase && !body.phase.includes("overall") ? body.phase : null;

    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names, phase });
    if (!rows.length) throw notFound("No data found");

    res.json(
      groupBy(rows, ["survey_name", "sector_number"]).map(({ keys: [survey_name, sector_number], rows: group }) => {
        const counts = new Map();
        for (const r of group) {
          if (r.responses === null || Number.isNaN(r.responses)) continue;
          counts.set(r.responses, (counts.get(r.responses) || 0) + 1);
        }
        return {
          survey_name,
          phase: body.phase ?? null,
          sector_number,
          distribution: [...counts.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([response, count]) => ({ response: Math.trunc(response), count })),
        };
      }),
    );
  }

  /** Average response overall and per phase (pre / during / post). */
  static async averageResponses(req, res) {
    const body = validateBody(req.body, SURVEY_NAMES_SPEC);
    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names });
    if (!rows.length) throw notFound("No data found");

    const phaseAvg = (group, phase) => round(mean(group.filter((r) => r.phase === phase).map((r) => r.responses)), 2);

    res.json(
      groupBy(rows, ["survey_name"]).map(({ keys: [survey_name], rows: group }) => ({
        survey_name,
        averages: {
          overall: round(mean(group.map((r) => r.responses)), 2),
          pre: phaseAvg(group, "pre"),
          during: phaseAvg(group, "during"),
          post: phaseAvg(group, "post"),
        },
      })),
    );
  }

  /** Line chart: average response per date, with the dominant phase of that date. */
  static async trendOverTime(req, res) {
    const body = validateBody(req.body, SURVEY_NAMES_SPEC);
    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names });
    if (!rows.length) throw notFound("No data found");

    res.json(
      groupBy(rows, ["survey_name"]).map(({ keys: [survey_name], rows: group }) => ({
        survey_name,
        trend: groupBy(group, ["date"]).map(({ keys: [date], rows: day }) => {
          const dominant = mode(day.map((r) => r.phase));
          return {
            date: formatDateTime(date),
            avg_responses: round(mean(day.map((r) => r.responses)), 2),
            phase: dominant !== undefined ? dominant : (day[0].phase ?? null),
          };
        }),
      })),
    );
  }

  static async bySocioeconomicStatus(req, res) {
    const body = validateBody(req.body, SURVEY_NAMES_SPEC);
    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names });
    if (!rows.length) throw notFound("No data found");
    res.json(averageByColumn(rows, "socioeconomic_status").map((g) => ({ survey_name: g.survey_name, socioeconomic_status: g.values })));
  }

  static async byGender(req, res) {
    const body = validateBody(req.body, SURVEY_NAMES_SPEC);
    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names });
    if (!rows.length) throw notFound("No data found");
    res.json(averageByColumn(rows, "gender").map((g) => ({ survey_name: g.survey_name, gender: g.values })));
  }

  /** Average response per age group, oldest group first; unknown age labels are ignored. */
  static async byAgeGroup(req, res) {
    const body = validateBody(req.body, SURVEY_NAMES_SPEC);
    const rows = await SurveyResponsesModel.findResponses({ surveyNames: body.survey_names });
    if (!rows.length) throw notFound("No data found");

    const valid = rows.filter((r) => VALID_AGE_GROUPS.includes(r.age));
    if (!valid.length) throw notFound("No data found");
    res.json(
      averageByColumn(valid, "age").map((g) => {
        const ordered = {};
        for (const age of [...VALID_AGE_GROUPS].reverse()) if (age in g.values) ordered[age] = g.values[age];
        return { survey_name: g.survey_name, age_group: ordered };
      }),
    );
  }
}

export default SurveyResponsesCtl;
