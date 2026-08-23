"""Password reset.

Previously the "Forgot Password?" button in LoginPage was `disabled` with the
title "Showcase only. Functionality coming soon." — so an account whose password
was forgotten was permanently unrecoverable. On a live service that means real
people locked out of their own medical records with no path back.

Design notes
------------
* Tokens come from Django's `PasswordResetTokenGenerator`. They are signed, not
  stored, and self-invalidate when the user's password hash or `last_login`
  changes — so a token cannot be replayed after use.
* The request endpoint ALWAYS reports success, whether or not the address is
  registered. Saying "no account with that email" would let anyone test whether
  a person uses a cancer-research platform, which is a medical inference about
  an identifiable individual.
* Reset attempts are throttled per email + IP, because an unthrottled endpoint
  that sends mail is also a way to spam someone's inbox.
"""

import json
import time

from django.conf import settings
from django.contrib.auth import get_user_model, update_session_auth_hash
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core.cache import cache
from django.core.mail import send_mail
from django.http import JsonResponse
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.views.decorators.http import require_http_methods

from .api_views import normalize_email, require_auth, validate_credentials
from .audit import record_access

User = get_user_model()
token_generator = PasswordResetTokenGenerator()

RESET_MAX_REQUESTS = 5
RESET_WINDOW_SECONDS = 900  # 15 minutes


def _throttle_key(email, request):
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    ip = forwarded.split(",")[0].strip() if forwarded else request.META.get("REMOTE_ADDR", "")
    return f"pwreset:{email}:{ip}"


@require_http_methods(["POST"])
def api_password_reset_request(request):
    """Send a reset link. Always reports success — see module docstring."""
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)

    email = normalize_email(data.get("email"))
    generic = JsonResponse(
        {
            "success": True,
            "message": "If that email is registered, a reset link is on its way.",
        }
    )

    if not email:
        return generic

    key = _throttle_key(email, request)
    count, _ = cache.get(key) or (0, 0)
    if count >= RESET_MAX_REQUESTS:
        # Same generic body, so throttling doesn't reveal registration either.
        return generic
    cache.set(key, (count + 1, time.time()), RESET_WINDOW_SECONDS)

    user = User.objects.filter(email__iexact=email, is_active=True).order_by("id").first()
    if not user:
        return generic

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = token_generator.make_token(user)
    base = getattr(settings, "FRONTEND_BASE_URL", "http://localhost:5173").rstrip("/")
    link = f"{base}/reset-password?uid={uid}&token={token}"

    send_mail(
        subject="Reset your MedConnect password",
        message=(
            f"Hello {user.first_name or user.username},\n\n"
            f"Use the link below to choose a new password. It expires in "
            f"{settings.PASSWORD_RESET_TIMEOUT // 3600} hours and can only be used once.\n\n"
            f"{link}\n\n"
            f"If you didn't ask to reset your password, you can ignore this email — "
            f"your current password still works.\n"
        ),
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@medconnect.local"),
        recipient_list=[user.email],
        # Never 500 on a mail-server problem: it would turn "email is down"
        # into "the site is broken", and would also leak that the account exists.
        fail_silently=True,
    )

    record_access(request, action="password_reset_request", resource="account", resource_id=user.pk)
    return generic


@require_http_methods(["POST"])
def api_password_reset_confirm(request):
    """Complete a reset using the uid + token from the emailed link."""
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)

    uidb64 = data.get("uid") or ""
    token = data.get("token") or ""
    new_password = data.get("password") or ""

    invalid = JsonResponse(
        {
            "success": False,
            "message": "This reset link is invalid or has expired. Request a new one.",
        },
        status=400,
    )

    try:
        uid = force_str(urlsafe_base64_decode(uidb64))
        user = User.objects.get(pk=uid)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return invalid

    if not token_generator.check_token(user, token):
        return invalid

    # Run the same password rules as registration, and pass `user` so a password
    # that echoes their own name or email is rejected.
    error = validate_credentials(user.email or "placeholder@example.com", new_password, user=user)
    if error:
        return JsonResponse({"success": False, "message": error}, status=400)

    user.set_password(new_password)
    user.save()

    record_access(request, action="password_reset_confirm", resource="account", resource_id=user.pk)

    # Changing the hash invalidates the token for any further use.
    return JsonResponse(
        {
            "success": True,
            "message": "Your password has been updated. You can sign in now.",
        }
    )


@require_auth
@require_http_methods(["POST"])
def api_change_password(request):
    """Change your own password while signed in. Requires the current one."""
    try:
        data = json.loads(request.body)
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)

    current = data.get("current_password") or ""
    new_password = data.get("new_password") or ""

    if not request.user.check_password(current):
        return JsonResponse(
            {"success": False, "message": "Your current password is incorrect"}, status=403
        )

    error = validate_credentials(
        request.user.email or "placeholder@example.com", new_password, user=request.user
    )
    if error:
        return JsonResponse({"success": False, "message": error}, status=400)

    request.user.set_password(new_password)
    request.user.save()
    # Without this, changing your password logs you out of your own session.
    update_session_auth_hash(request, request.user)

    record_access(
        request, action="password_change", resource="account", resource_id=request.user.pk
    )

    return JsonResponse({"success": True, "message": "Password updated"})
