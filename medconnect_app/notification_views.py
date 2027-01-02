"""Unified notifications.

The bell read exactly one source — ContactRequest — so a community moderator
with five people waiting to join saw an empty bell, and a researcher with
pending study applicants saw nothing either. Three separate things in the app
generate "someone is waiting on you" and only one of them was visible.

This aggregates every source into one normalised feed. Adding a fourth source
later means adding a block here, not teaching the bell about another endpoint.
"""

from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .api_views import require_auth
from .models import (
    CommunityMembership,
    ContactRequest,
    Conversation,
    Message,
    StudyParticipation,
)
from .sharing import patient_display_name


def _iso(value):
    return value.isoformat() if value else None


@require_auth
@require_http_methods(["GET"])
def api_notifications(request):
    """Everything waiting on this user, newest first.

    `actionable` marks items the user must decide on, as opposed to things
    that merely happened. The bell badge counts only actionable items — a
    badge that includes read-only updates trains people to ignore it.
    """
    profile = getattr(request.user, "profile", None)
    if profile is None:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)

    items = []

    # --- 1. Contact requests -------------------------------------------------
    if profile.role == "patient":
        for r in ContactRequest.objects.filter(patient=profile, status="pending").select_related(
            "researcher__user"
        ):
            name = r.researcher.user.get_full_name() or r.researcher.user.username
            items.append(
                {
                    "id": f"contact-{r.id}",
                    "kind": "contact_request",
                    "title": f"{name} wants to contact you",
                    "body": r.message or "A researcher would like to discuss a study with you.",
                    "actionUrl": "/dashboard#requests",
                    "createdAt": _iso(r.created_at),
                    "actionable": True,
                }
            )
    else:
        # Researchers see the outcome of requests they sent.
        for r in (
            ContactRequest.objects.filter(researcher=profile)
            .exclude(status="pending")
            .select_related("patient__user")
            .order_by("-updated_at")[:10]
        ):
            # Only the name the patient chose to share (sharing.py).
            name = patient_display_name(r.patient, r)
            items.append(
                {
                    "id": f"contact-{r.id}",
                    "kind": "contact_response",
                    "title": f"{name} {r.status} your contact request",
                    "body": (
                        "You can now message them and see what they chose to share."
                        if r.status == "accepted"
                        else "They chose not to share their profile."
                    ),
                    "actionUrl": (
                        f"/messages/{r.conversation.id}"
                        if r.status == "accepted" and hasattr(r, "conversation")
                        else "/search/patients"
                    ),
                    "createdAt": _iso(r.updated_at),
                    "actionable": False,
                }
            )

    # --- 1b. Unread messages -------------------------------------------------
    # One item per conversation with something new from the other person.
    conversations = Conversation.objects.filter(
        **({"patient": profile} if profile.role == "patient" else {"researcher": profile})
    ).select_related("patient__user", "researcher__user", "contact_request")
    for conv in conversations:
        unread = Message.objects.filter(conversation=conv, read_at__isnull=True).exclude(
            sender=profile
        )
        count = unread.count()
        if not count:
            continue
        latest = unread.order_by("-created_at").first()
        other = conv.other_party(profile)
        name = (
            patient_display_name(other, conv.contact_request)
            if other.id == conv.patient_id
            else (other.user.get_full_name() or other.user.username)
        )
        items.append(
            {
                "id": f"message-{conv.id}",
                "kind": "message",
                "title": f"{count} new message{'s' if count > 1 else ''} from {name}",
                "body": latest.body[:120],
                "actionUrl": f"/messages/{conv.id}",
                "createdAt": _iso(latest.created_at),
                "actionable": True,
            }
        )

    # --- 2. Community join requests, for moderators --------------------------
    # The gap that started this: these existed but were invisible.
    moderated_ids = set(
        CommunityMembership.objects.filter(
            member=profile, status="active", is_moderator=True
        ).values_list("community_id", flat=True)
    )
    moderated_ids.update(profile.created_communities.values_list("id", flat=True))

    if moderated_ids:
        for m in (
            CommunityMembership.objects.filter(community_id__in=moderated_ids, status="pending")
            .select_related("community", "member__user")
            .order_by("joined_at")
        ):
            name = m.member.user.get_full_name() or m.member.user.username
            items.append(
                {
                    "id": f"join-{m.id}",
                    "kind": "join_request",
                    "title": f"{name} asked to join {m.community.name}",
                    "body": m.join_message or "No message provided.",
                    "actionUrl": f"/community/{m.community_id}",
                    "createdAt": _iso(m.joined_at),
                    "actionable": True,
                }
            )

    # --- 3. Your own membership decisions ------------------------------------
    for m in (
        CommunityMembership.objects.filter(
            member=profile, status="active", decided_at__isnull=False
        )
        .select_related("community")
        .order_by("-decided_at")[:5]
    ):
        items.append(
            {
                "id": f"approved-{m.id}",
                "kind": "join_approved",
                "title": f"You were approved to join {m.community.name}",
                "body": "You can now read and post in this group.",
                "actionUrl": f"/community/{m.community_id}",
                "createdAt": _iso(m.decided_at),
                "actionable": False,
            }
        )

    # --- 3b. Decisions on YOUR study applications ----------------------------
    # The other half of the loop. A patient who applies to a trial and hears
    # nothing has no way to know whether they are still being considered —
    # which for someone weighing treatment options is the whole point of
    # applying.
    if profile.role == "patient":
        DECISION_COPY = {
            "screening": (
                "Your application is being screened",
                "The research team is checking whether the study suits you. "
                "They may contact you for more information.",
                False,
            ),
            "enrolled": (
                "You have been enrolled",
                "Look out for your first study visit on your dashboard.",
                False,
            ),
            "rejected": (
                "Your application was not successful",
                "This study was not a match. Other studies may still suit you.",
                False,
            ),
            "withdrawn": (
                "You were withdrawn from this study",
                "Contact the research team if this is unexpected.",
                False,
            ),
        }

        for p in (
            StudyParticipation.objects.filter(
                patient=profile, decided_at__isnull=False, status__in=DECISION_COPY.keys()
            )
            .select_related("study")
            .order_by("-decided_at")[:10]
        ):
            title, body, actionable = DECISION_COPY[p.status]
            items.append(
                {
                    "id": f"decision-{p.id}",
                    "kind": "study_decision",
                    "title": f"{title} — {p.study.title}",
                    "body": body,
                    "actionUrl": "/dashboard",
                    "createdAt": _iso(p.decided_at),
                    "actionable": actionable,
                }
            )

    # --- 4. Study applicants, for researchers --------------------------------
    if profile.role == "researcher":
        for p in (
            StudyParticipation.objects.filter(study__created_by=profile, status="applied")
            .select_related("study", "patient__user")
            .order_by("applied_date")[:15]
        ):
            name = p.patient.user.get_full_name() or p.patient.user.username
            items.append(
                {
                    "id": f"applicant-{p.id}",
                    "kind": "study_applicant",
                    "title": f"{name} applied to {p.study.title}",
                    "body": "Review the application and decide whether to screen them.",
                    "actionUrl": "/dashboard#applicants",
                    "createdAt": _iso(p.applied_date),
                    "actionable": True,
                }
            )

    # Actionable first, then newest. Something needing a decision outranks a
    # notice about something that already happened, regardless of age.
    items.sort(key=lambda i: (i["actionable"] is False, -_sort_key(i["createdAt"])))

    return JsonResponse(
        {
            "success": True,
            "notifications": items[:50],
            "actionableCount": sum(1 for i in items if i["actionable"]),
        }
    )


def _sort_key(iso_string):
    """Numeric key for reverse-chronological sorting; missing dates sort last."""
    if not iso_string:
        return 0
    from datetime import datetime

    try:
        return datetime.fromisoformat(iso_string).timestamp()
    except ValueError:
        return 0
