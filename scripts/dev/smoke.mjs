// Dev-only functional + security smoke test of the write paths and exports.
//   NMCG_USERNAME=admin NMCG_PASSWORD=… node scripts/dev/smoke.mjs http://localhost:8082 [vectorLayer]
// Creates and deletes a throw-away user. NEVER run against production.
import assert from "assert/strict";
import { getToken } from "../golden/client.mjs";

const base = process.argv[2] || "http://localhost:8082";
const vectorLayer = process.argv[3] || "gtbl_GHATS_PR";
const adminToken = await getToken(base);
let passed = 0;

async function call(method, path, { token = adminToken, body, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    payload = new URLSearchParams(form);
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, { method, headers, body: payload });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
}

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok   ${name}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const P1 = "Smoke#Pass-2025a";
const P2 = "Smoke#Pass-2025b";
const P3 = "Smoke#Pass-2025c";
const login = (username, password) => call("POST", "/v1/auth/token", { token: null, form: { username, password } });
const uname = `smoke_${Date.now()}`;
let userId;

await check("register endpoint removed", async () => {
  const r = await call("POST", "/v1/auth/register", { token: null, body: { username: "x", email: "x@x.io", password: "12345678", role: "admin" } });
  assert.equal(r.status, 404);
});

await check("security headers present", async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.headers.get("x-powered-by"), null);
  assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.match(r.headers.get("strict-transport-security"), /max-age=31536000/);
  assert.equal(r.headers.get("cache-control"), "no-store");
});

await check("CORS: allowed origin echoed, other origin not", async () => {
  const ok = await fetch(`${base}/`, { headers: { origin: "http://localhost:3000" } });
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3000");
  const bad = await fetch(`${base}/`, { headers: { origin: "https://evil.example" } });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});

await check("weak password rejected (400)", async () => {
  const r = await call("POST", "/v1/users/", { body: { username: `${uname}w`, email: `w_${uname}@example.com`, password: "password1234" } });
  assert.equal(r.status, 400);
  assert.match(r.data.detail, /upper-case/);
});

await check("422 errors do not echo submitted values", async () => {
  const r = await call("POST", "/v1/users/", { body: { username: 7, email: "x", password: "SecretValue!123" } });
  assert.equal(r.status, 422);
  assert.ok(!JSON.stringify(r.data).includes("SecretValue"));
});

await check("invalid role -> 422", async () => {
  const r = await call("POST", "/v1/users/", { body: { username: `${uname}r`, email: `r_${uname}@example.com`, password: P1, role: "root" } });
  assert.equal(r.status, 422);
});

await check("admin creates user (no password_hash in response)", async () => {
  const r = await call("POST", "/v1/users/", { body: { username: uname, email: `${uname}@example.com`, password: P1 } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.role, "user");
  assert.ok(!("password_hash" in r.data));
  userId = r.data.user_id;
});

await check("duplicate username (case-insensitive) -> 400", async () => {
  const r = await call("POST", "/v1/users/", { body: { username: uname.toUpperCase(), email: `o_${uname}@example.com`, password: P1 } });
  assert.equal(r.status, 400);
});

await check("login: token payload keeps legacy claims", async () => {
  const r = await login(uname, P1);
  assert.equal(r.status, 200);
  assert.equal(r.data.token_type, "bearer");
  const payload = JSON.parse(Buffer.from(r.data.access_token.split(".")[1], "base64url").toString());
  for (const k of ["sub", "user_id", "role", "exp", "iat", "jti"]) assert.ok(k in payload, k);
  assert.equal(payload.user_id, String(userId));
});

await check("wrong password -> generic 401", async () => {
  const r = await login(uname, "nope-nope");
  assert.equal(r.status, 401);
  assert.equal(r.data.detail, "Invalid username or password");
});

await check("non-admin blocked from admin routes", async () => {
  const t = (await login(uname, P1)).data.access_token;
  assert.equal((await call("GET", "/v1/users/", { token: t })).status, 403);
  assert.equal((await call("POST", "/v1/data_layers/sync", { token: t })).status, 403);
  assert.equal((await call("GET", "/v1/users/me", { token: t })).data.username, uname);
});

await check("change-password: wrong current -> 400, policy enforced, then works", async () => {
  const t = (await login(uname, P1)).data.access_token;
  assert.equal((await call("PUT", "/v1/users/change-password", { token: t, body: { current_password: "bad", new_password: P2, new_password_confirm: P2 } })).status, 400);
  assert.equal((await call("PUT", "/v1/users/change-password", { token: t, body: { current_password: P1, new_password: "short", new_password_confirm: "short" } })).status, 400);
  await sleep(1100);
  assert.equal((await call("PUT", "/v1/users/change-password", { token: t, body: { current_password: P1, new_password: P2, new_password_confirm: P2 } })).status, 200);
  assert.equal((await call("GET", "/v1/users/me", { token: t })).status, 401, "old session must end");
  assert.equal((await login(uname, P2)).status, 200);
});

await check("logout revokes the token server-side", async () => {
  const t = (await login(uname, P2)).data.access_token;
  assert.equal((await call("GET", "/v1/users/me", { token: t })).status, 200);
  assert.equal((await call("POST", "/v1/auth/logout", { token: t })).status, 204);
  assert.equal((await call("GET", "/v1/users/me", { token: t })).status, 401);
});

await check("admin password reset is stored and ends existing sessions", async () => {
  const before = (await login(uname, P2)).data.access_token;
  await sleep(1100); // iat has 1 s resolution
  assert.equal((await call("PUT", `/v1/users/${userId}`, { body: { password: P3 } })).status, 200);
  assert.equal((await call("GET", "/v1/users/me", { token: before })).status, 401);
  assert.equal((await login(uname, P3)).status, 200);
});

await check("role comes from the DB: promotion/demotion apply to live tokens", async () => {
  await sleep(1100);
  await call("PUT", `/v1/users/${userId}`, { body: { role: "admin" } });
  await sleep(1100);
  const t = (await login(uname, P3)).data.access_token;
  assert.equal((await call("GET", "/v1/users/", { token: t })).status, 200);
  await call("PUT", `/v1/users/${userId}`, { body: { role: "user" } });
  // 403 (role re-read from DB) or 401 (session ended by the account change): both deny.
  assert.ok([401, 403].includes((await call("GET", "/v1/users/", { token: t })).status));
});

await check("admin cannot delete, deactivate or demote self", async () => {
  const me = (await call("GET", "/v1/users/me")).data;
  assert.equal((await call("DELETE", `/v1/users/${me.user_id}`)).status, 400);
  assert.equal((await call("PUT", `/v1/users/${me.user_id}`, { body: { is_activated: false } })).status, 400);
  assert.equal((await call("PUT", `/v1/users/${me.user_id}`, { body: { role: "user" } })).status, 400);
});

await check("deactivated user cannot log in, live token stops working", async () => {
  await sleep(1100);
  const t = (await login(uname, P3)).data.access_token;
  await call("PUT", `/v1/users/${userId}`, { body: { is_activated: false } });
  assert.equal((await login(uname, P3)).status, 401);
  assert.equal((await call("GET", "/v1/users/me", { token: t })).status, 401);
});

await check("delete user -> 204, then 404", async () => {
  assert.equal((await call("DELETE", `/v1/users/${userId}`)).status, 204);
  assert.equal((await call("GET", `/v1/users/${userId}`)).status, 404);
});

await check("non-integer user id -> 422", async () => {
  assert.equal((await call("GET", "/v1/users/abc")).status, 422);
});

await check("account lockout after repeated failures (429), unknown users too", async () => {
  const ghost = `ghost_${Date.now()}`;
  for (let i = 0; i < 5; i += 1) assert.equal((await login(ghost, "wrong")).status, 401);
  assert.equal((await login(ghost, "wrong")).status, 429);
});

for (const format of ["GeoJSON", "Shapefile", "GPKG", "KML", "GML", "MapInfo", "SQLite", "CSV", "Parquet", "Feather"]) {
  await check(`vector download ${format}`, async () => {
    const r = await call("POST", "/v1/download/vector", { body: { layer_names: [vectorLayer], format } });
    assert.equal(r.status, 200, String(r.data));
    assert.equal(r.headers.get("content-type"), "application/zip");
    assert.match(r.headers.get("content-disposition"), /vector_layers\.zip/);
    assert.ok(r.data.length > 100);
  });
}

await check("oversized list rejected (422)", async () => {
  const r = await call("POST", "/v1/download/vector", { body: { layer_names: Array(21).fill("x"), format: "GeoJSON" } });
  assert.equal(r.status, 422);
});

await check("SQL-ish layer name is not exportable", async () => {
  const r = await call("POST", "/v1/download/vector", { body: { layer_names: ['x"; DROP TABLE tbl_users; --'], format: "GeoJSON" } });
  assert.equal(r.status, 404);
});

await check("path traversal in time-series folder rejected", async () => {
  const r = await call("POST", "/v1/raster_tools/time_series_zonal_mean", {
    body: { layer_folder: "../../etc", poly_geojson: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
  });
  assert.equal(r.status, 404);
});

await check("malformed geometry rejected (400)", async () => {
  const r = await call("POST", "/v1/raster_tools/zonal_stats", { body: { layer_name: "COD_During", poly_geojson: { type: "Polygon", coordinates: [[["a", 1]]] } } });
  assert.ok([400, 404].includes(r.status), String(r.status));
});

await check("unknown route -> 404 {detail}", async () => {
  const r = await call("GET", "/v1/nope");
  assert.equal(r.status, 404);
  assert.equal(r.data.detail, "Not Found");
});

console.log(`\n${passed} checks passed`);
