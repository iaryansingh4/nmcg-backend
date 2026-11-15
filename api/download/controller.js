import fs from "fs";
import path from "path";
import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";
import { validateBody } from "#utils/validate.js";
import logger, { errorSummary } from "#utils/logger.js";
import audit from "#utils/audit-log.js";
import { makeTempDir, removeTempDir } from "#services/files/temp-dir.js";
import { sendZip } from "#services/files/zip.js";
import { exportLayer, VECTOR_FORMATS } from "#services/geo/vector-export.service.js";
import { downloadCoverage } from "#services/geo/geoserver.service.js";
import { EXPORTABLE_RASTER_LAYERS } from "#constants/export-layers.js";
import DownloadModel from "./model.js";

const RASTER_FORMATS = new Set(["tiff", "png"]);

// At most 20 layers per request: each export is CPU/disk heavy.
const SPEC = {
  layer_names: { type: "string", list: true, required: true, maxItems: 20, maxLength: 200 },
  format: { type: "string", required: true, maxLength: 20 },
};

/** Legacy download errors were `{"message": ...}`, not `{"detail": ...}`. */
const messageError = (status, message) => new HttpError(status, message, { body: { message } });

// Global concurrency limit for exports (all users).
let running = 0;

/**
 * Run `work(dir)` with an export slot and a fresh temp dir; both are released when
 * the response ends or the client disconnects.
 */
async function withExportSlot(res, work) {
  if (running >= env.EXPORT_MAX_CONCURRENT) {
    throw new HttpError(429, "The server is busy with other downloads. Please try again in a minute.");
  }
  running += 1;
  let released = false;
  const dir = await makeTempDir();
  const release = () => {
    if (released) return;
    released = true;
    running -= 1;
    removeTempDir(dir);
  };
  res.on("close", release);
  try {
    return await work(dir);
  } catch (err) {
    release();
    throw err;
  }
}

class DownloadCtl {
  /** ZIP of allow-listed PostGIS layers in the requested format. Layers that fail are skipped. */
  static async vector(req, res) {
    const body = validateBody(req.body, SPEC);
    const format = body.format.toLowerCase();
    if (!VECTOR_FORMATS[format]) throw messageError(400, `Unsupported vector format: ${body.format}`);

    const allowed = await DownloadModel.vectorLayers();
    await withExportSlot(res, async (dir) => {
      const files = [];
      for (const name of body.layer_names) {
        if (res.destroyed) return; // client gave up: stop working
        try {
          if (!allowed.has(name)) throw new Error("not an exportable layer");
          const count = await DownloadModel.featureCount(name);
          if (count > env.EXPORT_MAX_FEATURES) throw new Error(`too many features (${count})`);
          const features = await DownloadModel.layerFeatures(name);
          const layer = { name, srid: allowed.get(name), features };
          files.push(...(await exportLayer(layer, format, path.join(dir, name))));
        } catch (err) {
          logger.warn("vector export skipped", { layer: name, format, error: errorSummary(err) });
        }
      }
      if (res.destroyed) return;
      audit(req, "data.export.vector", { outcome: files.length ? "success" : "failure", layers: body.layer_names, format });
      if (!files.length) throw messageError(404, "No vector layers could be exported");
      await sendZip(res, files, "vector_layers.zip");
    });
  }

  /** ZIP of allow-listed GeoServer coverages (WCS GetCoverage). Layers that fail are skipped. */
  static async raster(req, res) {
    const body = validateBody(req.body, SPEC);
    const format = body.format;

    await withExportSlot(res, async (dir) => {
      const files = [];
      let totalBytes = 0;
      if (RASTER_FORMATS.has(format)) {
        for (const name of body.layer_names) {
          if (res.destroyed) return;
          const dest = path.join(dir, `${name}.${format}`);
          try {
            if (!EXPORTABLE_RASTER_LAYERS.has(name)) throw new Error("not an exportable layer");
            if (totalBytes >= env.EXPORT_MAX_TOTAL_BYTES) throw new Error("request size budget exhausted");
            await downloadCoverage(name, format, dest, env.EXPORT_MAX_TOTAL_BYTES - totalBytes);
            totalBytes += fs.statSync(dest).size;
            files.push(dest);
          } catch (err) {
            logger.warn("raster download skipped", { layer: name, error: errorSummary(err) });
          }
        }
      } else {
        logger.warn("unsupported raster format", { format });
      }
      if (res.destroyed) return;
      audit(req, "data.export.raster", { outcome: files.length ? "success" : "failure", layers: body.layer_names, format });
      if (!files.length) throw messageError(404, "No raster layers could be exported");
      await sendZip(res, files, "raster_layers.zip");
    });
  }
}

export default DownloadCtl;
