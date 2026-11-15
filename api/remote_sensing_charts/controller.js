import { validateBody } from "#utils/validate.js";
import { notFound } from "#utils/http-error.js";
import { groupBy, sortBy, round, naturalSpSort } from "#utils/data-frame.js";
import { formatDateTime } from "#utils/date-format.js";
import RemoteSensingChartsModel from "./model.js";

/** Python repr of a list of strings / None, as the legacy 404 messages printed it. */
const pyRepr = (list) => (list == null ? "None" : `[${list.map((s) => `'${s}'`).join(", ")}]`);

const points = (rows) => sortBy(rows, "date").map((r) => ({ date: formatDateTime(r.date), value: round(r.value, 2) }));

class RemoteSensingChartsCtl {
  /** Per SP: every index as its own series. An empty sp_ids list is a 404. */
  static async bySpIds(req, res) {
    const body = validateBody(req.body, { sp_ids: { type: "string", list: true, required: true } });
    const rows = await RemoteSensingChartsModel.findIndices({ spIds: body.sp_ids, strictSpIds: true });
    // The dashboard relies on this 404 (empty sp_ids) to fall back to /by_indices.
    if (!rows.length) throw notFound(`No data found for SP_IDs=${pyRepr(body.sp_ids)}`);

    const charts = groupBy(rows, ["sp_id"]).map(({ keys: [sp_id], rows: spRows }) => ({
      sp_id,
      indices: groupBy(spRows, ["index_name"]).map(({ keys: [index], rows: idxRows }) => ({ index, data: points(idxRows) })),
    }));
    res.json(naturalSpSort(charts));
  }

  /** Per index: every SP as its own series. Empty filters mean "all". */
  static async byIndices(req, res) {
    const body = validateBody(req.body, {
      sp_ids: { type: "string", list: true, required: true },
      index_names: { type: "string", list: true, nullable: true },
    });
    const rows = await RemoteSensingChartsModel.findIndices({ spIds: body.sp_ids, indexNames: body.index_names });
    if (!rows.length) {
      throw notFound(`No data found for SP_IDs=${pyRepr(body.sp_ids)}, index_names=${pyRepr(body.index_names)}`);
    }

    res.json(
      groupBy(rows, ["index_name"]).map(({ keys: [index], rows: idxRows }) => ({
        index,
        sp_ids: naturalSpSort(groupBy(idxRows, ["sp_id"]).map(({ keys: [sp_id], rows: spRows }) => ({ sp_id, data: points(spRows) }))),
      })),
    );
  }
}

export default RemoteSensingChartsCtl;
