#!/bin/sh
# Backend container entrypoint.
#
# `set -e` matters here: if migrations fail we must NOT start gunicorn and
# serve traffic against a half-migrated database.
set -e

echo "==> Waiting for PostgreSQL at ${POSTGRES_HOST:-db}:${POSTGRES_PORT:-5432}"
python <<'PY'
import os, socket, sys, time

host = os.environ.get('POSTGRES_HOST', 'db')
port = int(os.environ.get('POSTGRES_PORT', 5432))

# compose's depends_on healthcheck usually covers this, but a plain
# `docker run` has no such guarantee — retry rather than crash-loop.
for attempt in range(60):
    try:
        with socket.create_connection((host, port), timeout=2):
            print(f"    database reachable after {attempt}s")
            sys.exit(0)
    except OSError:
        time.sleep(1)

print("    ERROR: database not reachable after 60s", file=sys.stderr)
sys.exit(1)
PY

echo "==> Applying database migrations"
python manage.py migrate --noinput

echo "==> Creating the cache table (rate-limit counters) if missing"
python manage.py createcachetable

echo "==> Collecting static files"
python manage.py collectstatic --noinput --clear

# Optional convenience for first boot. Skipped unless all three vars are set.
if [ -n "$DJANGO_SUPERUSER_USERNAME" ] && [ -n "$DJANGO_SUPERUSER_EMAIL" ] && [ -n "$DJANGO_SUPERUSER_PASSWORD" ]; then
    echo "==> Ensuring superuser '$DJANGO_SUPERUSER_USERNAME' exists"
    python manage.py createsuperuser --noinput || echo "    (already exists, skipping)"
fi

echo "==> Starting: $@"
exec "$@"
