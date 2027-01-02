"""Data-subject rights endpoints (GDPR Chapter III).

These are legal obligations with deadlines, not features:

  Art. 15  Right of access        -> GET  /api/me/export/      (see own data)
  Art. 20  Right to portability   -> GET  /api/me/export/      (machine-readable)
  Art. 17  Right to erasure       -> POST /api/me/delete/      ("right to be forgotten")
  Art. 5(2) Accountability        -> GET  /api/me/access-log/  (who saw my data)

You must respond to a request within one month (Art. 12(3)). Having these as
endpoints means the answer is "click the button" rather than a manual database
export under time pressure.
"""

import json

from django.contrib.auth import logout
from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .api_views import require_auth
from .audit import record_access
from .models import (
    AccessLog,
    Allergy,
    Appointment,
    CommunityPost,
    ContactRequest,
    Immunization,
    MedicalRecord,
    Medication,
    Message,
    PatientProfile,
    PostComment,
    ResearcherProfile,
    StudyParticipation,
    VitalSigns,
)


@require_auth
@require_http_methods(["GET"])
def api_export_my_data(request):
    """Art. 15 + 20: everything we hold about the requesting user, as JSON."""
    profile = request.user.profile

    def rows(qs, *fields):
        return [{f: _serialise(getattr(obj, f)) for f in fields} for obj in qs]

    data = {
        "exported_at": _now_iso(),
        "account": {
            "username": request.user.username,
            "email": request.user.email,
            "first_name": request.user.first_name,
            "last_name": request.user.last_name,
            "date_joined": _serialise(request.user.date_joined),
            "last_login": _serialise(request.user.last_login),
        },
        "profile": {
            "role": profile.role,
            "bio": profile.bio,
            "address": profile.address,
            "emergency_contact_name": profile.emergency_contact_name,
            "emergency_contact_phone": profile.emergency_contact_phone,
            "emergency_contact_relationship": profile.emergency_contact_relationship,
            "consented_at": _serialise(profile.consented_at),
            "consent_version": profile.consent_version,
        },
    }

    if profile.role == "patient":
        pp = PatientProfile.objects.filter(profile=profile).first()
        if pp:
            data["patient_profile"] = {
                "date_of_birth": _serialise(pp.date_of_birth),
                "gender": pp.gender,
                "cancer_type": pp.cancer_type,
                "phone_number": pp.phone_number,
                "blood_type": pp.blood_type,
                "height": _serialise(pp.height),
                "weight": _serialise(pp.weight),
                "allergies": pp.allergies,
                "medical_conditions": pp.medical_conditions,
                "family_history": pp.family_history,
                "insurance_provider": pp.insurance_provider,
                "insurance_number": pp.insurance_number,
            }
        data["medical_records"] = rows(
            MedicalRecord.objects.filter(patient=profile),
            "record_type",
            "title",
            "description",
            "date",
            "provider",
            "notes",
            "created_at",
        )
        data["vital_signs"] = rows(
            VitalSigns.objects.filter(patient=profile),
            "date",
            "blood_pressure_systolic",
            "blood_pressure_diastolic",
            "heart_rate",
            "temperature",
            "respiratory_rate",
            "oxygen_saturation",
            "weight",
            "height",
            "notes",
        )
        data["medications"] = rows(
            Medication.objects.filter(patient=profile),
            "name",
            "dosage",
            "frequency",
            "start_date",
            "end_date",
            "prescribed_by",
            "status",
            "side_effects",
            "notes",
        )
        data["immunizations"] = rows(
            Immunization.objects.filter(patient=profile),
            "vaccine_name",
            "date_administered",
            "next_due_date",
            "administered_by",
            "notes",
        )
        data["allergy_records"] = rows(
            Allergy.objects.filter(patient=profile),
            "allergen",
            "reaction",
            "severity",
            "onset_date",
            "notes",
        )
        data["appointments"] = rows(
            Appointment.objects.filter(patient=profile),
            "doctor_name",
            "doctor_specialization",
            "appointment_date",
            "address",
            "reason",
            "notes",
            "status",
        )
        data["study_participations"] = [
            {
                "study": p.study.title,
                "status": p.status,
                "applied_date": _serialise(p.applied_date),
                "notes": p.notes,
            }
            for p in StudyParticipation.objects.select_related("study").filter(patient=profile)
        ]
    else:
        rp = ResearcherProfile.objects.filter(profile=profile).first()
        if rp:
            data["researcher_profile"] = {
                "title": rp.title,
                "institution": rp.institution,
                "specialization": rp.specialization,
                "phone_number": rp.phone_number,
                "license_number": rp.license_number,
                "years_of_experience": rp.years_of_experience,
                "education": rp.education,
                "certifications": rp.certifications,
            }

    data["community_posts"] = rows(
        CommunityPost.objects.filter(author=profile), "content", "created_at"
    )
    data["comments"] = rows(PostComment.objects.filter(author=profile), "content", "created_at")
    data["contact_requests_sent"] = rows(
        ContactRequest.objects.filter(researcher=profile), "message", "status", "created_at"
    )
    data["contact_requests_received"] = rows(
        ContactRequest.objects.filter(patient=profile),
        "message",
        "status",
        "shared_fields",
        "created_at",
    )
    # Every message in the user's conversations, theirs and the other side's:
    # both are personal data of this user under Art. 15.
    data["messages"] = [
        {
            "conversation_id": m.conversation_id,
            "from_me": m.sender_id == profile.id,
            "body": m.body,
            "sent_at": m.created_at.isoformat(),
        }
        for m in Message.objects.filter(
            Q(conversation__patient=profile) | Q(conversation__researcher=profile)
        ).order_by("conversation_id", "created_at")
    ]

    record_access(request, action="export", resource="own_data", subject_id=profile.id)

    response = JsonResponse({"success": True, "data": data})
    response["Content-Disposition"] = 'attachment; filename="medconnect-my-data.json"'
    return response


@require_auth
@require_http_methods(["GET"])
def api_my_access_log(request):
    """Art. 5(2)/15: who has accessed this user's data."""
    profile = request.user.profile
    entries = AccessLog.objects.filter(subject=profile).select_related("actor")[:500]
    return JsonResponse(
        {
            "success": True,
            "entries": [
                {
                    "when": _serialise(e.created_at),
                    "action": e.action,
                    "resource": e.resource,
                    # Show WHO, not their contact details.
                    "by": (
                        (e.actor.get_full_name() or e.actor.username) if e.actor else "deleted user"
                    ),
                }
                for e in entries
            ],
        }
    )


@require_auth
@require_http_methods(["POST"])
def api_delete_my_account(request):
    """Art. 17: right to erasure.

    Requires the account password in the body — deletion is irreversible and
    must not be triggerable by a stray click or a CSRF-adjacent bug.

    Deleting the User cascades to Profile and everything hanging off it
    (records, vitals, medications, appointments, posts). The AccessLog rows
    survive by design: they use SET_NULL, so the record that *someone* accessed
    this data remains for accountability while ceasing to identify the subject.
    """
    try:
        body = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"success": False, "message": "Invalid JSON"}, status=400)

    password = body.get("password") or ""
    if not request.user.check_password(password):
        return JsonResponse({"success": False, "message": "Password is incorrect"}, status=403)

    if body.get("confirm") != "DELETE":
        return JsonResponse(
            {
                "success": False,
                "message": 'Send {"confirm": "DELETE"} to confirm irreversible deletion',
            },
            status=400,
        )

    user = request.user
    profile = user.profile

    record_access(request, action="delete", resource="account", subject_id=profile.id)

    with transaction.atomic():
        logout(request)
        user.delete()  # cascades to Profile and all owned clinical records

    return JsonResponse({"success": True, "message": "Account and associated data deleted"})


# ----------------------------------------------------------------- helpers


def _now_iso():
    from django.utils import timezone

    return timezone.now().isoformat()


def _serialise(value):
    """Make Decimals, dates and datetimes JSON-safe."""
    from datetime import date, datetime
    from decimal import Decimal

    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value
