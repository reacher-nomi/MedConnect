from unittest import mock

from django.db import connection
from django.test import TestCase, override_settings


class HealthCheckTests(TestCase):
    """The CD pipeline relies on /api/health/ to decide if a deploy worked."""

    def test_healthy_when_database_reachable(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["database"], "ok")

    def test_reports_running_version(self):
        with mock.patch.dict("os.environ", {"APP_VERSION": "abc123"}, clear=False):
            body = self.client.get("/api/health/").json()
        self.assertEqual(body["version"], "abc123")

    def test_render_commit_takes_precedence(self):
        env = {"APP_VERSION": "from-ci", "RENDER_GIT_COMMIT": "from-render"}
        with mock.patch.dict("os.environ", env, clear=False):
            body = self.client.get("/api/health/").json()
        self.assertEqual(body["version"], "from-render")

    def test_unhealthy_returns_503_when_database_down(self):
        with mock.patch.object(connection, "ensure_connection", side_effect=Exception("db down")):
            response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["database"], "unreachable")

    def test_only_get_allowed(self):
        self.assertEqual(self.client.post("/api/health/").status_code, 405)

    @override_settings(DEBUG=False)
    def test_does_not_require_login(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/health/").status_code, 200)
