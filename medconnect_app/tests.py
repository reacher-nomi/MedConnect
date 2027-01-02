"""Tests for the security-critical paths.

Deliberately focused: these cover the things that, if they silently broke,
would expose patient data or let anyone act as anyone else. Feature behaviour
is not covered here — correctness of a like button is not what keeps you up at
night on a health platform.

Run with:
    python manage.py test medconnect_app
"""

import json
import os
import re
import shutil
import tempfile
from datetime import timedelta
from pathlib import Path

from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .models import (
    AccessLog,
    Allergy,
    Appointment,
    Community,
    CommunityMembership,
    CommunityPost,
    Immunization,
    PostComment,
    PostLike,
    Profile,
    ResearchStudy,
    StudyParticipation,
)


def register(client, email, role, password="CorrectHorse9"):
    body = {
        "email": email,
        "password": password,
        "first_name": "Test",
        "last_name": "User",
        "phone_number": "+4912345",
    }
    if role == "patient":
        body.update({"date_of_birth": "1999-01-01", "gender": "male", "cancer_type": "lymphoma"})
        path = "/api/register/patient/"
    else:
        body.update({"title": "Dr", "institution": "DIT", "specialization": "oncology"})
        path = "/api/register/researcher/"
    return client.post(path, data=json.dumps(body), content_type="application/json")


class AuthenticationTests(TestCase):
    def test_anonymous_cannot_read_any_patient_data(self):
        """Every data endpoint must reject anonymous callers."""
        c = Client()
        for path in [
            "/api/user/",
            "/api/profile/",
            "/api/medical-records/",
            "/api/vital-signs/",
            "/api/medications/",
            "/api/immunizations/",
            "/api/allergies/",
            "/api/appointments/",
            "/api/search/patients/",
            "/api/contact-requests/",
            "/api/me/export/",
            "/api/me/access-log/",
        ]:
            with self.subTest(path=path):
                self.assertEqual(c.get(path).status_code, 401)

    def test_debug_users_endpoint_is_gone(self):
        """It leaked every username and email to anonymous callers."""
        self.assertEqual(Client().get("/api/debug/users/").status_code, 404)

    def test_logout_actually_ends_the_server_session(self):
        c = Client()
        register(c, "p@example.com", "patient")
        self.assertEqual(c.get("/api/user/").status_code, 200)
        c.post("/api/logout/")
        self.assertEqual(c.get("/api/user/").status_code, 401, "session survived logout")

    def test_logout_then_login_as_a_different_role(self):
        """Regression: logging out and back in as another role.

        The server side always worked; the frontend's logout called
        queryClient.clear(), which removes the session query and causes its
        mounted observer to refetch /api/user/ — restoring the user it had
        just cleared. This pins the server behaviour the UI depends on.
        """
        c = Client(enforce_csrf_checks=True)
        c.get("/api/csrf/")

        def post(path, body=None):
            kw = {"HTTP_X_CSRFTOKEN": c.cookies["csrftoken"].value}
            if body is not None:
                kw.update(data=json.dumps(body), content_type="application/json")
            return c.post(path, **kw)

        register(Client(), "pat@test.de", "patient")
        register(Client(), "res@test.de", "researcher")

        self.assertEqual(
            post(
                "/api/login/", {"username_or_email": "pat@test.de", "password": "CorrectHorse9"}
            ).status_code,
            200,
        )
        self.assertEqual(json.loads(c.get("/api/user/").content)["user"]["role"], "patient")

        self.assertEqual(post("/api/logout/").status_code, 200)
        # The session cookie must actually be cleared, not merely ignored.
        self.assertEqual(c.cookies["sessionid"].value, "")
        self.assertEqual(c.get("/api/user/").status_code, 401)

        c.get("/api/csrf/")
        self.assertEqual(
            post(
                "/api/login/", {"username_or_email": "res@test.de", "password": "CorrectHorse9"}
            ).status_code,
            200,
        )
        self.assertEqual(json.loads(c.get("/api/user/").content)["user"]["role"], "researcher")

    def test_logged_out_client_cannot_reach_patient_data(self):
        c = Client()
        register(c, "p@test.de", "patient")
        c.post("/api/logout/")
        for path in ["/api/profile/", "/api/medical-records/", "/api/appointments/"]:
            with self.subTest(path=path):
                self.assertEqual(c.get(path).status_code, 401)

    def test_username_is_generated_server_side_and_is_unique(self):
        c1, c2 = Client(), Client()
        register(c1, "nouman@example.com", "patient")
        register(c2, "nouman@example.org", "researcher")
        self.assertEqual(User.objects.get(email="nouman@example.com").username, "nouman")
        self.assertEqual(User.objects.get(email="nouman@example.org").username, "nouman2")


class CsrfTests(TestCase):
    """CSRF must be enforced, since auth is cookie-based."""

    def test_unsafe_request_without_token_is_rejected(self):
        c = Client(enforce_csrf_checks=True)
        r = c.post(
            "/api/login/",
            data=json.dumps({"username_or_email": "x", "password": "y"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 403)

    def test_csrf_endpoint_issues_a_js_readable_cookie(self):
        c = Client(enforce_csrf_checks=True)
        r = c.get("/api/csrf/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("csrftoken", c.cookies)
        self.assertFalse(
            c.cookies["csrftoken"]["httponly"], "SPA cannot read an HttpOnly CSRF cookie"
        )

    def test_full_flow_with_token_succeeds(self):
        c = Client(enforce_csrf_checks=True)
        c.get("/api/csrf/")
        token = c.cookies["csrftoken"].value
        r = c.post(
            "/api/register/patient/",
            data=json.dumps(
                {
                    "email": "a@example.com",
                    "password": "CorrectHorse9",
                    "first_name": "A",
                    "last_name": "B",
                    "date_of_birth": "1999-01-01",
                    "gender": "m",
                    "cancer_type": "x",
                    "phone_number": "+49",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(r.status_code, 200)


class SignupValidationTests(TestCase):
    """Regression: AUTH_PASSWORD_VALIDATORS are configured but Django does not
    apply them automatically — create_user() hashes whatever it is given. The
    API bypassed forms, so '123456' was an acceptable password."""

    def _register(self, email, password):
        return Client().post(
            "/api/register/patient/",
            data=json.dumps(
                {
                    "email": email,
                    "password": password,
                    "first_name": "A",
                    "last_name": "B",
                    "date_of_birth": "1990-01-01",
                    "gender": "m",
                    "cancer_type": "x",
                    "phone_number": "+49",
                }
            ),
            content_type="application/json",
        )

    def test_weak_passwords_are_rejected(self):
        for password in ["123456", "password", "abc", "12345678"]:
            with self.subTest(password=password):
                self.assertEqual(self._register(f"{password}@test.de", password).status_code, 400)
        self.assertEqual(User.objects.count(), 0)

    def test_invalid_email_is_rejected(self):
        self.assertEqual(self._register("not-an-email", "CorrectHorse9").status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_email_is_stored_normalised(self):
        self._register("Anna.Weber@Test.DE", "CorrectHorse9")
        self.assertEqual(User.objects.get().email, "anna.weber@test.de")

    def test_duplicate_email_differing_only_by_case_is_rejected(self):
        self._register("anna@test.de", "CorrectHorse9")
        self.assertEqual(self._register("ANNA@TEST.DE", "CorrectHorse9").status_code, 400)
        self.assertEqual(User.objects.count(), 1)


class LoginTests(TestCase):
    def setUp(self):
        # Rate-limit counters live in the cache, which persists across test
        # methods. Without this, one test's failed logins lock out the next.
        cache.clear()
        register(Client(), "anna@test.de", "patient")

    def _login(self, identifier, password="CorrectHorse9"):
        return Client().post(
            "/api/login/",
            data=json.dumps({"username_or_email": identifier, "password": password}),
            content_type="application/json",
        )

    def test_email_login_is_case_insensitive_and_trimmed(self):
        for variant in ["anna@test.de", "ANNA@TEST.DE", "  Anna@Test.de  "]:
            with self.subTest(variant=variant):
                self.assertEqual(self._login(variant).status_code, 200)

    def test_failure_message_does_not_reveal_whether_the_account_exists(self):
        known = self._login("anna@test.de", "wrong")
        unknown = self._login("ghost@test.de", "wrong")
        self.assertEqual(
            json.loads(known.content)["message"], json.loads(unknown.content)["message"]
        )

    def test_repeated_failures_are_rate_limited(self):
        c = Client()
        codes = []
        for i in range(12):
            r = c.post(
                "/api/login/",
                data=json.dumps({"username_or_email": "anna@test.de", "password": f"wrong{i}"}),
                content_type="application/json",
            )
            codes.append(r.status_code)
        self.assertIn(429, codes, "login is not rate limited — unlimited guessing")


class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()  # reset-request throttle also lives in the cache
        self.c = Client()
        register(self.c, "anna@test.de", "patient")
        mail.outbox.clear()

    def _request(self, email):
        return Client().post(
            "/api/password-reset/",
            data=json.dumps({"email": email}),
            content_type="application/json",
        )

    def _link_parts(self):
        link = re.search(r"http\S+", mail.outbox[0].body).group()
        return (re.search(r"uid=([^&]+)", link).group(1), re.search(r"token=(\S+)", link).group(1))

    def _confirm(self, uid, token, password):
        return Client().post(
            "/api/password-reset/confirm/",
            data=json.dumps({"uid": uid, "token": token, "password": password}),
            content_type="application/json",
        )

    def test_request_sends_mail_for_a_registered_address(self):
        self.assertEqual(self._request("anna@test.de").status_code, 200)
        self.assertEqual(len(mail.outbox), 1)

    def test_unregistered_address_gets_an_identical_response_and_no_mail(self):
        known = self._request("anna@test.de")
        mail.outbox.clear()
        unknown = self._request("ghost@test.de")
        self.assertEqual(
            json.loads(known.content)["message"], json.loads(unknown.content)["message"]
        )
        self.assertEqual(len(mail.outbox), 0)

    def test_reset_completes_and_rotates_the_password(self):
        self._request("anna@test.de")
        uid, token = self._link_parts()
        self.assertEqual(self._confirm(uid, token, "BrandNewPass7").status_code, 200)

        old = Client().post(
            "/api/login/",
            data=json.dumps({"username_or_email": "anna@test.de", "password": "CorrectHorse9"}),
            content_type="application/json",
        )
        new = Client().post(
            "/api/login/",
            data=json.dumps({"username_or_email": "anna@test.de", "password": "BrandNewPass7"}),
            content_type="application/json",
        )
        self.assertEqual(old.status_code, 401)
        self.assertEqual(new.status_code, 200)

    def test_token_is_single_use(self):
        self._request("anna@test.de")
        uid, token = self._link_parts()
        self._confirm(uid, token, "BrandNewPass7")
        self.assertEqual(self._confirm(uid, token, "AnotherPass9").status_code, 400)

    def test_tampered_token_is_rejected(self):
        self._request("anna@test.de")
        uid, token = self._link_parts()
        self.assertEqual(self._confirm(uid, token[:-3] + "xyz", "BrandNewPass7").status_code, 400)

    def test_weak_new_password_is_rejected(self):
        self._request("anna@test.de")
        uid, token = self._link_parts()
        self.assertEqual(self._confirm(uid, token, "123456").status_code, 400)

    def test_change_password_requires_the_current_one(self):
        wrong = self.c.post(
            "/api/password/change/",
            data=json.dumps({"current_password": "nope", "new_password": "YetAnother8"}),
            content_type="application/json",
        )
        self.assertEqual(wrong.status_code, 403)

        ok = self.c.post(
            "/api/password/change/",
            data=json.dumps({"current_password": "CorrectHorse9", "new_password": "YetAnother8"}),
            content_type="application/json",
        )
        self.assertEqual(ok.status_code, 200)
        # Session must survive the change, or you log yourself out.
        self.assertEqual(self.c.get("/api/user/").status_code, 200)


class RolePermissionTests(TestCase):
    def setUp(self):
        self.patient = Client()
        self.researcher = Client()
        register(self.patient, "p@example.com", "patient")
        register(self.researcher, "r@example.com", "researcher")

    def test_patient_search_requires_researcher_role(self):
        """This endpoint returns cancer type, conditions and allergies."""
        self.assertEqual(Client().get("/api/search/patients/").status_code, 401)
        self.assertEqual(self.patient.get("/api/search/patients/").status_code, 403)
        self.assertEqual(self.researcher.get("/api/search/patients/").status_code, 200)

    def test_researcher_cannot_reach_patient_ehr(self):
        for path in ["/api/medical-records/", "/api/vital-signs/", "/api/medications/"]:
            with self.subTest(path=path):
                self.assertEqual(self.researcher.get(path).status_code, 403)

    def test_patient_cannot_create_a_study(self):
        r = self.patient.post(
            "/api/studies/create/", data=json.dumps({"title": "X"}), content_type="application/json"
        )
        self.assertIn(r.status_code, (403, 400))


_MEDIA_TMP = tempfile.mkdtemp(prefix="medconnect-test-media-")


@override_settings(MEDIA_ROOT=_MEDIA_TMP)
class ProfilePhotoTests(TestCase):
    """The upload endpoint used to accept any file, of any size, of any type.

    `profile.save()` does not run field validators, so ImageField's own image
    check never fired — a .exe renamed to .jpg was stored happily, and /media/
    serves it back to anyone with the URL.

    MEDIA_ROOT is redirected to a temp directory: these tests write real files,
    and they must not land in the developer's media/ folder.
    """

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(_MEDIA_TMP, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        cache.clear()
        self.c = Client()
        register(self.c, "p@example.com", "patient")

    @staticmethod
    def _png(size=(40, 40)):
        from io import BytesIO

        from PIL import Image

        buf = BytesIO()
        Image.new("RGB", size, (10, 120, 120)).save(buf, format="PNG")
        buf.seek(0)
        return SimpleUploadedFile("avatar.png", buf.read(), content_type="image/png")

    def _profile(self):
        return Profile.objects.get(user__email="p@example.com")

    def test_upload_stores_the_photo(self):
        r = self.c.post("/api/profile/upload-picture/", {"profile_picture": self._png()})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(self._profile().profile_picture)

    def test_a_non_image_is_rejected(self):
        """Content-Type is chosen by the client, so it proves nothing."""
        fake = SimpleUploadedFile(
            "avatar.jpg", b"MZ\x90\x00 not an image", content_type="image/jpeg"
        )
        r = self.c.post("/api/profile/upload-picture/", {"profile_picture": fake})
        self.assertEqual(r.status_code, 400)
        self.assertFalse(self._profile().profile_picture)

    def test_an_oversized_file_is_rejected(self):
        big = SimpleUploadedFile("big.png", b"\x00" * (9 * 1024 * 1024), content_type="image/png")
        r = self.c.post("/api/profile/upload-picture/", {"profile_picture": big})
        self.assertEqual(r.status_code, 400)

    def test_delete_removes_the_file_not_just_the_reference(self):
        """GDPR Art. 17: a file still on disk under a guessable URL is not deleted."""
        self.c.post("/api/profile/upload-picture/", {"profile_picture": self._png()})
        path = self._profile().profile_picture.path

        r = self.c.post("/api/profile/delete-picture/")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(self._profile().profile_picture)
        self.assertFalse(os.path.exists(path))

    def test_replacing_a_photo_does_not_leave_the_old_one_behind(self):
        self.c.post("/api/profile/upload-picture/", {"profile_picture": self._png()})
        first = self._profile().profile_picture.path

        self.c.post("/api/profile/upload-picture/", {"profile_picture": self._png((60, 60))})
        self.assertFalse(os.path.exists(first))
        self.assertTrue(os.path.exists(self._profile().profile_picture.path))

    def test_deleting_with_no_photo_is_not_an_error(self):
        self.assertEqual(self.c.post("/api/profile/delete-picture/").status_code, 200)

    def test_photo_endpoints_require_login(self):
        anon = Client()
        self.assertEqual(anon.post("/api/profile/upload-picture/").status_code, 401)
        self.assertEqual(anon.post("/api/profile/delete-picture/").status_code, 401)


class ResearcherDirectoryTests(TestCase):
    """Regression: /api/search/researchers/ 500'd on every single call.

    It counted studies with `ResearchStudy.objects.filter(researcher=...)`, but
    the field is `created_by` — there is no `researcher` field. Django raises
    FieldError, the blanket `except Exception` turned it into a 500, and the
    whole Find Patients page failed. Nothing tested this endpoint, so it shipped
    broken. This test exists so it can't happen twice.
    """

    def setUp(self):
        cache.clear()
        self.me = Client()
        self.other = Client()
        register(self.me, "me@test.de", "researcher")
        register(self.other, "other@test.de", "researcher")

    def test_directory_returns_other_researchers(self):
        r = self.me.get("/api/search/researchers/")
        self.assertEqual(r.status_code, 200)
        names = [x["institution"] for x in json.loads(r.content)["researchers"]]
        self.assertEqual(len(names), 1)  # the other researcher, not me

    def test_you_are_not_in_your_own_results(self):
        emails = [
            x["researcherId"]
            for x in json.loads(self.me.get("/api/search/researchers/").content)["researchers"]
        ]
        my_id = str(json.loads(self.me.get("/api/user/").content)["user"]["id"])
        self.assertNotIn(my_id, emails)

    def test_study_counts_are_reported(self):
        self.other.post(
            "/api/studies/create/",
            data=json.dumps(
                {
                    "title": "Trial A",
                    "description": "d",
                    "phase": "Phase I",
                    "sponsor": "DIT",
                    "location": "Deggendorf",
                    "eligibility_criteria": "x",
                    "primary_endpoint": "y",
                    "estimated_enrollment": 10,
                    "start_date": "2026-01-01",
                    "estimated_completion_date": "2026-12-01",
                    "contact_name": "Dr",
                    "contact_email": "a@b.de",
                    "contact_phone": "+49",
                }
            ),
            content_type="application/json",
        )

        row = json.loads(self.me.get("/api/search/researchers/").content)["researchers"][0]
        self.assertEqual(row["activeStudies"], 1)
        self.assertEqual(row["totalStudies"], 1)

    def test_search_by_specialisation(self):
        hit = self.me.get("/api/search/researchers/?condition=oncology")
        miss = self.me.get("/api/search/researchers/?condition=cardiology")
        self.assertEqual(len(json.loads(hit.content)["researchers"]), 1)
        self.assertEqual(len(json.loads(miss.content)["researchers"]), 0)

    def test_nobody_is_labelled_verified(self):
        """No human checks licence numbers. The UI must never claim otherwise."""
        row = json.loads(self.me.get("/api/search/researchers/").content)["researchers"][0]
        self.assertIn(row["verificationStatus"], ("licence_on_file", "unverified"))

    def test_directory_requires_login(self):
        self.assertEqual(Client().get("/api/search/researchers/").status_code, 401)


class EhrCreateTests(TestCase):
    """Immunizations and allergies previously had no create endpoint at all."""

    def setUp(self):
        self.c = Client()
        register(self.c, "p@example.com", "patient")

    def test_create_immunization(self):
        r = self.c.post(
            "/api/immunizations/create/",
            data=json.dumps(
                {
                    "vaccine_name": "BNT162b2",
                    "date_administered": "2026-01-15",
                    "administered_by": "Dr Meier",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Immunization.objects.count(), 1)

    def test_create_allergy_rejects_invalid_severity(self):
        r = self.c.post(
            "/api/allergies/create/",
            data=json.dumps({"allergen": "Penicillin", "severity": "catastrophic"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Allergy.objects.count(), 0)

    def test_create_allergy(self):
        r = self.c.post(
            "/api/allergies/create/",
            data=json.dumps({"allergen": "Penicillin", "reaction": "Hives", "severity": "severe"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Allergy.objects.get().severity, "severe")


class AppointmentDateTests(TestCase):
    """A patient must not be able to book an appointment in the past (story #15)."""

    def setUp(self):
        self.c = Client()
        register(self.c, "p@example.com", "patient")

    def _book(self, when):
        return self.c.post(
            "/api/appointments/create/",
            data=json.dumps(
                {
                    "doctor_name": "Dr Meier",
                    "address": "Klinikum Passau",
                    "reason": "Follow-up",
                    "appointment_date": when,
                }
            ),
            content_type="application/json",
        )

    def test_rejects_a_date_in_the_past(self):
        yesterday = (timezone.now() - timedelta(days=1)).isoformat()
        r = self._book(yesterday)
        self.assertEqual(r.status_code, 400)
        self.assertIn("past", r.json()["message"])
        self.assertEqual(Appointment.objects.count(), 0)

    def test_rejects_a_past_date_sent_without_a_timezone(self):
        """A date like "2020-05-01T10:00" has no offset; it must give 400, not a 500."""
        r = self._book("2020-05-01T10:00")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Appointment.objects.count(), 0)

    def test_accepts_a_date_in_the_future(self):
        next_week = (timezone.now() + timedelta(days=7)).isoformat()
        r = self._book(next_week)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Appointment.objects.count(), 1)


class ProfileUpdateTests(TestCase):
    def test_phone_number_is_actually_saved(self):
        """Regression: the backend accepted phone_number and silently ignored it."""
        c = Client()
        register(c, "p@example.com", "patient")
        c.put(
            "/api/profile/update/",
            data=json.dumps({"first_name": "N", "last_name": "T", "phone_number": "+49999"}),
            content_type="application/json",
        )
        profile = json.loads(c.get("/api/profile/").content)["profile"]
        self.assertEqual(profile["patient_profile"]["phone_number"], "+49999")


class PostLikeTests(TestCase):
    """Regression: like/unlike assigned to the computed `like_count` property,
    raising AttributeError and returning 500 on a successful like."""

    def setUp(self):
        self.researcher = Client()
        self.patient = Client()
        register(self.researcher, "r@example.com", "researcher")
        register(self.patient, "p@example.com", "patient")
        self.researcher.post(
            "/api/communities/create/",
            data=json.dumps(
                {
                    "name": "Support",
                    "description": "d",
                    "category": "Cancer Support",
                    "is_private": False,
                    "tags": [],
                }
            ),
            content_type="application/json",
        )
        self.cid = json.loads(self.researcher.get("/api/communities/").content)["communities"][0][
            "id"
        ]
        self.patient.post(f"/api/communities/{self.cid}/join/")
        self.patient.post(
            f"/api/communities/{self.cid}/posts/create/",
            data=json.dumps({"content": "Hello"}),
            content_type="application/json",
        )
        self.pid = json.loads(self.patient.get(f"/api/communities/{self.cid}/posts/").content)[
            "posts"
        ][0]["id"]

    def test_like_returns_200_and_increments(self):
        r = self.researcher.post(f"/api/posts/{self.pid}/like/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(json.loads(r.content)["likes"], 1)

    def test_unlike_returns_200_and_decrements(self):
        self.researcher.post(f"/api/posts/{self.pid}/like/")
        r = self.researcher.delete(f"/api/posts/{self.pid}/unlike/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(json.loads(r.content)["likes"], 0)

    def test_double_like_is_rejected(self):
        self.researcher.post(f"/api/posts/{self.pid}/like/")
        self.assertEqual(self.researcher.post(f"/api/posts/{self.pid}/like/").status_code, 400)


class PrivateCommunityTests(TestCase):
    """Regression: `is_private` was stored and rendered as a padlock, but
    nothing enforced it — any user could read a private group's posts and join
    it instantly. Separately, the create endpoint read `isPrivate` while the
    frontend sent `is_private`, so every community was created public."""

    def setUp(self):
        cache.clear()
        self.owner = Client()
        self.member = Client()
        self.outsider = Client()
        register(self.owner, "owner@test.de", "researcher")
        register(self.member, "member@test.de", "patient")
        register(self.outsider, "out@test.de", "patient")

        self.owner.post(
            "/api/communities/create/",
            data=json.dumps(
                {
                    "name": "Private group",
                    "description": "Safe space",
                    "category": "Cancer Support",
                    "is_private": True,
                    "tags": [],
                }
            ),
            content_type="application/json",
        )
        self.cid = json.loads(self.owner.get("/api/communities/").content)["communities"][0]["id"]

    def _join(self, client, message=""):
        return client.post(
            f"/api/communities/{self.cid}/join/",
            data=json.dumps({"message": message}),
            content_type="application/json",
        )

    def test_privacy_flag_is_respected_on_create(self):
        c = json.loads(self.owner.get("/api/communities/").content)["communities"][0]
        self.assertTrue(c["isPrivate"], "is_private was ignored — every group was public")

    def test_non_member_cannot_read_private_posts(self):
        self.assertEqual(self.outsider.get(f"/api/communities/{self.cid}/posts/").status_code, 403)

    def test_non_member_cannot_post(self):
        r = self.outsider.post(
            f"/api/communities/{self.cid}/posts/create/",
            data=json.dumps({"content": "x"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 403)

    def test_joining_a_private_group_needs_approval(self):
        r = self._join(self.member, "Diagnosed last year.")
        self.assertEqual(json.loads(r.content)["status"], "pending")
        # A pending member is not a member.
        self.assertEqual(self.member.get(f"/api/communities/{self.cid}/posts/").status_code, 403)

    def test_moderator_queue_is_moderators_only(self):
        self._join(self.member)
        self.assertEqual(self.member.get(f"/api/communities/{self.cid}/requests/").status_code, 403)
        self.assertEqual(self.owner.get(f"/api/communities/{self.cid}/requests/").status_code, 200)

    def test_approval_grants_access(self):
        self._join(self.member, "Please let me in")
        reqs = json.loads(self.owner.get(f"/api/communities/{self.cid}/requests/").content)[
            "requests"
        ]
        self.assertEqual(reqs[0]["joinMessage"], "Please let me in")

        self.owner.post(
            f"/api/communities/{self.cid}/requests/{reqs[0]['id']}/",
            data=json.dumps({"decision": "approve"}),
            content_type="application/json",
        )
        self.assertEqual(self.member.get(f"/api/communities/{self.cid}/posts/").status_code, 200)

    def test_removed_member_loses_access_and_cannot_rejoin(self):
        self._join(self.member)
        reqs = json.loads(self.owner.get(f"/api/communities/{self.cid}/requests/").content)[
            "requests"
        ]
        self.owner.post(
            f"/api/communities/{self.cid}/requests/{reqs[0]['id']}/",
            data=json.dumps({"decision": "approve"}),
            content_type="application/json",
        )

        # Every test user shares the name "Test User", so identify the target by
        # profile id rather than by name — matching on name silently selected
        # the community creator, whose removal is (correctly) refused.
        member_profile_id = str(Profile.objects.get(user__email="member@test.de").id)
        members = json.loads(self.owner.get(f"/api/communities/{self.cid}/members/").content)[
            "members"
        ]
        target = next(m for m in members if m["profileId"] == member_profile_id)

        r = self.owner.delete(f"/api/communities/{self.cid}/members/{target['id']}/remove/")
        self.assertEqual(r.status_code, 200)

        self.assertEqual(self.member.get(f"/api/communities/{self.cid}/posts/").status_code, 403)
        self.assertEqual(self._join(self.member).status_code, 403)

    def test_community_creator_cannot_be_removed(self):
        owner_profile_id = str(Profile.objects.get(user__email="owner@test.de").id)
        members = json.loads(self.owner.get(f"/api/communities/{self.cid}/members/").content)[
            "members"
        ]
        target = next((m for m in members if m["profileId"] == owner_profile_id), None)
        if target:
            r = self.owner.delete(f"/api/communities/{self.cid}/members/{target['id']}/remove/")
            self.assertEqual(r.status_code, 400)

    def test_member_list_is_members_only(self):
        self.assertEqual(
            self.outsider.get(f"/api/communities/{self.cid}/members/").status_code, 403
        )

    def test_public_group_joins_instantly(self):
        self.owner.post(
            "/api/communities/create/",
            data=json.dumps(
                {
                    "name": "Open",
                    "description": "d",
                    "category": "Research",
                    "is_private": False,
                    "tags": [],
                }
            ),
            content_type="application/json",
        )
        pub = next(
            c
            for c in json.loads(self.owner.get("/api/communities/").content)["communities"]
            if c["name"] == "Open"
        )["id"]
        r = self.outsider.post(
            f"/api/communities/{pub}/join/", data=json.dumps({}), content_type="application/json"
        )
        self.assertEqual(json.loads(r.content)["status"], "active")
        self.assertEqual(self.outsider.get(f"/api/communities/{pub}/posts/").status_code, 200)

    def test_pinning_is_moderators_only(self):
        self._join(self.member)
        reqs = json.loads(self.owner.get(f"/api/communities/{self.cid}/requests/").content)[
            "requests"
        ]
        self.owner.post(
            f"/api/communities/{self.cid}/requests/{reqs[0]['id']}/",
            data=json.dumps({"decision": "approve"}),
            content_type="application/json",
        )
        self.member.post(
            f"/api/communities/{self.cid}/posts/create/",
            data=json.dumps({"content": "hello"}),
            content_type="application/json",
        )
        pid = json.loads(self.member.get(f"/api/communities/{self.cid}/posts/").content)["posts"][
            0
        ]["id"]

        self.assertEqual(self.member.post(f"/api/posts/{pid}/pin/").status_code, 403)
        self.assertEqual(self.owner.post(f"/api/posts/{pid}/pin/").status_code, 200)


class NotificationTests(TestCase):
    """Regression: the bell read only ContactRequest, so a moderator with
    pending community join requests — and a researcher with study applicants —
    saw an empty bell."""

    def setUp(self):
        cache.clear()
        self.mod = Client()
        self.pat = Client()
        register(self.mod, "mod@test.de", "researcher")
        register(self.pat, "pat@test.de", "patient")

        self.mod.post(
            "/api/communities/create/",
            data=json.dumps(
                {
                    "name": "Support",
                    "description": "d",
                    "category": "Cancer Support",
                    "is_private": True,
                    "tags": [],
                }
            ),
            content_type="application/json",
        )
        self.cid = json.loads(self.mod.get("/api/communities/").content)["communities"][0]["id"]

    def _notifications(self, client):
        return json.loads(client.get("/api/notifications/").content)

    def test_moderator_is_notified_of_a_join_request(self):
        self.assertEqual(self._notifications(self.mod)["actionableCount"], 0)

        self.pat.post(
            f"/api/communities/{self.cid}/join/",
            data=json.dumps({"message": "Please let me in"}),
            content_type="application/json",
        )

        feed = self._notifications(self.mod)
        self.assertEqual(feed["actionableCount"], 1)
        item = feed["notifications"][0]
        self.assertEqual(item["kind"], "join_request")
        self.assertIn("asked to join", item["title"])
        self.assertEqual(item["actionUrl"], f"/community/{self.cid}")

    def test_a_non_moderator_does_not_see_the_queue(self):
        self.pat.post(
            f"/api/communities/{self.cid}/join/",
            data=json.dumps({}),
            content_type="application/json",
        )
        other = Client()
        register(other, "other@test.de", "patient")
        self.assertEqual(self._notifications(other)["actionableCount"], 0)

    def test_requester_is_told_when_approved(self):
        self.pat.post(
            f"/api/communities/{self.cid}/join/",
            data=json.dumps({}),
            content_type="application/json",
        )
        reqs = json.loads(self.mod.get(f"/api/communities/{self.cid}/requests/").content)[
            "requests"
        ]
        self.mod.post(
            f"/api/communities/{self.cid}/requests/{reqs[0]['id']}/",
            data=json.dumps({"decision": "approve"}),
            content_type="application/json",
        )

        kinds = [n["kind"] for n in self._notifications(self.pat)["notifications"]]
        self.assertIn("join_approved", kinds)
        # An approval is news, not a decision — it must not inflate the badge.
        self.assertEqual(self._notifications(self.pat)["actionableCount"], 0)

    def test_researcher_is_notified_of_study_applicants(self):
        self.mod.post(
            "/api/studies/create/",
            data=json.dumps(
                {
                    "title": "Trial A",
                    "description": "d",
                    "phase": "Phase II",
                    "sponsor": "S",
                    "location": "Deggendorf",
                    "eligibilityCriteria": "18+",
                    "primaryEndpoint": "PFS",
                    "estimatedEnrollment": 50,
                    "startDate": "2026-01-01",
                    "estimatedCompletionDate": "2027-01-01",
                    "contactName": "C",
                    "contactEmail": "c@test.de",
                    "contactPhone": "+49",
                }
            ),
            content_type="application/json",
        )
        sid = json.loads(self.pat.get("/api/studies/").content)["studies"][0]["id"]
        self.pat.post(f"/api/studies/{sid}/apply/")

        kinds = [n["kind"] for n in self._notifications(self.mod)["notifications"]]
        self.assertIn("study_applicant", kinds)

    def _seed_study_application(self):
        self.mod.post(
            "/api/studies/create/",
            data=json.dumps(
                {
                    "title": "Trial A",
                    "description": "d",
                    "phase": "Phase II",
                    "sponsor": "S",
                    "location": "Deggendorf",
                    "eligibilityCriteria": "18+",
                    "primaryEndpoint": "PFS",
                    "estimatedEnrollment": 50,
                    "startDate": "2026-01-01",
                    "estimatedCompletionDate": "2027-01-01",
                    "contactName": "C",
                    "contactEmail": "c@test.de",
                    "contactPhone": "+49",
                }
            ),
            content_type="application/json",
        )
        sid = json.loads(self.pat.get("/api/studies/").content)["studies"][0]["id"]
        self.pat.post(f"/api/studies/{sid}/apply/")
        return json.loads(self.mod.get(f"/api/studies/{sid}/applicants/").content)["applicants"][0][
            "id"
        ]

    def _decide(self, participation_id, action):
        return self.mod.post(
            f"/api/participations/{participation_id}/status/",
            data=json.dumps({"action": action}),
            content_type="application/json",
        )

    def test_patient_is_told_when_their_application_is_screened(self):
        pid = self._seed_study_application()
        # Nothing until the researcher acts.
        self.assertEqual(len(self._notifications(self.pat)["notifications"]), 0)

        self._decide(pid, "approve")
        items = self._notifications(self.pat)["notifications"]
        self.assertEqual(items[0]["kind"], "study_decision")
        self.assertIn("being screened", items[0]["title"])

    def test_patient_is_told_when_enrolled(self):
        pid = self._seed_study_application()
        self._decide(pid, "approve")
        self._decide(pid, "enroll")
        titles = [n["title"] for n in self._notifications(self.pat)["notifications"]]
        self.assertTrue(any("enrolled" in t for t in titles), titles)

    def test_patient_is_told_when_rejected(self):
        pid = self._seed_study_application()
        self._decide(pid, "reject")
        titles = [n["title"] for n in self._notifications(self.pat)["notifications"]]
        self.assertTrue(any("not successful" in t for t in titles), titles)

    def test_a_decision_is_news_not_a_task(self):
        """Outcomes appear in the list but must not inflate the bell badge."""
        pid = self._seed_study_application()
        self._decide(pid, "approve")
        feed = self._notifications(self.pat)
        self.assertGreater(len(feed["notifications"]), 0)
        self.assertEqual(feed["actionableCount"], 0)

    def test_notifications_require_authentication(self):
        self.assertEqual(Client().get("/api/notifications/").status_code, 401)


class GdprTests(TestCase):
    def setUp(self):
        self.c = Client()
        register(self.c, "p@example.com", "patient")

    def test_consent_is_recorded_at_registration(self):
        profile = Profile.objects.get(user__email="p@example.com")
        self.assertIsNotNone(profile.consented_at)
        self.assertTrue(profile.consent_version)

    def test_export_returns_the_users_own_data(self):
        r = self.c.get("/api/me/export/")
        self.assertEqual(r.status_code, 200)
        data = json.loads(r.content)["data"]
        self.assertEqual(data["account"]["email"], "p@example.com")
        self.assertIn("medical_records", data)
        self.assertIn("attachment", r["Content-Disposition"])

    def test_deletion_requires_password_and_confirmation(self):
        self.assertEqual(
            self.c.post(
                "/api/me/delete/",
                data=json.dumps({"confirm": "DELETE"}),
                content_type="application/json",
            ).status_code,
            403,
            "deletion succeeded without the password",
        )
        self.assertEqual(
            self.c.post(
                "/api/me/delete/",
                data=json.dumps({"password": "CorrectHorse9"}),
                content_type="application/json",
            ).status_code,
            400,
            "deletion succeeded without explicit confirmation",
        )
        self.assertTrue(User.objects.filter(email="p@example.com").exists())

    def test_deletion_removes_the_account(self):
        r = self.c.post(
            "/api/me/delete/",
            data=json.dumps({"password": "CorrectHorse9", "confirm": "DELETE"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertFalse(User.objects.filter(email="p@example.com").exists())

    def test_patient_search_is_audited(self):
        researcher = Client()
        register(researcher, "r@example.com", "researcher")
        before = AccessLog.objects.filter(action="search").count()
        researcher.get("/api/search/patients/?condition=lymphoma")
        self.assertEqual(AccessLog.objects.filter(action="search").count(), before + 1)

    def test_audit_log_never_stores_clinical_values(self):
        researcher = Client()
        register(researcher, "r@example.com", "researcher")
        researcher.get("/api/search/patients/?condition=lymphoma")
        entry = AccessLog.objects.filter(action="search").first()
        # Filters are context; results must never be logged.
        self.assertNotIn("patients", entry.context)
        self.assertNotIn("results", entry.context)


class AuditLogInjectionTests(TestCase):
    """A header value with line breaks must not create fake audit lines."""

    def test_forwarded_for_with_newline_stays_on_one_line(self):
        from django.contrib.auth.models import AnonymousUser
        from django.test import RequestFactory

        from .audit import record_access

        request = RequestFactory().get(
            "/", HTTP_X_FORWARDED_FOR="1.2.3.4\nactor=1 action=delete resource=medical_record"
        )
        request.user = AnonymousUser()
        with self.assertLogs("medconnect.audit", level="INFO") as logs:
            record_access(request, action="view", resource="profile", resource_id="7\r\n8")
        line = logs.records[-1].getMessage()
        self.assertNotIn("\n", line)
        self.assertNotIn("\r", line)
        # The forged value is not stored; the real connecting address is.
        self.assertEqual(AccessLog.objects.get().ip_address, "127.0.0.1")


class ClientIpTests(TestCase):
    """The browser controls the start of X-Forwarded-For, so it must not be trusted."""

    def _ip(self, **meta):
        from django.test import RequestFactory

        from .client_ip import client_ip

        return client_ip(RequestFactory().get("/", **meta))

    def test_uses_the_entry_added_by_our_proxy_not_the_forged_one(self):
        # Client sent "6.6.6.6"; nginx appended the address it really saw.
        self.assertEqual(self._ip(HTTP_X_FORWARDED_FOR="6.6.6.6, 203.0.113.9"), "203.0.113.9")

    @override_settings(CLIENT_IP_HEADER="HTTP_TRUE_CLIENT_IP")
    def test_prefers_the_configured_header_on_render(self):
        ip = self._ip(HTTP_TRUE_CLIENT_IP="198.51.100.7", HTTP_X_FORWARDED_FOR="6.6.6.6, 10.0.0.1")
        self.assertEqual(ip, "198.51.100.7")

    def test_falls_back_to_the_socket_address(self):
        self.assertEqual(self._ip(HTTP_X_FORWARDED_FOR="not-an-ip"), "127.0.0.1")


@override_settings(RATELIMIT_ENABLED=True)
class RateLimitTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_sixth_registration_from_one_ip_in_an_hour_is_refused(self):
        statuses = [
            register(Client(), f"user{i}@example.com", "patient").status_code for i in range(6)
        ]
        self.assertEqual(statuses[:5], [200] * 5)
        self.assertEqual(statuses[5], 429)

    def test_refused_response_says_when_to_retry(self):
        for i in range(5):
            register(Client(), f"user{i}@example.com", "patient")
        r = register(Client(), "extra@example.com", "patient")
        self.assertEqual(r.status_code, 429)
        self.assertGreater(int(r["Retry-After"]), 0)

    def test_a_forged_forwarded_for_does_not_reset_the_count(self):
        """Each attempt claims a new IP; the count must still add up."""
        statuses = [
            register(
                Client(HTTP_X_FORWARDED_FOR=f"10.0.0.{i}, 203.0.113.9"),
                f"user{i}@example.com",
                "patient",
            ).status_code
            for i in range(6)
        ]
        self.assertEqual(statuses[5], 429)

    def test_signed_in_users_are_counted_separately(self):
        a, b = Client(), Client()
        register(a, "a@example.com", "patient")
        register(b, "b@example.com", "patient")
        for _ in range(60):
            a.post("/api/appointments/create/", data="{}", content_type="application/json")
        self.assertEqual(
            a.post(
                "/api/appointments/create/", data="{}", content_type="application/json"
            ).status_code,
            429,
        )
        self.assertNotEqual(
            b.post(
                "/api/appointments/create/", data="{}", content_type="application/json"
            ).status_code,
            429,
        )

    def test_health_check_is_never_limited(self):
        c = Client()
        codes = {c.get("/api/health/").status_code for _ in range(350)}
        self.assertNotIn(429, codes)


class ChangedIdTests(TestCase):
    """Guessing or changing an id in the URL or body must not reach other users' data."""

    def setUp(self):
        cache.clear()
        self.owner, self.outsider = Client(), Client()
        register(self.owner, "owner@example.com", "patient")
        register(self.outsider, "outsider@example.com", "patient")
        self.owner_profile = Profile.objects.get(user__email="owner@example.com")
        group = Community.objects.create(
            name="Private group",
            description="Safe space",
            category="Cancer Support",
            is_private=True,
            created_by=self.owner_profile,
        )
        CommunityMembership.objects.create(
            community=group, member=self.owner_profile, status="active", is_moderator=True
        )
        self.post = CommunityPost.objects.create(
            community=group, author=self.owner_profile, content="Only for members"
        )

    def test_non_member_cannot_comment_on_a_private_post(self):
        r = self.outsider.post(
            f"/api/posts/{self.post.id}/comments/",
            data=json.dumps({"content": "hello"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 404)
        self.assertEqual(PostComment.objects.count(), 0)

    def test_non_member_cannot_like_or_unlike_a_private_post(self):
        self.assertEqual(self.outsider.post(f"/api/posts/{self.post.id}/like/").status_code, 404)
        self.assertEqual(
            self.outsider.delete(f"/api/posts/{self.post.id}/unlike/").status_code, 404
        )
        self.assertEqual(PostLike.objects.count(), 0)

    def test_member_can_still_comment_and_like(self):
        r = self.owner.post(
            f"/api/posts/{self.post.id}/comments/",
            data=json.dumps({"content": "hello"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.owner.post(f"/api/posts/{self.post.id}/like/").status_code, 200)


class StudyAppointmentScopeTests(TestCase):
    """A researcher may only book appointments for patients in their own study."""

    def setUp(self):
        cache.clear()
        self.researcher = Client()
        register(self.researcher, "res@example.com", "researcher")
        register(Client(), "in@example.com", "patient")
        register(Client(), "out@example.com", "patient")
        researcher = Profile.objects.get(user__email="res@example.com")
        self.in_study = Profile.objects.get(user__email="in@example.com")
        self.not_in_study = Profile.objects.get(user__email="out@example.com")
        today = timezone.now().date()
        self.study = ResearchStudy.objects.create(
            title="Trial",
            description="d",
            sponsor="DIT",
            location="Pfarrkirchen",
            eligibility_criteria="adults",
            primary_endpoint="safety",
            estimated_enrollment=10,
            start_date=today,
            estimated_completion_date=today + timedelta(days=90),
            contact_name="Dr Res",
            contact_email="res@example.com",
            contact_phone="+49123",
            created_by=researcher,
        )
        StudyParticipation.objects.create(
            patient=self.in_study, study=self.study, status="enrolled"
        )

    def _book(self, patient):
        return self.researcher.post(
            f"/api/studies/{self.study.id}/appointments/create/",
            data=json.dumps(
                {
                    "patient_id": patient.id,
                    "appointment_date": (timezone.now() + timedelta(days=3)).isoformat(),
                    "doctor_name": "Dr Res",
                }
            ),
            content_type="application/json",
        )

    def test_cannot_book_a_patient_outside_the_study(self):
        r = self._book(self.not_in_study)
        self.assertEqual(r.status_code, 404)
        self.assertFalse(Appointment.objects.filter(patient=self.not_in_study).exists())

    def test_can_book_an_enrolled_patient(self):
        r = self._book(self.in_study)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Appointment.objects.filter(patient=self.in_study).exists())


class CsrfAfterSignupTests(TestCase):
    """Reproduces the 2 Jan bug: after sign-up, every save failed with 403.

    login() inside registration rotates the CSRF token. A cross-origin
    frontend cannot read the new cookie, so it must get the token in the
    response body, exactly as it does after a normal login.
    """

    def test_signup_returns_the_rotated_token_and_it_works(self):
        c = Client(enforce_csrf_checks=True)
        old = c.get("/api/csrf/").json()["csrfToken"]
        r = c.post(
            "/api/register/patient/",
            data=json.dumps(
                {
                    "email": "new@example.com",
                    "password": "Str0ng!Passw0rd",
                    "first_name": "New",
                    "last_name": "Patient",
                    "date_of_birth": "1990-01-01",
                    "gender": "female",
                    "cancer_type": "breast",
                    "phone_number": "+491511234567",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=old,
        )
        self.assertEqual(r.status_code, 200, r.content)
        new = r.json().get("csrfToken")
        self.assertTrue(new)

        booking = json.dumps(
            {
                "doctor_name": "Dr A",
                "address": "Clinic",
                "reason": "Check-up",
                "appointment_date": (timezone.now() + timedelta(days=2)).isoformat(),
            }
        )
        stale = c.post(
            "/api/appointments/create/",
            data=booking,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=old,
        )
        # What the browser saw before the fix, now as JSON the frontend can act on.
        self.assertEqual(stale.status_code, 403)
        self.assertEqual(stale.json()["code"], "csrf_failed")

        fresh = c.post(
            "/api/appointments/create/",
            data=booking,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=new,
        )
        self.assertEqual(fresh.status_code, 200, fresh.content)


class ContactRequestRespondTests(TestCase):
    """Accept/Decline always failed with 405 (frontend POST, view PUT-only)."""

    def setUp(self):
        from .models import ContactRequest

        self.patient, self.researcher = Client(), Client()
        register(self.patient, "pat@example.com", "patient")
        register(self.researcher, "res@example.com", "researcher")
        self.req = ContactRequest.objects.create(
            patient=Profile.objects.get(user__email="pat@example.com"),
            researcher=Profile.objects.get(user__email="res@example.com"),
            message="Hello",
        )

    def _respond(self, method, answer):
        return getattr(self.patient, method)(
            f"/api/contact-request/{self.req.id}/respond/",
            data=json.dumps({"response": answer}),
            content_type="application/json",
        )

    def test_accept_with_put(self):
        self.assertEqual(self._respond("put", "accept").status_code, 200)
        self.req.refresh_from_db()
        self.assertEqual(self.req.status, "accepted")

    def test_post_from_older_frontends_still_works(self):
        self.assertEqual(self._respond("post", "decline").status_code, 200)
        self.req.refresh_from_db()
        self.assertEqual(self.req.status, "declined")


@override_settings(DEBUG=False, MEDIA_X_ACCEL=False)
class MediaWithoutNginxTests(TestCase):
    """On Render (no nginx) Django must stream the file itself, not return an empty redirect."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=Path(self.tmp))
        self.override.enable()
        self.c = Client()
        register(self.c, "pic@example.com", "patient")

    def tearDown(self):
        self.override.disable()

    def test_uploaded_avatar_can_be_downloaded(self):
        import io

        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", (64, 64), "teal").save(buf, format="PNG")
        buf.seek(0)
        buf.name = "avatar.png"
        up = self.c.post("/api/profile/upload-picture/", {"profile_picture": buf})
        self.assertEqual(up.status_code, 200, up.content)
        path = "/media/" + Profile.objects.get(user__email="pic@example.com").profile_picture.name

        r = self.c.get(path)
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("X-Accel-Redirect", r)
        self.assertTrue(b"".join(r.streaming_content).startswith(b"\x89PNG"))
        self.assertIn("private", r["Cache-Control"])

    def test_nginx_mode_still_uses_x_accel(self):
        with override_settings(MEDIA_X_ACCEL=True):
            from .api_views import _stream_media_file

            r = _stream_media_file("profile_pictures/x.png")
        self.assertEqual(r["X-Accel-Redirect"], "/protected-media/profile_pictures/x.png")


class MessagingAndSharingTests(TestCase):
    """Patient-controlled sharing and private messages (Jan 2027)."""

    def setUp(self):
        from .models import ContactRequest

        cache.clear()
        self.patient, self.researcher, self.stranger = Client(), Client(), Client()
        register(self.patient, "pat@example.com", "patient")
        register(self.researcher, "res@example.com", "researcher")
        register(self.stranger, "other@example.com", "researcher")
        self.pat_profile = Profile.objects.get(user__email="pat@example.com")
        pp = self.pat_profile.patientprofile
        pp.allergies = "Penicillin"
        pp.medical_conditions = "Type 2 diabetes"
        pp.save()
        self.req = ContactRequest.objects.create(
            patient=self.pat_profile,
            researcher=Profile.objects.get(user__email="res@example.com"),
            message="Would you like to hear about a lymphoma study?",
        )

    def _accept(self, fields):
        return self.patient.put(
            f"/api/contact-request/{self.req.id}/respond/",
            data=json.dumps({"response": "accept", "shared_fields": fields}),
            content_type="application/json",
        )

    def _search(self):
        r = self.researcher.get("/api/search/patients/?condition=lymphoma")
        self.assertEqual(r.status_code, 200)
        return next(p for p in r.json()["patients"] if p["id"] == self.pat_profile.id)

    # --- sharing -----------------------------------------------------------
    def test_search_is_de_identified_before_accepting(self):
        card = self._search()
        self.assertEqual(card["displayName"], f"Patient P-{self.pat_profile.id:04d}")
        self.assertRegex(card["ageRange"], r"^\d+-\d+$")
        self.assertEqual(card["shared"], {})
        flat = json.dumps(card)
        for secret in ("Penicillin", "diabetes", "pat@example.com", "Test User"):
            self.assertNotIn(secret, flat)

    def test_search_id_is_the_profile_id_contact_requests_expect(self):
        card = self._search()
        self.assertEqual(card["patientId"], self.pat_profile.id)

    def test_researcher_sees_only_what_the_patient_ticked(self):
        r = self._accept(["name", "allergies"])
        self.assertEqual(r.status_code, 200, r.content)
        card = self._search()
        self.assertEqual(card["displayName"], "Test User")
        self.assertEqual(card["shared"]["allergies"], "Penicillin")
        self.assertNotIn("medicalConditions", card["shared"])
        self.assertNotIn("email", card["shared"])

    def test_patient_can_change_sharing_later(self):
        self._accept(["name", "allergies"])
        r = self.patient.put(
            f"/api/contact-request/{self.req.id}/sharing/",
            data=json.dumps({"shared_fields": ["email"]}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200)
        card = self._search()
        self.assertNotIn("allergies", card["shared"])
        self.assertEqual(card["shared"]["email"], "pat@example.com")
        self.assertTrue(card["displayName"].startswith("Patient P-"))

    def test_unknown_sharing_field_is_rejected(self):
        r = self._accept(["insurance_number"])
        self.assertEqual(r.status_code, 400)
        self.req.refresh_from_db()
        self.assertEqual(self.req.status, "pending")

    def test_researcher_cannot_change_sharing(self):
        self._accept([])
        r = self.researcher.put(
            f"/api/contact-request/{self.req.id}/sharing/",
            data=json.dumps({"shared_fields": ["name", "email"]}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 404)

    def test_sent_requests_do_not_reveal_the_name_before_consent(self):
        rows = self.researcher.get("/api/contact-requests/").json()["contact_requests"]
        self.assertTrue(rows[0]["patient_name"].startswith("Patient P-"))

    # --- messaging ---------------------------------------------------------
    def test_no_conversation_before_accepting(self):
        self.assertEqual(self.researcher.get("/api/conversations/").json()["conversations"], [])

    def test_accepting_opens_a_chat_both_sides_can_use(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        url = f"/api/conversations/{conv_id}/messages/"
        r = self.researcher.post(
            url,
            data=json.dumps({"body": "Hello, thanks for accepting!"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 200, r.content)
        r = self.patient.post(
            url, data=json.dumps({"body": "Hi, happy to talk."}), content_type="application/json"
        )
        self.assertEqual(r.status_code, 200)

        thread = self.patient.get(url).json()
        self.assertEqual([m["mine"] for m in thread["messages"]], [False, True])
        self.assertEqual(thread["conversation"]["with"]["role"], "researcher")

    def test_unread_count_and_bell_clear_after_reading(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        self.researcher.post(
            f"/api/conversations/{conv_id}/messages/",
            data=json.dumps({"body": "Hello"}),
            content_type="application/json",
        )
        convs = self.patient.get("/api/conversations/").json()["conversations"]
        self.assertEqual(convs[0]["unread"], 1)
        kinds = [n["kind"] for n in self.patient.get("/api/notifications/").json()["notifications"]]
        self.assertIn("message", kinds)

        self.patient.get(f"/api/conversations/{conv_id}/messages/")
        self.assertEqual(
            self.patient.get("/api/conversations/").json()["conversations"][0]["unread"], 0
        )

    def test_outsider_gets_404_for_read_and_write(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        url = f"/api/conversations/{conv_id}/messages/"
        self.assertEqual(self.stranger.get(url).status_code, 404)
        r = self.stranger.post(
            url, data=json.dumps({"body": "hi"}), content_type="application/json"
        )
        self.assertEqual(r.status_code, 404)

    def test_closed_conversation_takes_no_new_messages(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        self.assertEqual(self.patient.post(f"/api/conversations/{conv_id}/close/").status_code, 200)
        r = self.researcher.post(
            f"/api/conversations/{conv_id}/messages/",
            data=json.dumps({"body": "Still there?"}),
            content_type="application/json",
        )
        self.assertEqual(r.status_code, 400)

    def test_empty_and_too_long_messages_are_rejected(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        url = f"/api/conversations/{conv_id}/messages/"
        for body in ["   ", "x" * 2001]:
            r = self.patient.post(
                url, data=json.dumps({"body": body}), content_type="application/json"
            )
            self.assertEqual(r.status_code, 400)

    def test_researcher_reading_a_thread_is_audited(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        self.researcher.get(f"/api/conversations/{conv_id}/messages/")
        self.assertTrue(
            AccessLog.objects.filter(
                resource="conversation", subject_id=self.pat_profile.id
            ).exists()
        )

    def test_messages_are_in_the_data_export(self):
        conv_id = self._accept([]).json()["contact_request"]["conversation_id"]
        self.researcher.post(
            f"/api/conversations/{conv_id}/messages/",
            data=json.dumps({"body": "Hello from the study team"}),
            content_type="application/json",
        )
        export = self.patient.get("/api/me/export/").json()["data"]
        self.assertEqual(export["messages"][0]["body"], "Hello from the study team")
