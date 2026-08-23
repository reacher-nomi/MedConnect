"""Repair communities whose creator has no membership row.

`api_create_community` was not atomic: it created the Community, then created
the creator's CommunityMembership as a second statement. If that second insert
failed — which it did for anyone who created a group before migration 0012 was
applied, because the `status` column did not yet exist — the Community was
still committed.

The result: a group whose own creator was not a member, so they saw
"Request to join" on a community they had just created, and could not post in
it or reach the moderator queue.

This backfills the missing rows and promotes existing creator memberships to
moderator. It is idempotent and safe to re-run.
"""

from django.db import migrations


def repair(apps, schema_editor):
    Community = apps.get_model("medconnect_app", "Community")
    CommunityMembership = apps.get_model("medconnect_app", "CommunityMembership")

    created = promoted = 0

    for community in Community.objects.select_related("created_by").all():
        if community.created_by_id is None:
            continue

        membership, was_created = CommunityMembership.objects.get_or_create(
            community=community,
            member_id=community.created_by_id,
            defaults={"is_moderator": True, "status": "active"},
        )

        if was_created:
            created += 1
        else:
            # The row existed but may be pending or non-moderator — a creator
            # should always be both.
            changed = []
            if membership.status != "active":
                membership.status = "active"
                changed.append("status")
            if not membership.is_moderator:
                membership.is_moderator = True
                changed.append("is_moderator")
            if changed:
                membership.save(update_fields=changed)
                promoted += 1

        # Keep the M2M in sync with the membership flag.
        community.moderators.add(community.created_by_id)

    if created or promoted:
        print(f"\n  repaired creator memberships: {created} created, {promoted} promoted")


def noop(apps, schema_editor):
    """Deliberately irreversible — removing a creator's membership on rollback
    would recreate the very bug this fixes."""


class Migration(migrations.Migration):

    dependencies = [
        ("medconnect_app", "0012_alter_communitypost_options_and_more"),
    ]

    operations = [
        migrations.RunPython(repair, noop),
    ]
