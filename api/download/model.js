import prisma, { Prisma } from "#config/db.config.js";
import { EXPORTABLE_VECTOR_LAYERS } from "#constants/export-layers.js";

let cache = { at: 0, layers: null };
const CACHE_MS = 5 * 60 * 1000;

class DownloadModel {
  /**
   * Exportable PostGIS layers: the dashboard's download menu (allow-list) intersected
   * with public tables whose geometry column is "geometry". Map name -> SRID, cached
   * 5 minutes. Client-supplied names are only used after matching this map.
   */
  static async vectorLayers() {
    if (cache.layers && Date.now() - cache.at < CACHE_MS) return cache.layers;
    const rows = await prisma.$queryRaw`
      SELECT f_table_name::text AS name, srid::int AS srid
      FROM geometry_columns
      WHERE f_table_schema = 'public' AND f_geometry_column = 'geometry'`;
    const layers = new Map(rows.filter((r) => EXPORTABLE_VECTOR_LAYERS.has(r.name)).map((r) => [r.name, r.srid]));
    cache = { at: Date.now(), layers };
    return layers;
  }

  static async featureCount(tableName) {
    const ident = Prisma.raw(`"${tableName.replaceAll('"', '""')}"`);
    const [row] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM ${ident}`;
    return row.n;
  }

  /** Every row of an allow-listed layer as a GeoJSON Feature string + WKB geometry. */
  static async layerFeatures(tableName) {
    const ident = Prisma.raw(`"${tableName.replaceAll('"', '""')}"`);
    return await prisma.$queryRaw`
      SELECT ST_AsGeoJSON(t.*)::text AS feature,
             ST_AsBinary(t.geometry) AS wkb
      FROM ${ident} t`;
  }
}

export default DownloadModel;
