# NMCG Dashboard API (Node)

Node.js / Express 5 / Prisma 7 replacement for the FastAPI service that runs as the
`nmcg_app` docker container behind `https://nmcg-api.guidona.com/v1/`. Folder layout
and conventions follow `hrmsbackend-main`. Deployed with **PM2** (no Docker).

The HTTP contract matches the FastAPI service, including paths, request bodies, response
shapes, date formats, `{"detail": …}` errors and JWT format. The dashboard only needs a
new `NEXT_PUBLIC_API_BASE_URL`, and only if the hostname changes.

## Requirements

- Node.js **22 LTS** (minimum 20.19, required by Prisma 7)
- PM2 (`npm i -g pm2`)
- Network access to the Postgres/PostGIS database and GeoServer
- The raster folder (today `/root/nmcg_dashboard/data_dir`)

GDAL is **not** installed on the server: `gdal-async` ships prebuilt binaries with
its own GDAL 3.12 (GeoTIFF, GeoJSON, Shapefile, GPKG, KML, GML, MapInfo, SQLite, CSV).
Parquet/Feather exports use `apache-arrow` + `parquet-wasm`.

## Setup

```bash
npm ci                 # also runs `prisma generate`
cp .env.example .env.dev   # local dev settings (git-ignored); fill in DATABASE_URL, SECRET_KEY, …
npm run dev                # nodemon + node --env-file=.env.dev, http://localhost:8082
```

Env files:

| File | Used by | Contents |
|---|---|---|
| `.env.dev` | `npm run dev` (local) | Local settings; currently points at the **production** DB, so treat writes as production changes |
| `.env` | `npm start` / PM2 on the server | Production settings, created on the server from `.env.example` |
| `.env.example` | documentation | All variables, no secrets (the only env file in git) |

The dashboard reads the API URL from `NEXT_PUBLIC_API_BASE_URL`: its `.env` holds the
production URL, and `.env.development` (read only by `next dev`) points local development
at `http://localhost:8082/v1/`.

| Variable | Notes |
|---|---|
| `DATABASE_URL` | Same database as the FastAPI service (`NMCG_Prototype_db`). |
| `SECRET_KEY` | **Must equal the FastAPI `SECRET_KEY`** so existing logins stay valid. |
| `DATA_DIR` | Raster root. Rows in `tbl_file_metadata` are resolved by `relative_path`, so the old `/app/data_layers/...` paths keep working. |
| `GEOSERVER_URL` | GeoServer root (e.g. `http://host:8080/geoserver`), used for WCS raster downloads. |
| `ALLOWED_ORIGINS` | Comma-separated dashboard origins (CORS). |
| `TRUST_PROXY` | Proxy hops in front of the app (nginx = 1). |

**Database safety:** this service shares the database with GeoServer. Never run
`prisma migrate` or `prisma db push`. `npm run db:pull` prints the introspected
schema without writing it, so you can check `prisma/schema.prisma`.

## Layout

```
server.js                 express app, middleware, graceful shutdown, PM2 ready signal
boot/tz.js                pins TZ=UTC (first import)
api/index.js              route registry (all under /v1)
api/config/               env + Prisma (adapter-pg) configuration
api/<module>/router.js    routes + middleware only
api/<module>/controller.js validation, business logic, response shaping
api/<module>/model.js     Prisma calls only ($queryRaw for the pandas-loaded tables)
middleware/               auth (JWT), require-admin, rate limit, errors, access log
services/raster/          GDAL: zonal stats, identify, time series, polygon masking
services/geo/             vector export (GDAL + Arrow), GeoServer WCS
services/files/           DATA_DIR resolution, temp dirs, zip streaming
utils/                    pandas-compatible grouping/rounding, date formats, validation
scripts/golden/           capture/compare responses between two deployments
scripts/dev/              local fixtures, seed SQL, smoke test (never against prod)
```

## Endpoints (`/v1`)

| Module | Endpoints | Auth |
|---|---|---|
| auth | `POST /auth/token` (form: username, password) | public (throttled, lockout) |
| auth | `POST /auth/logout` (revokes the presented token) | user |
| users | `GET /users/me`, `PUT /users/change-password` | user |
| users | `POST /users/`, `GET /users/`, `GET/PUT/DELETE /users/{id}` | admin |
| water_body_charts | `POST time_series`, `heatmap`, `multi_time_series`, `multi_heatmap` | user |
| survey_responses | `POST sector_wise_distribution`, `average_responses`, `trend_over_time`, `by_socioeconomic_status`, `by_gender`, `by_age_group` | user |
| population | `POST sector_wise_line_chart`, `GET overall_distribution`, `GET population_sum_trend` | user |
| qual2k_charts | `POST scatter_plot` | user |
| remote_sensing_charts | `POST by_sp_ids`, `by_indices` | user |
| raster_tools | `POST zonal_stats`, `identify_point`, `time_series_zonal_mean` | user |
| download | `POST vector` (GeoJSON, Shapefile, GPKG, KML, GML, MapInfo, SQLite, CSV, Parquet, Feather), `POST raster` (tiff/png via GeoServer) | user |
| data_layers | `POST sync`, `GET files`, `GET rasters`, `DELETE purge` | admin |

`GET /` returns the same body as the FastAPI root. `GET /health` checks the database.

Security controls for the AppSec / Safe-to-Host audit (headers, lockout, password
policy, session revocation, audit trail, dependency exceptions, operator checklist)
are documented in [SECURITY.md](SECURITY.md).

### Intentional differences from the FastAPI service

| Area | FastAPI behaviour | Now |
|---|---|---|
| `POST /v1/auth/register` | public; anyone could create an **admin** | removed (admins use `POST /v1/users/`) |
| `/data_layers/*` | no auth, outside `/v1` | `/v1/data_layers/*`, admin only |
| user responses | included `password_hash` | never returned |
| `PUT /users/{id}` with `password` | silently ignored | password is hashed and saved |
| login | deleted/deactivated users could log in | rejected (401) |
| wrong current password on change-password | 401 (the dashboard logs out on 401) | 400 |
| `role` on user create/update | any string | `user` or `admin` (422 otherwise) |
| SQL in vector exports | table name interpolated from request | only allow-listed PostGIS tables |
| NaN in heatmaps | whole body became a Python-repr string | JSON with `null` cells |
| time-series zonal mean | mask offset by a fractional pixel | aligned (matches `zonal_stats`) |
| zonal stats, rasters without nodata | pixels outside the polygon counted as 0 | only pixels inside the polygon |
| missing time-series folder | 500 `"404: Folder not found"` | 404 |
| MapInfo export | zip held only the `.tab` (unusable) | `.tab` + `.dat` + `.map` + `.id` |
| exports | shared `/tmp/exports`, fixed names | per-request temp dir, removed after sending |
| `raster_path` in raster-tool responses | absolute server path | removed (information disclosure) |
| passwords | min 8, no complexity | 12+ chars, upper/lower/digit/symbol, ≤72 bytes |
| sessions | 12 h, no logout, survive deactivation | 8 h, `/auth/logout`, ended by password/role/status changes |
| 422 errors | echoed the submitted input (incl. passwords) | no input echo |
| `vector_tools/*`, `raster_tools/reproject` | present | not ported (no dashboard caller) |

## Deploy with PM2 (on the API server)

```bash
git clone <repo> /opt/nmcg-backend && cd /opt/nmcg-backend
npm ci --omit=dev
cp .env.example .env && nano .env        # PORT=8082, DATA_DIR=/root/nmcg_dashboard/data_dir,
                                         # ALLOWED_ORIGINS=https://nmcg.guidona.com (login fails without it)
pm2 start ecosystem.config.cjs --env production
pm2 save && pm2 startup                  # restart on reboot
curl -s localhost:8082/health            # {"status":"ok"}
```

Updates: `git pull && npm ci --omit=dev && pm2 reload nmcg-api`.
Logs: `pm2 logs nmcg-api` (one JSON line per entry; bodies and tokens are never logged).

## Cutover from the docker app

1. **Capture the current behaviour** (before anything changes). Edit
   `scripts/golden/cases.mjs` so the layer names/polygons exist in production
   (`gtbl_TEST_Ghats` is a local test layer). Then run:
   ```bash
   NMCG_USERNAME=<admin> NMCG_PASSWORD=<pw> \
     node scripts/golden/capture.mjs --base https://nmcg-api.guidona.com --out scripts/golden/out
   ```
2. **Run the Node app next to docker** on port 8082 (PM2, steps above), then compare:
   ```bash
   NMCG_USERNAME=<admin> NMCG_PASSWORD=<pw> \
     node scripts/golden/compare.mjs --base http://<server>:8082 --expected scripts/golden/out
   ```
   Only the `KNOWN` differences listed in the cases are expected.
3. **Point a local dashboard at it** (`NEXT_PUBLIC_API_BASE_URL=http://<server>:8082/v1/`)
   and click through the charts, the raster identify, zonal and time-series tools, the
   downloads and the admin user table.
4. **Switch nginx** for `nmcg-api.guidona.com` from `127.0.0.1:8081` (docker) to
   `127.0.0.1:8082`, then `nginx -t && systemctl reload nginx`. The dashboard needs no
   change because the URL and `SECRET_KEY` stay the same, so sessions survive.
5. **Keep docker for rollback** about a week: `docker stop nmcg_app` (the restart
   policy is `always`, so also `docker update --restart=no nmcg_app`). Roll back by
   pointing nginx at 8081 and starting the container again.
6. **Remove docker**: `docker rm nmcg_app` and remove the image. Keep
   `/root/nmcg_dashboard/data_dir`, because the Node app reads it.

Rotate the Postgres password and `SECRET_KEY` after the cutover. Both are stored in
plain text in the old container's runtime config, and Postgres listens on a public IP,
so firewall port 5432 too. Rotating `SECRET_KEY` logs everyone out once.

## Local verification

`scripts/dev/` reproduces the side-by-side test used during the port: a PostGIS
container, the legacy image (`rahul4251/nmcg_docker_repo:tag1`) creating its tables,
`seed.sql`, synthetic rasters from `make-fixtures.mjs`, then `golden/capture` against
the legacy API, `golden/compare` against this one, and `dev/smoke.mjs` for the write
paths. It covers 49 compared cases and 29 smoke checks.
