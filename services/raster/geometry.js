import gdal from "./gdal.js";
import HttpError from "#utils/http-error.js";

const DEFAULT_CRS = "EPSG:4326";
// Input-size limit for user geometries (protects CPU/memory; a hand-drawn polygon
// has a few hundred vertices at most).
const MAX_VERTICES = 20000;

function countValidPositions(coords, depth) {
  if (depth === 0) {
    if (!Array.isArray(coords) || coords.length < 2 || !coords.slice(0, 2).every(Number.isFinite)) return NaN;
    return 1;
  }
  if (!Array.isArray(coords)) return NaN;
  let n = 0;
  for (const c of coords) {
    n += countValidPositions(c, depth - 1);
    if (!(n <= MAX_VERTICES)) return n; // NaN or over the limit: stop early
  }
  return n;
}

const DEPTH = { Point: 0, Polygon: 2, MultiPolygon: 3 };

/** GeoJSON Feature or bare geometry -> validated geometry object. */
export function geometryOf(geojson) {
  const geometry = geojson && typeof geojson === "object" && geojson.geometry ? geojson.geometry : geojson;
  if (!geometry || typeof geometry !== "object" || !(geometry.type in DEPTH)) {
    throw new HttpError(400, "Invalid GeoJSON geometry: expected Point, Polygon or MultiPolygon.");
  }
  const n = countValidPositions(geometry.coordinates, DEPTH[geometry.type]);
  if (Number.isNaN(n)) throw new HttpError(400, "Invalid GeoJSON coordinates.");
  if (n > MAX_VERTICES) throw new HttpError(400, `Geometry has too many vertices (max ${MAX_VERTICES}).`);
  return geometry;
}

// Only EPSG codes / CRS84 are accepted. The raw string is NEVER passed to GDAL's
// SetFromUserInput, which can read local files and fetch URLs (SSRF).
const CRS_PATTERNS = [
  /^EPSG:(\d{4,6})$/i,
  /^urn:ogc:def:crs:EPSG:[\d.]*:(\d{4,6})$/i,
  /^https?:\/\/www\.opengis\.net\/def\/crs\/EPSG\/0\/(\d{4,6})$/i,
];
const CRS84 = /^(urn:ogc:def:crs:OGC:1\.3:CRS84|OGC:CRS84|CRS84)$/i;

/** CRS declared by the (legacy) GeoJSON `crs` member, defaulting to WGS84. */
export function sourceSrs(geojson) {
  const name = String(geojson?.crs?.properties?.name || DEFAULT_CRS).trim();
  try {
    if (CRS84.test(name)) return gdal.SpatialReference.fromEPSG(4326);
    for (const re of CRS_PATTERNS) {
      const m = re.exec(name);
      if (m) return gdal.SpatialReference.fromEPSG(Number(m[1]));
    }
  } catch {
    /* unknown EPSG code */
  }
  throw new HttpError(400, "Unsupported CRS: use an EPSG code (e.g. EPSG:4326).");
}

/** "EPSG:4326"-style label when identifiable, else WKT (same as rasterio's str(crs)). */
export function crsLabel(srs) {
  if (!srs) return null;
  try {
    const clone = srs.clone();
    try {
      clone.autoIdentifyEPSG();
    } catch {
      /* not identifiable */
    }
    const name = clone.getAuthorityName(null);
    const code = clone.getAuthorityCode(null);
    if (name && code) return `${name}:${code}`;
  } catch {
    /* fall through */
  }
  return srs.toWKT();
}

/** Reproject a GeoJSON geometry from `fromSrs` into the dataset's CRS when they differ. */
export function toDatasetCrs(geometry, fromSrs, dataset) {
  const target = dataset.srs;
  if (!target || fromSrs.isSame(target)) return geometry;
  const g = gdal.Geometry.fromGeoJson(geometry);
  g.srs = fromSrs;
  g.transformTo(target);
  return JSON.parse(g.toJSON());
}

// ---- Affine helpers (GDAL geotransform: [x0, a, b, y0, d, e]) ----

export function invertGeoTransform(gt) {
  const [x0, a, b, y0, d, e] = gt;
  const det = a * e - b * d;
  if (det === 0) throw new Error("Non-invertible geotransform");
  return (x, y) => {
    const dx = x - x0;
    const dy = y - y0;
    return { col: (e * dx - b * dy) / det, row: (-d * dx + a * dy) / det };
  };
}

export function pixelToWorld(gt, col, row) {
  return { x: gt[0] + col * gt[1] + row * gt[2], y: gt[3] + col * gt[4] + row * gt[5] };
}

/** Raster extent in its CRS. */
export function datasetBounds(dataset) {
  const gt = dataset.geoTransform;
  const { x: w, y: h } = dataset.rasterSize;
  const corners = [pixelToWorld(gt, 0, 0), pixelToWorld(gt, w, 0), pixelToWorld(gt, 0, h), pixelToWorld(gt, w, h)];
  return {
    minx: Math.min(...corners.map((c) => c.x)),
    maxx: Math.max(...corners.map((c) => c.x)),
    miny: Math.min(...corners.map((c) => c.y)),
    maxy: Math.max(...corners.map((c) => c.y)),
  };
}

/** All linear rings of a Polygon / MultiPolygon (each a closed ring of ≥4 positions). */
export function polygonRings(geometry) {
  let rings;
  if (geometry.type === "Polygon") rings = geometry.coordinates;
  else if (geometry.type === "MultiPolygon") rings = geometry.coordinates.flat();
  else throw new HttpError(400, "Geometry must be a Polygon or MultiPolygon.");
  if (!Array.isArray(rings) || rings.length === 0 || rings.some((r) => !Array.isArray(r) || r.length < 4)) {
    throw new HttpError(400, "Polygon must have at least one ring of four or more positions.");
  }
  const b = ringsBounds(rings);
  if (![b.minx, b.miny, b.maxx, b.maxy].every(Number.isFinite)) throw new HttpError(400, "Invalid GeoJSON coordinates.");
  return rings;
}

function ringsBounds(rings) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
    }
  }
  return { minx, miny, maxx, maxy };
}

/**
 * Pixel window covering the polygon's bounding box, clipped to the raster.
 * Returns null when the polygon does not overlap the raster.
 */
export function polygonWindow(dataset, rings) {
  const b = ringsBounds(rings);
  const inv = invertGeoTransform(dataset.geoTransform);
  const pts = [inv(b.minx, b.miny), inv(b.minx, b.maxy), inv(b.maxx, b.miny), inv(b.maxx, b.maxy)];
  const { x: width, y: height } = dataset.rasterSize;

  const col0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.col))));
  const col1 = Math.min(width, Math.ceil(Math.max(...pts.map((p) => p.col))));
  const row0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.row))));
  const row1 = Math.min(height, Math.ceil(Math.max(...pts.map((p) => p.row))));

  if (col1 <= col0 || row1 <= row0) return null;
  return { x: col0, y: row0, width: col1 - col0, height: row1 - row0 };
}

function pointInRings(x, y, rings) {
  // Even-odd rule: handles holes and multipolygons.
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * 1 for each window pixel whose CENTRE lies inside the polygon (GDAL/rasterio
 * rasterize semantics with all_touched=False), else 0.
 */
export function rasterizePolygon(dataset, rings, win) {
  const gt = dataset.geoTransform;
  const mask = new Uint8Array(win.width * win.height);
  const northUp = gt[2] === 0 && gt[4] === 0 && gt[1] !== 0;

  if (!northUp) {
    for (let r = 0; r < win.height; r += 1) {
      for (let c = 0; c < win.width; c += 1) {
        const { x, y } = pixelToWorld(gt, win.x + c + 0.5, win.y + r + 0.5);
        if (pointInRings(x, y, rings)) mask[r * win.width + c] = 1;
      }
    }
    return mask;
  }

  // Scanline fill: per row, intersect the centre line with every edge.
  const edges = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) edges.push([ring[j], ring[i]]);
  }
  for (let r = 0; r < win.height; r += 1) {
    const yc = gt[3] + (win.y + r + 0.5) * gt[5];
    const xs = [];
    for (const [[x1, y1], [x2, y2]] of edges) {
      if (y1 > yc !== y2 > yc) xs.push(x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Columns whose centre x lies in [xs[k], xs[k+1]).
      let c0 = (xs[k] - gt[0]) / gt[1] - win.x - 0.5;
      let c1 = (xs[k + 1] - gt[0]) / gt[1] - win.x - 0.5;
      if (c0 > c1) [c0, c1] = [c1, c0];
      const start = Math.max(0, Math.ceil(c0));
      const end = Math.min(win.width - 1, Math.ceil(c1) - 1);
      for (let c = start; c <= end; c += 1) mask[r * win.width + c] = 1;
    }
  }
  return mask;
}
