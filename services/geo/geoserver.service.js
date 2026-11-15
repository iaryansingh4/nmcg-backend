import fs from "fs";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import env from "#config/env.config.js";
import { geoserverAuthHeaders } from "./geoserver-auth.js";

// Bare layer names only (no "workspace:" prefix from clients); the workspace is pinned
// from configuration so no coverage outside it can be requested.
const LAYER_NAME_RE = /^[A-Za-z0-9_.-]{1,200}$/;

export const isValidCoverageName = (name) => typeof name === "string" && LAYER_NAME_RE.test(name);

/**
 * Download `<GEOSERVER_WORKSPACE>__<name>` via WCS 2.0.1 GetCoverage into `destPath`.
 * `maxBytes` caps this file (and never exceeds GEOSERVER_MAX_BYTES). Throws on any failure.
 */
export async function downloadCoverage(name, format, destPath, maxBytes = env.GEOSERVER_MAX_BYTES) {
  if (!env.GEOSERVER_URL) throw new Error("GEOSERVER_URL is not configured");
  if (!isValidCoverageName(name)) throw new Error(`Invalid coverage name: ${name}`);
  const limit = Math.min(maxBytes, env.GEOSERVER_MAX_BYTES);

  const params = new URLSearchParams({
    service: "WCS",
    version: "2.0.1",
    request: "GetCoverage",
    coverageId: `${env.GEOSERVER_WORKSPACE}__${name}`,
    format: `image/${format}`,
  });
  const response = await fetch(`${env.GEOSERVER_URL}/wcs?${params}`, {
    headers: geoserverAuthHeaders(),
    signal: AbortSignal.timeout(env.GEOSERVER_TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok || !response.body) {
    throw new Error(`GeoServer responded ${response.status}`);
  }
  // GeoServer reports WCS errors as 200 + XML exception report.
  const type = response.headers.get("content-type") || "";
  if (type.includes("xml")) {
    const text = await response.text();
    throw new Error(`GeoServer exception: ${text.slice(0, 300)}`);
  }
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > limit) throw new Error(`Coverage too large (${declared} bytes)`);

  let received = 0;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      received += chunk.length;
      if (received > limit) cb(new Error("Coverage exceeds the download size limit"));
      else cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), limiter, fs.createWriteStream(destPath));
}
