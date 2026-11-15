import HttpError from "#utils/http-error.js";
import { validateBody } from "#utils/validate.js";
import { resolveFileEntry, timeSeriesFolder } from "#services/files/data-dir.js";
import { zonalStats, identifyPoint, timeSeriesZonalMean } from "#services/raster/raster-analysis.service.js";
import RasterToolsModel from "./model.js";

const LAYER_NAME = { type: "string", required: true, maxLength: 200 };

async function rasterPathFor(layerName) {
  const entry = await RasterToolsModel.findRaster(layerName);
  if (!entry) throw new HttpError(404, `Raster '${layerName}' not found in database.`);
  return resolveFileEntry(entry);
}

// `raster_path` (an absolute server path) is no longer included in responses:
// information disclosure, and the dashboard never used it.
class RasterToolsCtl {
  static async zonalStats(req, res) {
    const body = validateBody(req.body, { layer_name: LAYER_NAME, poly_geojson: { type: "object", required: true } });
    const result = await zonalStats(await rasterPathFor(body.layer_name), body.poly_geojson);
    res.json({ layer_name: body.layer_name, ...result });
  }

  static async identifyPoint(req, res) {
    const body = validateBody(req.body, { layer_name: LAYER_NAME, point_geojson: { type: "object", required: true } });
    const { coordinate, value, crs, message } = await identifyPoint(await rasterPathFor(body.layer_name), body.point_geojson);
    res.json({ layer_name: body.layer_name, coordinate, value, crs, ...(message && { message }) });
  }

  static async timeSeriesZonalMean(req, res) {
    const body = validateBody(req.body, {
      layer_folder: { type: "string", required: true, maxLength: 120 },
      poly_geojson: { type: "object", required: true },
    });
    const folder = timeSeriesFolder(body.layer_folder);
    res.json(await timeSeriesZonalMean(folder, body.layer_folder, body.poly_geojson));
  }
}

export default RasterToolsCtl;
