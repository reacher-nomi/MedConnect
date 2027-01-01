"""Per-user / per-IP request limits for the JSON API.

Without this, only login and password reset were limited: a script could
create accounts, post comments or hammer patient search thousands of times a
minute, and on a small server that slows or stops the app for everyone.

How it works: a fixed one-window counter per (rule, caller). Signed-in
callers are counted by user id, anonymous ones by client IP (see
client_ip.py). Counters live in the shared cache (the database cache table in
production), so all gunicorn workers see the same numbers. Over the limit,
the API answers 429 with a Retry-After header.

Tune the numbers in RULES: each must stay well above what a real person does.
"""

import re
import time

from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse

from .client_ip import client_ip

# (name, methods, path regex, max requests, window in seconds). First match wins.
RULES = [
    # The canary and smoke tests poll these; they touch nothing sensitive.
    ("exempt", None, re.compile(r"^/api/(health|csrf)/$"), None, None),
    ("register", {"POST"}, re.compile(r"^/api/register/"), 5, 3600),
    # On top of the per-account lockout: stops one IP trying many accounts.
    ("auth", {"POST"}, re.compile(r"^/api/(login|password-reset)"), 20, 600),
    ("search", {"GET"}, re.compile(r"^/api/search/"), 60, 60),
    ("write", {"POST", "PUT", "PATCH", "DELETE"}, re.compile(r"^/api/"), 60, 60),
    ("read", {"GET"}, re.compile(r"^/api/"), 300, 60),
]


def _match(request):
    for name, methods, pattern, limit, window in RULES:
        if methods is not None and request.method not in methods:
            continue
        if pattern.match(request.path):
            return name, limit, window
    return None, None, None


def _caller(request):
    user = getattr(request, "user", None)
    if user is not None and user.is_authenticated:
        return f"user:{user.pk}"
    return f"ip:{client_ip(request) or 'unknown'}"


class RateLimitMiddleware:
    """Must sit after AuthenticationMiddleware so request.user is known."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if getattr(settings, "RATELIMIT_ENABLED", True):
            name, limit, window = _match(request)
            if limit:
                now = int(time.time())
                window_start = now - now % window
                key = f"rl:{name}:{_caller(request)}:{window_start}"
                # add() only sets the key if it is missing, so the first
                # request of a window starts the count at 0.
                cache.add(key, 0, timeout=window)
                try:
                    count = cache.incr(key)
                except ValueError:  # expired between add() and incr()
                    cache.set(key, 1, timeout=window)
                    count = 1
                if count > limit:
                    retry = window_start + window - now
                    response = JsonResponse(
                        {
                            "success": False,
                            "message": f"Too many requests. Try again in {retry} seconds.",
                        },
                        status=429,
                    )
                    response["Retry-After"] = str(retry)
                    return response
        return self.get_response(request)
