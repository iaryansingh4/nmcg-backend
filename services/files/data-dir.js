import path from "path";
import fs from "fs";
import env from "#config/env.config.js";
import HttpError from "#utils/http-error.js";

const ROOT = env.DATA_DIR;
let realRoot = null;
const rootReal = () => {
  if (!realRoot) {
    try {
      realRoot = fs.realpathSync(ROOT);
    } catch {
      return ROOT;
    }
  }
  return realRoot;
};

/** True when `candidate` is ROOT or inside it (lexical check, blocks ../ traversal). */
export function isInsideDataDir(candidate, root = ROOT) {
  const rel = path.relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Absolute on-disk path of a tbl_file_metadata row. `relative_path` is resolved
 * against DATA_DIR, so rows written by the FastAPI container (file_path under
 * /app/data_layers) keep working wherever the folder is mounted now.
 * Symlinks are resolved before the containment check, so a link inside DATA_DIR
 * cannot point GDAL at files elsewhere.
 */
export function resolveFileEntry(entry) {
  const candidate = entry.relative_path ? path.resolve(ROOT, entry.relative_path) : path.resolve(entry.file_path);
  // Server paths are never disclosed to clients (the legacy service echoed them).
  const unavailable = () => new HttpError(404, `Raster file for '${entry.file_name}' is not available on the server.`);
  if (!isInsideDataDir(candidate)) throw unavailable();
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    throw unavailable();
  }
  if (!isInsideDataDir(real, rootReal())) throw unavailable();
  return real;
}

/** DATA_DIR/time_series/<name>, rejecting names that could escape the folder. */
export function timeSeriesFolder(name) {
  if (typeof name !== "string" || !/^[\w.\- ]+$/.test(name) || name === "." || name === "..") {
    throw new HttpError(404, `Folder not found: ${name}`);
  }
  const folder = path.join(ROOT, "time_series", name);
  try {
    if (!isInsideDataDir(fs.realpathSync(folder), rootReal())) throw new Error("outside");
  } catch {
    throw new HttpError(404, `Folder not found: ${name}`);
  }
  return folder;
}

export const DATA_DIR = ROOT;
