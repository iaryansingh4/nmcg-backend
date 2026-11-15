import { validateBody } from "#utils/validate.js";
import { notFound } from "#utils/http-error.js";
import { groupBy, sortBy, round, compareValues } from "#utils/data-frame.js";
import Qual2kChartsModel from "./model.js";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * Date encoded in a layer name like "BOD_13JAN2025" -> epoch ms.
 * Unparseable names sort first (Python used datetime.min).
 */
export function extractLayerDate(layerName) {
  const m = /_(\d{2})([A-Z]{3})(\d{4})/.exec(String(layerName).toUpperCase());
  if (!m) return Number.NEGATIVE_INFINITY;
  const day = Number(m[1]);
  const month = MONTHS.indexOf(m[2]);
  const year = Number(m[3]);
  if (month < 0) return Number.NEGATIVE_INFINITY;
  const d = new Date(Date.UTC(year, month, day));
  return d.getUTCDate() === day && d.getUTCMonth() === month ? d.getTime() : Number.NEGATIVE_INFINITY;
}

class Qual2kChartsCtl {
  /** Value vs distance per (parameter, layer/date), in parameter then chronological order. */
  static async scatterPlot(req, res) {
    const body = validateBody(req.body, { parameters: { type: "string", list: true, required: true } });
    const rows = await Qual2kChartsModel.findByParameters(body.parameters);
    if (!rows.length) throw notFound("No data found for given parameters");

    const charts = groupBy(rows, ["parameter", "layer_name"]).map(({ keys: [parameter, layer_name], rows: group }) => ({
      parameter,
      layer_name: String(layer_name).split("_").at(-1),
      sortDate: extractLayerDate(layer_name),
      data: sortBy(group, "distance", { descending: true }).map((r) => ({ distance: r.distance, value: round(r.value, 2) })),
    }));

    charts.sort((a, b) => compareValues(a.parameter, b.parameter) || (a.sortDate === b.sortDate ? 0 : a.sortDate < b.sortDate ? -1 : 1));
    res.json(charts.map(({ sortDate, ...chart }) => chart));
  }
}

export default Qual2kChartsCtl;
