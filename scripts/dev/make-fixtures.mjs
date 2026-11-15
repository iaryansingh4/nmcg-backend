// Dev-only: writes small synthetic GeoTIFFs used to compare the raster tools of the
// Node service with the legacy FastAPI service.  Usage: node scripts/dev/make-fixtures.mjs <dataDir>
import fs from "fs";
import path from "path";
import gdal from "../../services/raster/gdal.js";

const root = path.resolve(process.argv[2] || "tmp/data");

function writeTiff(file, { epsg, origin, pixel, width, height, nodata, value }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const ds = gdal.open(file, "w", "GTiff", width, height, 1, gdal.GDT_Float32);
  ds.srs = gdal.SpatialReference.fromEPSG(epsg);
  ds.geoTransform = [origin[0], pixel, 0, origin[1], 0, -pixel];
  const band = ds.bands.get(1);
  if (nodata !== undefined) band.noDataValue = nodata;
  const data = new Float32Array(width * height);
  for (let r = 0; r < height; r += 1) for (let c = 0; c < width; c += 1) data[r * width + c] = value(c, r);
  band.pixels.write(0, 0, width, height, data);
  ds.flush();
  ds.close();
}

// Water-quality style raster in WGS84 with a nodata hole.
writeTiff(path.join(root, "Water Quality", "Cod (Ppm)", "COD_During.tif"), {
  epsg: 4326, origin: [81.8, 25.48], pixel: 0.0015, width: 100, height: 70, nodata: -9999,
  value: (c, r) => (c > 40 && c < 46 && r > 30 && r < 36 ? -9999 : 9 + c * 0.01 + r * 0.003),
});

// Index raster in UTM 44N (exercises reprojection of the input geometry).
writeTiff(path.join(root, "NDWI_Masked_24Dec2023.tif"), {
  epsg: 32644, origin: [578000, 2818000], pixel: 30, width: 400, height: 400, nodata: -9999,
  value: (c, r) => Math.sin(c / 40) * Math.cos(r / 50),
});

// Time series.
for (const [i, day] of ["20250113", "20250114", "20250129"].entries()) {
  writeTiff(path.join(root, "time_series", "BOD_time_series", `BOD_${day}.tif`), {
    epsg: 4326, origin: [81.8, 25.48], pixel: 0.0015, width: 100, height: 70, nodata: -9999,
    value: (c, r) => 5 + i * 0.3 + (c + r) * 0.002,
  });
}

console.log(`fixtures written to ${root}`);
