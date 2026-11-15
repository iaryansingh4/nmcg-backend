// Replay the cases against this service and diff with captured responses.
//   NMCG_USERNAME=… NMCG_PASSWORD=… node scripts/golden/compare.mjs --base http://localhost:8082 --expected scripts/golden/out
// Numbers are compared with a relative tolerance (default 1e-6, --tol to change).
// Exit code 1 when an unexpected difference is found.
import fs from "fs";
import path from "path";
import { cases } from "./cases.mjs";
import { arg, getToken, run } from "./client.mjs";

const base = arg("base");
const expectedDir = path.resolve(arg("expected", "scripts/golden/out"));
const tol = Number(arg("tol", "1e-6"));
if (!base) throw new Error("--base <url without /v1> is required");

function diff(a, b, at, out) {
  if (out.length > 8) return;
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) > tol * Math.max(1, Math.abs(a), Math.abs(b))) out.push(`${at}: ${a} != ${b}`);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return void out.push(`${at}: type differs`);
    if (a.length !== b.length) out.push(`${at}: length ${a.length} != ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff(a[i], b[i], `${at}[${i}]`, out);
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    for (const k of new Set([...ka, ...kb])) {
      if (!(k in a)) out.push(`${at}.${k}: only in actual`);
      else if (!(k in b)) out.push(`${at}.${k}: missing in actual`);
      else diff(a[k], b[k], `${at}.${k}`, out);
    }
    if (out.length === 0 && ka.join("\u0000") !== kb.join("\u0000") && ka.length === kb.length) {
      out.push(`${at}: same keys, different order`);
    }
    return;
  }
  if (a !== b) out.push(`${at}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}

const token = await getToken(base);
let failures = 0;
for (const c of cases) {
  const file = path.join(expectedDir, `${c.name}.json`);
  if (!fs.existsSync(file)) {
    console.log(`SKIP ${c.name} (no capture)`);
    continue;
  }
  const expected = JSON.parse(fs.readFileSync(file, "utf8"));
  // Intentionally removed field (server path disclosure); not a regression.
  if (expected.body && typeof expected.body === "object") delete expected.body.raster_path;
  const actual = await run(base, token, c);
  const problems = [];
  if (expected.status !== actual.status) problems.push(`status ${expected.status} != ${actual.status}`);
  else if (c.compare !== "status") {
    if (c.kind === "binary") {
      if (expected.contentType !== actual.contentType) problems.push(`content-type ${expected.contentType} != ${actual.contentType}`);
      if (JSON.stringify(expected.zipEntries) !== JSON.stringify(actual.zipEntries)) {
        problems.push(`zip entries ${JSON.stringify(expected.zipEntries)} != ${JSON.stringify(actual.zipEntries)}`);
      }
    } else diff(expected.body ?? expected.text, actual.body ?? actual.text, "$", problems);
  }

  if (!problems.length) console.log(`OK   ${c.name}`);
  else if (c.knownDiff) console.log(`KNOWN ${c.name} — ${c.knownDiff}\n       ${problems.join("\n       ")}`);
  else {
    failures += 1;
    console.log(`DIFF ${c.name}\n       ${problems.join("\n       ")}`);
  }
}
console.log(failures ? `\n${failures} case(s) differ` : "\nall cases match");
process.exit(failures ? 1 : 0);
