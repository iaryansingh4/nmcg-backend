# AGENTS.md

Node.js + Express 5 + Prisma 7 (adapter-pg) API for the NMCG Maha Kumbh dashboard
(`../nmcg-dashboard`). It replaces a FastAPI service; see README.md for the
contract, the intentional differences and the cutover runbook.

## Commands

```bash
npm run dev            # nodemon server.js (port from .env, default 8082)
npm start              # node server.js
npm run db:pull        # print introspected schema (read-only)
npm run db:generate    # regenerate Prisma client
pm2 start ecosystem.config.cjs --env production
```

There is no unit-test suite. Verify behaviour with `scripts/golden/compare.mjs`
(diff against captured legacy responses) and `scripts/dev/smoke.mjs` (write paths;
local only). Both are described in README.md.

## Rules

- **Never run `prisma migrate` / `prisma db push`.** The database is shared with GeoServer.
  Only `tbl_users` and `tbl_file_metadata` are Prisma models; the analytics tables
  (pandas/geopandas-loaded, spaces in column names, maybe no PKs) are read with
  parameterised `prisma.$queryRaw` in each module's `model.js`. Cast columns in SQL
  (`::float8`, `::timestamp`, `::date`, `::int`) so BIGINT/NUMERIC never reach JSON.
- **Keep the HTTP contract stable.** The dashboard depends on:
  - `{"detail": …}` errors (downloads use `{"message": …}`)
  - the specific 404s for empty results (e.g. `by_sp_ids` with `[]`, which the
    dashboard uses to fall back to `by_indices`)
  - pandas date formats (`formatDateTime` / `formatDate`) and numpy rounding (`round`)
  - the JWT payload `{sub, user_id: "<string>", role, exp}`
  Change any of these only together with the dashboard, and add a golden case.
- Module layout as in hrmsbackend-main: `api/<module>/{router,controller,model}.js`.
  Routers bind middleware only, models only talk to Prisma, controllers hold logic.
  Shared heavy logic (GDAL, exports, files) lives in `services/`, small helpers in `utils/`.
  Register new modules in `api/index.js`. Use the `#config/*`, `#services/*`, … aliases.
- Express 5 forwards rejected promises to the error handler. Throw `HttpError`
  (`utils/http-error.js`) instead of writing error responses by hand.
- Validate bodies with `validateBody` (422 in FastAPI's shape) and ids with `intParam`.
- Never log request bodies, headers or tokens. Use `utils/logger.js` and `errorSummary`.
- GDAL axis order is forced to lon/lat in `services/raster/gdal.js`. Always import GDAL
  from there, never `gdal-async` directly.
- Any user-supplied file or table name must go through an allow-list or
  `services/files/data-dir.js`, never straight into SQL or a path.
- Single PM2 fork instance: the rate limiter is in-memory.
