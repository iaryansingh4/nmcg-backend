// Record responses of an API (normally the legacy FastAPI service) for later comparison.
//   NMCG_USERNAME=… NMCG_PASSWORD=… node scripts/golden/capture.mjs --base https://nmcg-api.guidona.com --out scripts/golden/out
import fs from "fs";
import path from "path";
import { cases } from "./cases.mjs";
import { arg, getToken, run } from "./client.mjs";

const base = arg("base");
const out = path.resolve(arg("out", "scripts/golden/out"));
if (!base) throw new Error("--base <url without /v1> is required");

const token = await getToken(base);
fs.mkdirSync(out, { recursive: true });
for (const c of cases) {
  try {
    const snap = await run(base, token, c);
    fs.writeFileSync(path.join(out, `${c.name}.json`), JSON.stringify(snap, null, 2));
    console.log(`${String(snap.status).padEnd(4)} ${c.name}`);
  } catch (err) {
    console.log(`ERR  ${c.name}: ${err.message}`);
  }
}
console.log(`saved to ${out}`);
