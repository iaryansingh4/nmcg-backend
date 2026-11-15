/**
 * An error that maps to an HTTP response. The body keeps FastAPI's shape
 * (`{"detail": ...}`) because the dashboard reads `error.response.data.detail`.
 * A few legacy download endpoints answered `{"message": ...}` instead; pass
 * `body` to reproduce those exactly.
 */
export default class HttpError extends Error {
  constructor(status, detail, { headers, body } = {}) {
    super(typeof detail === "string" ? detail : "HTTP error");
    this.name = "HttpError";
    this.status = status;
    this.detail = detail;
    this.headers = headers;
    this.body = body;
  }
}

export const notFound = (detail) => new HttpError(404, detail);
export const badRequest = (detail) => new HttpError(400, detail);
