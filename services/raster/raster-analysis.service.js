import fs from "fs/promises";
import path from "path";
import gdal from "./gdal.js";
import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";
import logger, { errorSummary } from "#utils/logger.js";
import {
  geometryOf,
  sourceSrs,
  crsLabel,
  toDatasetCrs,
  invertGeoTransform,
  datasetBounds,
  polygonRings,
  polygonWindow,
  rasterizePolygon,
} from "./geometry.js";

// .vrt is deliberately excluded: a VRT can reference arbitrary files or URLs.
export const RASTER_EXTENSIONS = new Set([".tif", ".tiff", ".img", ".jp2"]);
const NO_DATA = -9999;

async function withDataset(rasterPath, fn) {
  const ds = await gdal.openAsync(rasterPath);
  try {
    return await fn(ds);
  } finally {
    ds.close();
  }
}

/** Predicate for "valid" pixels: finite and not the band's nodata value. */
function validator(band) {
  const nodata = band.noDataValue;
  if (nodata === null || nodata === undefined || Number.isNaN(nodata)) return (v) => Number.isFinite(v);
  // Float32 rasters store nodata at float32 precision.
  const nd = band.dataType === gdal.GDT_Float32 ? Math.fround(nodata) : nodata;
  return (v) => Number.isFinite(v) && v !== nd;
}

/** Valid pixel values of band 1 whose centres fall inside the polygon. */
async function polygonPixels(ds, polyGeojson) {
  const geometry = toDatasetCrs(geometryOf(polyGeojson), sourceSrs(polyGeojson), ds);
  const rings = polygonRings(geometry);
  const win = polygonWindow(ds, rings);
  if (!win) return { overlaps: false, values: new Float64Array(0) };
  if (win.width * win.height > env.MAX_RASTER_WINDOW_PIXELS) {
    throw new HttpError(413, "Polygon covers too large an area of this raster; draw a smaller polygon.");
  }

  const band = ds.bands.get(1);
  const data = await band.pixels.readAsync(win.x, win.y, win.width, win.height);
  const mask = rasterizePolygon(ds, rings, win);
  const isValid = validator(band);

  const out = new Float64Array(mask.length);
  let n = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] && isValid(data[i])) out[n++] = data[i];
  }
  return { overlaps: true, values: out.subarray(0, n), float32: band.dataType === gdal.GDT_Float32 };
}

/**
 * numpy.histogram(values, bins). numpy does the binning in the array's dtype, so for
 * Float32 rasters every intermediate is rounded to float32 (`float32: true`) to land
 * on exactly the same bin edges and counts.
 */
export function histogram(values, bins = 50, { float32 = false } = {}) {
  const f = float32 ? Math.fround : (x) => x;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (lo === hi) {
    lo = f(lo - 0.5);
    hi = f(hi + 0.5);
  }
  const range = f(hi - lo);
  const step = f(range / bins);
  const edges = Array.from({ length: bins + 1 }, (_, i) => f(f(i * step) + lo));
  edges[bins] = hi;

  const counts = new Array(bins).fill(0);
  for (const v of values) {
    let idx = Math.floor(f(f(f(v - lo) / range) * bins));
    if (idx >= bins) idx = bins - 1;
    if (idx < 0) idx = 0;
    if (v < edges[idx]) idx -= 1;
    else if (idx !== bins - 1 && v >= edges[idx + 1]) idx += 1;
    counts[idx] += 1;
  }
  return { bins: edges, counts };
}

export function summaryStats(values) {
  const n = values.length;
  let min = Infinity, max = -Infinity, total = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    total += v;
  }
  const avg = total / n;
  let sq = 0;
  for (const v of values) sq += (v - avg) ** 2;
  const sorted = Float64Array.from(values).sort();
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const safe = (x) => (Number.isFinite(x) ? x : null);
  return { Min: safe(min), Max: safe(max), "Raster Avg": safe(avg), Median: safe(median), "Std Dev": safe(Math.sqrt(sq / n)) };
}

/** Min/Max/Mean/Median/Std + 50-bin histogram of the pixels inside a polygon. */
export async function zonalStats(rasterPath, polyGeojson) {
  return withDataset(rasterPath, async (ds) => {
    const { overlaps, values, float32 } = await polygonPixels(ds, polyGeojson);
    if (!overlaps) throw new HttpError(400, "Polygon is outside raster extent.");
    if (!values.length) throw new HttpError(400, "No valid pixels inside polygon.");
    return { stats: summaryStats(values), histogram: histogram(values, 50, { float32 }) };
  });
}

/** Pixel value of band 1 at a point (-9999 when outside the raster or nodata). */
export async function identifyPoint(rasterPath, pointGeojson) {
  return withDataset(rasterPath, async (ds) => {
    const geometry = toDatasetCrs(geometryOf(pointGeojson), sourceSrs(pointGeojson), ds);
    if (geometry.type !== "Point") throw new HttpError(400, "Geometry must be a Point.");

    const [lon, lat] = geometry.coordinates;
    const crs = crsLabel(ds.srs);
    const b = datasetBounds(ds);
    if (!(b.minx <= lon && lon <= b.maxx && b.miny <= lat && lat <= b.maxy)) {
      return { coordinate: { lon, lat }, value: NO_DATA, crs, message: "Point is outside raster extent (no data)." };
    }

    const { col, row } = invertGeoTransform(ds.geoTransform)(lon, lat);
    const { x: width, y: height } = ds.rasterSize;
    const c = Math.min(width - 1, Math.max(0, Math.floor(col)));
    const r = Math.min(height - 1, Math.max(0, Math.floor(row)));

    const band = ds.bands.get(1);
    const [raw] = await band.pixels.readAsync(c, r, 1, 1);
    const value = validator(band)(raw) ? Number(raw) : NO_DATA;
    return { coordinate: { lon, lat }, value, crs };
  });
}

/** "<anything>_YYYYMMDD" -> "YYYY-MM-DD", else the file stem. */
export function timeSeriesLabel(fileName) {
  const stem = path.parse(fileName).name;
  const token = stem.split("_").at(-1);
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(token);
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]) {
      return `${m[1]}-${m[2]}-${m[3]}`;
    }
  }
  return stem;
}

/** Mean pixel value inside the polygon for every raster of a time-series folder. */
export async function timeSeriesZonalMean(folderPath, folderName, polyGeojson) {
  let entries;
  try {
    entries = await fs.readdir(folderPath, { withFileTypes: true });
  } catch {
    throw new HttpError(404, `Folder not found: ${folderName}`);
  }
  const files = entries
    .filter((e) => e.isFile() && RASTER_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!files.length) throw new HttpError(404, "No rasters found in the specified time-series folder.");

  const chartData = [];
  const means = [];
  for (const name of files) {
    try {
      const values = await withDataset(path.join(folderPath, name), async (ds) => (await polygonPixels(ds, polyGeojson)).values);
      if (!values.length) continue;
      let total = 0;
      for (const v of values) total += v;
      const meanValue = total / values.length;
      means.push(meanValue);
      chartData.push({ date: timeSeriesLabel(name), mean_value: meanValue });
    } catch (err) {
      if (err instanceof HttpError) throw err; // bad input geometry: report it, don't skip
      logger.warn("time-series raster skipped", { file: name, error: errorSummary(err) });
    }
  }

  if (!chartData.length) {
    throw new HttpError(400, "No valid data computed for polygon across time-series rasters.");
  }
  return {
    layer_folder: folderName,
    chart_data: chartData,
    summary: {
      min: Math.min(...means),
      max: Math.max(...means),
      avg: means.reduce((s, v) => s + v, 0) / means.length,
      count: means.length,
    },
  };
}
