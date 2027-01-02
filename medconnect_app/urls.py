from django.urls import path

from . import (
    api_views,
    community_views,
    gdpr_views,
    health_views,
    messaging_views,
    notification_views,
    password_views,
    researcher_views,
)

app_name = "medconnect_app"

# Django is a pure JSON API. The server-rendered template routes (home, login,
# logout, patient_register, researcher_register, dashboard) were removed along
# with views.py, forms.py and templates/ — they duplicated screens the React SPA
# already implements, which meant two code paths for every auth operation.
# The SPA owns all user-facing routing now; see src/App.tsx.

urlpatterns = [
    # API endpoints
    # Must be called before the first unsafe request so Django issues a
    # csrftoken cookie the SPA can read.
    path("api/csrf/", api_views.api_csrf, name="api_csrf"),
    # Used by the CD pipeline's smoke tests and by the hosting platform's health
    # check: reports database reachability and the running commit SHA.
    path("api/health/", health_views.api_health, name="api_health"),
    path("api/login/", api_views.api_login, name="api_login"),
    # --- Password reset. Without these, a forgotten password locks a patient
    # out of their own medical records permanently.
    path(
        "api/password-reset/",
        password_views.api_password_reset_request,
        name="api_password_reset_request",
    ),
    path(
        "api/password-reset/confirm/",
        password_views.api_password_reset_confirm,
        name="api_password_reset_confirm",
    ),
    path("api/password/change/", password_views.api_change_password, name="api_change_password"),
    # --- GDPR data-subject rights (Chapter III). Legal obligations, not features.
    path("api/me/export/", gdpr_views.api_export_my_data, name="api_export_my_data"),
    path("api/me/access-log/", gdpr_views.api_my_access_log, name="api_my_access_log"),
    path("api/me/delete/", gdpr_views.api_delete_my_account, name="api_delete_my_account"),
    path("api/register/patient/", api_views.api_register_patient, name="api_register_patient"),
    path(
        "api/register/researcher/",
        api_views.api_register_researcher,
        name="api_register_researcher",
    ),
    path("api/logout/", api_views.api_logout, name="api_logout"),
    path("api/user/", api_views.api_user_info, name="api_user_info"),
    # One feed across contact requests, community join requests and study
    # applicants — the bell previously only knew about the first.
    path("api/notifications/", notification_views.api_notifications, name="api_notifications"),
    # REMOVED: api/debug/users/ — it returned every username, email and role
    # in the system to unauthenticated callers.
    # Search API endpoints
    path("api/search/patients/", api_views.api_search_patients, name="api_search_patients"),
    path(
        "api/search/researchers/", api_views.api_search_researchers, name="api_search_researchers"
    ),
    # Profile API endpoints
    path("api/profile/", api_views.api_profile, name="api_profile"),
    path("api/profile/update/", api_views.api_update_profile, name="api_update_profile"),
    path(
        "api/profile/upload-picture/",
        api_views.api_upload_profile_picture,
        name="api_upload_profile_picture",
    ),
    path(
        "api/profile/delete-picture/",
        api_views.api_delete_profile_picture,
        name="api_delete_profile_picture",
    ),
    # EHR API endpoints
    path("api/medical-records/", api_views.api_medical_records, name="api_medical_records"),
    path(
        "api/medical-records/create/",
        api_views.api_create_medical_record,
        name="api_create_medical_record",
    ),
    path(
        "api/medical-records/<int:record_id>/delete/",
        api_views.api_delete_medical_record,
        name="api_delete_medical_record",
    ),
    path("api/vital-signs/", api_views.api_vital_signs, name="api_vital_signs"),
    path(
        "api/vital-signs/create/", api_views.api_create_vital_signs, name="api_create_vital_signs"
    ),
    path("api/medications/", api_views.api_medications, name="api_medications"),
    path("api/medications/create/", api_views.api_create_medication, name="api_create_medication"),
    path("api/immunizations/", api_views.api_immunizations, name="api_immunizations"),
    path(
        "api/immunizations/create/",
        api_views.api_create_immunization,
        name="api_create_immunization",
    ),
    path("api/allergies/", api_views.api_allergies, name="api_allergies"),
    path("api/allergies/create/", api_views.api_create_allergy, name="api_create_allergy"),
    # Appointment API endpoints
    path("api/appointments/", api_views.api_appointments, name="api_appointments"),
    path(
        "api/appointments/create/", api_views.api_create_appointment, name="api_create_appointment"
    ),
    path(
        "api/appointments/<int:appointment_id>/update/",
        api_views.api_update_appointment,
        name="api_update_appointment",
    ),
    path(
        "api/appointments/<int:appointment_id>/delete/",
        api_views.api_delete_appointment,
        name="api_delete_appointment",
    ),
    # Research Study API endpoints
    path("api/studies/", api_views.api_studies, name="api_studies"),
    path("api/studies/<int:study_id>/", api_views.api_study_detail, name="api_study_detail"),
    path("api/studies/<int:study_id>/update/", api_views.api_update_study, name="api_update_study"),
    path("api/studies/create/", api_views.api_create_study, name="api_create_study"),
    path("api/studies/<int:study_id>/apply/", api_views.api_apply_study, name="api_apply_study"),
    path(
        "api/studies/<int:study_id>/applicants/",
        api_views.api_study_applicants,
        name="api_study_applicants",
    ),
    path(
        "api/participations/<int:participation_id>/status/",
        api_views.api_update_applicant_status,
        name="api_update_applicant_status",
    ),
    path("api/user/studies/", api_views.api_user_studies, name="api_user_studies"),
    # One request for the whole researcher dashboard instead of N+1 per study.
    path(
        "api/researcher/overview/",
        researcher_views.api_researcher_overview,
        name="api_researcher_overview",
    ),
    # Community API endpoints
    path("api/communities/", api_views.api_communities, name="api_communities"),
    path("api/communities/create/", api_views.api_create_community, name="api_create_community"),
    path(
        "api/communities/<int:community_id>/",
        api_views.api_community_detail,
        name="api_community_detail",
    ),
    path(
        "api/communities/<int:community_id>/join/",
        api_views.api_join_community,
        name="api_join_community",
    ),
    path(
        "api/communities/<int:community_id>/leave/",
        api_views.api_leave_community,
        name="api_leave_community",
    ),
    path(
        "api/communities/<int:community_id>/posts/",
        api_views.api_community_posts,
        name="api_community_posts",
    ),
    path(
        "api/communities/<int:community_id>/posts/create/",
        api_views.api_create_post,
        name="api_create_post",
    ),
    path("api/user/communities/", api_views.api_user_communities, name="api_user_communities"),
    # --- Community membership + moderation -----------------------------------
    path("api/feed/", community_views.api_my_community_feed, name="api_my_community_feed"),
    path(
        "api/communities/<int:community_id>/members/",
        community_views.api_community_members,
        name="api_community_members",
    ),
    path(
        "api/communities/<int:community_id>/requests/",
        community_views.api_community_join_requests,
        name="api_community_join_requests",
    ),
    path(
        "api/communities/<int:community_id>/requests/<int:membership_id>/",
        community_views.api_respond_join_request,
        name="api_respond_join_request",
    ),
    path(
        "api/communities/<int:community_id>/members/<int:membership_id>/remove/",
        community_views.api_remove_member,
        name="api_remove_member",
    ),
    path(
        "api/communities/<int:community_id>/members/<int:membership_id>/moderator/",
        community_views.api_toggle_moderator,
        name="api_toggle_moderator",
    ),
    path("api/posts/<int:post_id>/pin/", community_views.api_toggle_pin, name="api_toggle_pin"),
    path(
        "api/posts/<int:post_id>/moderate-delete/",
        community_views.api_moderate_delete_post,
        name="api_moderate_delete_post",
    ),
    # Study documents
    path(
        "api/studies/<int:study_id>/documents/",
        api_views.api_study_documents,
        name="api_study_documents",
    ),
    path(
        "api/documents/<int:document_id>/delete/",
        api_views.api_delete_study_document,
        name="api_delete_study_document",
    ),
    # Study appointments (researcher)
    path(
        "api/studies/<int:study_id>/appointments/",
        api_views.api_study_appointments,
        name="api_study_appointments",
    ),
    path(
        "api/studies/<int:study_id>/appointments/create/",
        api_views.api_create_study_appointment,
        name="api_create_study_appointment",
    ),
    # Post interaction API endpoints
    path("api/posts/<int:post_id>/update/", api_views.api_update_post, name="api_update_post"),
    path("api/posts/<int:post_id>/delete/", api_views.api_delete_post, name="api_delete_post"),
    path("api/posts/<int:post_id>/like/", api_views.api_like_post, name="api_like_post"),
    path("api/posts/<int:post_id>/unlike/", api_views.api_unlike_post, name="api_unlike_post"),
    path("api/posts/<int:post_id>/comments/", api_views.api_add_comment, name="api_add_comment"),
    # Contact Request API endpoints
    path(
        "api/contact-request/<int:patient_id>/",
        api_views.api_send_contact_request,
        name="api_send_contact_request",
    ),
    path("api/contact-requests/", api_views.api_contact_requests, name="api_contact_requests"),
    path(
        "api/contact-request/<int:request_id>/respond/",
        api_views.api_respond_contact_request,
        name="api_respond_contact_request",
    ),
    # Sharing choices and private messages (messaging_views.py)
    path(
        "api/contact-request/<int:request_id>/sharing/",
        messaging_views.api_update_sharing,
        name="api_update_sharing",
    ),
    path(
        "api/sharing/fields/",
        messaging_views.api_shareable_fields,
        name="api_shareable_fields",
    ),
    path("api/conversations/", messaging_views.api_conversations, name="api_conversations"),
    path(
        "api/conversations/<int:conversation_id>/messages/",
        messaging_views.api_conversation_messages,
        name="api_conversation_messages",
    ),
    path(
        "api/conversations/<int:conversation_id>/close/",
        messaging_views.api_close_conversation,
        name="api_close_conversation",
    ),
]
