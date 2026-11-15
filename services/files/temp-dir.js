import fs from "fs/promises";
import os from "os";
import path from "path";
import logger, { errorSummary } from "#utils/logger.js";

/**
 * Per-request scratch directory. The FastAPI service wrote every export to the
 * shared /tmp/exports with fixed names, so concurrent downloads could overwrite
 * each other; each request now gets its own folder, removed after the response.
 */
export async function makeTempDir(prefix = "nmcg-export-") {
  return await fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function removeTempDir(dir) {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch (err) {
    logger.warn("temp dir cleanup failed", { dir, error: errorSummary(err) });
  }
}

/** Absolute paths of all regular files directly or indirectly under dir. */
export async function listFilesRecursive(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFilesRecursive(full)));
    else if (e.isFile()) out.push(full);
  }
  return out;
}
