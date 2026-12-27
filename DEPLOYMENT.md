# MedConnect — Deployment Guide

Stack: **nginx** (serves the React SPA, reverse-proxies the API) → **gunicorn/Django** → **PostgreSQL 16**, all via Docker Compose.

Two deploy paths are supported:
1. **Single VPS** (below) — everything on one server behind nginx, one origin. This is the path the rest of this document, and the "What's verified" table, describe.
2. **No server to manage** (see [Alternative: split deploy](#alternative-split-deploy-no-vps) at the bottom) — frontend on GitHub Pages, backend + Postgres on a free-tier PaaS (Render). Comes with real tradeoffs the single-VPS path doesn't have — read that section before picking it.

---

## CI/CD pipeline

```
pull request / push ──> CI (ci.yml)
                         ├─ Backend:  pre-commit (black, isort, ruff) → Django check → 80 tests + coverage
                         ├─ Frontend: ESLint (warning cap) → TypeScript check + Vite build
                         └─ Staging:  docker-compose.prod.yml on the runner → /api/health/ → smoke tests → tear down
main + CI green ──> CD (cd.yml)
                         └─ Production: manual approval → deploy exact commit → wait for its SHA on /api/health/ → smoke tests
CD green ─────────> deploy-pages.yml (frontend to GitHub Pages, split-deploy path only)
nightly ──────────> security.yml (dependency vulnerability audit)
```

- **Staging is ephemeral.** Every CI run starts the full production stack (PostgreSQL + gunicorn/Django + nginx) from that commit, smoke-tests it and removes it. No server needed, and it runs on pull requests too.
- **Production needs approval.** Settings → Environments → `production` → *Required reviewers* → add yourself. The CD job then waits for you to click *Approve and deploy*.
- **Deploy target** is picked automatically in `cd.yml`:
  - **Render:** secret `RENDER_DEPLOY_HOOK_URL` (Render → service → Settings → Deploy Hook) + variable `PRODUCTION_URL` (e.g. `https://medconnect-backend.onrender.com`).
  - **Own server (SSH):** secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` + variables `DEPLOY_PATH` and `PRODUCTION_URL`.
  - Neither set → CD skips with a notice instead of failing.
- **Verification.** `/api/health/` returns `{status, database, version}`. CD waits until `version` equals the deployed commit SHA (the old release keeps answering during a deploy), then runs `scripts/smoke_test.sh`.
- **Rollback.** Actions → CD → *Run workflow* → enter the SHA of the last good commit.
- **Smoke tests locally:** `API_URL=http://localhost FRONTEND_URL=http://localhost scripts/smoke_test.sh`

---

## Before you deploy — remaining blocker

**GDPR paperwork.** The code side is done (consent record, audit log, export, deletion). The non-code side is not: lawful basis, privacy notice, a data processing agreement with your hosting provider, and a breach procedure. Health data is Art. 9 "special category" — the strictest tier. Talk to DIT's data protection officer before going live. I'm not a lawyer.

Resolved:
- ~~Repo history contained real patient data~~ — isolated to the vestigial `master` branch (a single disconnected "Initial Commit", never an ancestor of `main`). Remove it with `git push origin --delete master`. If the repo was ever public before that, treat any accounts in that dump as compromised and force a password reset regardless of the branch deletion.
- ~~`/media/` served without authentication~~ — every request now routes through `api_serve_media`, which checks ownership before nginx serves the bytes via `X-Accel-Redirect`. See `docker/nginx.conf` and `medconnect_app/api_views.py`.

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
| `manage.py test medconnect_app` | 23 passed |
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
- No rate limiting on login — consider `django-axes` before launch
- No error reporting service wired up; `ErrorBoundary` currently only logs to console

---

## Alternative: split deploy (no VPS)

Frontend on **GitHub Pages** (free, static), backend + Postgres on **Render** (free tier). No server to provision, patch, or SSH into. Read the tradeoffs first — they're real, not hypothetical:

**Cross-origin cookies.** The single-VPS design deliberately keeps frontend and backend on one origin so session cookies work with the safer `SameSite=Lax`. Splitting them requires `SameSite=None` (set automatically via the env vars below), which works but is more exposed to browsers that restrict third-party cookies by default (Safari's ITP, in particular). Login may be less reliable for some visitors than on the single-origin setup. The CSRF mechanism itself still works cross-origin — `api_csrf` and `api_login` return the token in the JSON body specifically because a cross-origin cookie is invisible to the frontend's JS (`document.cookie` never exposes another origin's cookies) — but the cookie-blocking risk above is separate from that and isn't fixed by returning the token in the body.

**Files don't persist.** Render's free web service has an *ephemeral* filesystem — anything written to `media/` (medical record uploads, profile pictures) is wiped on every redeploy or restart. Fine for a demo; not fine for real data. Fixing this means adding an object-storage backend (S3-compatible, Cloudflare R2, Backblaze B2 all have free tiers) — not done here.

**Cold starts.** Render's free tier spins the service down after ~15 minutes idle. The first request after that takes 30-60s to wake it back up.

### Setup

1. **Backend + database (Render):** Render dashboard → New → Blueprint → point it at this repo. It reads `render.yaml` at the repo root and creates the web service (built from `Dockerfile.backend`) and a free Postgres database in one step. After creation, fill in the two `sync: false` env vars in the Render dashboard:
   - `DJANGO_ALLOWED_HOSTS` — the hostname Render assigns, e.g. `medconnect-backend.onrender.com`
   - `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` — your GitHub Pages origin, e.g. `https://reacher-nomi.github.io` (scheme included, no trailing slash, no path)

2. **Frontend (GitHub Pages):** Repo Settings → Pages → Source: **GitHub Actions** (one-time). Then Settings → Secrets and variables → Actions → Variables tab → add `VITE_API_BASE_URL` = `https://<your-render-hostname>/api`. `.github/workflows/deploy-pages.yml` picks this up automatically after the next successful CD run (it no-ops until that variable exists).

3. **Connect the pipeline:** in Render → `medconnect-backend` → Settings → Deploy Hook, copy the URL. In GitHub → Settings → Secrets and variables → Actions, add secret `RENDER_DEPLOY_HOOK_URL` (that URL) and variable `PRODUCTION_URL` (`https://<your-render-hostname>`). `render.yaml` sets `autoDeployTrigger: off`, so from now on only the CD workflow deploys: push to `main` → CI → approve → Render deploys that exact commit → Pages follows.

Both deploy paths can coexist in the same repo; nothing here disables the VPS path.
