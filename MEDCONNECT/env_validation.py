import os
from typing import Dict, List


def validate_environment(env: Dict[str, str] | None = None) -> List[str]:
    """Validate the environment variables required by this application.

    This is intentionally lightweight and deterministic so it can be used both
    in CI and in local startup validation without importing Django settings.
    """
    values = dict(os.environ if env is None else env)
    errors: List[str] = []

    debug = values.get('DJANGO_DEBUG', 'true').strip().lower() in {'1', 'true', 'yes', 'on'}
    if not debug and not values.get('DJANGO_SECRET_KEY'):
        errors.append('DJANGO_SECRET_KEY is required when DJANGO_DEBUG=false')

    allowed_hosts = values.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').strip()
    if not allowed_hosts:
        errors.append('DJANGO_ALLOWED_HOSTS must be set')

    if values.get('POSTGRES_DB') and not values.get('POSTGRES_USER'):
        errors.append('POSTGRES_USER is required when POSTGRES_DB is set')

    if values.get('POSTGRES_DB') and not values.get('POSTGRES_PASSWORD'):
        errors.append('POSTGRES_PASSWORD is required when POSTGRES_DB is set')

    # POSTGRES_DB only appears in the prod-style deployment (docker-compose.prod.yml
    # sets DJANGO_DEBUG explicitly there). If it's set but DJANGO_DEBUG is completely
    # absent, some other deploy path is being used and DEBUG would silently default
    # to True — fail loudly instead of leaking stack traces in production.
    if values.get('POSTGRES_DB') and 'DJANGO_DEBUG' not in values:
        errors.append('DJANGO_DEBUG must be set explicitly (to "false") when POSTGRES_DB is set')

    # CORS_ALLOW_CREDENTIALS is hardcoded True in settings.py (sessions require
    # it). A wildcard origin combined with that lets ANY site make credentialed
    # requests using a logged-in visitor's session — session hijacking via CSRF
    # of a sort, cross-origin. django-cors-headers does not refuse this
    # combination on its own, so catch it here before it ships.
    cors_origins = values.get('CORS_ALLOWED_ORIGINS', '')
    if '*' in [o.strip() for o in cors_origins.split(',')]:
        errors.append('CORS_ALLOWED_ORIGINS must not contain "*" — CORS_ALLOW_CREDENTIALS is on')

    return errors
