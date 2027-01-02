"""JSON answer for CSRF failures.

Django's default CSRF failure page is HTML. The React frontend cannot tell it
from any other 403, so it could not recover from a stale token. This view
returns JSON with a fixed `code` that src/lib/apiClient.ts recognises: it then
fetches a fresh token from /api/csrf/ and retries the request once.
"""

import logging

from django.http import JsonResponse

logger = logging.getLogger(__name__)


def csrf_failure(request, reason=""):
    logger.warning("CSRF check failed on %s: %s", request.path, reason)
    return JsonResponse(
        {
            "success": False,
            "code": "csrf_failed",
            "message": "Your security token expired. Please try again.",
        },
        status=403,
    )
