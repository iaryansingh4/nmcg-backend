import HttpError from "#utils/http-error.js";

/**
 * Request-body validator mirroring the Pydantic models of the legacy service.
 * Failures produce a 422 in FastAPI's shape:
 *   {"detail": [{"type", "loc": ["body", field], "msg"}]}
 * Unlike FastAPI, the offending input is NOT echoed back (it may be a password).
 *
 * Field spec:
 *   { type: "string"|"int"|"number"|"bool"|"email"|"object",
 *     list?: true, maxItems?: n, required?: true, nullable?: true, default?: any,
 *     minLength?: n, maxLength?: n, pattern?: RegExp, enum?: [...], min?: n, max?: n }
 *
 * Strings default to maxLength 256 and lists to maxItems 100 (input-size limits).
 * Fields not in the spec are dropped (no mass assignment).
 */
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/;
const DEFAULT_MAX_LENGTH = 256;
const DEFAULT_MAX_ITEMS = 100;

function coerce(type, value) {
  switch (type) {
    case "string":
      return typeof value === "string" ? { ok: true, value } : { ok: false, msg: "Input should be a valid string", t: "string_type" };
    case "email":
      if (typeof value !== "string") return { ok: false, msg: "Input should be a valid string", t: "string_type" };
      return EMAIL_RE.test(value.trim()) && value.trim().length <= 254
        ? { ok: true, value: value.trim().toLowerCase() }
        : { ok: false, msg: "value is not a valid email address", t: "value_error" };
    case "int": {
      if (typeof value === "number" && Number.isSafeInteger(value)) return { ok: true, value };
      if (typeof value === "string" && /^\s*-?\d{1,15}\s*$/.test(value)) return { ok: true, value: Number.parseInt(value, 10) };
      return { ok: false, msg: "Input should be a valid integer", t: "int_type" };
    }
    case "number": {
      if (typeof value === "number" && Number.isFinite(value)) return { ok: true, value };
      if (typeof value === "string" && value.trim() !== "" && value.length < 32 && Number.isFinite(Number(value))) {
        return { ok: true, value: Number(value) };
      }
      return { ok: false, msg: "Input should be a valid number", t: "float_type" };
    }
    case "bool": {
      if (typeof value === "boolean") return { ok: true, value };
      if (value === 0 || value === 1) return { ok: true, value: value === 1 };
      if (typeof value === "string" && ["true", "false", "1", "0"].includes(value.toLowerCase())) {
        return { ok: true, value: ["true", "1"].includes(value.toLowerCase()) };
      }
      return { ok: false, msg: "Input should be a valid boolean", t: "bool_type" };
    }
    case "object":
      return value && typeof value === "object" && !Array.isArray(value)
        ? { ok: true, value }
        : { ok: false, msg: "Input should be a valid dictionary", t: "dict_type" };
    default:
      throw new Error(`Unknown validator type: ${type}`);
  }
}

function checkScalar(rule, value, loc) {
  const r = coerce(rule.type, value);
  if (!r.ok) return { error: { type: r.t, loc, msg: r.msg } };
  const v = r.value;
  if (typeof v === "string") {
    const max = rule.maxLength ?? DEFAULT_MAX_LENGTH;
    if (rule.minLength != null && v.length < rule.minLength) {
      return { error: { type: "string_too_short", loc, msg: `String should have at least ${rule.minLength} characters` } };
    }
    if (v.length > max) return { error: { type: "string_too_long", loc, msg: `String should have at most ${max} characters` } };
    if (rule.pattern && !rule.pattern.test(v)) return { error: { type: "string_pattern_mismatch", loc, msg: "String has invalid characters" } };
  }
  if (typeof v === "number") {
    if (rule.min != null && v < rule.min) return { error: { type: "greater_than_equal", loc, msg: `Input should be >= ${rule.min}` } };
    if (rule.max != null && v > rule.max) return { error: { type: "less_than_equal", loc, msg: `Input should be <= ${rule.max}` } };
  }
  if (rule.enum && !rule.enum.includes(v)) {
    return { error: { type: "enum", loc, msg: `Input should be ${rule.enum.map((e) => `'${e}'`).join(" or ")}` } };
  }
  return { value: v };
}

export function validateBody(body, spec) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const out = {};
  const errors = [];

  for (const [field, rule] of Object.entries(spec)) {
    const present = Object.prototype.hasOwnProperty.call(input, field) && input[field] !== undefined;
    const value = input[field];

    if (!present) {
      if (rule.required) errors.push({ type: "missing", loc: ["body", field], msg: "Field required" });
      else if ("default" in rule) out[field] = rule.default;
      continue;
    }
    if (value === null) {
      if (rule.nullable || !rule.required) out[field] = null;
      else errors.push({ type: `${rule.list ? "list" : rule.type}_type`, loc: ["body", field], msg: "Input should not be null" });
      continue;
    }

    if (rule.list) {
      if (!Array.isArray(value)) {
        errors.push({ type: "list_type", loc: ["body", field], msg: "Input should be a valid list" });
        continue;
      }
      const maxItems = rule.maxItems ?? DEFAULT_MAX_ITEMS;
      if (value.length > maxItems) {
        errors.push({ type: "too_long", loc: ["body", field], msg: `List should have at most ${maxItems} items` });
        continue;
      }
      const items = [];
      value.forEach((item, i) => {
        const r = checkScalar(rule, item, ["body", field, i]);
        if (r.error) errors.push(r.error);
        else items.push(r.value);
      });
      out[field] = items;
      continue;
    }

    const r = checkScalar(rule, value, ["body", field]);
    if (r.error) errors.push(r.error);
    else out[field] = r.value;
  }

  if (errors.length) throw new HttpError(422, errors);
  return out;
}

/** Validates an integer path parameter the way FastAPI does (422 on failure). */
export function intParam(req, name) {
  const raw = req.params[name];
  if (!/^\d{1,10}$/.test(String(raw))) {
    throw new HttpError(422, [{ type: "int_parsing", loc: ["path", name], msg: "Input should be a valid integer, unable to parse string as an integer" }]);
  }
  return Number.parseInt(raw, 10);
}
