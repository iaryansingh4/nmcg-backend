import fs from "fs/promises";
import path from "path";
import gdal from "#services/raster/gdal.js";
import { writeArrowFile } from "./arrow-export.js";

/**
 * Export formats offered by the dashboard (lower-cased `format` value).
 * GDAL formats go through gdal-async's bundled GDAL; Parquet/Feather are written
 * with Apache Arrow because the bundled GDAL has no Arrow drivers.
 */
export const VECTOR_FORMATS = Object.freeze({
  geojson: { driver: "GeoJSON", ext: ".geojson" },
  shapefile: { driver: "ESRI Shapefile", ext: ".shp" },
  gpkg: { driver: "GPKG", ext: ".gpkg", nln: true },
  kml: { driver: "KML", ext: ".kml" },
  gml: { driver: "GML", ext: ".gml" },
  mapinfo: { driver: "MapInfo File", ext: ".tab" },
  sqlite: { driver: "SQLite", ext: ".sqlite", nln: true },
  csv: { driver: "CSV", ext: ".csv", lco: ["GEOMETRY=AS_WKT"] },
  parquet: { arrow: "parquet", ext: ".parquet" },
  feather: { arrow: "feather", ext: ".feather" },
});

/**
 * Write one layer in `format` into `outDir` (created). Returns the produced files
 * (multi-file formats such as Shapefile/MapInfo yield several).
 *
 * @param {{name: string, srid: number, features: {feature: string, wkb: Uint8Array}[]}} layer
 */
export async function exportLayer(layer, format, outDir) {
  const spec = VECTOR_FORMATS[format];
  if (!spec) throw new Error(`Unsupported vector format: ${format}`);
  await fs.mkdir(outDir, { recursive: true });
  const dest = path.join(outDir, `${layer.name}${spec.ext}`);

  if (spec.arrow) {
    await writeArrowFile(layer, spec.arrow, dest);
    return [dest];
  }

  // PostGIS -> GeoJSON (in the layer's own CRS) -> GDAL driver.
  const srcPath = path.join(path.dirname(outDir), `${layer.name}.__src.geojson`);
  const collection = `{"type":"FeatureCollection","features":[${layer.features.map((f) => f.feature).join(",")}]}`;
  await fs.writeFile(srcPath, collection, "utf8");

  const src = await gdal.openAsync(srcPath);
  try {
    const args = ["-f", spec.driver];
    if (layer.srid > 0) args.push("-a_srs", `EPSG:${layer.srid}`);
    if (spec.nln) args.push("-nln", layer.name);
    for (const lco of spec.lco || []) args.push("-lco", lco);
    const out = await gdal.vectorTranslateAsync(dest, src, args);
    out.close();
  } finally {
    src.close();
    await fs.rm(srcPath, { force: true });
  }

  const produced = await fs.readdir(outDir);
  return produced.map((f) => path.join(outDir, f));
}
