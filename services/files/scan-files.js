import fs from "fs/promises";
import path from "path";

/**
 * Recursively list files under `root` (symlinks are not followed).
 * relative_path always uses "/" so rows match those written by the FastAPI service.
 */
export async function scanFiles(root) {
  const out = [];
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile()) {
        const parsed = path.parse(e.name);
        out.push({
          file_name: parsed.name,
          file_path: path.resolve(full),
          relative_path: path.relative(root, full).split(path.sep).join("/"),
          file_type: parsed.ext.replace(".", "").toLowerCase().slice(0, 10),
        });
      }
    }
  }
  await walk(root);
  return out;
}
