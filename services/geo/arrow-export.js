import fs from "fs/promises";
import { Table, tableToIPC, vectorFromArray, Float64, Utf8, Bool, Binary } from "apache-arrow";
import * as parquet from "parquet-wasm";

/** Column type inferred from the non-null values (mixed -> string). */
function inferType(values) {
  const present = values.filter((v) => v !== null && v !== undefined);
  if (present.length && present.every((v) => typeof v === "number")) return "number";
  if (present.length && present.every((v) => typeof v === "boolean")) return "bool";
  return "string";
}

function toVector(values, kind) {
  if (kind === "number") return vectorFromArray(values.map((v) => (v == null ? null : v)), new Float64());
  if (kind === "bool") return vectorFromArray(values.map((v) => (v == null ? null : v)), new Bool());
  return vectorFromArray(
    values.map((v) => (v == null ? null : typeof v === "object" ? JSON.stringify(v) : String(v))),
    new Utf8(),
  );
}

/**
 * GeoParquet 1.0 / GeoArrow-style table: attribute columns + WKB "geometry" column,
 * with the "geo" schema metadata geopandas writes (to_parquet / to_feather).
 */
function buildTable(layer) {
  const features = layer.features.map((f) => JSON.parse(f.feature));
  const columns = [];
  for (const f of features) {
    for (const key of Object.keys(f.properties || {})) if (!columns.includes(key) && key !== "geometry") columns.push(key);
  }

  const vectors = {};
  for (const col of columns) {
    const values = features.map((f) => f.properties?.[col] ?? null);
    vectors[col] = toVector(values, inferType(values));
  }
  vectors.geometry = vectorFromArray(
    layer.features.map((f) => (f.wkb ? new Uint8Array(f.wkb) : null)),
    new Binary(),
  );

  const geometryTypes = [...new Set(features.map((f) => f.geometry?.type).filter(Boolean))];
  const geo = {
    version: "1.0.0",
    primary_column: "geometry",
    columns: {
      geometry: {
        encoding: "WKB",
        geometry_types: geometryTypes,
        // Omitted crs means OGC:CRS84 (lon/lat WGS84). Other SRIDs are flagged
        // as unknown (null) because PROJJSON is not available here.
        ...(layer.srid !== 4326 && { crs: null }),
      },
    },
  };

  const table = new Table(vectors);
  table.schema.metadata.set("geo", JSON.stringify(geo));
  return table;
}

/** kind: "parquet" | "feather" */
export async function writeArrowFile(layer, kind, dest) {
  const table = buildTable(layer);
  if (kind === "feather") {
    await fs.writeFile(dest, tableToIPC(table, "file"));
    return;
  }
  const wasmTable = parquet.Table.fromIPCStream(tableToIPC(table, "stream"));
  const props = new parquet.WriterPropertiesBuilder().setCompression(parquet.Compression.SNAPPY).build();
  await fs.writeFile(dest, parquet.writeParquet(wasmTable, props));
}
