# Production deployment (PM2 + nginx, GeoServer in Docker)

## Architecture

```
Internet ──HTTPS──► Cloudflare ──► nginx :443 (only public listener)
                                     ├─ nmcg.guidona.com      → 127.0.0.1:3000  dashboard   (PM2: nmcg-dashboard)
                                     └─ nmcg-api.guidona.com  → 127.0.0.1:8082  API         (PM2: nmcg-api)
                                                                   ├─► PostgreSQL/PostGIS  (nmcg_audit_db)
                                                                   ├─► rasters  /root/nmcg_dashboard/data_dir (read-only use)
                                                                   └─► GeoServer 127.0.0.1:8950 (Docker, Basic auth: nmcg_viewer)
```

- Browsers never reach GeoServer. Map tiles, legends, styles and WFS features go through
  the API's authenticated proxy `/v1/geoserver/NMCG_Prototype/{wms|wfs}`, which allows
  only read-only requests and adds the `nmcg_viewer` credentials server-side.
- Docker runs **only GeoServer** (developer's catalog-as-code stack). The old FastAPI
  container is retired.

## Server layout

| Option | API + dashboard on | GeoServer / Postgres reached via | Notes |
|---|---|---|---|
| **A (recommended)** | the same server as GeoServer and Postgres (31.97.228.45) | `127.0.0.1` | Ports 5432 and 8950 can be closed to the internet entirely; this is the strongest Safe-to-Host posture. |
| B | 69.62.79.61 (the server the developer's CI targets) | HTTPS domain plus an IP allow-list | Postgres must accept TLS connections from 69.62.79.61 only, GeoServer must be restricted to that IP, and the raster `data_dir` (~13 GB) must be copied or mounted there. |

## 1. Server preparation (once)

```bash
# Runtime
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs nginx
sudo npm i -g pm2

# Dedicated, non-root user for both apps
sudo adduser --system --group --home /opt/nmcg nmcg
sudo mkdir -p /opt/nmcg && sudo chown nmcg:nmcg /opt/nmcg

# Firewall: only SSH (ideally from admin IPs) and HTTP/HTTPS are reachable
sudo ufw default deny incoming
sudo ufw allow 22/tcp     # restrict: sudo ufw allow from <admin-ip> to any port 22
sudo ufw allow 80,443/tcp
sudo ufw enable
# 3000, 8082, 8950 and 5432 must NOT be open (the apps bind to 127.0.0.1 anyway).
```

## 2. GeoServer (already running in Docker — keep it, only harden it)

GeoServer is not redeployed. It keeps running in the developer's container
(`nmcg_geoserver`, port 8950). Only its exposure changes:

```bash
docker ps --filter name=nmcg_geoserver --format '{{.Image}} {{.Ports}}'   # note the image tag
# If Ports shows 0.0.0.0:8950->8080: re-create it bound to loopback (≈1 min map outage):
cd <developer's geoserver folder>            # where compose.geoserver.yaml and .env live
cp /opt/nmcg/nmcg-backend/deploy/geoserver/compose.override.yaml .
#   set `image:` in compose.override.yaml to the tag printed above (no version change)
docker compose -f compose.geoserver.yaml -f compose.override.yaml up -d
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8950/geoserver/web/   # 200 locally
# From another machine, http://<server-ip>:8950 must now time out.
```

If the API runs on a different server from GeoServer (see "Server layout" below), keep
GeoServer reachable only over HTTPS (`geoserver.guidona.com`) and restrict it in nginx/
Cloudflare to the API server's IP, rather than binding it to loopback.

GeoServer settings to review in its admin UI (via SSH tunnel, see nginx config):
- **Security → Users:** `nmcg_viewer` is read-only (no admin role), with a new, strong
  password. The value is currently hard-coded in the developer's Python sources, so treat
  it as exposed and rotate it.
- **Security → Data:** `NMCG_Prototype.*.r` for the viewer role only, with no anonymous
  read. Write access is admin-only.
- **Flow control (`controlflow.properties`):** all API traffic now reaches GeoServer as
  one user from 127.0.0.1, so per-user and per-IP limits apply to all dashboard users
  together. Raise them, for example `ip=40`, `user=40`, `ows.wms.getmap=32`,
  `user.ows.wms.getmap=200/s`. The API still rate-limits each real client IP (1500/min).
- **Contact information:** replace the OSGeo sample contact with NMCG details. Keep
  `verboseExceptions=false`.

## 3. API (nmcg-backend)

```bash
sudo -iu nmcg
git clone <backend repo> /opt/nmcg/nmcg-backend && cd /opt/nmcg/nmcg-backend
npm ci --omit=dev
cp .env.example .env && chmod 600 .env && nano .env
```

Production `.env` essentials:

```ini
NODE_ENV=production
HOST=127.0.0.1
PORT=8082
TRUST_PROXY=1
ALLOWED_ORIGINS=https://nmcg.guidona.com
DATABASE_URL=postgresql://nmcg_user:<pw>@<db-host>:5432/nmcg_audit_db
DATABASE_SSL=true                       # unless the DB is on the same host / private network
SECRET_KEY=<the live 66-char key; rotate after cutover>
STRICT_TOKEN_CLAIMS=false               # true once all sessions carry iat (≥ 8 h after cutover)
LOGIN_CAPTCHA=always
DATA_DIR=/root/nmcg_dashboard/data_dir  # or a copy readable by the nmcg user
GEOSERVER_URL=http://127.0.0.1:8950/geoserver
GEOSERVER_WORKSPACE=NMCG_Prototype
GEOSERVER_USER=nmcg_viewer
GEOSERVER_PASSWORD=<rotated viewer password>
```

```bash
pm2 start ecosystem.config.cjs --env production
curl -s http://127.0.0.1:8082/health                 # {"status":"ok"}
pm2 logs nmcg-api --lines 20                          # check for "insecure configuration" warnings
```

## 4. Dashboard (nmcg-dashboard)

```bash
git clone <dashboard repo> /opt/nmcg/nmcg-dashboard && cd /opt/nmcg/nmcg-dashboard
npm ci
# .env (production values; .env.development is never used by `next build`):
#   NEXT_PUBLIC_API_BASE_URL=https://nmcg-api.guidona.com/v1/
#   NEXT_PUBLIC_GEOSERVER_BASE_URL=https://nmcg-api.guidona.com/v1/geoserver/NMCG_Prototype
#   GOOGLE_TRANSLATE_API_KEY=...  (server-side)
npm run build
pm2 start ecosystem.config.cjs --env production
```

## 5. nginx + process persistence

```bash
sudo cp /opt/nmcg/nmcg-backend/deploy/nginx/nmcg.conf /etc/nginx/sites-available/nmcg.conf
sudo ln -s /etc/nginx/sites-available/nmcg.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

pm2 save && pm2 startup systemd -u nmcg --hp /opt/nmcg    # start both apps on boot
pm2 install pm2-logrotate                                  # rotate the JSON/audit logs
pm2 set pm2-logrotate:max_size 50M && pm2 set pm2-logrotate:retain 30
```

## 6. Cutover and rollback

1. Before switching, compare the new API with the live API on the same database
   (`scripts/golden/capture.mjs` and `compare.mjs`, read-only cases).
2. Point the nginx `nmcg-api.guidona.com` upstream at `127.0.0.1:8082`, deploy the
   dashboard build with the new `NEXT_PUBLIC_GEOSERVER_BASE_URL`, and reload nginx.
3. Keep the FastAPI container stopped but present for a week
   (`docker update --restart=no nmcg_app_test && docker stop nmcg_app_test`).
   To roll back, point nginx back at it and start it.
4. Remove the FastAPI container and image, and remove the public route to GeoServer
   (`geoserver.guidona.com`).

## 7. Post-deployment security checks

```bash
# Only 80/443 (and restricted 22) answer from outside:
nmap -Pn -p 22,80,443,3000,5432,8082,8950 nmcg.guidona.com
# Headers:
curl -sI https://nmcg.guidona.com/ | grep -iE "strict-transport|content-security|x-frame|x-content|referrer|server"
curl -sI https://nmcg-api.guidona.com/ | grep -iE "strict-transport|content-security|cache-control|server"
# No anonymous map access, no public API docs:
curl -s -o /dev/null -w "%{http_code}\n" "https://nmcg-api.guidona.com/v1/geoserver/NMCG_Prototype/wms?service=WMS&request=GetCapabilities"   # 401
curl -s -o /dev/null -w "%{http_code}\n" https://nmcg-api.guidona.com/docs   # 404
# TLS grade: run https://www.ssllabs.com/ssltest/ (target A or A+)
```

See SECURITY.md for the full control list and the accepted residual risks.
