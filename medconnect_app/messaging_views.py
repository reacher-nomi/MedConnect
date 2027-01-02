"""Private messages between a patient and a researcher.

A Conversation only exists after the patient accepted the researcher's
contact request, so nobody can message a patient who has not agreed to it.
Only the two participants can read or write; anyone else gets 404, so the
response does not even reveal that the conversation exists.

Researchers reading a thread is access to patient-provided information, so
it is written to the audit log like any other patient-data access.
"""

import json

from django.db.models import Count, Max, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .api_views import require_auth
from .audit import record_access
from .models import ContactRequest, Conversation, Message
from .sharing import clean_shared_fields, patient_card

# How many messages one request returns. The thread loads the newest page
# and the client asks for more with ?before=<id>.
PAGE_SIZE = 50


def _profile(request):
    return getattr(request.user, "profile", None)


def _get_conversation(profile, conversation_id):
    """The conversation if `profile` takes part in it, else None (caller returns 404)."""
    conv = (
        Conversation.objects.select_related(
            "patient__user",
            "patient__patientprofile",
            "researcher__user",
            "researcher__researcherprofile",
            "contact_request",
        )
        .filter(id=conversation_id)
        .first()
    )
    if conv is None or not conv.has_participant(profile):
        return None
    return conv


def _not_found():
    return JsonResponse({"success": False, "message": "Conversation not found"}, status=404)


def _other_party_summary(conv, profile):
    """Who you are talking to, limited to what you are allowed to see."""
    if profile.id == conv.researcher_id:
        card = patient_card(conv.patient, conv.contact_request)
        return {"role": "patient", "name": card["displayName"], "patient": card}
    r = conv.researcher
    rp = getattr(r, "researcherprofile", None)
    return {
        "role": "researcher",
        "name": r.user.get_full_name() or r.user.username,
        "title": rp.title if rp else "",
        "institution": rp.institution if rp else "",
        "specialization": rp.specialization if rp else "",
    }


def _message_json(msg, profile):
    return {
        "id": msg.id,
        "body": msg.body,
        "mine": msg.sender_id == profile.id,
        "createdAt": msg.created_at.isoformat(),
        "readAt": msg.read_at.isoformat() if msg.read_at else None,
    }


def _conversation_json(conv, profile, unread=0, last=None):
    return {
        "id": conv.id,
        "with": _other_party_summary(conv, profile),
        "closed": conv.closed_at is not None,
        "closedAt": conv.closed_at.isoformat() if conv.closed_at else None,
        "unread": unread,
        "lastMessage": _message_json(last, profile) if last else None,
        "createdAt": conv.created_at.isoformat(),
        # The patient sees what they share and can change it (sharing endpoint).
        "sharedFields": (
            conv.contact_request.shared_fields if profile.id == conv.patient_id else None
        ),
        "contactRequestId": conv.contact_request_id,
    }


@require_auth
@require_http_methods(["GET"])
def api_conversations(request):
    """The caller's conversations, most recent activity first, with unread counts."""
    profile = _profile(request)
    if profile is None:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)

    conversations = (
        Conversation.objects.filter(Q(patient=profile) | Q(researcher=profile))
        .select_related(
            "patient__user",
            "patient__patientprofile",
            "researcher__user",
            "researcher__researcherprofile",
            "contact_request",
        )
        .annotate(
            last_at=Max("messages__created_at"),
            unread=Count(
                "messages",
                filter=Q(messages__read_at__isnull=True) & ~Q(messages__sender=profile),
            ),
        )
        .order_by("-last_at", "-created_at")
    )

    data = []
    for conv in conversations:
        last = conv.messages.order_by("-created_at", "-id").first()
        data.append(_conversation_json(conv, profile, unread=conv.unread, last=last))
    return JsonResponse({"success": True, "conversations": data})


@require_auth
@require_http_methods(["GET", "POST"])
def api_conversation_messages(request, conversation_id):
    """GET: the newest messages (older pages via ?before=<id>). POST: send one."""
    profile = _profile(request)
    conv = _get_conversation(profile, conversation_id)
    if conv is None:
        return _not_found()

    if request.method == "POST":
        if conv.closed_at is not None:
            return JsonResponse(
                {"success": False, "message": "This conversation was closed."}, status=400
            )
        try:
            data = json.loads(request.body or b"{}")
        except json.JSONDecodeError:
            return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
        body = (data.get("body") or "").strip()
        if not body:
            return JsonResponse({"success": False, "message": "Message is empty."}, status=400)
        if len(body) > Message.MAX_LENGTH:
            return JsonResponse(
                {
                    "success": False,
                    "message": f"Messages can be at most {Message.MAX_LENGTH} characters.",
                },
                status=400,
            )
        msg = Message.objects.create(conversation=conv, sender=profile, body=body)
        return JsonResponse({"success": True, "message": _message_json(msg, profile)})

    # GET
    qs = conv.messages.all()
    before = request.GET.get("before")
    if before and before.isdigit():
        qs = qs.filter(id__lt=int(before))
    page = list(qs.order_by("-created_at", "-id")[: PAGE_SIZE + 1])
    has_more = len(page) > PAGE_SIZE
    page = list(reversed(page[:PAGE_SIZE]))

    # Opening the thread marks the other person's messages as read.
    now = timezone.now()
    conv.messages.filter(read_at__isnull=True).exclude(sender=profile).update(read_at=now)

    if profile.id == conv.researcher_id:
        record_access(
            request,
            action="view",
            resource="conversation",
            resource_id=conv.id,
            subject_id=conv.patient_id,
        )

    return JsonResponse(
        {
            "success": True,
            "conversation": _conversation_json(conv, profile),
            "messages": [_message_json(m, profile) for m in page],
            "hasMore": has_more,
        }
    )


@require_auth
@require_http_methods(["POST"])
def api_close_conversation(request, conversation_id):
    """Either participant can end the chat. Messages stay readable."""
    profile = _profile(request)
    conv = _get_conversation(profile, conversation_id)
    if conv is None:
        return _not_found()
    if conv.closed_at is None:
        conv.closed_at = timezone.now()
        conv.closed_by = profile
        conv.save(update_fields=["closed_at", "closed_by"])
    return JsonResponse({"success": True, "conversation": _conversation_json(conv, profile)})


@require_auth
@require_http_methods(["PUT"])
def api_update_sharing(request, request_id):
    """The patient changes which details this researcher may see. Takes effect at once."""
    profile = _profile(request)
    req = ContactRequest.objects.filter(id=request_id, patient=profile).first()
    if req is None:
        return JsonResponse({"success": False, "message": "Contact request not found"}, status=404)
    if req.status != "accepted":
        return JsonResponse(
            {"success": False, "message": "You can only share details after accepting."},
            status=400,
        )
    try:
        data = json.loads(request.body or b"{}")
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)
    fields, error = clean_shared_fields(data.get("shared_fields"))
    if error:
        return JsonResponse({"success": False, "message": error}, status=400)
    req.shared_fields = fields
    req.save(update_fields=["shared_fields", "updated_at"])
    return JsonResponse({"success": True, "shared_fields": fields})


@require_auth
@require_http_methods(["GET"])
def api_shareable_fields(request):
    """The list the patient ticks from, with labels, so the UI never hard-codes it."""
    return JsonResponse(
        {
            "success": True,
            "fields": [
                {"key": k, "label": v} for k, v in ContactRequest.SHAREABLE_FIELDS.items()
            ],
        }
    )

