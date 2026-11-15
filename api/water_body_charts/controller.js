import { validateBody } from "#utils/validate.js";
import { notFound } from "#utils/http-error.js";
import { groupBy, sortBy, round, pivotMean, naturalSpSort, spNumber } from "#utils/data-frame.js";
import { formatDateTime } from "#utils/date-format.js";
import WaterBodyChartsModel from "./model.js";

/** "overall" (or no phase) means all phases. */
const phaseFilter = (phase) => (phase && phase !== "overall" ? phase : null);

class WaterBodyChartsCtl {
  /** Line chart for one SP and one parameter. */
  static async timeSeries(req, res) {
    const body = validateBody(req.body, {
      sp_id: { type: "string", required: true },
      parameter_id: { type: "int", required: true },
      phase: { type: "string", nullable: true },
    });

    const rows = await WaterBodyChartsModel.findReadings({
      spId: body.sp_id,
      parameterId: body.parameter_id,
      phase: phaseFilter(body.phase),
    });
    if (!rows.length) return res.json({ message: "No data found" });

    res.json({
      sp_id: body.sp_id,
      parameter: rows[0].parameter_name,
      data: sortBy(rows, "date").map((r) => ({
        date: formatDateTime(r.date),
        value: round(r.value, 2),
        phase: r.phase,
        sp_id: r.sp_id,
        parameter_name: r.parameter_name,
      })),
    });
  }

  /** Heatmap (sp_id x date) for one parameter, optionally a single SP. */
  static async heatmap(req, res) {
    const body = validateBody(req.body, {
      parameter_id: { type: "int", required: true },
      sp_id: { type: "string", nullable: true },
    });

    const rows = await WaterBodyChartsModel.findReadings({
      parameterId: body.parameter_id,
      spId: body.sp_id || null,
    });
    if (!rows.length) return res.json({ message: "No data found" });

    res.json({
      parameter: rows[0].parameter_name,
      heatmap: pivotMean(rows, { index: "sp_id", columns: "date", values: "value", formatColumn: formatDateTime }),
    });
  }

  /** One series per (sp_id, parameter), ordered SP1, SP2, … SP16. */
  static async multiTimeSeries(req, res) {
    const body = validateBody(req.body, {
      sp_ids: { type: "string", list: true, nullable: true },
      parameter_ids: { type: "int", list: true, nullable: true },
      phase: { type: "string", nullable: true },
    });

    const rows = await WaterBodyChartsModel.findReadings({
      spIds: body.sp_ids,
      parameterIds: body.parameter_ids,
      phase: phaseFilter(body.phase),
    });
    if (!rows.length) throw notFound("No data found");

    const charts = groupBy(rows, ["sp_id", "parameter_name", "parameter_id"]).map(({ keys: [sp_id, parameter, parameter_id], rows: group }) => ({
      sp_id,
      parameter,
      parameter_id,
      data: sortBy(group, "date").map((r) => ({
        date: formatDateTime(r.date),
        value: round(r.value, 2),
        phase: r.phase,
      })),
    }));
    res.json(naturalSpSort(charts));
  }

  /** One heatmap per parameter; rows are SP ids in natural order. */
  static async multiHeatmap(req, res) {
    const body = validateBody(req.body, {
      parameter_ids: { type: "int", list: true, required: true },
    });

    const rows = await WaterBodyChartsModel.findReadings({ parameterIds: body.parameter_ids });
    if (!rows.length) throw notFound("No data found");

    const charts = groupBy(rows, ["parameter_id", "parameter_name"]).map(({ keys: [parameter_id, parameter], rows: group }) => {
      const heatmap = pivotMean(group, { index: "sp_id", columns: "date", values: "value", formatColumn: formatDateTime });
      const sorted = Object.fromEntries(Object.entries(heatmap).sort((a, b) => spNumber(a[0]) - spNumber(b[0])));
      return { parameter_id, parameter, heatmap: sorted };
    });
    res.json(charts);
  }
}

export default WaterBodyChartsCtl;
