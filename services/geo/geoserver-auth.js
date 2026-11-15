import env from "#config/env.config.js";

/** Basic-auth header for the read-only GeoServer service account (server-side only). */
export function geoserverAuthHeaders() {
  if (!env.GEOSERVER_USER || !env.GEOSERVER_PASSWORD) return {};
  const token = Buffer.from(`${env.GEOSERVER_USER}:${env.GEOSERVER_PASSWORD}`, "utf8").toString("base64");
  return { Authorization: `Basic ${token}` };
}
