import json
import logging
import re
from datetime import datetime, timedelta
from functools import wraps

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.db import models, transaction
from django.db.models import Count, Q
from django.http import FileResponse, Http404, HttpResponse, JsonResponse

# csrf_exempt removed: CSRF protection is now enforced on every endpoint.
# The SPA sends X-CSRFToken (see src/lib/apiClient.ts); settings.py sets
# CSRF_COOKIE_HTTPONLY = False so JS can read the cookie.
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .audit import record_access
from .client_ip import client_ip
from .models import (
    Allergy,
    Appointment,
    Community,
    CommunityMembership,
    CommunityPost,
    ContactRequest,
    Conversation,
    Immunization,
    MedicalRecord,
    Medication,
    PatientProfile,
    PostAttachment,
    PostComment,
    PostLike,
    Profile,
    ResearcherProfile,
    ResearchStudy,
    StudyParticipation,
    VitalSigns,
)
from .sharing import clean_shared_fields, patient_card

logger = logging.getLogger(__name__)


def _safe_error_message(exc: Exception) -> str:
    """Log the real exception server-side and return a generic message.

    The exception text is never sent to the client, not even with DEBUG on:
    it can name tables, file paths or other users' data. Developers read the
    full traceback in the server log instead (flagged by CodeQL as
    "Information exposure through an exception").

    Must be called from inside the `except` block that caught `exc` so
    logger.exception() can still see the active traceback via sys.exc_info().
    """
    logger.exception("Unhandled exception in API view (%s)", type(exc).__name__)
    return "An unexpected error occurred."


def require_auth(view_func):
    """Custom decorator to check authentication"""

    @wraps(view_func)
    def wrapper(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse(
                {"success": False, "message": "Authentication required"}, status=401
            )
        return view_func(request, *args, **kwargs)

    return wrapper


@ensure_csrf_cookie
@require_http_methods(["GET"])
def api_csrf(request):
    """Issue a CSRF cookie to the SPA.

    Django's CsrfViewMiddleware only sets the `csrftoken` cookie when a view
    actually requests a token. On a pure JSON API no view does, so a fresh
    visitor would have no cookie and their first POST (login/register) would be
    rejected with 403. @ensure_csrf_cookie forces the cookie onto the response.

    The frontend calls this once before any unsafe request — see
    ensureCsrfCookie() in src/lib/apiClient.ts.

    The token is ALSO returned in the body, not just the cookie. When frontend
    and backend are on the same origin (the nginx setup) the cookie alone is
    enough. When they're split across origins (e.g. GitHub Pages + Render),
    JS can never read a cookie that belongs to a different origin — the
    response body is the only channel that still works there.
    """
    return JsonResponse({"success": True, "csrfToken": get_token(request)})


# --- Login throttling ---------------------------------------------------------
# Counts failures per (identifier, client IP) in the cache. This is deliberately
# simple; for production at scale use django-axes, which adds an admin UI,
# persistent records and configurable lockout policies.
#
# Both keys matter: throttling by IP alone punishes everyone behind one NAT or
# university network, and throttling by account alone lets an attacker lock a
# known user out of their own account on purpose.
LOGIN_MAX_ATTEMPTS = 8
LOGIN_LOCKOUT_SECONDS = 300  # 5 minutes


# --- Profile photo limits -----------------------------------------------------
# The browser crops to a 512px JPEG, which lands well under 200 KB. The ceiling
# is for requests that skip the UI: without it, one POST of a multi-gigabyte
# file fills the disk. GIF is excluded on purpose — animated avatars are a
# distraction on a clinical profile — and so is SVG, which is a script-bearing
# document, not an image.
MAX_AVATAR_BYTES = 8 * 1024 * 1024
ALLOWED_AVATAR_FORMATS = {"JPEG", "PNG", "WEBP"}


# --- Clinical document uploads -------------------------------------------------
# Medical records and study documents are real-world files (PDF/DOC/images),
# not just photos, so they can't be validated with Image.verify() like avatars.
# Instead: cap size, and check the extension against the file's actual magic
# bytes. Without this, a client could upload `report.pdf` that is really an
# `.html` file; since these get served straight out of /media/ by nginx with
# no auth (see docker/nginx.conf), a browser could later render that as HTML
# from the app's own origin — stored XSS.
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

DOCUMENT_SIGNATURES = {
    "pdf": (b"%PDF-",),
    "png": (b"\x89PNG\r\n\x1a\n",),
    "jpg": (b"\xff\xd8\xff",),
    "jpeg": (b"\xff\xd8\xff",),
    "doc": (b"\xd0\xcf\x11\xe0",),  # legacy OLE compound file
    "docx": (b"PK\x03\x04",),  # zip container
}


def _stream_media_file(path):
    """Return the actual file bytes for an already-authorized `path`.

    Two ways, chosen by MEDIA_X_ACCEL in settings:
    * nginx in front (Docker deployment): hand streaming to nginx.
    * no nginx (Render, local dev): Django streams the file itself. Before this
      switch Render got the nginx header, nobody acted on it, and every
      uploaded file (avatars, medical records, study documents) returned 404.
    """
    if settings.DEBUG or not getattr(settings, "MEDIA_X_ACCEL", True):
        media_root = settings.MEDIA_ROOT.resolve()
        full_path = (media_root / path).resolve()
        # The caller already rejects "..", but never trust a single check.
        if media_root not in full_path.parents or not full_path.is_file():
            raise Http404()
        response = FileResponse(open(full_path, "rb"))
        # Files are per-user: browsers may cache them, shared caches may not.
        response["Cache-Control"] = "private, max-age=300"
        return response

    # Production: nginx has an `internal`-only location serving MEDIA_ROOT
    # that a client can never hit directly (see docker/nginx.conf). Setting
    # this header hands the actual byte-streaming back to nginx instead of
    # proxying the whole file through this Python process.
    response = HttpResponse()
    response["X-Accel-Redirect"] = "/protected-media/" + path
    del response["Content-Type"]  # let nginx pick it from the file extension
    return response


@require_auth
@require_http_methods(["GET"])
def api_serve_media(request, path):
    """Gate every uploaded file behind an ownership check before serving it.

    Previously nginx proxied /media/ straight through with no auth at all —
    any URL holder (leaked link, referrer, browser history) could read
    another patient's medical record. Every request now lands here first;
    nginx only ever hands back bytes for a path this view has approved (see
    _stream_media_file and docker/nginx.conf).
    """
    # Defence in depth: reject traversal before it ever reaches nginx's
    # X-Accel-Redirect, even though every branch below also requires an exact
    # match against a real FileField value already stored in the database.
    if path.startswith("/") or ".." in path.split("/"):
        raise Http404()

    try:
        profile = request.user.profile
    except Exception:
        return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

    if path.startswith("medical_records/"):
        record = get_object_or_404(MedicalRecord, file=path)
        if record.patient_id != profile.id:
            raise Http404()
    elif path.startswith("study_documents/"):
        from .models import StudyDocument

        document = get_object_or_404(StudyDocument, file=path)
        if document.study.created_by_id != profile.id:
            raise Http404()
    elif path.startswith("community_attachments/"):
        attachment = get_object_or_404(PostAttachment, file=path)
        if not attachment.post.community.can_view_posts(profile):
            raise Http404()
    elif path.startswith("profile_pictures/"):
        pass  # avatars carry no sensitive data; any signed-in user may view them
    else:
        raise Http404()

    return _stream_media_file(path)


def _validate_document_upload(upload):
    """Return an error message if `upload` isn't an allow-listed document type, else None."""
    if upload.size > MAX_DOCUMENT_BYTES:
        return f"Files must be under {MAX_DOCUMENT_BYTES // (1024 * 1024)} MB."

    ext = upload.name.rsplit(".", 1)[-1].lower() if "." in upload.name else ""
    signatures = DOCUMENT_SIGNATURES.get(ext)
    if not signatures:
        return "Allowed file types: PDF, JPEG, PNG, DOC, DOCX."

    header = upload.read(8)
    upload.seek(0)
    if not any(header.startswith(sig) for sig in signatures):
        return "File content does not match its extension."

    return None


def _login_cache_key(request, identifier):
    from django.core.cache import cache  # noqa: F401  (imported for clarity)

    ip = client_ip(request) or ""
    return f'login-fail:{(identifier or "").lower()}:{ip}'


def login_lockout_seconds(request, identifier):
    """Seconds remaining in a lockout, or 0 if the caller may attempt a login."""
    from django.core.cache import cache

    key = _login_cache_key(request, identifier)
    entry = cache.get(key)
    if not entry:
        return 0
    count, locked_until = entry
    if count < LOGIN_MAX_ATTEMPTS:
        return 0
    import time

    remaining = int(locked_until - time.time())
    return max(remaining, 0)


def record_login_failure(request, identifier):
    import time

    from django.core.cache import cache

    key = _login_cache_key(request, identifier)
    count, _ = cache.get(key) or (0, 0)
    count += 1
    locked_until = time.time() + LOGIN_LOCKOUT_SECONDS
    cache.set(key, (count, locked_until), LOGIN_LOCKOUT_SECONDS)


def clear_login_attempts(request, identifier):
    """A successful login resets the counter."""
    from django.core.cache import cache

    cache.delete(_login_cache_key(request, identifier))


def avatar_url(request, profile):
    """Absolute URL of a profile picture, or None.

    Community posts rendered a hardcoded emoji for every author because the
    payload never carried this field — so an uploaded profile picture appeared
    on the profile page and nowhere else.
    """
    picture = getattr(profile, "profile_picture", None)
    if not picture:
        return None
    try:
        url = picture.url
    except ValueError:
        return None
    return url if url.startswith("http") else request.build_absolute_uri(url)


def validate_credentials(email, password, user=None):
    """Validate an email address and a password. Returns an error string, or None.

    Django configures AUTH_PASSWORD_VALIDATORS in settings, but they are NOT
    applied automatically — `User.objects.create_user()` hashes whatever it is
    given. Only ModelForm/UserCreationForm call them, and this API bypasses
    forms entirely. The result was that "123456" was an acceptable password on
    a platform holding medical records.

    `user` lets UserAttributeSimilarityValidator reject passwords that echo the
    person's own name or email.
    """
    from django.contrib.auth.password_validation import validate_password
    from django.core.exceptions import ValidationError
    from django.core.validators import validate_email as _validate_email

    try:
        _validate_email(email)
    except ValidationError:
        return "Enter a valid email address"

    try:
        validate_password(password, user=user)
    except ValidationError as e:
        # Surface every rule that failed, not just the first — otherwise the
        # user fixes one problem and immediately hits the next.
        return " ".join(e.messages)

    return None


def normalize_email(value):
    """Trim and lowercase the domain for consistent lookups.

    Email local-parts are technically case-sensitive per RFC 5321, but no real
    provider treats them that way, and users do not remember how they
    capitalised their address at signup. Lowercasing the whole thing is what
    people expect; storing it normalised keeps lookups consistent.
    """
    return (value or "").strip().lower()


def generate_unique_username(email):
    """Derive a unique username from an email address.

    This used to happen in the browser as `${emailPrefix}${Date.now()}`, which
    is why existing rows look like `testuser1774782829724`. Uniqueness is a
    database concern, not a UI concern — the client cannot see what already
    exists, so it can only guess. Here we can actually check.

    Produces `nouman`, then `nouman2`, `nouman3`, ... on collision.
    """
    base = re.sub(r"[^a-zA-Z0-9._-]", "", (email or "").split("@")[0]) or "user"
    base = base[:120]

    if not User.objects.filter(username=base).exists():
        return base

    suffix = 2
    while User.objects.filter(username=f"{base}{suffix}").exists():
        suffix += 1
    return f"{base}{suffix}"


@require_auth
@require_http_methods(["PUT"])
def api_update_appointment(request, appointment_id):
    """API endpoint to update an appointment"""
    try:
        data = json.loads(request.body)
        try:
            profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can update appointments"}, status=403
            )

        appointment = Appointment.objects.get(id=appointment_id, patient=profile)

        # Update fields
        if "doctor_name" in data:
            if not isinstance(data["doctor_name"], str) or not data["doctor_name"].strip():
                return JsonResponse(
                    {"success": False, "message": "doctor_name is required"}, status=400
                )
            appointment.doctor_name = data["doctor_name"]
        if "doctor_specialization" in data:
            appointment.doctor_specialization = data.get("doctor_specialization", "") or ""
        if "appointment_date" in data:
            raw_dt = data.get("appointment_date")
            if not isinstance(raw_dt, str) or not raw_dt:
                return JsonResponse(
                    {"success": False, "message": "appointment_date is required"}, status=400
                )
            try:
                appointment_date = datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
            except Exception:
                return JsonResponse(
                    {"success": False, "message": "Invalid appointment_date format"}, status=400
                )
            appointment.appointment_date = appointment_date
        if "address" in data:
            if not isinstance(data["address"], str) or not data["address"].strip():
                return JsonResponse(
                    {"success": False, "message": "address is required"}, status=400
                )
            appointment.address = data["address"]
        if "reason" in data:
            if not isinstance(data["reason"], str) or not data["reason"].strip():
                return JsonResponse({"success": False, "message": "reason is required"}, status=400)
            appointment.reason = data["reason"]
        if "notes" in data:
            appointment.notes = data.get("notes", "") or ""
        if "status" in data:
            appointment.status = data["status"]

        appointment.save()

        return JsonResponse(
            {
                "success": True,
                "message": "Appointment updated successfully",
                "appointment": {
                    "id": appointment.id,
                    "doctor_name": appointment.doctor_name,
                    "doctor_specialization": appointment.doctor_specialization,
                    "appointment_date": appointment.appointment_date.isoformat(),
                    "address": appointment.address,
                    "reason": appointment.reason,
                    "notes": appointment.notes,
                    "status": appointment.status,
                    "updated_at": appointment.updated_at.isoformat(),
                },
            }
        )

    except Appointment.DoesNotExist:
        return JsonResponse({"success": False, "message": "Appointment not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_delete_appointment(request, appointment_id):
    """API endpoint to delete an appointment"""
    try:
        try:
            profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can delete appointments"}, status=403
            )

        appointment = Appointment.objects.get(id=appointment_id, patient=profile)
        appointment.delete()

        return JsonResponse({"success": True, "message": "Appointment deleted successfully"})

    except Appointment.DoesNotExist:
        return JsonResponse({"success": False, "message": "Appointment not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_join_community(request, community_id):
    """API endpoint to join a community"""
    try:
        community = Community.objects.get(id=community_id)
        user_profile = request.user.profile

        existing = CommunityMembership.objects.filter(
            community=community, member=user_profile
        ).first()

        if existing:
            if existing.status == "active":
                return JsonResponse(
                    {"success": False, "message": "Already a member of this community"}, status=400
                )
            if existing.status == "pending":
                return JsonResponse(
                    {"success": False, "message": "Your request is already awaiting approval"},
                    status=400,
                )
            # 'banned' — a removed member must not be able to rejoin silently.
            return JsonResponse(
                {"success": False, "message": "You can no longer join this community"}, status=403
            )

        try:
            data = json.loads(request.body or "{}")
        except json.JSONDecodeError:
            data = {}

        # Private groups need a moderator's approval; public groups are instant.
        status = "pending" if community.is_private else "active"

        membership = CommunityMembership.objects.create(
            community=community,
            member=user_profile,
            status=status,
            join_message=(data.get("message") or "")[:1000],
        )

        return JsonResponse(
            {
                "success": True,
                "status": status,
                "message": (
                    "Request sent. A moderator will review it."
                    if status == "pending"
                    else f"Successfully joined {community.name}"
                ),
                "membership": {
                    "id": membership.id,
                    "status": membership.status,
                    "joined_at": membership.joined_at.isoformat(),
                },
            }
        )

    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_leave_community(request, community_id):
    """API endpoint to leave a community"""
    try:
        community = Community.objects.get(id=community_id)
        user_profile = request.user.profile

        # Check if member
        membership = CommunityMembership.objects.filter(
            community=community, member=user_profile
        ).first()

        if not membership:
            return JsonResponse(
                {"success": False, "message": "Not a member of this community"}, status=400
            )

        membership.delete()

        return JsonResponse({"success": True, "message": f"Successfully left {community.name}"})

    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_user_communities(request):
    """API endpoint to get user's joined communities"""
    try:
        user_profile = request.user.profile
        memberships = CommunityMembership.objects.filter(member=user_profile)

        communities_data = []
        for membership in memberships:
            community = membership.community
            communities_data.append(
                {
                    "id": str(community.id),
                    "name": community.name,
                    "description": community.description,
                    "category": community.category,
                    "isPrivate": community.is_private,
                    "tags": community.tags,
                    "memberCount": community.member_count,
                    "lastActivity": (
                        community.last_activity.isoformat() if community.last_activity else None
                    ),
                    "moderators": [mod.user.username for mod in community.moderators.all()],
                    "membershipStatus": (
                        (lambda m: m.status if m else None)(
                            community.membership_for(getattr(request.user, "profile", None))
                        )
                    ),
                    "canModerate": community.can_moderate(getattr(request.user, "profile", None)),
                    "pendingCount": (
                        community.pending_count
                        if community.can_moderate(getattr(request.user, "profile", None))
                        else 0
                    ),
                    "joined_at": membership.joined_at.isoformat(),
                    "is_moderator": membership.is_moderator,
                }
            )

        return JsonResponse({"success": True, "communities": communities_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_community_posts(request, community_id):
    """Posts for a community.

    SECURITY: previously returned every post to any caller, so a "private"
    group's contents were readable platform-wide. Private groups now require
    approved membership.
    """
    try:
        community = Community.objects.get(id=community_id)
        profile = getattr(request.user, "profile", None)

        if not community.can_view_posts(profile):
            membership = community.membership_for(profile)
            return JsonResponse(
                {
                    "success": False,
                    "message": "This is a private community. Request to join to see posts.",
                    "membership_status": membership.status if membership else None,
                },
                status=403,
            )

        posts = CommunityPost.objects.filter(community=community).select_related("author__user")

        posts_data = []
        user_profile = request.user.profile

        for post in posts:
            # Check if user liked this post
            is_liked = PostLike.objects.filter(post=post, user=user_profile).exists()

            # Get comments
            comments = []
            for comment in post.comments.all():
                comments.append(
                    {
                        "id": comment.id,
                        "author_name": comment.author.user.get_full_name()
                        or comment.author.user.username,
                        "author_type": comment.author.role,
                        "author_avatar": avatar_url(request, comment.author),
                        "content": comment.content,
                        "created_at": comment.created_at.isoformat(),
                    }
                )

            # Get attachments
            attachments = []
            for attachment in post.attachments.all():
                attachment_url = attachment.file.url if attachment.file else None
                if attachment_url and not attachment_url.startswith("http"):
                    # Make URL absolute
                    attachment_url = request.build_absolute_uri(attachment_url)
                attachments.append(
                    {
                        "id": attachment.id,
                        "name": attachment.filename,
                        "type": attachment.file_type,
                        "url": attachment_url,
                    }
                )

            posts_data.append(
                {
                    "id": post.id,
                    "author_name": post.author.user.get_full_name() or post.author.user.username,
                    "author_type": post.author.role,
                    "author_avatar": avatar_url(request, post.author),
                    "content": post.content,
                    "attachments": attachments,
                    "likes": post.like_count,
                    "comments": comments,
                    "created_at": post.created_at.isoformat(),
                    "is_pinned": post.is_pinned,
                    "is_liked": is_liked,
                }
            )

        return JsonResponse(
            {
                "success": True,
                "posts": posts_data,
                "canModerate": community.can_moderate(profile),
                "canPost": community.can_post(profile),
            }
        )

    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_post(request, community_id):
    """API endpoint to create a post in a community"""
    try:
        community = Community.objects.get(id=community_id)
        if not community.can_post(getattr(request.user, "profile", None)):
            return JsonResponse(
                {"success": False, "message": "Join this community to post"}, status=403
            )

        # Safely get profile
        try:
            user_profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        # NOTE: the previous membership check here used .exists(), which passed
        # for pending requests too. can_post() above requires status='active'.

        # Handle payload depending on content type
        content_type = request.META.get("CONTENT_TYPE", "") or ""
        if content_type.startswith("multipart/form-data"):
            content = request.POST.get("content", "")
        else:
            try:
                data = json.loads(request.body or "{}")
            except json.JSONDecodeError:
                return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
            content = data.get("content", "")

        # Validate every attachment before creating anything, so one bad file
        # can't be sneaked in alongside legitimate ones.
        attachments = request.FILES.getlist("attachments") if request.FILES else []
        for file in attachments:
            error = _validate_document_upload(file)
            if error:
                return JsonResponse({"success": False, "message": error}, status=400)

        post = CommunityPost.objects.create(
            community=community, author=user_profile, content=content
        )

        for file in attachments:
            PostAttachment.objects.create(
                post=post,
                file=file,
                filename=file.name,
                file_type=getattr(file, "content_type", ""),
            )

        return JsonResponse(
            {
                "success": True,
                "message": "Post created successfully",
                "post": {
                    "id": post.id,
                    "content": post.content,
                    "created_at": post.created_at.isoformat(),
                    "attachments": [
                        {
                            "id": att.id,
                            "name": att.filename,
                            "type": att.file_type,
                            "url": att.file.url if att.file else None,
                        }
                        for att in post.attachments.all()
                    ],
                },
            }
        )

    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["PUT"])
def api_update_post(request, post_id):
    """API endpoint to update a post"""
    try:
        try:
            user_profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        post = CommunityPost.objects.get(id=post_id, author=user_profile)

        # Handle payload depending on content type
        content_type = request.META.get("CONTENT_TYPE", "") or ""
        if content_type.startswith("multipart/form-data"):
            content = request.POST.get("content", "")
        else:
            try:
                data = json.loads(request.body or "{}")
            except json.JSONDecodeError:
                return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
            content = data.get("content", "")

        post.content = content
        post.save()

        return JsonResponse(
            {
                "success": True,
                "message": "Post updated successfully",
                "post": {
                    "id": post.id,
                    "content": post.content,
                    "updated_at": post.updated_at.isoformat(),
                },
            }
        )

    except CommunityPost.DoesNotExist:
        return JsonResponse(
            {"success": False, "message": "Post not found or not authorized"}, status=404
        )
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_delete_post(request, post_id):
    """API endpoint to delete a post"""
    try:
        try:
            user_profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        post = CommunityPost.objects.get(id=post_id, author=user_profile)
        post.delete()

        return JsonResponse({"success": True, "message": "Post deleted successfully"})

    except CommunityPost.DoesNotExist:
        return JsonResponse(
            {"success": False, "message": "Post not found or not authorized"}, status=404
        )
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_like_post(request, post_id):
    """API endpoint to like a post"""
    try:
        user_profile = request.user.profile
        post = CommunityPost.objects.select_related("community").get(id=post_id)
        # Same visibility rule as reading the feed: a private group's posts
        # are off limits to non-members, so they cannot like or comment on
        # them by guessing a post id either.
        if not post.community.can_view_posts(user_profile):
            return JsonResponse({"success": False, "message": "Post not found"}, status=404)

        # Check if already liked
        if PostLike.objects.filter(post=post, user=user_profile).exists():
            return JsonResponse({"success": False, "message": "Post already liked"}, status=400)

        PostLike.objects.create(post=post, user=user_profile)
        # NOTE: `like_count` is a computed @property on CommunityPost
        # (`return self.likes.count()`), so `post.like_count += 1` raised
        # AttributeError: property has no setter. The PostLike row was already
        # created by then, so the like worked but the endpoint returned 500 —
        # the frontend saw a failure and rolled back a successful action.
        # Creating the PostLike row is the whole operation; the count follows.

        return JsonResponse(
            {
                "success": True,
                "message": "Post liked successfully",
                "likes": post.like_count,
                "is_liked": True,
            }
        )

    except CommunityPost.DoesNotExist:
        return JsonResponse({"success": False, "message": "Post not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_unlike_post(request, post_id):
    """API endpoint to unlike a post"""
    try:
        user_profile = request.user.profile
        post = CommunityPost.objects.select_related("community").get(id=post_id)
        # Same visibility rule as reading the feed: a private group's posts
        # are off limits to non-members, so they cannot like or comment on
        # them by guessing a post id either.
        if not post.community.can_view_posts(user_profile):
            return JsonResponse({"success": False, "message": "Post not found"}, status=404)

        # Check if liked
        like = PostLike.objects.filter(post=post, user=user_profile).first()
        if not like:
            return JsonResponse({"success": False, "message": "Post not liked"}, status=400)

        like.delete()
        # Same as api_like_post: like_count is a read-only computed property.

        return JsonResponse(
            {
                "success": True,
                "message": "Post unliked successfully",
                "likes": post.like_count,
                "is_liked": False,
            }
        )

    except CommunityPost.DoesNotExist:
        return JsonResponse({"success": False, "message": "Post not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_add_comment(request, post_id):
    """API endpoint to add a comment to a post"""
    try:
        data = json.loads(request.body)
        user_profile = request.user.profile
        post = CommunityPost.objects.select_related("community").get(id=post_id)
        # Same visibility rule as reading the feed: a private group's posts
        # are off limits to non-members, so they cannot like or comment on
        # them by guessing a post id either.
        if not post.community.can_view_posts(user_profile):
            return JsonResponse({"success": False, "message": "Post not found"}, status=404)

        comment = PostComment.objects.create(
            post=post, author=user_profile, content=data.get("content", "")
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Comment added successfully",
                "comment": {
                    "id": comment.id,
                    "content": comment.content,
                    "created_at": comment.created_at.isoformat(),
                },
            }
        )

    except CommunityPost.DoesNotExist:
        return JsonResponse({"success": False, "message": "Post not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_study(request):
    """API endpoint to create a new research study"""
    try:
        data = json.loads(request.body)
        profile = request.user.profile

        if profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can create studies"}, status=403
            )

        # Parse dates
        start_date = None
        if data.get("startDate"):
            try:
                start_date = datetime.strptime(data.get("startDate"), "%Y-%m-%d").date()
            except ValueError:
                pass
        est_completion = None
        if data.get("estimatedCompletionDate"):
            try:
                est_completion = datetime.strptime(
                    data.get("estimatedCompletionDate"), "%Y-%m-%d"
                ).date()
            except ValueError:
                pass

        study = ResearchStudy.objects.create(
            created_by=profile,
            title=data.get("title", "").strip(),
            description=data.get("description", "").strip(),
            phase=data.get("phase") or "Phase I",
            sponsor=data.get("sponsor", "").strip(),
            location=data.get("location", "").strip(),
            eligibility_criteria=data.get("eligibilityCriteria", ""),
            primary_endpoint=data.get("primaryEndpoint", ""),
            estimated_enrollment=int(data.get("estimatedEnrollment") or 0),
            current_enrollment=0,
            start_date=start_date or timezone.now().date(),
            estimated_completion_date=est_completion or timezone.now().date(),
            status="recruiting",
            compensation=data.get("compensation", ""),
            contact_name=data.get("contactName", ""),
            contact_email=data.get("contactEmail", ""),
            contact_phone=data.get("contactPhone", ""),
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Study created successfully",
                "study": {
                    "id": str(study.id),
                    "title": study.title,
                    "description": study.description,
                    "phase": study.phase,
                    "sponsor": study.sponsor,
                    "location": study.location,
                    "status": study.status,
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_apply_study(request, study_id):
    """API endpoint for patients to apply to a study"""
    try:
        profile = request.user.profile

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can apply to studies"}, status=403
            )

        study = ResearchStudy.objects.get(id=study_id)

        # Check if already applied
        if StudyParticipation.objects.filter(patient=profile, study=study).exists():
            return JsonResponse(
                {"success": False, "message": "Already applied to this study"}, status=400
            )

        StudyParticipation.objects.create(patient=profile, study=study, status="applied")

        return JsonResponse({"success": True, "message": "Application submitted successfully"})

    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_study_applicants(request, study_id):
    """List applicants/participants for a given study (researcher-only, must own the study)."""
    try:
        profile = request.user.profile
        if profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can view applicants"}, status=403
            )

        study = ResearchStudy.objects.get(id=study_id)
        if study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )

        participations = StudyParticipation.objects.filter(study=study).select_related(
            "patient__user"
        )
        data = []
        for p in participations:
            data.append(
                {
                    "id": p.id,
                    "patientId": p.patient.id,
                    "patientName": f"{p.patient.user.first_name} {p.patient.user.last_name}".strip()
                    or p.patient.user.username,
                    "status": p.status,
                    "appliedDate": p.applied_date.isoformat(),
                    "enrolledDate": p.enrolled_date.isoformat() if p.enrolled_date else None,
                    "notes": p.notes,
                }
            )
            # AUDIT: this endpoint reveals each applicant's real name to the
            # researcher, so log one entry per patient identified.
            record_access(
                request,
                action="view",
                resource="study_applicant",
                resource_id=p.id,
                subject_id=p.patient_id,
                extra={"study_id": study.id},
            )

        return JsonResponse({"success": True, "applicants": data})
    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_update_applicant_status(request, participation_id):
    """Update applicant/participant status: approve (screening), reject, enroll, withdraw. Researcher must own the study."""
    try:
        data = json.loads(request.body)
        action = data.get("action")  # approve|reject|enroll|withdraw
        if action not in ["approve", "reject", "enroll", "withdraw"]:
            return JsonResponse({"success": False, "message": "Invalid action"}, status=400)

        profile = request.user.profile
        if profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can manage applicants"}, status=403
            )

        participation = StudyParticipation.objects.select_related("study").get(id=participation_id)
        if participation.study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )

        # Transition
        if action == "approve":
            participation.status = "screening"
        elif action == "reject":
            participation.status = "rejected"
        elif action == "enroll":
            if participation.status != "enrolled":
                participation.status = "enrolled"
                participation.enrolled_date = timezone.now()
                participation.study.current_enrollment = (
                    participation.study.current_enrollment or 0
                ) + 1
                participation.study.save()
        elif action == "withdraw":
            if participation.status == "enrolled" and participation.study.current_enrollment > 0:
                participation.study.current_enrollment -= 1
                participation.study.save()
            participation.status = "withdrawn"

        if "notes" in data:
            participation.notes = data.get("notes") or ""

        # Stamped for every transition, not just enrolment — the patient's
        # notification needs to know when the decision was made.
        participation.decided_at = timezone.now()
        participation.save()

        record_access(
            request,
            action=f"applicant_{action}",
            resource="study_participation",
            resource_id=participation.id,
            subject_id=participation.patient_id,
            extra={"study_id": participation.study_id},
        )
        return JsonResponse(
            {"success": True, "message": "Status updated", "status": participation.status}
        )
    except StudyParticipation.DoesNotExist:
        return JsonResponse({"success": False, "message": "Participation not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET", "POST"])
def api_study_documents(request, study_id):
    """GET list of documents or POST a new one for a study (researcher owner)."""
    try:
        profile = request.user.profile
        study = ResearchStudy.objects.get(id=study_id)
        if study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )

        if request.method == "GET":
            docs = study.documents.all()
            return JsonResponse(
                {
                    "success": True,
                    "documents": [
                        {
                            "id": d.id,
                            "name": d.name,
                            "docType": d.doc_type,
                            "url": d.file.url if d.file else None,
                            "uploadedAt": d.uploaded_at.isoformat(),
                        }
                        for d in docs
                    ],
                }
            )

        # POST (create)
        is_multipart = request.content_type and request.content_type.startswith(
            "multipart/form-data"
        )
        if not is_multipart:
            return JsonResponse(
                {"success": False, "message": "Use multipart/form-data for file upload"}, status=400
            )
        uploaded = request.FILES.get("file")
        name = request.POST.get("name") or (uploaded.name if uploaded else "document")
        doc_type = request.POST.get("doc_type", "other")
        if not uploaded:
            return JsonResponse({"success": False, "message": "No file provided"}, status=400)
        error = _validate_document_upload(uploaded)
        if error:
            return JsonResponse({"success": False, "message": error}, status=400)
        from .models import StudyDocument

        doc = StudyDocument.objects.create(
            study=study, uploaded_by=profile, file=uploaded, name=name, doc_type=doc_type
        )
        return JsonResponse(
            {
                "success": True,
                "document": {
                    "id": doc.id,
                    "name": doc.name,
                    "docType": doc.doc_type,
                    "url": doc.file.url,
                    "uploadedAt": doc.uploaded_at.isoformat(),
                },
            }
        )
    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_delete_study_document(request, document_id):
    """Delete a study document (researcher owner)."""
    try:
        from .models import StudyDocument

        profile = request.user.profile
        doc = StudyDocument.objects.select_related("study").get(id=document_id)
        if doc.study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )
        doc.delete()
        return JsonResponse({"success": True, "message": "Document deleted"})
    except StudyDocument.DoesNotExist:
        return JsonResponse({"success": False, "message": "Document not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_study_appointments(request, study_id):
    """List appointments for a study (researcher owner)."""
    try:
        profile = request.user.profile
        if profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can view study appointments"},
                status=403,
            )
        study = ResearchStudy.objects.get(id=study_id)
        if study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )
        appts = study.appointments.select_related("patient__user").all()
        return JsonResponse(
            {
                "success": True,
                "appointments": [
                    {
                        "id": a.id,
                        "patientId": a.patient.id,
                        "patientName": f"{a.patient.user.first_name} {a.patient.user.last_name}".strip()
                        or a.patient.user.username,
                        "doctor_name": a.doctor_name,
                        "doctor_specialization": a.doctor_specialization,
                        "appointment_date": a.appointment_date.isoformat(),
                        "address": a.address,
                        "reason": a.reason,
                        "notes": a.notes,
                        "status": a.status,
                    }
                    for a in appts
                ],
            }
        )
    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


# Participation states in which a researcher may book study visits.
ACTIVE_PARTICIPATION_STATUSES = ("applied", "screening", "enrolled")


@require_auth
@require_http_methods(["POST"])
def api_create_study_appointment(request, study_id):
    """Researcher creates an appointment for a patient within a study."""
    try:
        data = json.loads(request.body)
        profile = request.user.profile
        if profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can create study appointments"},
                status=403,
            )
        study = ResearchStudy.objects.get(id=study_id)
        if study.created_by != profile:
            return JsonResponse(
                {"success": False, "message": "Not authorized for this study"}, status=403
            )

        patient_id = data.get("patient_id")
        # Only patients taking part in THIS study can be booked. Without this
        # check a researcher could put an appointment into any patient's
        # calendar by sending their profile id. Same 404 either way, so the
        # response does not reveal whether that patient exists.
        participation = (
            StudyParticipation.objects.select_related("patient")
            .filter(
                study=study,
                patient_id=patient_id,
                status__in=ACTIVE_PARTICIPATION_STATUSES,
            )
            .first()
        )
        if participation is None:
            return JsonResponse(
                {"success": False, "message": "Patient not found in this study"}, status=404
            )
        patient_profile = participation.patient

        appointment_date = datetime.fromisoformat(
            data.get("appointment_date").replace("Z", "+00:00")
        )
        appointment = Appointment.objects.create(
            patient=patient_profile,
            study=study,
            doctor_name=data.get("doctor_name", ""),
            doctor_specialization=data.get("doctor_specialization", ""),
            appointment_date=appointment_date,
            address=data.get("address", ""),
            reason=data.get("reason", ""),
            notes=data.get("notes", ""),
        )
        return JsonResponse(
            {
                "success": True,
                "appointment": {
                    "id": appointment.id,
                    "patientId": patient_profile.id,
                    "appointment_date": appointment.appointment_date.isoformat(),
                    "status": appointment.status,
                },
            }
        )
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_user_studies(request):
    """API endpoint to get user's studies (created for researchers, applied for patients)"""
    try:
        profile = request.user.profile

        if profile.role == "researcher":
            # Get studies created by the researcher
            studies = ResearchStudy.objects.filter(created_by=profile)
            studies_data = []

            for study in studies:
                studies_data.append(
                    {
                        "id": str(study.id),
                        "title": study.title,
                        "description": study.description,
                        "phase": study.phase,
                        "sponsor": study.sponsor,
                        "location": study.location,
                        "status": study.status,
                        "estimatedEnrollment": study.estimated_enrollment,
                        "currentEnrollment": study.current_enrollment,
                        "startDate": study.start_date.isoformat(),
                        "created_at": study.created_at.isoformat(),
                    }
                )

            return JsonResponse({"success": True, "studies": studies_data})

        elif profile.role == "patient":
            # Get studies the patient has applied to
            participations = StudyParticipation.objects.filter(patient=profile)
            studies_data = []

            for participation in participations:
                study = participation.study
                studies_data.append(
                    {
                        "id": str(study.id),
                        "title": study.title,
                        "description": study.description,
                        "phase": study.phase,
                        "sponsor": study.sponsor,
                        "location": study.location,
                        "status": study.status,
                        "participationStatus": participation.status,
                        "applied_date": participation.applied_date.isoformat(),
                    }
                )

            return JsonResponse({"success": True, "studies": studies_data})

    except Profile.DoesNotExist:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_profile(request):
    """API endpoint to get user profile with EHR data"""
    try:
        profile = request.user.profile
        user_data = {
            "id": request.user.id,
            "username": request.user.username,
            "email": request.user.email,
            "first_name": request.user.first_name,
            "last_name": request.user.last_name,
            "role": profile.role,
            "profile_picture": (
                request.build_absolute_uri(profile.profile_picture.url)
                if profile.profile_picture
                else None
            ),
            "bio": profile.bio,
            "address": profile.address,
            "emergency_contact": {
                "name": profile.emergency_contact_name,
                "phone": profile.emergency_contact_phone,
                "relationship": profile.emergency_contact_relationship,
            },
        }

        # Add role-specific data
        if profile.role == "patient":
            try:
                patient_profile = PatientProfile.objects.get(profile=profile)
                user_data["patient_profile"] = {
                    "date_of_birth": patient_profile.date_of_birth.isoformat(),
                    "gender": patient_profile.gender,
                    "cancer_type": patient_profile.cancer_type,
                    "phone_number": patient_profile.phone_number,
                    "blood_type": patient_profile.blood_type,
                    "height": float(patient_profile.height) if patient_profile.height else None,
                    "weight": float(patient_profile.weight) if patient_profile.weight else None,
                    "bmi": patient_profile.bmi,
                    "allergies": patient_profile.allergies,
                    "medical_conditions": patient_profile.medical_conditions,
                    "family_history": patient_profile.family_history,
                    "insurance_provider": patient_profile.insurance_provider,
                    "insurance_number": patient_profile.insurance_number,
                }
            except PatientProfile.DoesNotExist:
                pass
        elif profile.role == "researcher":
            try:
                researcher_profile = ResearcherProfile.objects.get(profile=profile)
                user_data["researcher_profile"] = {
                    "title": researcher_profile.title,
                    "institution": researcher_profile.institution,
                    "specialization": researcher_profile.specialization,
                    "phone_number": researcher_profile.phone_number,
                    "license_number": researcher_profile.license_number,
                    "years_of_experience": researcher_profile.years_of_experience,
                    "education": researcher_profile.education,
                    "certifications": researcher_profile.certifications,
                }
            except ResearcherProfile.DoesNotExist:
                pass

        # Compute profile completion percentage
        try:
            filled = 0
            total = 0

            def is_filled(value):
                if value is None:
                    return False
                if isinstance(value, str):
                    return value.strip() != ""
                return True

            # Top-level fields
            top_level_values = [
                request.user.first_name,
                request.user.last_name,
                user_data.get("bio"),
                user_data.get("address"),
                user_data.get("profile_picture"),
            ]
            for v in top_level_values:
                total += 1
                if is_filled(v):
                    filled += 1

            # Emergency contact
            ec = user_data.get("emergency_contact") or {}
            for k in ["name", "phone", "relationship"]:
                total += 1
                if is_filled(ec.get(k)):
                    filled += 1

            # Patient-specific fields
            if user_data.get("patient_profile"):
                pp = user_data["patient_profile"]
                for k in [
                    "date_of_birth",
                    "gender",
                    "cancer_type",
                    "phone_number",
                    "blood_type",
                    "height",
                    "weight",
                    "bmi",
                    "allergies",
                    "medical_conditions",
                    "family_history",
                    "insurance_provider",
                    "insurance_number",
                ]:
                    total += 1
                    if is_filled(pp.get(k)):
                        filled += 1

            user_data["profile_completion"] = (
                min(100, round((filled / total) * 100)) if total > 0 else 0
            )
        except Exception:
            user_data["profile_completion"] = 0

        return JsonResponse({"success": True, "profile": user_data})

    except Profile.DoesNotExist:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["PUT"])
def api_update_profile(request):
    """API endpoint to update user profile"""
    try:
        data = json.loads(request.body)
        profile = request.user.profile

        # Update basic profile fields
        if "first_name" in data:
            request.user.first_name = data["first_name"]
        if "last_name" in data:
            request.user.last_name = data["last_name"]
        if "bio" in data:
            profile.bio = data["bio"]
        if "address" in data:
            profile.address = data["address"]
        if "emergency_contact_name" in data:
            profile.emergency_contact_name = data["emergency_contact_name"]
        if "emergency_contact_phone" in data:
            profile.emergency_contact_phone = data["emergency_contact_phone"]
        if "emergency_contact_relationship" in data:
            profile.emergency_contact_relationship = data["emergency_contact_relationship"]

        request.user.save()
        profile.save()

        # Update role-specific profile
        if profile.role == "patient":
            try:
                patient_profile = PatientProfile.objects.get(profile=profile)
                # phone_number was accepted by the form and sent by the client
                # but never read here, so edits to it silently did nothing.
                if "phone_number" in data:
                    patient_profile.phone_number = data["phone_number"]
                if "blood_type" in data:
                    patient_profile.blood_type = data["blood_type"]
                if "height" in data:
                    patient_profile.height = data["height"]
                if "weight" in data:
                    patient_profile.weight = data["weight"]
                if "allergies" in data:
                    patient_profile.allergies = data["allergies"]
                if "medical_conditions" in data:
                    patient_profile.medical_conditions = data["medical_conditions"]
                if "family_history" in data:
                    patient_profile.family_history = data["family_history"]
                if "insurance_provider" in data:
                    patient_profile.insurance_provider = data["insurance_provider"]
                if "insurance_number" in data:
                    patient_profile.insurance_number = data["insurance_number"]
                patient_profile.save()
            except PatientProfile.DoesNotExist:
                pass
        elif profile.role == "researcher":
            try:
                researcher_profile = ResearcherProfile.objects.get(profile=profile)
                # Same omission as the patient branch — see note above.
                if "phone_number" in data:
                    researcher_profile.phone_number = data["phone_number"]
                if "license_number" in data:
                    researcher_profile.license_number = data["license_number"]
                if "years_of_experience" in data:
                    researcher_profile.years_of_experience = data["years_of_experience"]
                if "education" in data:
                    researcher_profile.education = data["education"]
                if "certifications" in data:
                    researcher_profile.certifications = data["certifications"]
                researcher_profile.save()
            except ResearcherProfile.DoesNotExist:
                pass

        return JsonResponse({"success": True, "message": "Profile updated successfully"})

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_upload_profile_picture(request):
    """Replace the caller's profile photo.

    The browser crops and re-encodes before sending, but nothing stops a
    request being made directly, so the checks below are the ones that
    actually hold. Previously this accepted any file of any size and any type:
    `profile.save()` does not run field validators, so ImageField's own image
    check never fired.
    """
    upload = request.FILES.get("profile_picture")
    if upload is None:
        return JsonResponse(
            {"success": False, "message": "No profile picture provided"}, status=400
        )

    if upload.size > MAX_AVATAR_BYTES:
        return JsonResponse(
            {
                "success": False,
                "message": f"Photos must be under {MAX_AVATAR_BYTES // (1024 * 1024)} MB.",
            },
            status=400,
        )

    # Decode it rather than trusting the declared content type, which the
    # client chooses and can simply lie about. verify() reads the header and
    # raises on anything that isn't a real image.
    try:
        from PIL import Image

        image = Image.open(upload)
        image.verify()
        image_format = (image.format or "").upper()
    except Exception:
        return JsonResponse(
            {"success": False, "message": "That file is not a readable image."}, status=400
        )

    if image_format not in ALLOWED_AVATAR_FORMATS:
        return JsonResponse(
            {
                "success": False,
                "message": "Use a JPEG, PNG or WebP image.",
            },
            status=400,
        )

    upload.seek(0)  # verify() consumed the stream
    profile = request.user.profile

    # Capture the NAME, not the FieldFile. FieldFile.delete() also clears the
    # field on the instance it belongs to — so calling it after reassignment
    # wipes the photo that was just saved. (It did. A test caught it.)
    old_name = profile.profile_picture.name if profile.profile_picture else None

    profile.profile_picture = upload
    profile.save()

    # Django does not remove the previous file when the field is reassigned.
    # Left alone, every re-crop leaves another orphan on disk forever.
    if old_name and old_name != profile.profile_picture.name:
        profile.profile_picture.storage.delete(old_name)

    return JsonResponse(
        {
            "success": True,
            "message": "Profile picture uploaded successfully",
            "profile_picture_url": request.build_absolute_uri(profile.profile_picture.url),
        }
    )


@require_auth
@require_http_methods(["POST", "DELETE"])
def api_delete_profile_picture(request):
    """Remove the caller's photo, deleting the file as well as the reference.

    Clearing only the database column would leave the image sitting in
    /media/, still readable by anyone holding the URL. On a health platform
    "deleted" has to mean deleted — see GDPR Art. 17.
    """
    profile = request.user.profile

    if not profile.profile_picture:
        return JsonResponse({"success": True, "message": "No photo to remove"})

    profile.profile_picture.delete(save=False)
    profile.profile_picture = None
    profile.save()

    record_access(
        request,
        action="delete",
        resource="profile_picture",
        resource_id=profile.id,
        subject_id=profile.id,
    )

    return JsonResponse({"success": True, "message": "Profile picture removed"})


# EHR API Endpoints
@require_auth
@require_http_methods(["GET"])
def api_medical_records(request):
    """API endpoint to get user's medical records"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access medical records"},
                status=403,
            )

        records = MedicalRecord.objects.filter(patient=profile)
        records_data = []

        for record in records:
            records_data.append(
                {
                    "id": record.id,
                    "record_type": record.record_type,
                    "title": record.title,
                    "description": record.description,
                    "date": record.date.isoformat(),
                    "provider": record.provider,
                    "file_url": record.file.url if record.file else None,
                    "notes": record.notes,
                    "created_at": record.created_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "medical_records": records_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_medical_record(request):
    """API endpoint to create a medical record"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create medical records"},
                status=403,
            )

        # Support both JSON and multipart form submissions
        is_multipart = request.content_type and request.content_type.startswith(
            "multipart/form-data"
        )
        if is_multipart:
            data_dict = request.POST
        else:
            data_dict = json.loads(request.body)

        # Parse and validate fields with sensible defaults
        record_type = data_dict.get("record_type", "other")
        title = data_dict.get("title", "").strip() or "Untitled Record"
        description = data_dict.get("description", "").strip()
        provider = data_dict.get("provider", "").strip() or "Unknown"
        notes = data_dict.get("notes", "").strip()
        date_str = data_dict.get("date")

        if date_str:
            try:
                record_date = datetime.strptime(date_str, "%Y-%m-%d").date()
            except ValueError:
                return JsonResponse(
                    {"success": False, "message": "Invalid date format. Expected YYYY-MM-DD"},
                    status=400,
                )
        else:
            record_date = timezone.now().date()

        # Validate before creating anything — a rejected upload should not
        # leave a fileless record behind.
        uploaded_file = request.FILES.get("file") if request.FILES else None
        if uploaded_file:
            error = _validate_document_upload(uploaded_file)
            if error:
                return JsonResponse({"success": False, "message": error}, status=400)

        record = MedicalRecord.objects.create(
            patient=profile,
            record_type=record_type,
            title=title,
            description=description,
            date=record_date,
            provider=provider,
            notes=notes,
        )

        if uploaded_file:
            record.file = uploaded_file
            record.save()

        return JsonResponse(
            {
                "success": True,
                "message": "Medical record created successfully",
                "record": {
                    "id": record.id,
                    "title": record.title,
                    "record_type": record.record_type,
                    "date": record.date.isoformat(),
                    "provider": record.provider,
                    "file_url": record.file.url if record.file else None,
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["DELETE"])
def api_delete_medical_record(request, record_id):
    """API endpoint to delete a medical record"""
    try:
        try:
            profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can delete medical records"},
                status=403,
            )

        record = MedicalRecord.objects.get(id=record_id, patient=profile)
        record.delete()

        # AUDIT: destruction of a clinical record must be reconstructable.
        record_access(
            request,
            action="delete",
            resource="medical_record",
            resource_id=record_id,
            subject_id=profile.id,
        )

        return JsonResponse({"success": True, "message": "Medical record deleted successfully"})

    except MedicalRecord.DoesNotExist:
        return JsonResponse(
            {"success": False, "message": "Medical record not found or not authorized"}, status=404
        )
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_vital_signs(request):
    """API endpoint to get user's vital signs"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access vital signs"}, status=403
            )

        vitals = VitalSigns.objects.filter(patient=profile).order_by("-date")
        vitals_data = []

        for vital in vitals:
            vitals_data.append(
                {
                    "id": vital.id,
                    "date": vital.date.isoformat(),
                    "blood_pressure_systolic": vital.blood_pressure_systolic,
                    "blood_pressure_diastolic": vital.blood_pressure_diastolic,
                    "heart_rate": vital.heart_rate,
                    "temperature": float(vital.temperature) if vital.temperature else None,
                    "respiratory_rate": vital.respiratory_rate,
                    "oxygen_saturation": vital.oxygen_saturation,
                    "weight": float(vital.weight) if vital.weight else None,
                    "height": float(vital.height) if vital.height else None,
                    "bmi": vital.bmi,
                    "notes": vital.notes,
                    "created_at": vital.created_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "vital_signs": vitals_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_vital_signs(request):
    """API endpoint to create vital signs entry"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create vital signs"}, status=403
            )

        data = json.loads(request.body)
        vital_date = datetime.strptime(data.get("date"), "%Y-%m-%dT%H:%M:%S")

        vital = VitalSigns.objects.create(
            patient=profile,
            date=vital_date,
            blood_pressure_systolic=data.get("blood_pressure_systolic"),
            blood_pressure_diastolic=data.get("blood_pressure_diastolic"),
            heart_rate=data.get("heart_rate"),
            temperature=data.get("temperature"),
            respiratory_rate=data.get("respiratory_rate"),
            oxygen_saturation=data.get("oxygen_saturation"),
            weight=data.get("weight"),
            height=data.get("height"),
            notes=data.get("notes", ""),
            recorded_by=data.get("recorded_by", ""),
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Vital signs recorded successfully",
                "vital_signs": {"id": vital.id, "date": vital.date.isoformat()},
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_medications(request):
    """API endpoint to get user's medications"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access medications"}, status=403
            )

        medications = Medication.objects.filter(patient=profile).order_by("-start_date")
        medications_data = []

        for medication in medications:
            medications_data.append(
                {
                    "id": medication.id,
                    "name": medication.name,
                    "dosage": medication.dosage,
                    "frequency": medication.frequency,
                    "start_date": medication.start_date.isoformat(),
                    "end_date": medication.end_date.isoformat() if medication.end_date else None,
                    "prescribed_by": medication.prescribed_by,
                    "status": medication.status,
                    "side_effects": medication.side_effects,
                    "notes": medication.notes,
                    "created_at": medication.created_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "medications": medications_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_medication(request):
    """API endpoint to create a medication entry"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create medications"}, status=403
            )

        data = json.loads(request.body)
        start_date = datetime.strptime(data.get("start_date"), "%Y-%m-%d").date()
        end_date = None
        if data.get("end_date"):
            end_date = datetime.strptime(data.get("end_date"), "%Y-%m-%d").date()

        medication = Medication.objects.create(
            patient=profile,
            name=data.get("name"),
            dosage=data.get("dosage"),
            frequency=data.get("frequency"),
            start_date=start_date,
            end_date=end_date,
            prescribed_by=data.get("prescribed_by"),
            status=data.get("status", "active"),
            side_effects=data.get("side_effects", ""),
            notes=data.get("notes", ""),
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Medication added successfully",
                "medication": {
                    "id": medication.id,
                    "name": medication.name,
                    "status": medication.status,
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_immunization(request):
    """Create an immunization record.

    Previously missing: the model, the list endpoint and the frontend fetch all
    existed, but with no create endpoint the immunization section of the EHR
    was permanently read-only and could never contain anything.
    """
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create immunizations"}, status=403
            )

        data = json.loads(request.body)

        if not data.get("vaccine_name"):
            return JsonResponse(
                {"success": False, "message": "Vaccine name is required"}, status=400
            )
        if not data.get("date_administered"):
            return JsonResponse(
                {"success": False, "message": "Date administered is required"}, status=400
            )

        next_due = None
        if data.get("next_due_date"):
            next_due = datetime.strptime(data["next_due_date"], "%Y-%m-%d").date()

        immunization = Immunization.objects.create(
            patient=profile,
            vaccine_name=data["vaccine_name"],
            date_administered=datetime.strptime(data["date_administered"], "%Y-%m-%d").date(),
            next_due_date=next_due,
            administered_by=data.get("administered_by", ""),
            lot_number=data.get("lot_number", ""),
            notes=data.get("notes", ""),
        )

        record_access(
            request,
            action="create",
            resource="immunization",
            resource_id=immunization.id,
            subject_id=profile.id,
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Immunization added successfully",
                "immunization": {"id": immunization.id, "vaccine_name": immunization.vaccine_name},
            }
        )
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except ValueError:
        return JsonResponse(
            {"success": False, "message": "Invalid date format, expected YYYY-MM-DD"}, status=400
        )
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_allergy(request):
    """Create an allergy record. Same gap as immunizations — list existed, create did not."""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create allergies"}, status=403
            )

        data = json.loads(request.body)

        if not data.get("allergen"):
            return JsonResponse({"success": False, "message": "Allergen is required"}, status=400)

        severity = data.get("severity", "mild")
        valid = [choice[0] for choice in Allergy.SEVERITY_CHOICES]
        if severity not in valid:
            return JsonResponse(
                {"success": False, "message": f'Severity must be one of: {", ".join(valid)}'},
                status=400,
            )

        onset = None
        if data.get("onset_date"):
            onset = datetime.strptime(data["onset_date"], "%Y-%m-%d").date()

        allergy = Allergy.objects.create(
            patient=profile,
            allergen=data["allergen"],
            reaction=data.get("reaction", ""),
            severity=severity,
            onset_date=onset,
            notes=data.get("notes", ""),
        )

        record_access(
            request,
            action="create",
            resource="allergy",
            resource_id=allergy.id,
            subject_id=profile.id,
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Allergy added successfully",
                "allergy": {
                    "id": allergy.id,
                    "allergen": allergy.allergen,
                    "severity": allergy.severity,
                },
            }
        )
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except ValueError:
        return JsonResponse(
            {"success": False, "message": "Invalid date format, expected YYYY-MM-DD"}, status=400
        )
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_immunizations(request):
    """API endpoint to get user's immunizations"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access immunizations"}, status=403
            )

        immunizations = Immunization.objects.filter(patient=profile).order_by("-date_administered")
        immunizations_data = []

        for immunization in immunizations:
            immunizations_data.append(
                {
                    "id": immunization.id,
                    "vaccine_name": immunization.vaccine_name,
                    "date_administered": immunization.date_administered.isoformat(),
                    "next_due_date": (
                        immunization.next_due_date.isoformat()
                        if immunization.next_due_date
                        else None
                    ),
                    "administered_by": immunization.administered_by,
                    "lot_number": immunization.lot_number,
                    "notes": immunization.notes,
                    "created_at": immunization.created_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "immunizations": immunizations_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_allergies(request):
    """API endpoint to get user's allergies"""
    try:
        profile = request.user.profile
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access allergies"}, status=403
            )

        allergies = Allergy.objects.filter(patient=profile).order_by("-created_at")
        allergies_data = []

        for allergy in allergies:
            allergies_data.append(
                {
                    "id": allergy.id,
                    "allergen": allergy.allergen,
                    "severity": allergy.severity,
                    "reaction": allergy.reaction,
                    "onset_date": allergy.onset_date.isoformat() if allergy.onset_date else None,
                    "notes": allergy.notes,
                    "created_at": allergy.created_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "allergies": allergies_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
@transaction.atomic
def api_create_community(request):
    """API endpoint to create a new community"""
    # Atomic: a community and its creator-membership must exist together.
    try:
        data = json.loads(request.body)

        community = Community.objects.create(
            name=data.get("name"),
            description=data.get("description"),
            category=data.get("category", "General"),
            # BUG: this read only `isPrivate` while the frontend sends
            # `is_private`, so the privacy checkbox was silently ignored and
            # EVERY community was created public. Accept both spellings.
            is_private=bool(data.get("is_private", data.get("isPrivate", False))),
            tags=data.get("tags", []),
            created_by=request.user.profile,
        )

        # Creator becomes an approved member AND a moderator.
        #
        # `get_or_create` rather than `create` so re-running this can never
        # raise on a duplicate, and the whole endpoint is wrapped in a
        # transaction below — previously the Community row could be committed
        # while this insert failed, leaving a group whose own creator was not a
        # member and therefore saw "Request to join" on their own community.
        CommunityMembership.objects.get_or_create(
            community=community,
            member=request.user.profile,
            defaults={"is_moderator": True, "status": "active"},
        )
        community.moderators.add(request.user.profile)

        return JsonResponse(
            {
                "success": True,
                "message": "Community created successfully",
                "community": {
                    "id": community.id,
                    "name": community.name,
                    "description": community.description,
                    "category": community.category,
                    "isPrivate": community.is_private,
                    "tags": community.tags,
                    "memberCount": community.member_count,
                    "lastActivity": (
                        community.last_activity.isoformat() if community.last_activity else None
                    ),
                    "moderators": [request.user.profile.id],
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_appointments(request):
    """API endpoint to get user's appointments"""
    try:
        try:
            profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)
        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can access appointments"}, status=403
            )

        appointments = Appointment.objects.filter(patient=profile)
        appointments_data = []

        for appointment in appointments:
            appointments_data.append(
                {
                    "id": appointment.id,
                    "doctor_name": appointment.doctor_name,
                    "doctor_specialization": appointment.doctor_specialization,
                    "appointment_date": appointment.appointment_date.isoformat(),
                    "address": appointment.address,
                    "reason": appointment.reason,
                    "notes": appointment.notes,
                    "status": appointment.status,
                    "created_at": appointment.created_at.isoformat(),
                    "updated_at": appointment.updated_at.isoformat(),
                }
            )

        return JsonResponse({"success": True, "appointments": appointments_data})

    except Profile.DoesNotExist:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_create_appointment(request):
    """API endpoint to create a new appointment"""
    try:
        data = json.loads(request.body)
        try:
            profile = request.user.profile
        except Exception:
            return JsonResponse({"success": False, "message": "User profile not found"}, status=400)

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can create appointments"}, status=403
            )

        # Validate required fields
        doctor_name = data.get("doctor_name")
        address = data.get("address")
        reason = data.get("reason")
        raw_dt = data.get("appointment_date")
        if not isinstance(doctor_name, str) or not doctor_name.strip():
            return JsonResponse(
                {"success": False, "message": "doctor_name is required"}, status=400
            )
        if not isinstance(address, str) or not address.strip():
            return JsonResponse({"success": False, "message": "address is required"}, status=400)
        if not isinstance(reason, str) or not reason.strip():
            return JsonResponse({"success": False, "message": "reason is required"}, status=400)
        if not isinstance(raw_dt, str) or not raw_dt:
            return JsonResponse(
                {"success": False, "message": "appointment_date is required"}, status=400
            )
        try:
            appointment_date = datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
        except Exception:
            return JsonResponse(
                {"success": False, "message": "Invalid appointment_date format"}, status=400
            )
        # "2027-03-01T10:00" has no offset. Comparing it with timezone.now()
        # would raise TypeError (naive vs aware), so read it in the server's
        # time zone first.
        if timezone.is_naive(appointment_date):
            appointment_date = timezone.make_aware(appointment_date)
        if appointment_date < timezone.now():
            return JsonResponse(
                {"success": False, "message": "Appointment date cannot be in the past"},
                status=400,
            )

        appointment = Appointment.objects.create(
            patient=profile,
            doctor_name=doctor_name,
            doctor_specialization=data.get("doctor_specialization", "") or "",
            appointment_date=appointment_date,
            address=address,
            reason=reason,
            notes=data.get("notes", "") or "",
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Appointment created successfully",
                "appointment": {
                    "id": appointment.id,
                    "doctor_name": appointment.doctor_name,
                    "doctor_specialization": appointment.doctor_specialization,
                    "appointment_date": appointment.appointment_date.isoformat(),
                    "address": appointment.address,
                    "reason": appointment.reason,
                    "notes": appointment.notes,
                    "status": appointment.status,
                    "created_at": appointment.created_at.isoformat(),
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Profile.DoesNotExist:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["GET"])
def api_communities(request):
    """API endpoint to get all communities"""
    try:
        communities = Community.objects.all()
        communities_data = []

        for community in communities:
            communities_data.append(
                {
                    "id": str(community.id),
                    "name": community.name,
                    "description": community.description,
                    "category": community.category,
                    "isPrivate": community.is_private,
                    "tags": community.tags,
                    "memberCount": community.member_count,
                    "lastActivity": (
                        community.last_activity.isoformat() if community.last_activity else None
                    ),
                    "moderators": [mod.user.username for mod in community.moderators.all()],
                    "membershipStatus": (
                        (lambda m: m.status if m else None)(
                            community.membership_for(getattr(request.user, "profile", None))
                        )
                    ),
                    "canModerate": community.can_moderate(getattr(request.user, "profile", None)),
                    "pendingCount": (
                        community.pending_count
                        if community.can_moderate(getattr(request.user, "profile", None))
                        else 0
                    ),
                }
            )

        return JsonResponse({"success": True, "communities": communities_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["GET"])
def api_community_detail(request, community_id):
    """API endpoint to get community details"""
    try:
        community = Community.objects.get(id=community_id)

        community_data = {
            "id": str(community.id),
            "name": community.name,
            "description": community.description,
            "category": community.category,
            "isPrivate": community.is_private,
            "tags": community.tags,
            "memberCount": community.member_count,
            "lastActivity": (
                community.last_activity.isoformat() if community.last_activity else None
            ),
            "moderators": [mod.user.username for mod in community.moderators.all()],
            "created_at": community.created_at.isoformat(),
        }

        return JsonResponse({"success": True, "community": community_data})

    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["GET"])
def api_studies(request):
    """Research studies, filterable.

    Filtering moved server-side: the client previously fetched every study and
    filtered in JavaScript, which does not scale and meant the "recruiting"
    filter silently included closed studies once the list grew.
    """
    try:
        studies = ResearchStudy.objects.select_related("created_by__user")

        q = (request.GET.get("q") or "").strip()
        if q:
            studies = studies.filter(
                Q(title__icontains=q)
                | Q(description__icontains=q)
                | Q(eligibility_criteria__icontains=q)
                | Q(sponsor__icontains=q)
            )

        phase = (request.GET.get("phase") or "").strip()
        if phase:
            studies = studies.filter(phase=phase)

        status_filter = (request.GET.get("status") or "").strip()
        if status_filter:
            studies = studies.filter(status=status_filter)

        location = (request.GET.get("location") or "").strip()
        if location:
            studies = studies.filter(location__icontains=location)

        # Recruiting first, then soonest to start — a patient browsing wants
        # what they can actually join, not the newest row.
        studies = studies.order_by(
            models.Case(
                models.When(status="recruiting", then=0),
                default=1,
                output_field=models.IntegerField(),
            ),
            "start_date",
        )

        # One query for the viewer's applications rather than one per study.
        profile = getattr(request.user, "profile", None)
        participation = {}
        if profile is not None:
            participation = dict(
                StudyParticipation.objects.filter(patient=profile).values_list("study_id", "status")
            )

        studies_data = []

        for study in studies:
            studies_data.append(
                {
                    "id": str(study.id),
                    "title": study.title,
                    "description": study.description,
                    "phase": study.phase,
                    "status": study.status,
                    "sponsor": study.sponsor,
                    "location": study.location,
                    "eligibilityCriteria": study.eligibility_criteria,
                    "primaryEndpoint": study.primary_endpoint,
                    "estimatedEnrollment": study.estimated_enrollment,
                    "currentEnrollment": study.current_enrollment,
                    "startDate": study.start_date.isoformat() if study.start_date else None,
                    "estimatedCompletionDate": (
                        study.estimated_completion_date.isoformat()
                        if study.estimated_completion_date
                        else None
                    ),
                    "contactInfo": {
                        "name": study.contact_name,
                        "email": study.contact_email,
                        "phone": study.contact_phone,
                    },
                    "compensation": study.compensation,
                    "created_at": study.created_at.isoformat(),
                    # Whether THIS viewer has already applied, so the card can show
                    # "Applied" instead of offering a button that will 400.
                    "participationStatus": participation.get(study.id),
                    "spotsRemaining": max(
                        (study.estimated_enrollment or 0) - (study.current_enrollment or 0), 0
                    ),
                }
            )

        return JsonResponse(
            {
                "success": True,
                "studies": studies_data,
                "count": len(studies_data),
            }
        )

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["PUT"])
def api_update_study(request, study_id):
    """Update a study you created.

    `status` was hardcoded to 'recruiting' at creation with no way to change it
    afterwards, so a researcher could never close recruitment or mark a study
    completed — and patients kept seeing finished studies as open to join.
    """
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)

    try:
        study = ResearchStudy.objects.get(id=study_id)
    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)

    profile = getattr(request.user, "profile", None)
    if profile is None or study.created_by_id != profile.id:
        return JsonResponse(
            {"success": False, "message": "Only the study owner can edit it"}, status=403
        )

    if "status" in data:
        valid = [c[0] for c in ResearchStudy.STATUS_CHOICES]
        if data["status"] not in valid:
            return JsonResponse(
                {"success": False, "message": f'Status must be one of: {", ".join(valid)}'},
                status=400,
            )
        study.status = data["status"]

    for field, attr in [
        ("title", "title"),
        ("description", "description"),
        ("location", "location"),
        ("eligibilityCriteria", "eligibility_criteria"),
        ("primaryEndpoint", "primary_endpoint"),
        ("compensation", "compensation"),
        ("contactName", "contact_name"),
        ("contactEmail", "contact_email"),
        ("contactPhone", "contact_phone"),
    ]:
        if field in data:
            setattr(study, attr, data[field] or "")

    if "estimatedEnrollment" in data:
        try:
            enrollment = int(data["estimatedEnrollment"])
            if enrollment <= 0:
                raise ValueError
            study.estimated_enrollment = enrollment
        except (TypeError, ValueError):
            return JsonResponse(
                {"success": False, "message": "Estimated enrolment must be a positive number"},
                status=400,
            )

    study.save()
    return JsonResponse(
        {
            "success": True,
            "message": "Study updated",
            "study": {"id": str(study.id), "status": study.status},
        }
    )


@require_http_methods(["GET"])
def api_study_detail(request, study_id):
    """API endpoint to get study details"""
    try:
        study = ResearchStudy.objects.get(id=study_id)

        study_data = {
            "id": str(study.id),
            "title": study.title,
            "description": study.description,
            "phase": study.phase,
            "status": study.status,
            "sponsor": study.sponsor,
            "location": study.location,
            "eligibilityCriteria": study.eligibility_criteria,
            "primaryEndpoint": study.primary_endpoint,
            "estimatedEnrollment": study.estimated_enrollment,
            "currentEnrollment": study.current_enrollment,
            "startDate": study.start_date.isoformat() if study.start_date else None,
            "estimatedCompletionDate": (
                study.estimated_completion_date.isoformat()
                if study.estimated_completion_date
                else None
            ),
            "contactInfo": {
                "name": study.contact_name,
                "email": study.contact_email,
                "phone": study.contact_phone,
            },
            "compensation": study.compensation,
            "created_at": study.created_at.isoformat(),
        }

        return JsonResponse({"success": True, "study": study_data})

    except ResearchStudy.DoesNotExist:
        return JsonResponse({"success": False, "message": "Study not found"}, status=404)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_search_patients(request):
    """API endpoint to search for patients.

    SECURITY: this returns identifiable clinical data (cancer type, medical
    conditions, allergies). It previously had no authentication at all, so any
    anonymous caller could enumerate patients. Access is now restricted to
    authenticated researchers.

    Results are de-identified (sharing.patient_card): an age range, gender and
    condition, under a pseudonym. Anything more appears only after the patient
    accepted this researcher's contact request, and only the details the
    patient chose to share.
    """
    try:
        # Only researchers may search the patient directory.
        profile = getattr(request.user, "profile", None)
        if profile is None or profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can search for patients"},
                status=403,
            )

        # Get search parameters
        condition = request.GET.get("condition", "").strip()
        location = request.GET.get("location", "").strip()
        age_range = request.GET.get("ageRange", "").strip()
        gender = request.GET.get("gender", "").strip()

        # Start with all patients
        patients = PatientProfile.objects.select_related("profile__user").all()

        # Apply filters
        if condition:
            patients = patients.filter(
                # Not allergies: they say nothing about trial fit, and matching
                # on them would let a search reveal who is allergic to what.
                Q(cancer_type__icontains=condition)
                | Q(medical_conditions__icontains=condition)
            )

        if gender:
            patients = patients.filter(gender__iexact=gender)

        if age_range:
            try:
                min_age, max_age = map(int, age_range.split("-"))
                today = datetime.now().date()
                min_date = today - timedelta(days=max_age * 365)
                max_date = today - timedelta(days=min_age * 365)
                patients = patients.filter(date_of_birth__gte=min_date, date_of_birth__lte=max_date)
            except (ValueError, TypeError):
                pass  # Invalid age range format

        # Limit results and create response data
        patients = list(patients.select_related("profile__user")[:20])  # Limit to 20 results

        # AUDIT: a researcher searching the patient directory is exactly the
        # access a data subject is entitled to ask about. Record the filters
        # used, never the results.
        record_access(
            request,
            action="search",
            resource="patient_directory",
            extra={
                "condition": condition,
                "gender": gender,
                "age_range": age_range,
                "location": location,
            },
        )

        # One query for this researcher's requests to the listed patients.
        requests_by_patient = {
            r.patient_id: r
            for r in ContactRequest.objects.filter(
                researcher=profile, patient__in=[p.profile for p in patients]
            ).select_related("conversation")
        }

        patients_data = []
        for patient in patients:
            match_score = 85
            if condition and condition.lower() in patient.cancer_type.lower():
                match_score += 10
            if condition and condition.lower() in patient.medical_conditions.lower():
                match_score += 5

            card = patient_card(patient.profile, requests_by_patient.get(patient.profile_id))
            # `id` is the PROFILE id: that is what /api/contact-request/<id>/
            # expects. It used to be the User id, which only worked while both
            # tables happened to number rows the same way.
            card["patientId"] = card["id"]
            card["matchScore"] = min(match_score, 100)
            patients_data.append(card)

        return JsonResponse({"success": True, "patients": patients_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_search_researchers(request):
    """Directory of researchers, for finding collaborators or study contacts.

    Everything here is professional information the researcher published about
    themselves — institution, specialisation, how many studies they run. No
    patient data is involved, so unlike /search/patients/ this is not audited.
    """
    condition = request.GET.get("condition", "").strip()
    location = request.GET.get("location", "").strip()

    me = getattr(request.user, "profile", None)

    researchers = (
        ResearcherProfile.objects.select_related("profile__user")
        # Counting studies inside the loop was one query per row. Annotating
        # does it in the same query as the list.
        # `created_by` is the field on ResearchStudy — there is no `researcher`
        # field, which is why this endpoint used to 500 on every call.
        .annotate(
            active_studies=Count(
                "profile__created_studies",
                filter=Q(profile__created_studies__status__in=["recruiting", "in_progress"]),
                distinct=True,
            ),
            total_studies=Count("profile__created_studies", distinct=True),
        )
    )

    if me is not None:
        researchers = researchers.exclude(profile=me)  # don't list yourself

    if condition:
        researchers = researchers.filter(
            Q(specialization__icontains=condition)
            | Q(education__icontains=condition)
            | Q(profile__user__first_name__icontains=condition)
            | Q(profile__user__last_name__icontains=condition)
        )

    if location:
        researchers = researchers.filter(institution__icontains=location)

    # Most active first — a directory sorted by database id is not a ranking.
    researchers = researchers.order_by("-active_studies", "institution")[:50]

    needle = condition.lower()
    data = []
    for r in researchers:
        user = r.profile.user

        # Relevance, not a fabricated percentage. A name/specialisation hit
        # beats an institution hit, and running studies beats not running any.
        score = 60
        if needle and needle in (r.specialization or "").lower():
            score += 25
        if needle and needle in (user.get_full_name() or "").lower():
            score += 15
        if r.active_studies:
            score += 10

        data.append(
            {
                "id": str(user.id),
                "researcherId": str(user.id),
                "name": user.get_full_name() or user.username,
                "title": r.title,
                "institution": r.institution,
                "specialization": r.specialization,
                "location": r.institution,
                "yearsOfExperience": r.years_of_experience,
                "activeStudies": r.active_studies,
                "totalStudies": r.total_studies,
                "matchScore": min(score, 100),
                # A licence number on file is the only signal we actually have.
                # Calling anything else "verified" would be a claim we can't back.
                "verificationStatus": "licence_on_file" if r.license_number else "unverified",
                "lastActive": user.last_login.isoformat() if user.last_login else None,
            }
        )

    return JsonResponse({"success": True, "researchers": data})


@require_http_methods(["POST"])
def api_login(request):
    """API endpoint for user login"""
    try:
        data = json.loads(request.body)
        # Trim: people paste addresses and pick up leading/trailing spaces.
        identifier = (data.get("username_or_email") or "").strip()
        password = data.get("password") or ""

        if not identifier or not password:
            return JsonResponse(
                {"success": False, "message": "Invalid username/email or password"}, status=401
            )

        # Rate limit BEFORE touching the password, so a locked-out attacker
        # cannot use response timing to tell valid accounts from invalid ones.
        locked_for = login_lockout_seconds(request, identifier)
        if locked_for:
            return JsonResponse(
                {
                    "success": False,
                    "message": f"Too many failed attempts. Try again in {locked_for} seconds.",
                },
                status=429,
            )

        # Username first, then email. Email is matched case-insensitively —
        # users do not remember how they capitalised it at signup.
        user = authenticate(username=identifier, password=password)
        if user is None:
            match = User.objects.filter(email__iexact=identifier).order_by("id").first()
            if match:
                user = authenticate(username=match.username, password=password)

        if user is not None and user.is_active:
            # Optional role gate. If the sign-in form asked which portal you
            # want, the account must actually be that role.
            #
            # This is what makes the selector meaningful rather than decorative:
            # the previous form collected a role and the API ignored it, so
            # picking "Researcher" and entering patient credentials signed you
            # in as a patient with no explanation.
            expected_role = (data.get("expected_role") or "").strip()
            if expected_role:
                actual_role = getattr(getattr(user, "profile", None), "role", None)
                if actual_role and actual_role != expected_role:
                    # Deliberately NOT a generic failure: the credentials were
                    # right, so hiding the reason would just confuse someone who
                    # picked the wrong tab. It reveals nothing to an attacker
                    # who already has valid credentials.
                    return JsonResponse(
                        {
                            "success": False,
                            "message": (
                                f"This is a {actual_role} account. "
                                f"Switch to {actual_role} sign-in to continue."
                            ),
                            "actual_role": actual_role,
                        },
                        status=403,
                    )

            clear_login_attempts(request, identifier)
            login(request, user)

            # Get user profile data
            try:
                profile = user.profile
                user_data = {
                    "id": user.id,
                    "username": user.username,
                    "email": user.email,
                    "first_name": user.first_name,
                    "last_name": user.last_name,
                    "role": profile.role,
                    "is_authenticated": True,
                }

                # Add role-specific data
                if profile.role == "patient":
                    try:
                        patient_profile = PatientProfile.objects.get(profile=profile)
                        user_data["patient_profile"] = {
                            "date_of_birth": patient_profile.date_of_birth.isoformat(),
                            "gender": patient_profile.gender,
                            "cancer_type": patient_profile.cancer_type,
                            "phone_number": patient_profile.phone_number,
                        }
                    except PatientProfile.DoesNotExist:
                        pass
                elif profile.role == "researcher":
                    try:
                        researcher_profile = ResearcherProfile.objects.get(profile=profile)
                        user_data["researcher_profile"] = {
                            "title": researcher_profile.title,
                            "institution": researcher_profile.institution,
                            "specialization": researcher_profile.specialization,
                            "phone_number": researcher_profile.phone_number,
                        }
                    except ResearcherProfile.DoesNotExist:
                        pass

                # login() rotates the CSRF token for session-fixation safety, so
                # the value the client fetched before signing in is now stale.
                # Same cross-origin reasoning as api_csrf: the body is what
                # actually reaches the frontend, not just the new cookie.
                return JsonResponse(
                    {
                        "success": True,
                        "message": "Login successful",
                        "user": user_data,
                        "csrfToken": get_token(request),
                    }
                )
            except Profile.DoesNotExist:
                return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
        else:
            record_login_failure(request, identifier)
            # Deliberately identical whether the account exists or not — a
            # different message here would let anyone enumerate registered
            # users, which on a cancer platform leaks a medical inference.
            return JsonResponse(
                {"success": False, "message": "Invalid username/email or password"}, status=401
            )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["POST"])
def api_register_patient(request):
    """API endpoint for patient registration with improved validation and error reporting"""
    try:

        def get_field(*names):
            for name in names:
                if name in data:
                    return data[name]
            return None

        data = json.loads(request.body)

        # Validate required fields. `username` is no longer required — it is
        # derived from the email server-side (see generate_unique_username).
        required_fields = [
            "email",
            "password",
            "first_name",
            "last_name",
            "date_of_birth",
            "gender",
            "cancer_type",
            "phone_number",
        ]
        for field in required_fields:
            if not get_field(field):
                return JsonResponse(
                    {"success": False, "message": f'{field.replace("_", " ").title()} is required'},
                    status=400,
                )

        # Normalise before any lookup so Anna@x.de and anna@x.de are one account.
        email = normalize_email(data["email"])

        credential_error = validate_credentials(email, data["password"])
        if credential_error:
            return JsonResponse({"success": False, "message": credential_error}, status=400)

        if User.objects.filter(email__iexact=email).exists():
            return JsonResponse({"success": False, "message": "Email already exists"}, status=400)

        # Honour an explicit username if the client sent one, otherwise derive it.
        username = get_field("username") or generate_unique_username(email)
        if User.objects.filter(username=username).exists():
            return JsonResponse(
                {"success": False, "message": "Username already exists"}, status=400
            )

        # Create user
        user = User.objects.create_user(
            username=username,
            email=email,
            password=data["password"],
            first_name=data["first_name"],
            last_name=data["last_name"],
        )

        # Use profile created by signal and set role
        profile = user.profile
        profile.role = "patient"
        # GDPR Art. 9(2)(a): record explicit consent to health-data processing
        # at the moment it is given, against a specific privacy-notice version.
        # A consent you cannot date and version is not an explicit consent.
        profile.consented_at = timezone.now()
        profile.consent_version = settings.CURRENT_CONSENT_VERSION
        profile.save()

        # Create patient profile
        PatientProfile.objects.create(
            profile=profile,
            date_of_birth=datetime.strptime(data["date_of_birth"], "%Y-%m-%d").date(),
            gender=data["gender"],
            cancer_type=data["cancer_type"],
            phone_number=data["phone_number"],
        )

        # Log in the user. login() rotates the CSRF token, so send the new one
        # back: a cross-origin frontend cannot read our cookie and would keep
        # using the old token, and every save would then fail with 403.
        login(request, user)

        return JsonResponse(
            {
                "success": True,
                "message": "Patient registration successful",
                "csrfToken": get_token(request),
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["POST"])
def api_register_researcher(request):
    """API endpoint for researcher registration"""
    try:

        def get_field(*names):
            for name in names:
                if name in data:
                    return data[name]
            return None

        data = json.loads(request.body)

        # Validate required fields. `username` is derived server-side.
        required_fields = [
            "email",
            "password",
            "first_name",
            "last_name",
            "title",
            "institution",
            "specialization",
            "phone_number",
        ]
        for field in required_fields:
            if not get_field(field):
                return JsonResponse(
                    {"success": False, "message": f'{field.replace("_", " ").title()} is required'},
                    status=400,
                )

        # Normalise before any lookup so Anna@x.de and anna@x.de are one account.
        email = normalize_email(data["email"])

        credential_error = validate_credentials(email, data["password"])
        if credential_error:
            return JsonResponse({"success": False, "message": credential_error}, status=400)

        if User.objects.filter(email__iexact=email).exists():
            return JsonResponse({"success": False, "message": "Email already exists"}, status=400)

        username = get_field("username") or generate_unique_username(email)
        if User.objects.filter(username=username).exists():
            return JsonResponse(
                {"success": False, "message": "Username already exists"}, status=400
            )

        # Create user
        user = User.objects.create_user(
            username=username,
            email=email,
            password=data["password"],
            first_name=data["first_name"],
            last_name=data["last_name"],
        )

        # Use profile created by signal and set role
        profile = user.profile
        profile.role = "researcher"
        # GDPR Art. 9(2)(a): record explicit consent to health-data processing
        # at the moment it is given, against a specific privacy-notice version.
        # A consent you cannot date and version is not an explicit consent.
        profile.consented_at = timezone.now()
        profile.consent_version = settings.CURRENT_CONSENT_VERSION
        profile.save()

        # Create researcher profile
        ResearcherProfile.objects.create(
            profile=profile,
            title=data["title"],
            institution=data["institution"],
            specialization=data["specialization"],
            phone_number=data["phone_number"],
        )

        # Log in the user. login() rotates the CSRF token, so send the new one
        # back: a cross-origin frontend cannot read our cookie and would keep
        # using the old token, and every save would then fail with 403.
        login(request, user)

        return JsonResponse(
            {
                "success": True,
                "message": "Researcher registration successful",
                "csrfToken": get_token(request),
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_http_methods(["POST"])
def api_logout(request):
    """API endpoint for user logout"""
    logout(request)
    return JsonResponse({"success": True, "message": "Logout successful"})


@require_http_methods(["GET"])
def api_user_info(request):
    """API endpoint to get current user info"""
    if not request.user.is_authenticated:
        return JsonResponse({"success": False, "message": "User not authenticated"}, status=401)

    try:
        profile = request.user.profile
        user_data = {
            "id": request.user.id,
            "username": request.user.username,
            "email": request.user.email,
            "first_name": request.user.first_name,
            "last_name": request.user.last_name,
            "role": profile.role,
            "is_authenticated": True,
        }

        return JsonResponse({"success": True, "user": user_data})

    except Profile.DoesNotExist:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["POST"])
def api_send_contact_request(request, patient_id):
    """API endpoint to send a contact request to a patient"""
    try:
        data = json.loads(request.body)
        researcher_profile = request.user.profile

        if researcher_profile.role != "researcher":
            return JsonResponse(
                {"success": False, "message": "Only researchers can send contact requests"},
                status=403,
            )

        try:
            patient_profile = Profile.objects.get(id=patient_id, role="patient")
        except Profile.DoesNotExist:
            return JsonResponse({"success": False, "message": "Patient not found"}, status=404)

        # Check if contact request already exists
        if ContactRequest.objects.filter(
            researcher=researcher_profile, patient=patient_profile
        ).exists():
            return JsonResponse(
                {"success": False, "message": "Contact request already sent to this patient"},
                status=400,
            )

        contact_request = ContactRequest.objects.create(
            researcher=researcher_profile, patient=patient_profile, message=data.get("message", "")
        )

        # AUDIT: a researcher initiating contact with a specific patient.
        record_access(
            request,
            action="contact_request",
            resource="patient",
            resource_id=patient_profile.id,
            subject_id=patient_profile.id,
        )

        return JsonResponse(
            {
                "success": True,
                "message": "Contact request sent successfully",
                "contact_request": {
                    "id": contact_request.id,
                    "status": contact_request.status,
                    "created_at": contact_request.created_at.isoformat(),
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
@require_http_methods(["GET"])
def api_contact_requests(request):
    """API endpoint to get user's contact requests"""
    try:
        profile = request.user.profile

        if profile.role == "researcher":
            # Get sent contact requests
            sent_requests = ContactRequest.objects.filter(researcher=profile).select_related(
                "patient__user", "patient__patientprofile", "conversation"
            )
            requests_data = []

            for req in sent_requests:
                # The patient's name only if they chose to share it (sharing.py).
                card = patient_card(req.patient, req)
                requests_data.append(
                    {
                        "id": req.id,
                        "type": "sent",
                        "patient_name": card["displayName"],
                        "patient_id": req.patient.id,
                        "patient": card,
                        "message": req.message,
                        "status": req.status,
                        "conversation_id": card["conversationId"],
                        "created_at": req.created_at.isoformat(),
                    }
                )

        elif profile.role == "patient":
            # Get received contact requests
            received_requests = ContactRequest.objects.filter(patient=profile).select_related(
                "researcher__user", "conversation"
            )
            requests_data = []

            for req in received_requests:
                requests_data.append(
                    {
                        "id": req.id,
                        "type": "received",
                        "researcher_name": f"{req.researcher.user.first_name} {req.researcher.user.last_name}",
                        "researcher_id": req.researcher.id,
                        "message": req.message,
                        "status": req.status,
                        "shared_fields": req.shared_fields,
                        "conversation_id": (
                            req.conversation.id if hasattr(req, "conversation") else None
                        ),
                        "created_at": req.created_at.isoformat(),
                    }
                )
        else:
            return JsonResponse({"success": False, "message": "Invalid user role"}, status=400)

        return JsonResponse({"success": True, "contact_requests": requests_data})

    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)


@require_auth
# PUT is the documented method; POST is accepted too because the frontend sent
# POST until Jan 2027 and got 405, so every "Accept" silently failed.
@require_http_methods(["PUT", "POST"])
def api_respond_contact_request(request, request_id):
    """API endpoint for patients to respond to contact requests"""
    try:
        data = json.loads(request.body)
        profile = request.user.profile

        if profile.role != "patient":
            return JsonResponse(
                {"success": False, "message": "Only patients can respond to contact requests"},
                status=403,
            )

        try:
            contact_request = ContactRequest.objects.get(id=request_id, patient=profile)
        except ContactRequest.DoesNotExist:
            return JsonResponse(
                {"success": False, "message": "Contact request not found"}, status=404
            )

        if contact_request.status != "pending":
            return JsonResponse(
                {"success": False, "message": "Contact request has already been responded to"},
                status=400,
            )

        response = data.get("response")  # 'accept' or 'decline'
        if response not in ["accept", "decline"]:
            return JsonResponse(
                {"success": False, "message": 'Invalid response. Must be "accept" or "decline"'},
                status=400,
            )

        conversation_id = None
        if response == "accept":
            # The patient decides what this researcher may see (sharing.py).
            fields, error = clean_shared_fields(data.get("shared_fields"))
            if error:
                return JsonResponse({"success": False, "message": error}, status=400)
            with transaction.atomic():
                contact_request.status = "accepted"
                contact_request.shared_fields = fields
                contact_request.save()
                # Accepting is what opens the private chat; before this the
                # researcher has no way to message the patient.
                conversation, _ = Conversation.objects.get_or_create(
                    contact_request=contact_request,
                    defaults={
                        "patient": contact_request.patient,
                        "researcher": contact_request.researcher,
                    },
                )
            conversation_id = conversation.id
        else:
            contact_request.status = "declined"
            contact_request.shared_fields = []
            contact_request.save()

        return JsonResponse(
            {
                "success": True,
                "message": f"Contact request {response}ed successfully",
                "contact_request": {
                    "id": contact_request.id,
                    "status": contact_request.status,
                    "shared_fields": contact_request.shared_fields,
                    "conversation_id": conversation_id,
                    "updated_at": contact_request.updated_at.isoformat(),
                },
            }
        )

    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    except Exception as e:
        return JsonResponse({"success": False, "message": _safe_error_message(e)}, status=500)
