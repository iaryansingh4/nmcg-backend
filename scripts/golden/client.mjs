// Shared HTTP helpers for the golden-response scripts.

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

/** Token from NMCG_TOKEN, else OAuth2 password login with NMCG_USERNAME / NMCG_PASSWORD. */
export async function getToken(base) {
  if (process.env.NMCG_TOKEN) return process.env.NMCG_TOKEN;
  const { NMCG_USERNAME: username, NMCG_PASSWORD: password } = process.env;
  if (!username || !password) throw new Error("Set NMCG_TOKEN or NMCG_USERNAME + NMCG_PASSWORD");
  const res = await fetch(`${base}/v1/auth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", username, password }),
  });
  if (!res.ok) throw new Error(`login failed: HTTP ${res.status}`);
  return (await res.json()).access_token;
}

/** Executes one case; returns a JSON-serialisable snapshot. */
export async function run(base, token, c) {
  const headers = {};
  const bearer = c.token ?? (c.auth === false ? null : token);
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (c.body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`${base}${c.path}`, {
    method: c.method,
    headers,
    body: c.body !== undefined ? JSON.stringify(c.body) : undefined,
    redirect: "follow",
  });
  const type = res.headers.get("content-type") || "";
  const snapshot = { status: res.status };
  if (c.kind === "binary" && res.ok) {
    const buf = Buffer.from(await res.arrayBuffer());
    snapshot.contentType = type.split(";")[0];
    snapshot.disposition = res.headers.get("content-disposition");
    snapshot.bytes = buf.length;
    snapshot.zipEntries = zipEntryNames(buf);
  } else if (type.includes("json")) {
    snapshot.body = await res.json();
  } else {
    snapshot.text = (await res.text()).slice(0, 500);
  }
  return snapshot;
}

/** File names from a ZIP's central directory (no extraction). */
function zipEntryNames(buf) {
  const names = [];
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return names;
  let p = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count && p + 46 <= buf.length; i += 1) {
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    names.push(buf.subarray(p + 46, p + 46 + nameLen).toString("utf8"));
    p += 46 + nameLen + extra + comment;
  }
  return names.sort();
}
