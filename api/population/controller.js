import { validateBody } from "#utils/validate.js";
import { notFound } from "#utils/http-error.js";
import { groupBy, sortBy, round, mean, sum } from "#utils/data-frame.js";
import { formatDate, formatDateTime } from "#utils/date-format.js";
import PopulationModel from "./model.js";

/** Same date text the legacy service produced for this column type. */
const fmt = (row) => (row.date_is_date ? formatDate(row.date) : formatDateTime(row.date));

const UNITS = { density_unit: "persons/km²", population_unit: "persons" };

class PopulationCtl {
  /** Density + population per sector over time. `[]` or `[0]` returns every sector. */
  static async sectorWise(req, res) {
    const body = validateBody(req.body, { sector_nos: { type: "int", list: true, required: true } });
    const all = !body.sector_nos.length || (body.sector_nos.length === 1 && body.sector_nos[0] === 0);

    const rows = await PopulationModel.findDensity({ sectorNos: all ? null : body.sector_nos });
    if (!rows.length) throw notFound("No data found for given sectors");

    res.json({
      metadata: UNITS,
      results: groupBy(rows, ["sector_no"]).map(({ keys: [sector_no], rows: group }) => ({
        sector_no,
        data: sortBy(group, "date").map((r) => ({
          date: fmt(r),
          density: round(r.density, 2),
          population_estimate: round(r.population_estimate, 0),
        })),
      })),
    });
  }

  /** Average density and population across all sectors, per date. */
  static async overallDistribution(_req, res) {
    const rows = await PopulationModel.findDensity();
    if (!rows.length) throw notFound("No data found");

    res.json({
      metadata: UNITS,
      results: groupBy(rows, ["date"]).map(({ rows: group }) => ({
        date: fmt(group[0]),
        avg_density: round(mean(group.map((r) => r.density)), 0),
        avg_population: round(mean(group.map((r) => r.population_estimate)), 0),
      })),
    });
  }

  /** Total population across all sectors, per date. */
  static async populationSumTrend(_req, res) {
    const rows = await PopulationModel.findDensity();
    if (!rows.length) throw notFound("No data found");
    const metadata = { population_unit: "persons" };

    res.json({
      metadata,
      results: groupBy(rows, ["date"]).map(({ rows: group }) => ({
        date: fmt(group[0]),
        total_population: round(sum(group.map((r) => r.population_estimate)), 0),
      })),
    });
  }
}

export default PopulationCtl;
