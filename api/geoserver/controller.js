import { Readable } from "stream";
import { pipeline } from "stream/promises";
import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";
import logger, { errorSummary } from "#utils/logger.js";
import { geoserverAuthHeaders } from "#services/geo/geoserver-auth.js";
import { buildUpstreamQuery, upstreamUrl } from "#services/geo/geoserver-proxy.service.js";

// Response headers passed through from GeoServer (everything else is dropped).
const PASS_HEADERS = ["content-type", "content-length", "last-modified", "etag"];
const CACHEABLE = new Set(["getmap", "getlegendgraphic"]);

class GeoserverCtl {
  /** GET /v1/geoserver/:workspace/:service — authenticated, allow-listed OGC proxy. */
  static async proxy(req, res) {
    if (!env.GEOSERVER_URL) throw new HttpError(503, "Map service is not configured");
    if (req.params.workspace !== env.GEOSERVER_WORKSPACE) throw new HttpError(404, "Not Found");
    const service = String(req.params.service).toLowerCase();
    const { params, request } = buildUpstreamQuery(service, req.query);

    // Abort the upstream request if the browser goes away (panning the map cancels tiles).
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.GEOSERVER_PROXY_TIMEOUT_MS);
    res.on("close", () => controller.abort());

    const headers = { ...geoserverAuthHeaders(), Accept: req.get("accept") || "*/*" };
    for (const h of ["if-none-match", "if-modified-since"]) if (req.get(h)) headers[h] = req.get(h);

    let upstream;
    try {
      upstream = await fetch(upstreamUrl(service, params), { headers, signal: controller.signal, redirect: "error" });
    } catch (err) {
      clearTimeout(timer);
      if (res.destroyed) return;
      logger.warn("geoserver proxy upstream error", { request, error: errorSummary(err) });
      throw new HttpError(502, "Map service unavailable");
    }

    try {
      if (upstream.status === 401 || upstream.status === 403) {
        // Our service account was refused: an ops problem, not the user's session.
        logger.error("geoserver rejected service account", { status: upstream.status });
        throw new HttpError(502, "Map service unavailable");
      }
      if (upstream.status === 304) {
        res.status(304).end();
        return;
      }
      if (!upstream.ok) {
        throw new HttpError(upstream.status === 404 ? 404 : 502, upstream.status === 404 ? "Not Found" : "Map service error");
      }

      res.status(200);
      for (const h of PASS_HEADERS) {
        const v = upstream.headers.get(h);
        if (v) res.set(h, v);
      }
      // Tiles/legends may be cached privately by the browser; everything else stays no-store.
      if (CACHEABLE.has(request)) res.set("Cache-Control", `private, max-age=${env.GEOSERVER_TILE_CACHE_SECONDS}`);
      if (!upstream.body) {
        res.end();
        return;
      }
      await pipeline(Readable.fromWeb(upstream.body), res);
    } finally {
      clearTimeout(timer);
    }
  }
}

export default GeoserverCtl;
