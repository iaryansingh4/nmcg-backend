/**
 * Small helpers reproducing the pandas operations the FastAPI service used, so the
 * JSON responses stay byte-for-byte compatible with what the dashboard expects.
 */

const isMissing = (v) => v === null || v === undefined || (typeof v === "number" && Number.isNaN(v));

/** Python-style ordering: numbers numerically, strings by code point, Dates by time. */
export function compareValues(a, b) {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function keyOf(value) {
  return value instanceof Date ? `d:${value.getTime()}` : `${typeof value}:${value}`;
}

/**
 * pandas `df.groupby(keys)` with default sort=True, dropna=True.
 * Returns [{ keys: [...values], rows: [...] }] sorted by the key tuple.
 */
export function groupBy(rows, keys) {
  const groups = new Map();
  for (const row of rows) {
    const values = keys.map((k) => row[k]);
    if (values.some(isMissing)) continue;
    const id = values.map(keyOf).join("\u0000");
    let g = groups.get(id);
    if (!g) {
      g = { keys: values, rows: [] };
      groups.set(id, g);
    }
    g.rows.push(row);
  }
  return [...groups.values()].sort((a, b) => {
    for (let i = 0; i < keys.length; i += 1) {
      const c = compareValues(a.keys[i], b.keys[i]);
      if (c !== 0) return c;
    }
    return 0;
  });
}

/** Stable sort by a column (Array.prototype.sort is stable in V8). */
export function sortBy(rows, key, { descending = false } = {}) {
  const dir = descending ? -1 : 1;
  return [...rows].sort((a, b) => {
    const am = isMissing(a[key]);
    const bm = isMissing(b[key]);
    if (am || bm) return am === bm ? 0 : am ? 1 : -1; // NaN last, like pandas
    return dir * compareValues(a[key], b[key]);
  });
}

/** numpy.around semantics (round half to even on the scaled value). Missing -> null. */
export function round(value, decimals = 0) {
  if (isMissing(value)) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = 10 ** decimals;
  const scaled = n * factor;
  let r = Math.round(scaled);
  if (Math.abs(scaled % 1) === 0.5) r = 2 * Math.round(scaled / 2);
  const out = r / factor;
  return Object.is(out, -0) ? 0 : out;
}

/** pandas Series.mean(): skips missing values, null when nothing is left. */
export function mean(values) {
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (isMissing(v)) continue;
    sum += Number(v);
    n += 1;
  }
  return n ? sum / n : null;
}

/** pandas Series.sum(): skips missing values, 0 when empty. */
export function sum(values) {
  let s = 0;
  for (const v of values) if (!isMissing(v)) s += Number(v);
  return s;
}

/** pandas Series.mode().iloc[0]: most frequent non-missing value, smallest on ties. */
export function mode(values) {
  const counts = new Map();
  for (const v of values) if (!isMissing(v)) counts.set(v, (counts.get(v) || 0) + 1);
  if (!counts.size) return undefined;
  const max = Math.max(...counts.values());
  return [...counts.entries()].filter(([, c]) => c === max).map(([v]) => v).sort(compareValues)[0];
}

/** Sort key used for SP ids ("SP1", "SP2", … "SP16"): first integer, else last. */
export function spNumber(spId) {
  const m = /\d+/.exec(String(spId));
  return m ? Number.parseInt(m[0], 10) : Number.POSITIVE_INFINITY;
}

export function naturalSpSort(items, getSpId = (x) => x.sp_id) {
  return [...items].sort((a, b) => spNumber(getSpId(a)) - spNumber(getSpId(b)));
}

/** pandas pivot_table(index, columns, values, aggfunc="mean") -> {index: {column: value}}. */
export function pivotMean(rows, { index, columns, values, formatColumn = (c) => c, decimals = 2 }) {
  const idxGroups = groupBy(rows, [index]);
  const colGroups = groupBy(rows, [columns]);
  const cells = new Map();
  for (const g of groupBy(rows, [index, columns])) {
    cells.set(`${keyOf(g.keys[0])}\u0000${keyOf(g.keys[1])}`, mean(g.rows.map((r) => r[values])));
  }
  // pivot_table(dropna=True) drops columns whose cells are all missing.
  const keptCols = colGroups.filter((c) =>
    idxGroups.some((i) => cells.get(`${keyOf(i.keys[0])}\u0000${keyOf(c.keys[0])}`) != null),
  );
  const out = {};
  for (const i of idxGroups) {
    const rowObj = {};
    for (const c of keptCols) {
      const v = cells.get(`${keyOf(i.keys[0])}\u0000${keyOf(c.keys[0])}`);
      rowObj[formatColumn(c.keys[0])] = v == null ? null : round(v, decimals);
    }
    out[i.keys[0]] = rowObj;
  }
  return out;
}
