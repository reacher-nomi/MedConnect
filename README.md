# MedConnect

[![CI](https://github.com/reacher-nomi/MedConnect/actions/workflows/ci.yml/badge.svg)](https://github.com/reacher-nomi/MedConnect/actions/workflows/ci.yml)

A healthcare platform connecting patients and researchers: patient/researcher profiles, study discovery and participation, EHR-style records, appointments, and community features.

**Stack:** Django 5.2 (JSON API) · React 18 + TypeScript + Vite · PostgreSQL 16 · nginx · Docker

---

## Quick start (local development)

Two processes. Vite proxies `/api` to Django, so the browser sees one origin — session cookies are first-party and CSRF works with no CORS setup.

**Backend:**

```bash
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # macOS / Linux

pip install -r requirements.txt
copy .env.example .env          # cp on macOS/Linux
python manage.py migrate
python manage.py runserver      # :8000
```

Generate a real secret key for `.env`:

```bash
python -c "from django.core.management.utils import get_random_secret_key as k; print(k())"
```

In `DEBUG=true` the app falls back to a random key if `DJANGO_SECRET_KEY` is missing,
so it starts without setup — but that key changes on every restart, which logs
everyone out. With `DJANGO_DEBUG=false` a missing key is a hard error.

**Frontend:**

```bash
npm install
npm run dev                     # :5173  ← open this one
```

Open **http://localhost:5173**, not port 8000.

```bash
npm run typecheck               # tsc, no emit
npm run lint                    # eslint
npm test                        # vitest component tests
npm run build                   # typecheck + production bundle
python manage.py test medconnect_app
```

**Do not commit `.env`** — only `.env.example` / `.env.prod.example` belong in git.

> **Tailwind is pinned to v3.** `src/index.css` uses the v3 `@tailwind` directives. Upgrading to v4 without rewriting that file to `@import "tailwindcss";` produces a silently unstyled app.

## Deployment

See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the CI/CD pipeline (tests, ephemeral staging, canary release, GHCR images, approved production deploys, alerts, delivery metrics), Docker Compose, PostgreSQL, HTTPS and backups. Team workflow: **[docs/WORKFLOW.md](docs/WORKFLOW.md)**.

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

## Project structure

```
.
├── MEDCONNECT/              # Django project (settings, urls, wsgi)
├── medconnect_app/          # Django app — pure JSON API
│   ├── api_views.py         #   ~60 endpoints
│   ├── gdpr_views.py        #   data-subject rights (export, delete, access log)
│   ├── audit.py             #   access trail for patient data
│   ├── models.py
│   └── tests.py             #   security and regression tests
├── src/                     # React SPA
│   ├── lib/apiClient.ts     #   the ONLY place fetch() is called
│   ├── features/            #   auth, profile, ehr, studies, appointments,
│   │                        #   communities, search, notifications
│   │   └── <name>/
│   │       ├── api.ts       #     network calls + DTO→domain mapping
│   │       └── queries.ts   #     TanStack Query hooks
│   ├── components/
│   ├── pages/
│   └── types/               #   dto.ts (wire shape) + auth.ts (domain)
├── docker/                  # nginx.conf, entrypoint.sh
├── Dockerfile.backend
├── Dockerfile.frontend
└── docker-compose.prod.yml
```

**Data flow:** components → query hooks → api modules → `apiClient` → Django.
Only `api.ts` may call `apiClient`; only hooks may call `api.ts`; components only call hooks.

## Architecture notes

- **Server owns identity.** The session comes from `GET /api/user/`, not `localStorage`.
- **CSRF is enforced** on every endpoint. `apiClient` fetches and attaches `X-CSRFToken` automatically.
- **Authorization is server-side.** Route guards (`RequireRole`) are UX only — every endpoint checks the role itself.
- **Audit trail.** Access to identifiable patient data is recorded to the database and the log stream (`medconnect_app/audit.py`).
- **GDPR endpoints:** `/api/me/export/`, `/api/me/delete/`, `/api/me/access-log/`.

## Consent-based contact and messaging

- Researchers search **de-identified** patients: a pseudonym ("Patient P-0042"), an age range, gender and condition.
- A researcher sends a contact request. When accepting, the patient ticks exactly which details to share (name, exact age, conditions, allergies, family history, body measurements, email, phone). Insurance, address, emergency contacts and uploaded records are never offered. The rule lives in one place: `medconnect_app/sharing.py`.
- Accepting opens a private chat (**Messages**). Either side can close it; the patient can change what they share at any time.
- A researcher opening a chat is written to the patient's access log, and messages are included in the data export.

## Security status

Fixed: unauthenticated patient-data search, a debug endpoint leaking all emails, hardcoded `SECRET_KEY`, `DEBUG=True`, CSRF disabled on all endpoints, plaintext passwords in logs, client-side username generation, a logout that didn't end the session, unauthenticated `/media/` file access, unrestricted upload file types, raw exception text leaking to API clients, unlimited login attempts (now throttled per IP and per account), no request limits on the rest of the API (now per user or IP, answered with 429), client IP read from the forgeable first `X-Forwarded-For` entry.

Outstanding — see [DEPLOYMENT.md](DEPLOYMENT.md#known-gaps):

- Patient search returns clinical detail rather than de-identified candidates

## Disclaimer

A student project, not a certified medical system. If deployed with real patient data it falls under GDPR Art. 9 (special category data) and requires appropriate legal, security and compliance controls.

## License

[MIT](LICENSE)
