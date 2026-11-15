# Security controls (AppSec audit / Safe-to-Host)

How this API addresses the usual AppSec and Safe-to-Host (STH) audit checklist (OWASP
Top 10 2021 / OWASP API Top 10 2023 / ASVS 4). File references are relative to the
repository root.

## Authentication and session management

| Control | Implementation |
|---|---|
| Credential verification | bcrypt (cost 12), constant-time compare; a dummy hash is compared for unknown users so timing does not reveal account existence (`api/auth/controller.js`). |
| Generic login errors | Every failure returns `401 Invalid username or password` (no user enumeration). |
| Brute force | Per-IP limits on `/auth/token` for failed attempts (`LOGIN_RATE_LIMIT_PER_15_MIN`) and for all attempts (`LOGIN_TOTAL_PER_15_MIN`, bounds bcrypt CPU), IPv6 grouped per /56. Lockout per (username, client IP) after `LOGIN_MAX_FAILURES` for `LOGIN_LOCK_MINUTES`, so an attacker cannot lock a real user out from elsewhere (`services/auth/login-guard.js`). |
| CAPTCHA | Self-hosted SVG CAPTCHA (glyph paths, no `<text>`, no third-party script), single-use, 5-minute expiry, salted hash only (`services/auth/captcha.service.js`). `LOGIN_CAPTCHA=always` by default; the dashboard login form shows it. |
| Password policy | 12+ characters, max 72 bytes (bcrypt limit), upper/lower/digit/symbol, must not contain the username, new password must differ (`utils/password-policy.js`). Enforced on create, admin reset and change-password; the dashboard form mirrors it. |
| Token | HS256 JWT, algorithm pinned on verify, `exp` mandatory, lifetime `ACCESS_TOKEN_EXPIRE_MINUTES` (default 8 h). `STRICT_TOKEN_CLAIMS=true` (after key rotation) also requires `iat`, refusing legacy tokens. |
| Idle / absolute timeout | Dashboard signs out after `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` (15) without activity in any tab, at token expiry, and in every tab when one tab signs out (`nmcg-dashboard/src/components/SessionGuard.tsx`). |
| Logout | `POST /v1/auth/logout` revokes the presented token server-side (`services/auth/token.service.js`); the dashboard calls it on logout and when the landing page clears a session. |
| Session invalidation | Password change, admin reset, role change, deactivation and deletion end existing sessions: the account is re-checked on every request and tokens issued (ms precision, `iat_ms`) before the last account change are rejected (`middleware/auth-middleware.js`). |
| Deactivated / deleted accounts | Cannot log in, and existing tokens stop working within `AUTH_USER_CACHE_SECONDS`. |
| No self-registration | The legacy public `/auth/register` (which accepted `role: admin`) was removed. |

## Authorisation

- Every data endpoint requires a valid session; user management and `data_layers` require the `admin` role.
- The role is read from the database on each request (not trusted from the token), so demotion is immediate.
- Admins cannot deactivate, delete or demote their own account (no accidental lock-out).
- Object access: user ids are validated integers; there is no per-user data beyond the admin-only user table.

## Input validation and injection

- Bodies are validated against explicit schemas (`utils/validate.js`). Unknown fields are dropped (no mass assignment), and strings (≤256 by default), lists (≤100) and numbers are bounded. 422 errors never echo the submitted value.
- SQL: all queries are Prisma or parameterised `$queryRaw`. The only identifier ever interpolated (vector export table name) must match an allow-list read from `geometry_columns`.
- Paths: raster files resolve only inside `DATA_DIR`, checked after resolving symlinks; time-series folder names are pattern-checked (no `../`); `.vrt` files are not analysed (they can reference other files/URLs).
- GeoJSON: type/coordinate validation, rings of ≥4 positions, finite bounds, a 20 000-vertex cap, and a cap on the raster window one request may read (`MAX_RASTER_WINDOW_PIXELS`, 413 beyond it).
- CRS: only EPSG codes / CRS84 are accepted; the client string never reaches GDAL's `SetFromUserInput` (which can read files and URLs).
- SSRF: GeoServer URL comes from configuration only; redirects are refused; coverage names are pattern-checked and pinned to `GEOSERVER_WORKSPACE`.

## Object-level authorisation for data exports (OWASP API1/API3)

Only the layers the dashboard's download menus offer can be exported (`constants/export-layers.js`, intersected with PostGIS `geometry_columns`); other tables in the shared schema and other GeoServer coverages are refused. Exports are limited to 2 concurrent requests (429 beyond), `EXPORT_MAX_FEATURES` per layer, `GEOSERVER_MAX_BYTES` per coverage and `EXPORT_MAX_TOTAL_BYTES` per request, and stop when the client disconnects.
- Request size: JSON ≤ `JSON_BODY_LIMIT` (1 MB), form ≤ 10 KB / 20 fields.

## Data protection

- `password_hash` is never returned (the legacy API leaked it).
- No server file paths in responses (legacy `raster_path` removed, generic "not available" message).
- `Cache-Control: no-store` on every response.
- Logs never contain passwords, tokens or request bodies (`utils/logger.js`, `errorSummary`).
- Secrets come from `.env` (git-ignored, `chmod 600` on the server). Nothing secret is in the repository.

## HTTP hardening

- Security headers (`middleware/security-headers.js`): `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, HSTS (1 year, includeSubDomains), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, COOP/CORP, `Permissions-Policy`; no `X-Powered-By`.
- CORS: explicit origin allow-list, no credentials, limited methods/headers.
- Global rate limit per IP (`RATE_LIMIT_PER_MINUTE`).
- No API docs / Swagger exposed (the legacy service published `/docs` and `/openapi.json`).
- Unknown routes and errors return generic JSON; stack traces are never sent to clients.
- `/data_layers/sync` refuses to soft-delete more than half of the catalogue without `?confirm=true`.

## Logging and monitoring (audit trail)

Security events are logged as JSON lines with `"audit": true`, the actor id, client IP, user agent and outcome (`utils/audit-log.js`): `auth.login` (success/failure/locked/captcha), `auth.logout`, `user.list`, `user.read`, `user.create`, `user.update`, `user.delete`, `user.change_password`, `data_layers.list`, `data_layers.sync`, `data_layers.purge`, `data.export.vector`, `data.export.raster`. A typed username that does not look like a username (e.g. a password typed into the wrong field) is logged as `<redacted>`. PM2 writes them to `logs/`; ship or rotate them (`pm2 install pm2-logrotate`).

## Startup safety

The app binds to `HOST` (default `127.0.0.1`; nginx is the only client, so forged `X-Forwarded-For` cannot reach it). With `NODE_ENV=production` it refuses to start with a placeholder or <16-character `SECRET_KEY`, or with `ALLOWED_ORIGINS` empty or `*`, and logs `insecure configuration` warnings for anything weaker than recommended.

## Accepted residual risks (record in the audit response)

| Risk | Rationale / compensating controls |
|---|---|
| Bearer token in `localStorage` (readable by XSS) | Nonce-based CSP with `strict-dynamic`, no inline script, all output escaped; 8 h lifetime, 15 min idle timeout, server-side revocation. A move to HttpOnly cookies needs CSRF tokens and both apps changed together. |
| Logout/lockout state is in memory | Single PM2 instance; a restart forgets revocations, but tokens still expire (≤ 8 h) and account changes end sessions persistently. |
| No MFA, no forced password change on first login | Needs schema changes in the shared DB; admins should set strong initial passwords and users change them via `PUT /v1/users/change-password`. |
| Bundled `tar` in `gdal-async` (see Dependencies) | Install-time only, never loaded at runtime. |

## Dependencies

`npm audit --omit=dev` must show no fixable vulnerabilities before release.

**Accepted:** `tar` (critical, path traversal) is reported inside `gdal-async`. It is part of the bundled `@mapbox/node-pre-gyp` that runs only during `npm install`, to unpack gdal-async's own prebuilt binary from its official GitHub release. It is never loaded at runtime and cannot be overridden because it is bundled. Re-check on each gdal-async upgrade.

## Deployment requirements (operator checklist)

1. Serve only over HTTPS (nginx TLS 1.2+ only, HSTS); the app binds to `127.0.0.1:8082` by default (`HOST`).
2. Run PM2 as a non-root user; `.env` owned by that user with mode `600`.
3. Rotate the Postgres password and `SECRET_KEY` (64 random chars:
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). The
   current values sit in plain text in the old container config and the key is only
   16 characters, so the app logs a warning at startup until it is rotated.
4. Postgres: firewall port 5432 (it is reachable from the internet today), give the
   API a least-privilege role (`SELECT` on data tables, `SELECT/INSERT/UPDATE/DELETE` on
   `tbl_users` and `tbl_file_metadata`, `USAGE` on `users_id_seq`), and enable TLS or keep
   the DB on a private network.
5. `ALLOWED_ORIGINS` must list only the HTTPS dashboard origin(s).
6. Keep `NODE_ENV=production`; review the startup `insecure configuration` warnings.
