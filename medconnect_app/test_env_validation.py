from django.test import SimpleTestCase

from MEDCONNECT.env_validation import validate_environment


class EnvironmentValidationTests(SimpleTestCase):
    def test_missing_secret_fails_when_debug_is_off(self):
        errors = validate_environment(
            {
                "DJANGO_DEBUG": "false",
                "DJANGO_ALLOWED_HOSTS": "localhost",
            }
        )
        self.assertIn("DJANGO_SECRET_KEY is required when DJANGO_DEBUG=false", errors)

    def test_valid_environment_passes(self):
        errors = validate_environment(
            {
                "DJANGO_SECRET_KEY": "test-secret-key",
                "DJANGO_DEBUG": "true",
                "DJANGO_ALLOWED_HOSTS": "localhost,127.0.0.1",
                "POSTGRES_DB": "medconnect",
                "POSTGRES_USER": "medconnect",
                "POSTGRES_PASSWORD": "strong-password",
                "SECURE_SSL_REDIRECT": "false",
            }
        )
        self.assertEqual(errors, [])
