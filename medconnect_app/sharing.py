"""What a researcher may see about a patient. One rule, used everywhere.

Before a patient accepts a contact request, a researcher sees only a
de-identified summary: an age range, gender and the condition they searched
for. After accepting, the patient ticks exactly which extra details to share
(ContactRequest.shared_fields) and can change that at any time. Every endpoint
that shows patient data to a researcher (search, contact requests,
notifications, conversations) goes through patient_card() or
patient_display_name(), so there is no second place where the rule could be
forgotten.
"""

from datetime import date

from .models import ContactRequest


def age_band(date_of_birth):
    """'40-49' instead of an exact age, so a date of birth cannot be narrowed down."""
    if not date_of_birth:
        return None
    today = date.today()
    age = (
        today.year
        - date_of_birth.year
        - ((today.month, today.day) < (date_of_birth.month, date_of_birth.day))
    )
    low = (age // 10) * 10
    return f"{low}-{low + 9}"


def exact_age(date_of_birth):
    today = date.today()
    return (
        today.year
        - date_of_birth.year
        - ((today.month, today.day) < (date_of_birth.month, date_of_birth.day))
    )


def pseudonym(profile):
    """Stable label for a patient whose name is not shared."""
    return f"Patient P-{profile.id:04d}"


def shared(contact_request):
    """The set of shared keys, or an empty set if nothing was agreed."""
    if contact_request is None or contact_request.status != "accepted":
        return set()
    return set(contact_request.shared_fields or []) & set(ContactRequest.SHAREABLE_FIELDS)


def patient_display_name(profile, contact_request):
    if "name" in shared(contact_request):
        return profile.user.get_full_name() or pseudonym(profile)
    return pseudonym(profile)


def clean_shared_fields(value):
    """Validate a list of keys sent by the patient. Returns (keys, error)."""
    if value is None:
        return [], None
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        return None, "shared_fields must be a list of field names"
    unknown = set(value) - set(ContactRequest.SHAREABLE_FIELDS)
    if unknown:
        return None, f"Unknown fields: {', '.join(sorted(unknown))}"
    # Keep the canonical order so the UI lists them consistently.
    return [k for k in ContactRequest.SHAREABLE_FIELDS if k in value], None


def patient_card(profile, contact_request=None):
    """Everything this researcher may see about `profile` (a patient Profile)."""
    pp = getattr(profile, "patientprofile", None)
    keys = shared(contact_request)
    card = {
        "id": profile.id,
        "displayName": patient_display_name(profile, contact_request),
        "ageRange": age_band(pp.date_of_birth) if pp else None,
        "gender": pp.gender if pp else None,
        "condition": pp.cancer_type if pp else None,
        "contactStatus": contact_request.status if contact_request else "none",
        "contactRequestId": contact_request.id if contact_request else None,
        "conversationId": None,
        "shared": {},
    }
    if contact_request is not None and contact_request.status == "accepted":
        conversation = getattr(contact_request, "conversation", None)
        card["conversationId"] = conversation.id if conversation else None
    if not pp:
        return card

    details = {}
    if "exact_age" in keys and pp.date_of_birth:
        details["age"] = exact_age(pp.date_of_birth)
    if "medical_conditions" in keys:
        details["medicalConditions"] = pp.medical_conditions
    if "allergies" in keys:
        details["allergies"] = pp.allergies
    if "family_history" in keys:
        details["familyHistory"] = pp.family_history
    if "body" in keys:
        details["bloodType"] = pp.blood_type
        details["heightCm"] = float(pp.height) if pp.height is not None else None
        details["weightKg"] = float(pp.weight) if pp.weight is not None else None
    if "email" in keys:
        details["email"] = profile.user.email
    if "phone" in keys:
        details["phone"] = pp.phone_number
    card["shared"] = details
    return card
