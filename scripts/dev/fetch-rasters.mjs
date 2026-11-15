// Dev-only: mirror selected production rasters into the local DATA_DIR via GeoServer WCS,
// at the relative paths recorded in tbl_file_metadata (read-only DB access), so the
// raster tools can be exercised locally against real data.
//   node scripts/dev/fetch-rasters.mjs COD_During BOD_During --series BOD_time_series
import "dotenv/config";
import fs from "fs";
import path from "path";
import pg from "pg";

const args = process.argv.slice(2);
const seriesIdx = args.indexOf("--series");
const names = seriesIdx > -1 ? args.slice(0, seriesIdx) : args;
const series = seriesIdx > -1 ? args.slice(seriesIdx + 1) : [];
const geoserver = (process.env.GEOSERVER_URL || "").replace(/\/+$/, "");
const dataDir = path.resolve(process.env.DATA_DIR);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query("SET default_transaction_read_only = on");

async function fetchTo(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.includes("tiff")) {
    throw new Error(`HTTP ${res.status} ${type} ${(await res.text()).slice(0, 200)}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

const wcs = (coverageId, extra = "") =>
  `${geoserver}/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${encodeURIComponent(coverageId)}&format=image/tiff${extra}`;

for (const name of names) {
  const { rows } = await client.query(
    "SELECT relative_path FROM tbl_file_metadata WHERE file_name=$1 AND is_deleted=false AND file_type='tif' ORDER BY created_date DESC LIMIT 1",
    [name],
  );
  if (!rows.length) { console.log(`skip ${name}: not in tbl_file_metadata`); continue; }
  try {
    await fetchTo(wcs(name), path.join(dataDir, rows[0].relative_path));
    console.log(`ok   ${rows[0].relative_path}`);
  } catch (err) { console.log(`fail ${name}: ${err.message}`); }
}

for (const folder of series) {
  const { rows } = await client.query(
    "SELECT file_name, relative_path FROM tbl_file_metadata WHERE relative_path LIKE $1 AND is_deleted=false ORDER BY file_name",
    [`time_series/${folder}/%`],
  );
  for (const r of rows) {
    const m = /_(\d{4})(\d{2})(\d{2})$/.exec(r.file_name);
    if (!m) continue;
    const subset = `&subset=${encodeURIComponent(`time("${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z")`)}`;
    try {
      await fetchTo(wcs(folder, subset), path.join(dataDir, r.relative_path));
      console.log(`ok   ${r.relative_path}`);
    } catch (err) { console.log(`fail ${r.relative_path}: ${err.message}`); }
  }
}
await client.end();
