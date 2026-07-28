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

    return errors
