# MedConnect — Running the project

The frontend and backend run as two processes in development. Vite proxies
`/api` to Django, so the browser only ever sees one origin — that is what makes
session cookies first-party and CSRF work without CORS.

## 1. Backend (Django)

```bash
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # macOS / Linux

pip install -r requirements.txt

copy .env.example .env          # Windows
# cp .env.example .env          # macOS / Linux

python manage.py migrate
python manage.py runserver      # http://127.0.0.1:8000
```

Generate a real secret key for `.env`:

```bash
python -c "from django.core.management.utils import get_random_secret_key as k; print(k())"
```

In `DEBUG=true` the app falls back to a random key if `DJANGO_SECRET_KEY` is
missing, so it will start without setup — but that key changes on every restart,
which logs everyone out. With `DJANGO_DEBUG=false` a missing key is a hard error.

## 2. Frontend (React + Vite)

```bash
npm install
npm run dev                     # http://localhost:5173
```

Open **http://localhost:5173** — not port 8000. Requests to `/api/...` are
proxied to Django automatically.

Other scripts:

```bash
npm run typecheck    # tsc, no emit
npm run build        # typecheck + production bundle into dist/
npm run lint
```

## Important notes

**Tailwind is pinned to v3.** `src/index.css` uses the v3 directives
(`@tailwind base;` etc.). Tailwind v4 replaced these with `@import "tailwindcss";`
— upgrading without rewriting that file produces a silently unstyled app.

**`db.sqlite3` is now in `.gitignore`.** It previously contained real user
emails and password hashes and was committed to a public repo. Removing it from
future commits does not remove it from git history — see the history-rewrite
steps you were given separately.

**Do not commit `.env`.** Only `.env.example` belongs in git.

## Verified working

Checked against a fresh in-memory database:

| Check | Result |
|---|---|
| `npm run build` | 1648 modules, clean |
| `tsc --noEmit` | no errors |
| `manage.py check` | no issues |
| `manage.py check` with `DEBUG=false`, no secret key | fails loudly, as intended |
| Anonymous `GET /api/search/patients/` | 401 |
| Patient `GET /api/search/patients/` | 403 |
| Researcher `GET /api/search/patients/` | 200 |
| `GET /api/debug/users/` | 404 (endpoint removed) |
| Register without a username | 200, username derived as `nouman`, then `nouman2` on collision |
| `POST /api/logout/` then `GET /api/user/` | 401 (session really ends) |
