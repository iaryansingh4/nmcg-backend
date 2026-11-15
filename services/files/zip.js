import path from "path";
import { pipeline } from "stream/promises";
import yazl from "yazl";

/**
 * Stream a ZIP of `files` (absolute paths, stored flat by basename) to the response,
 * as the FastAPI FileResponse did: Content-Disposition attachment; filename=<zipName>.
 * Entry names are basenames only, so no path from the server leaks into the archive.
 */
export async function sendZip(res, files, zipName) {
  res.status(200);
  res.attachment(zipName);
  res.type("application/zip");

  const zip = new yazl.ZipFile();
  const seen = new Set();
  for (const file of files) {
    const parsed = path.parse(path.basename(file));
    let name = parsed.base;
    // Two layers can produce the same sidecar names; keep both.
    for (let i = 1; seen.has(name); i += 1) name = `${parsed.name}_${i}${parsed.ext}`;
    seen.add(name);
    zip.addFile(file, name, { compress: true });
  }
  zip.end();
  await pipeline(zip.outputStream, res);
}
