"""Health check endpoint for the CI/CD pipeline and the hosting platform.

The deployment pipeline (.github/workflows/cd.yml) calls this endpoint after
every deploy and checks two things:

1. ``status == "ok"``: the app is up and can reach its database. A web process
   that starts but cannot query PostgreSQL would still answer /api/csrf/ with
   200, so that endpoint alone is not a real health check.
2. ``version == <commit SHA>``: the commit the pipeline just deployed is the
   one actually serving traffic, not the previous release that keeps running
   while the new one builds.

Render also uses this path as its health check (render.yaml), so a broken
release never receives traffic.
"""

import os

from django.db import connection
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods


def current_version() -> str:
    """Return the commit SHA of the running release.

    Render sets RENDER_GIT_COMMIT automatically. The staging stack in CI
    passes APP_VERSION instead. Local development falls back to "dev".
    """
    return os.environ.get("RENDER_GIT_COMMIT") or os.environ.get("APP_VERSION") or "dev"


@require_http_methods(["GET"])
def api_health(request):
    try:
        connection.ensure_connection()
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        database = "ok"
    except Exception:  # noqa: BLE001 - any DB failure means "unhealthy"
        database = "unreachable"

    healthy = database == "ok"
    return JsonResponse(
        {
            "status": "ok" if healthy else "degraded",
            "database": database,
            "version": current_version(),
        },
        # 503 tells load balancers and the pipeline not to trust this release.
        status=200 if healthy else 503,
    )
