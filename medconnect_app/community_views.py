"""Community membership and moderation.

These are the pieces a private group needs to actually be private: a join
queue, moderators who can approve or reject it, a member list, and the ability
to remove someone or pin a post.

Authorisation rule throughout: `community.can_moderate(profile)` — the creator
or an explicit moderator. Never trust a flag sent by the client.
"""

import json

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .api_views import require_auth
from .audit import record_access
from .models import Community, CommunityMembership, CommunityPost


def _profile(request):
    return getattr(request.user, "profile", None)


def _member_json(m):
    user = m.member.user
    return {
        "id": str(m.id),
        "profileId": str(m.member_id),
        "name": user.get_full_name() or user.username,
        "role": m.member.role,
        "isModerator": m.is_moderator,
        "status": m.status,
        "joinedAt": m.joined_at.isoformat(),
        "joinMessage": m.join_message,
    }


@require_auth
@require_http_methods(["GET"])
def api_community_members(request, community_id):
    """Approved members. Private groups only reveal this to their members —
    the membership list of a cancer support group is itself sensitive."""
    try:
        community = Community.objects.get(id=community_id)
    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)

    profile = _profile(request)
    if not community.can_view_posts(profile):
        return JsonResponse(
            {"success": False, "message": "Join this community to see its members"}, status=403
        )

    members = (
        community.members.filter(status="active")
        .select_related("member__user")
        .order_by("-is_moderator", "joined_at")
    )
    return JsonResponse(
        {
            "success": True,
            "members": [_member_json(m) for m in members],
            "canModerate": community.can_moderate(profile),
        }
    )


@require_auth
@require_http_methods(["GET"])
def api_community_join_requests(request, community_id):
    """The moderator queue."""
    try:
        community = Community.objects.get(id=community_id)
    except Community.DoesNotExist:
        return JsonResponse({"success": False, "message": "Community not found"}, status=404)

    if not community.can_moderate(_profile(request)):
        return JsonResponse({"success": False, "message": "Moderators only"}, status=403)

    pending = (
        community.members.filter(status="pending")
        .select_related("member__user")
        .order_by("joined_at")
    )
    return JsonResponse({"success": True, "requests": [_member_json(m) for m in pending]})


@require_auth
@require_http_methods(["POST"])
def api_respond_join_request(request, community_id, membership_id):
    """Approve or reject a pending request."""
    try:
        data = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON data"}, status=400)

    decision = data.get("decision")
    if decision not in ("approve", "reject"):
        return JsonResponse(
            {"success": False, "message": 'decision must be "approve" or "reject"'}, status=400
        )

    try:
        community = Community.objects.get(id=community_id)
        membership = CommunityMembership.objects.select_related("member").get(
            id=membership_id, community=community
        )
    except (Community.DoesNotExist, CommunityMembership.DoesNotExist):
        return JsonResponse({"success": False, "message": "Request not found"}, status=404)

    moderator = _profile(request)
    if not community.can_moderate(moderator):
        return JsonResponse({"success": False, "message": "Moderators only"}, status=403)

    if membership.status != "pending":
        return JsonResponse(
            {"success": False, "message": "That request has already been decided"}, status=400
        )

    if decision == "approve":
        membership.status = "active"
        membership.decided_at = timezone.now()
        membership.decided_by = moderator
        membership.save(update_fields=["status", "decided_at", "decided_by"])
        message = "Request approved"
    else:
        # Delete rather than ban: a rejection should not permanently bar
        # someone who may simply have applied to the wrong group.
        membership.delete()
        message = "Request rejected"

    record_access(
        request,
        action=f"join_{decision}",
        resource="community",
        resource_id=community.id,
        subject_id=membership.member_id,
    )
    return JsonResponse({"success": True, "message": message})


@require_auth
@require_http_methods(["DELETE"])
def api_remove_member(request, community_id, membership_id):
    """Remove someone from the group. Sets 'banned' so they can't re-join."""
    try:
        community = Community.objects.get(id=community_id)
        membership = CommunityMembership.objects.get(id=membership_id, community=community)
    except (Community.DoesNotExist, CommunityMembership.DoesNotExist):
        return JsonResponse({"success": False, "message": "Member not found"}, status=404)

    moderator = _profile(request)
    if not community.can_moderate(moderator):
        return JsonResponse({"success": False, "message": "Moderators only"}, status=403)

    if membership.member_id == community.created_by_id:
        return JsonResponse(
            {"success": False, "message": "The community creator cannot be removed"}, status=400
        )

    membership.status = "banned"
    membership.decided_at = timezone.now()
    membership.decided_by = moderator
    membership.is_moderator = False
    membership.save(update_fields=["status", "decided_at", "decided_by", "is_moderator"])

    record_access(
        request,
        action="member_removed",
        resource="community",
        resource_id=community.id,
        subject_id=membership.member_id,
    )
    return JsonResponse({"success": True, "message": "Member removed"})


@require_auth
@require_http_methods(["POST"])
def api_toggle_moderator(request, community_id, membership_id):
    """Promote or demote a member. Creator only — moderators must not be able
    to promote each other, which is how a group gets taken over."""
    try:
        community = Community.objects.get(id=community_id)
        membership = CommunityMembership.objects.get(id=membership_id, community=community)
    except (Community.DoesNotExist, CommunityMembership.DoesNotExist):
        return JsonResponse({"success": False, "message": "Member not found"}, status=404)

    profile = _profile(request)
    if profile is None or community.created_by_id != profile.id:
        return JsonResponse(
            {"success": False, "message": "Only the community creator can change moderators"},
            status=403,
        )

    if membership.status != "active":
        return JsonResponse(
            {"success": False, "message": "Only approved members can be moderators"}, status=400
        )

    membership.is_moderator = not membership.is_moderator
    membership.save(update_fields=["is_moderator"])
    return JsonResponse(
        {
            "success": True,
            "isModerator": membership.is_moderator,
            "message": "Moderator added" if membership.is_moderator else "Moderator removed",
        }
    )


@require_auth
@require_http_methods(["POST"])
def api_toggle_pin(request, post_id):
    """Pin or unpin a post. Pinned posts sort above the feed."""
    try:
        post = CommunityPost.objects.select_related("community").get(id=post_id)
    except CommunityPost.DoesNotExist:
        return JsonResponse({"success": False, "message": "Post not found"}, status=404)

    if not post.community.can_moderate(_profile(request)):
        return JsonResponse({"success": False, "message": "Moderators only"}, status=403)

    post.is_pinned = not post.is_pinned
    post.save(update_fields=["is_pinned"])
    return JsonResponse(
        {
            "success": True,
            "isPinned": post.is_pinned,
            "message": "Post pinned" if post.is_pinned else "Post unpinned",
        }
    )


@require_auth
@require_http_methods(["DELETE"])
def api_moderate_delete_post(request, post_id):
    """Moderator removal of someone else's post.

    Separate from the author's own delete endpoint so the two permissions stay
    distinct — and so removals by a moderator are audited.
    """
    try:
        post = CommunityPost.objects.select_related("community").get(id=post_id)
    except CommunityPost.DoesNotExist:
        return JsonResponse({"success": False, "message": "Post not found"}, status=404)

    profile = _profile(request)
    if not post.community.can_moderate(profile):
        return JsonResponse({"success": False, "message": "Moderators only"}, status=403)

    with transaction.atomic():
        author_id = post.author_id
        community_id = post.community_id
        post.delete()

    record_access(
        request,
        action="post_removed",
        resource="community_post",
        resource_id=post_id,
        subject_id=author_id,
        extra={"community_id": community_id},
    )
    return JsonResponse({"success": True, "message": "Post removed"})


@require_auth
@require_http_methods(["GET"])
def api_my_community_feed(request):
    """A single feed across every group the user belongs to.

    Without this, someone in five groups has to open each one to see whether
    anything happened — which is why nobody returns to a group product.
    """
    profile = _profile(request)
    if profile is None:
        return JsonResponse({"success": False, "message": "Profile not found"}, status=400)

    community_ids = CommunityMembership.objects.filter(member=profile, status="active").values_list(
        "community_id", flat=True
    )

    posts = (
        CommunityPost.objects.filter(community_id__in=list(community_ids))
        .select_related("community", "author__user")
        .order_by("-created_at")[:30]
    )

    return JsonResponse(
        {
            "success": True,
            "posts": [
                {
                    "id": p.id,
                    "communityId": str(p.community_id),
                    "communityName": p.community.name,
                    "author_name": p.author.user.get_full_name() or p.author.user.username,
                    "author_type": p.author.role,
                    "content": p.content,
                    "likes": p.like_count,
                    "comment_count": p.comment_count,
                    "is_pinned": p.is_pinned,
                    "created_at": p.created_at.isoformat(),
                }
                for p in posts
            ],
        }
    )
