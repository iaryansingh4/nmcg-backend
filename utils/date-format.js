/**
 * Date serialisation matching the FastAPI service (process TZ is pinned to UTC):
 *  - pandas Timestamp / Python datetime -> "YYYY-MM-DDTHH:MM:SS"
 *  - Python date                        -> "YYYY-MM-DD"
 */
function toDate(value) {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return null;
  const iso = d.toISOString(); // 2025-01-13T00:00:00.000Z
  const ms = iso.slice(20, 23);
  // Python's isoformat() prints microseconds only when non-zero.
  return ms === "000" ? iso.slice(0, 19) : `${iso.slice(0, 19)}.${ms}000`;
}

export function formatDate(value) {
  const d = toDate(value);
  return d ? d.toISOString().slice(0, 10) : null;
}
