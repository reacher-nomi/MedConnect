"""Work out the real client IP address behind proxies.

Why this is its own module
--------------------------
The login lockout, password-reset throttle, rate limiter and audit log all
key on the client IP. They used to take the *first* entry of
X-Forwarded-For, but that entry is whatever the browser sends: a bot could
put a new fake address in every request and never be locked out.

Proxies append to X-Forwarded-For, so only entries added by proxies we run
are trustworthy, counted from the right:

* Docker/nginx deployment: nginx appends the address it saw, so the client
  is the last entry (TRUSTED_PROXY_COUNT=1, the default).
* Render: Cloudflare sits in front of every service and sets
  True-Client-IP, which a client cannot override. Render's own proxy only
  appends to X-Forwarded-For, so there we read the header instead
  (CLIENT_IP_HEADER=HTTP_TRUE_CLIENT_IP in render.yaml).
"""

import ipaddress
import logging

from django.conf import settings

logger = logging.getLogger(__name__)
_warned_missing_header = False


def _valid_ip(value):
    try:
        return str(ipaddress.ip_address((value or "").strip()))
    except ValueError:
        return None


def client_ip(request):
    """Best trustworthy guess at the caller's IP, or None if there is none."""
    global _warned_missing_header
    header = getattr(settings, "CLIENT_IP_HEADER", "")
    if header:
        ip = _valid_ip(request.META.get(header))
        if ip:
            return ip
        if not _warned_missing_header:
            # Once per process: if the platform stops sending the header, every
            # user would share the proxy's address and one rate-limit bucket.
            _warned_missing_header = True
            logger.warning("CLIENT_IP_HEADER %s missing or invalid; falling back", header)

    forwarded = [p.strip() for p in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")]
    forwarded = [p for p in forwarded if p]
    trusted = max(int(getattr(settings, "TRUSTED_PROXY_COUNT", 1)), 1)
    if len(forwarded) >= trusted:
        ip = _valid_ip(forwarded[-trusted])
        if ip:
            return ip

    return _valid_ip(request.META.get("REMOTE_ADDR"))
