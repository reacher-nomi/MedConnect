# MedConnect — Deployment Guide

Stack: **nginx** (serves the React SPA, reverse-proxies the API) → **gunicorn/Django** → **PostgreSQL 16**, all via Docker Compose.

---

## Before you deploy — three blockers

**1. Your public repo history still contains real patient data.**
Three real email addresses and their password hashes are in `db.sqlite3`, committed in the git history. Deleting the file does not remove it — git keeps every version. Make the repo private now, and either rewrite history or delete and recreate the repository. This is the only item with a legal clock on it.

**2. Uploaded files are served without authentication.**
`/media/` is proxied straight through. Anyone with the URL can read a medical-record PDF. Filenames are hard to guess, but that is obscurity, not access control. Before real patients upload anything, route `/media/` through a Django view that checks ownership, or move to object storage with signed expiring URLs. See the note in `docker/nginx.conf`.

**3. GDPR paperwork.** The code side is done (consent record, audit log, export, deletion). The non-code side is not: lawful basis, privacy notice, a data processing agreement with your hosting provider, and a breach procedure. Health data is Art. 9 "special category" — the strictest tier. Talk to DIT's data protection officer before going live. I'm not a lawyer.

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
       ── /media/      → Django  ⚠️ currently unauthenticated
                              │
                              ▼
                         PostgreSQL 16
```

Single origin means session cookies are first-party and CSRF works with no CORS configuration at all.

**Frontend layers** — components → query hooks (`features/*/queries.ts`) → api modules (`features/*/api.ts`) → `lib/apiClient.ts` → Django. `apiClient` is the only place `fetch` appears; it owns the base URL, credentials, CSRF header, error shaping and 401 handling.

## Known gaps

- `/media/` is unauthenticated (see above) — the most important one
- Notifications poll every 60s rather than using WebSockets
- Patient search returns clinical detail to any authenticated researcher; the design doc proposes de-identified candidates gated behind an accepted contact request
- No rate limiting on login — consider `django-axes` before launch
- No error reporting service wired up; `ErrorBoundary` currently only logs to console
