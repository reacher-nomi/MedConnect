"""Access audit trail for patient data.

Why this exists
---------------
Under GDPR, health data is "special category" data (Art. 9). Article 5(2) makes
you accountable for demonstrating compliance, and Art. 32 requires you to be
able to detect and investigate unauthorised access. In practice that means you
must be able to answer: *which researcher looked at which patient's data, and
when?*

This module writes an immutable-ish record of every such access, both to the
database (queryable, survives restarts) and to the log stream (shippable to an
external system so a compromised app server cannot quietly erase the trail).

What to log
-----------
Log READS of identifiable patient data by someone other than the patient, and
all writes to clinical records. Do NOT log the data itself — an audit log full
of medical details is just a second copy of the thing you are protecting.
"""

import ipaddress
import logging

logger = logging.getLogger("medconnect.audit")


def _one_line(value, limit=200):
    """Make a value safe to write into a single log line."""
    if value is None:
        return ""
    return str(value).replace("\r", "").replace("\n", "")[:limit]


def record_access(request, *, action, resource, resource_id=None, subject_id=None, extra=None):
    """Write one audit entry.

    Args:
        request:     the current HttpRequest (for actor and IP).
        action:      what happened, e.g. 'view', 'create', 'delete', 'search'.
        resource:    the kind of thing touched, e.g. 'medical_record'.
        resource_id: the specific row id, when there is one.
        subject_id:  the Profile id of the patient the data is ABOUT. This is
                     the field that makes the log answerable to a data subject
                     asking "who accessed my records?".
        extra:       small dict of non-sensitive context (e.g. search filters).
                     Never put clinical values in here.
    """
    from .models import AccessLog  # local import avoids an app-loading cycle

    actor = getattr(request, "user", None)
    actor_id = actor.id if actor is not None and actor.is_authenticated else None

    # X-Forwarded-For is set by nginx; take the first hop (the real client).
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    ip = forwarded.split(",")[0].strip() if forwarded else request.META.get("REMOTE_ADDR")
    # The header is client-controlled. PostgreSQL's inet column rejects
    # anything that is not an IP, and that error would also break the rest of
    # the request's transaction, so store None for a malformed value.
    try:
        ip = str(ipaddress.ip_address(ip)) if ip else None
    except ValueError:
        ip = None

    try:
        AccessLog.objects.create(
            actor_id=actor_id,
            action=action,
            resource=resource,
            resource_id=str(resource_id) if resource_id is not None else "",
            subject_id=subject_id,
            ip_address=ip or None,
            user_agent=(request.META.get("HTTP_USER_AGENT") or "")[:400],
            context=extra or {},
        )
    except Exception:
        # An audit write must never break the request the user is making, but
        # it must be visible when it fails — a silently broken audit trail is
        # worse than none, because you would wrongly trust it.
        logger.exception("AUDIT WRITE FAILED action=%s resource=%s", action, resource)

    # ip comes from a request header and resource_id can come from the URL, so
    # both are attacker-controlled. Strip line breaks so nobody can forge extra
    # audit lines in the log stream (log injection).
    logger.info(
        "actor=%s action=%s resource=%s id=%s subject=%s ip=%s",
        actor_id,
        _one_line(action),
        _one_line(resource),
        _one_line(resource_id),
        subject_id,
        _one_line(ip),
    )
