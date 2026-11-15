import fs from "fs";
import HttpError from "#utils/http-error.js";
import { formatDateTime } from "#utils/date-format.js";
import { DATA_DIR } from "#services/files/data-dir.js";
import { scanFiles } from "#services/files/scan-files.js";
import { RASTER_EXTENSIONS } from "#services/raster/raster-analysis.service.js";
import audit from "#utils/audit-log.js";
import DataLayersModel from "./model.js";

const serialize = (f) => ({
  id: f.id,
  file_name: f.file_name,
  relative_path: f.relative_path,
  file_type: f.file_type,
  is_deleted: Boolean(f.is_deleted),
  created_date: formatDateTime(f.created_date),
  updated_date: formatDateTime(f.updated_date),
});

class DataLayersCtl {
  /**
   * Reconcile tbl_file_metadata with DATA_DIR: add new files, reactivate files that
   * came back, soft-delete missing ones and record file-type changes.
   * Rows are matched by relative_path, so rows created by the FastAPI container
   * (absolute paths under /app/data_layers) are recognised after the move.
   */
  static async sync(req, res) {
    if (!fs.existsSync(DATA_DIR)) throw new HttpError(404, "Base data directory not found");

    const scanned = await scanFiles(DATA_DIR);
    const existing = await DataLayersModel.findAll();
    const byRel = new Map(existing.map((f) => [f.relative_path, f]));
    const scannedRel = new Set(scanned.map((f) => f.relative_path));

    const toCreate = [];
    const toReactivate = [];
    const typeChanges = [];
    for (const f of scanned) {
      const row = byRel.get(f.relative_path);
      if (!row) {
        toCreate.push(f);
        continue;
      }
      if (row.is_deleted) toReactivate.push(row.id);
      if (row.file_type !== f.file_type) typeChanges.push({ id: row.id, file_type: f.file_type });
    }
    const toMarkDeleted = existing.filter((f) => !scannedRel.has(f.relative_path) && !f.is_deleted).map((f) => f.id);

    // Guard against a wrong/empty DATA_DIR silently soft-deleting the whole catalogue.
    const live = existing.filter((f) => !f.is_deleted).length;
    const massDelete = live > 0 && toMarkDeleted.length > live / 2;
    if ((scanned.length === 0 || massDelete) && req.query.confirm !== "true") {
      audit(req, "data_layers.sync", { outcome: "denied", reason: "mass_delete", would_delete: toMarkDeleted.length, live });
      throw new HttpError(
        409,
        `Sync would mark ${toMarkDeleted.length} of ${live} files as deleted. Check DATA_DIR; repeat with ?confirm=true if intended.`,
      );
    }

    await DataLayersModel.applySync({ toCreate, toReactivate, toMarkDeleted, typeChanges });

    const result = {
      added: toCreate.length,
      marked_deleted: toMarkDeleted.length,
      updated: toReactivate.length + typeChanges.length,
      total: scanned.length,
    };
    audit(req, "data_layers.sync", { outcome: "success", ...result });
    res.json(result);
  }

  static async listFiles(req, res) {
    const files = await DataLayersModel.findLive();
    audit(req, "data_layers.list", { outcome: "success" });
    if (!files.length) throw new HttpError(404, "No files found in database");
    res.json(files.map(serialize));
  }

  static async purge(req, res) {
    const purged = await DataLayersModel.purgeDeleted();
    audit(req, "data_layers.purge", { outcome: "success", purged });
    if (purged === 0) throw new HttpError(404, "No deleted files to purge");
    res.json({ purged });
  }

  static async listRasters(_req, res) {
    const types = [...RASTER_EXTENSIONS].map((e) => e.slice(1));
    const files = await DataLayersModel.findLive({ file_type: { in: types } });
    if (!files.length) throw new HttpError(404, "No raster files found");
    res.json(files.map(serialize));
  }
}

export default DataLayersCtl;
