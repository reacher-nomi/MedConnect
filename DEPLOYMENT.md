# MedConnect — Deployment Guide

Stack: **nginx** (serves the React SPA, reverse-proxies the API) → **gunicorn/Django** → **PostgreSQL 16**, all via Docker Compose.

Two deploy paths are supported:
1. **Single VPS** (below) — everything on one server behind nginx, one origin. This is the path the rest of this document, and the "What's verified" table, describe.
2. **No server to manage** (see [Alternative: split deploy](#alternative-split-deploy-no-vps) at the bottom) — frontend on GitHub Pages, backend + Postgres on a free-tier PaaS (Render). Comes with real tradeoffs the single-VPS path doesn't have — read that section before picking it.

---

## CI/CD pipeline

Build once, test that build, ship that same build:

```
pull request / push ──> CI (ci.yml)
                         ├─ Backend:  pre-commit (black, isort, ruff) → Django check → 80 tests on PostgreSQL + coverage
                         ├─ Frontend: ESLint (warning cap) → Vitest component tests → TypeScript check + Vite build
                         ├─ Audit:    pip-audit + npm audit (production dependencies, high and above)
                         └─ Staging:  docker-compose.prod.yml on the runner → /api/health/ → smoke tests
                                      → canary: 10% of traffic to the new build, 90% to the current release → PROMOTE / ROLLBACK
                                      → on main only: push backend + frontend images to GHCR, tagged with the commit SHA
main + CI green ──> CD (cd.yml)
                         └─ Production: manual approval → Render pulls the image for that SHA → wait for the SHA on /api/health/ → smoke tests
CD green ─────────> deploy-pages.yml (frontend to GitHub Pages)
any of the above fails on main ──> alerts.yml opens a "pipeline-failure" issue; the next green run closes it
pull request / main / weekly ──> codeql.yml (static analysis of Python and TypeScript)
nightly ──────────> security.yml (dependency vulnerability audit)
weekly ───────────> metrics.yml (DORA delivery metrics from the Actions history)
```

- **Staging is ephemeral.** Every CI run starts the full production stack (PostgreSQL + gunicorn/Django + nginx) from that commit, smoke-tests it and removes it. No server needed, and it runs on pull requests too.
- **Canary release.** Still in staging, `docker-compose.canary.yml` starts the current release (`ghcr.io/reacher-nomi/medconnect/backend:main`) next to the new build on the same database, and an nginx router (`docker/canary-router.conf`) sends about 10% of requests to the new one. `scripts/canary_check.sh` sends 200 requests and promotes only if the canary got 3–20% of them, answered with its own version, and neither side returned an error. A ROLLBACK verdict fails the job, so nothing is published or deployed. The very first run has no release to compare against and skips this step.
- **Images.** On `main`, the tested images are pushed to GitHub Container Registry as `ghcr.io/reacher-nomi/medconnect/backend` and `…/frontend`, each tagged with the commit SHA and `main`. Production runs exactly the image that passed staging; nothing is rebuilt on the way.
- **Production needs approval.** Settings → Environments → `production` → *Required reviewers*. The CD job then waits for someone to click *Approve and deploy*. This makes it continuous **delivery** (every green commit is ready to release) rather than continuous deployment.
- **Deploy target** is picked automatically in `cd.yml`:
  - **Render:** secret `RENDER_DEPLOY_HOOK_URL` (Render → `medconnect-api` → Settings → Deploy Hook) + variable `PRODUCTION_URL` (e.g. `https://medconnect-api-at3j.onrender.com`). CD calls the hook with `imgURL=` set to the SHA-tagged image.
  - **Own server (SSH):** secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` + variables `DEPLOY_PATH` and `PRODUCTION_URL`.
  - Neither set → CD skips with a notice instead of failing.
- **Verification.** `/api/health/` returns `{status, database, version}`. CD waits until `version` equals the deployed commit SHA (the old release keeps answering during a deploy), then runs `scripts/smoke_test.sh`.
- **Rollback.** Actions → CD → *Run workflow* → enter the SHA of the last good commit. Its image is still in GHCR, so rollback is a redeploy, not a rebuild.
- **Alerts.** `alerts.yml` watches CI, CD and Security on `main`. A failure opens (or comments on) an issue labelled `pipeline-failure`, which notifies repo watchers by email; the next successful run closes it.
- **Delivery metrics.** `scripts/delivery_metrics.py` computes deployment frequency, lead time for changes, change failure rate and time to restore from the Actions history. Actions → *Delivery metrics* → *Run workflow* shows the table in the run summary.
- **Running checks locally:**
  - Backend tests: `python manage.py test medconnect_app`
  - Frontend tests: `npm test`
  - Smoke tests: `API_URL=http://localhost FRONTEND_URL=http://localhost scripts/smoke_test.sh`
  - Canary check against a running router: `ROUTER_URL=http://localhost:8081 CANARY_VERSION=<sha> scripts/canary_check.sh`

How the team plans and reviews work (user stories, sprints, WIP limit, definition of done) is in [docs/WORKFLOW.md](docs/WORKFLOW.md).

---

## Before you deploy with real patient data

**GDPR paperwork.** The code side is in place (consent record, audit log, data export, account deletion). The organisational side is not: a lawful basis, a privacy notice, a data processing agreement with the hosting provider, and a breach procedure. Health data is GDPR Art. 9 "special category" data, so these must be settled with a data protection officer before any real patient data is stored. Until then, use demo data only.

Media files (`/media/`) are never served directly: every request goes through `api_serve_media`, which checks ownership before nginx returns the file via `X-Accel-Redirect` (see `docker/nginx.conf` and `medconnect_app/api_views.py`).

---

## Deploy

### 1. Server prerequisites

A Linux VPS with Docker and the Compose plugin. 2 GB RAM is enough to start.

```bash
curl -fsSL https://get.docker.com | sh
```

### 2. Configure

```bash
git clone https://github.com/reacher-nomi/MedConnect.git
cd MedConnect
cp .env.prod.example .env.prod
```

Edit `.env.prod`:

```bash
# Generate a real secret key
docker run --rm python:3.12-slim python -c \
  "import secrets,string; print(''.join(secrets.choice(string.ascii_letters+string.digits+'!@#$%^&*(-_=+)') for _ in range(50)))"

# Generate a database password
openssl rand -base64 32
```

Set `DJANGO_ALLOWED_HOSTS` and `CSRF_TRUSTED_ORIGINS` to your real domain. **Leave `SECURE_SSL_REDIRECT=false` for the first boot** — turning it on before TLS exists gives an infinite redirect loop.

### 3. Start

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Migrations and `collectstatic` run automatically via `docker/entrypoint.sh`. It waits for Postgres to accept connections first, and exits rather than starting gunicorn if migrations fail — so you never serve traffic against a half-migrated database.

Check it came up:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f backend
curl http://localhost/healthz     # -> ok
```

### 4. Create an admin

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod \
  exec backend python manage.py createsuperuser
```

### 5. HTTPS

Simplest route is Caddy or Traefik in front, or certbot with the nginx container. Once certificates are working:

```bash
# in .env.prod
SECURE_SSL_REDIRECT=true
SECURE_HSTS_SECONDS=3600      # raise to 31536000 once you're confident
```

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

Raise `SECURE_HSTS_SECONDS` gradually. HSTS is hard to undo — browsers will refuse plain HTTP for your domain until the max-age expires, so a broken certificate becomes a total outage.

---

## Operations

**Logs** — everything goes to stdout, including the audit trail:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f
docker compose -f docker-compose.prod.yml --env-file .env.prod logs backend | grep medconnect.audit
```

**Backups** — you are holding health data, so this is not optional:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod \
  exec -T db pg_dump -U medconnect medconnect | gzip > backup-$(date +%F).sql.gz
```

Uploaded files live in the `media_data` volume and need backing up separately. Put both on a cron job and **test a restore** — an untested backup is a guess.

**Deploy an update:**

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

**Run the tests:**

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod \
  exec backend python manage.py test medconnect_app
```

---

## What's verified

Checked against a fresh database on the current code:

| Check | Result |
|---|---|
| `manage.py test medconnect_app` (PostgreSQL in CI) | 80 passed |
| `npm test` (Vitest) | 16 passed |
| `tsc --noEmit` | clean |
| `vite build` | 1662 modules, clean |
| `manage.py check --deploy` | only the two HSTS options left deliberately opt-in |
| `makemigrations --check` | no missing migrations |
| Anonymous access to 12 data endpoints | all 401 |
| Patient calling researcher-only search | 403 |
| Researcher calling patient EHR | 403 |
| POST without CSRF token | 403 |
| Full CSRF flow (cookie → header → write) | 200 |
| Account deletion without password | 403 |
| Account deletion without confirmation | 400 |

## Architecture

```
Browser
   │  https://your-domain
   ▼
nginx  ── /            → React SPA (static, hashed assets)
       ── /api/        → gunicorn → Django
       ── /admin/      → gunicorn → Django
       ── /static/     → WhiteNoise (admin CSS/JS)
       ── /media/      → Django  (ownership-checked, see api_serve_media)
                              │
                              ▼
                         PostgreSQL 16
```

Single origin means session cookies are first-party and CSRF works with no CORS configuration at all.

**Frontend layers** — components → query hooks (`features/*/queries.ts`) → api modules (`features/*/api.ts`) → `lib/apiClient.ts` → Django. `apiClient` is the only place `fetch` appears; it owns the base URL, credentials, CSRF header, error shaping and 401 handling.

## Known gaps

- Notifications poll every 60s rather than using WebSockets
- Patient search returns clinical detail to any authenticated researcher; the design doc proposes de-identified candidates gated behind an accepted contact request
- Rate limits (`medconnect_app/ratelimit.py`) use fixed one-minute or one-hour windows stored in the database cache table. That is enough for one small service; a busy multi-instance deployment should move the counters to Redis.
- No error reporting service wired up; `ErrorBoundary` currently only logs to console

---

## Alternative: split deploy (no VPS)

Frontend on **GitHub Pages** (free, static), backend + Postgres on **Render** (free tier). No server to provision, patch, or SSH into. Read the tradeoffs first — they're real, not hypothetical:

**Cross-origin cookies.** The single-VPS design deliberately keeps frontend and backend on one origin so session cookies work with the safer `SameSite=Lax`. Splitting them requires `SameSite=None` (set automatically via the env vars below), which works but is more exposed to browsers that restrict third-party cookies by default (Safari's ITP, in particular). Login may be less reliable for some visitors than on the single-origin setup. The CSRF mechanism itself still works cross-origin — `api_csrf` and `api_login` return the token in the JSON body specifically because a cross-origin cookie is invisible to the frontend's JS (`document.cookie` never exposes another origin's cookies) — but the cookie-blocking risk above is separate from that and isn't fixed by returning the token in the body.

**Files don't persist.** Render's free web service has an *ephemeral* filesystem — anything written to `media/` (medical record uploads, profile pictures) is wiped on every redeploy or restart. Fine for a demo; not fine for real data. Fixing this means adding an object-storage backend (S3-compatible, Cloudflare R2, Backblaze B2 all have free tiers) — not done here.

**Cold starts.** Render's free tier spins the service down after ~15 minutes idle. The first request after that takes 30-60s to wake it back up.

### Setup

1. **Backend + database (Render):** Render dashboard → New → Blueprint → point it at this repo. It reads `render.yaml` at the repo root and creates the web service `medconnect-api` (run from the backend image in GHCR, `runtime: image`) and a free Postgres database reachable only over Render's private network. After creation, fill in the `sync: false` env vars in the Render dashboard:
   - `DJANGO_ALLOWED_HOSTS` — the hostname Render assigns, e.g. `medconnect-api-at3j.onrender.com`
   - `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` — your GitHub Pages origin, e.g. `https://reacher-nomi.github.io` (scheme included, no trailing slash, no path). `CSRF_TRUSTED_ORIGINS` also lists the API's own `https://` origin so the Django admin works.

2. **Frontend (GitHub Pages):** Repo Settings → Pages → Source: **GitHub Actions** (one-time). Then Settings → Secrets and variables → Actions → Variables tab → add `VITE_API_BASE_URL` = `https://<your-render-hostname>/api`. `.github/workflows/deploy-pages.yml` picks this up automatically after the next successful CD run (it no-ops until that variable exists).

3. **Connect the pipeline:** in Render → `medconnect-api` → Settings → Deploy Hook, copy the URL. In GitHub → Settings → Secrets and variables → Actions, add secret `RENDER_DEPLOY_HOOK_URL` (that URL) and variable `PRODUCTION_URL` (`https://<your-render-hostname>`). `render.yaml` sets `autoDeployTrigger: off`, so from now on only the CD workflow deploys: push to `main` → CI (tests, staging, canary, image push) → approve → Render pulls the image for that exact commit → Pages follows.

Both deploy paths can coexist in the same repo; nothing here disables the VPS path.
