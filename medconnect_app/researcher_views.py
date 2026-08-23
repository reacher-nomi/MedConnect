"""Researcher workspace endpoints.

The researcher side had no equivalent of "what needs me today". Reviewing
applicants meant opening each study one at a time, and the UI surfaced the
result as a toast reading "3 applicants for this study" — the core recruitment
workflow was effectively missing.
"""

from django.db.models import Count, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .api_views import require_auth
from .audit import record_access
from .models import Appointment, ResearchStudy, StudyParticipation


def _researcher(request):
    profile = getattr(request.user, "profile", None)
    if profile is None or profile.role != "researcher":
        return None
    return profile


@require_auth
@require_http_methods(["GET"])
def api_researcher_overview(request):
    """Everything the researcher dashboard needs, in one request.

    Deliberately one endpoint rather than N+1 per-study calls: a researcher
    with eight studies would otherwise fire nine requests just to render a
    summary.
    """
    profile = _researcher(request)
    if profile is None:
        return JsonResponse(
            {"success": False, "message": "Only researchers can view this"}, status=403
        )

    studies = (
        ResearchStudy.objects.filter(created_by=profile)
        .annotate(
            pending_count=Count("participants", filter=Q(participants__status="applied")),
            screening_count=Count("participants", filter=Q(participants__status="screening")),
            enrolled_count=Count("participants", filter=Q(participants__status="enrolled")),
        )
        .order_by("-created_at")
    )

    studies_data = []
    for s in studies:
        target = s.estimated_enrollment or 0
        studies_data.append(
            {
                "id": str(s.id),
                "title": s.title,
                "status": s.status,
                "phase": s.phase,
                "location": s.location,
                "target": target,
                "enrolled": s.enrolled_count,
                "pending": s.pending_count,
                "screening": s.screening_count,
                # Percentage toward the recruitment target — the number a
                # researcher is actually judged on.
                "progress": round((s.enrolled_count / target) * 100) if target else 0,
                "startDate": s.start_date.isoformat() if s.start_date else None,
                "endDate": (
                    s.estimated_completion_date.isoformat() if s.estimated_completion_date else None
                ),
            }
        )

    # Applicants awaiting a decision, across every study this person owns.
    pending = (
        StudyParticipation.objects.filter(
            study__created_by=profile, status__in=["applied", "screening"]
        )
        .select_related("study", "patient__user", "patient")
        .order_by("applied_date")[:25]
    )

    applicants = []
    for p in pending:
        patient_profile = getattr(p.patient, "patientprofile", None)
        applicants.append(
            {
                "id": str(p.id),
                "studyId": str(p.study_id),
                "studyTitle": p.study.title,
                "patientName": p.patient.user.get_full_name() or p.patient.user.username,
                "status": p.status,
                "appliedDate": p.applied_date.isoformat(),
                "condition": getattr(patient_profile, "cancer_type", "") or "",
            }
        )

    if applicants:
        # Names of real patients are being revealed here.
        record_access(
            request, action="view", resource="applicant_queue", extra={"count": len(applicants)}
        )

    upcoming = (
        Appointment.objects.filter(study__created_by=profile, appointment_date__gte=timezone.now())
        .exclude(status="cancelled")
        .select_related("study", "patient__user")
        .order_by("appointment_date")[:5]
    )

    return JsonResponse(
        {
            "success": True,
            "studies": studies_data,
            "applicants": applicants,
            "appointments": [
                {
                    "id": str(a.id),
                    "studyTitle": a.study.title if a.study else None,
                    "patientName": a.patient.user.get_full_name() or a.patient.user.username,
                    "when": a.appointment_date.isoformat(),
                    "location": a.address,
                }
                for a in upcoming
            ],
            "totals": {
                "studies": len(studies_data),
                "recruiting": sum(1 for s in studies_data if s["status"] == "recruiting"),
                "enrolled": sum(s["enrolled"] for s in studies_data),
                "awaitingDecision": len(applicants),
            },
        }
    )
