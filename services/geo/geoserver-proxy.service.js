import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";

/**
 * Allow-list for the authenticated GeoServer map proxy (/v1/geoserver/*).
 *
 * The browser never talks to GeoServer: it asks the API, which forwards only the
 * read-only OGC requests the dashboard uses, for one workspace, with a sanitised
 * parameter set, adding the service-account credentials server-side.
 * Parameters that make GeoServer fetch remote content or run SQL (sld, sld_body,
 * env, viewparams, cql_filter, filter, format_options, …) are never forwarded.
 */

const ALLOWED_REQUESTS = {
  wms: new Set(["getmap", "getlegendgraphic", "getstyles", "getcapabilities", "getfeatureinfo"]),
  wfs: new Set(["getfeature"]),
};

// Forwarded parameters (lower-case; OGC parameter names are case-insensitive).
const ALLOWED_PARAMS = new Set([
  "service", "version", "request",
  "layers", "layer", "styles", "style", "format", "transparent", "bgcolor",
  "width", "height", "srs", "crs", "bbox", "time", "elevation", "tiled",
  "legend_options", "scale", "rule", "sld_version", "exceptions",
  "query_layers", "info_format", "feature_count", "x", "y", "i", "j",
  "typename", "typenames", "outputformat", "maxfeatures", "count", "srsname", "propertyname",
]);

const LAYER_PARAMS = new Set(["layers", "layer", "query_layers", "typename", "typenames"]);
const IMAGE_FORMATS = new Set(["image/png", "image/png8", "image/jpeg", "image/webp", "image/png; mode=8bit"]);
const FEATURE_FORMATS = new Set(["application/json", "json"]);
const INFO_FORMATS = new Set(["application/json", "text/plain"]);
const MAX_PIXELS_SIDE = 2048;
const MAX_FEATURES = 100000;
const LAYER_RE = /^[A-Za-z0-9_.-]{1,200}$/;

const reject = (msg) => new HttpError(400, msg);

/** Returns true when the request is a legend image (allowed without a session). */
export function isLegendRequest(query) {
  const request = Object.entries(query).find(([k]) => k.toLowerCase() === "request")?.[1];
  return typeof request === "string" && request.toLowerCase() === "getlegendgraphic";
}

/**
 * Validate and rebuild the query for `service` ("wms" | "wfs"). Returns
 * { params: URLSearchParams, request: string } or throws HttpError(400/404).
 */
export function buildUpstreamQuery(service, query) {
  const allowed = ALLOWED_REQUESTS[service];
  if (!allowed) throw new HttpError(404, "Not Found");

  const params = new URLSearchParams();
  for (const [rawKey, rawValue] of Object.entries(query)) {
    if (Array.isArray(rawValue)) throw reject(`Duplicate parameter: ${rawKey}`);
    if (typeof rawValue !== "string" || rawValue.length > 2000) throw reject(`Invalid parameter: ${rawKey}`);
    const key = rawKey.toLowerCase();
    if (!ALLOWED_PARAMS.has(key)) continue; // silently drop anything not on the list
    let value = rawValue;

    if (LAYER_PARAMS.has(key)) {
      value = value
        .split(",")
        .map((item) => {
          const name = item.trim().replace(new RegExp(`^${env.GEOSERVER_WORKSPACE}:`), "");
          if (!LAYER_RE.test(name)) throw reject("Invalid layer name");
          return `${env.GEOSERVER_WORKSPACE}:${name}`;
        })
        .join(",");
    }
    if (key === "width" || key === "height") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > MAX_PIXELS_SIDE) throw reject(`${key} must be 1-${MAX_PIXELS_SIDE}`);
    }
    if (key === "maxfeatures" || key === "count") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1) throw reject(`Invalid ${key}`);
      value = String(Math.min(n, MAX_FEATURES));
    }
    if (key === "format" && !IMAGE_FORMATS.has(value.toLowerCase())) throw reject("Unsupported image format");
    if (key === "outputformat" && !FEATURE_FORMATS.has(value.toLowerCase())) throw reject("Unsupported output format");
    if (key === "info_format" && !INFO_FORMATS.has(value.toLowerCase())) throw reject("Unsupported info format");
    params.set(key, value);
  }

  const request = (params.get("request") || "").toLowerCase();
  if (!allowed.has(request)) throw reject(`Request not allowed: ${params.get("request") || "(none)"}`);
  params.set("service", service.toUpperCase());

  // WFS: always bound the result size.
  if (service === "wfs" && !params.has("maxfeatures") && !params.has("count")) {
    params.set("maxfeatures", String(MAX_FEATURES));
  }
  return { params, request };
}

/** Upstream URL for the workspace-scoped OGC endpoint. */
export function upstreamUrl(service, params) {
  return `${env.GEOSERVER_URL}/${encodeURIComponent(env.GEOSERVER_WORKSPACE)}/${service}?${params}`;
}
