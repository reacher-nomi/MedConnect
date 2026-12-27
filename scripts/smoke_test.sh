#!/usr/bin/env bash
# Post-deployment smoke tests, shared by staging (ci.yml) and production (cd.yml).
#
# Usage:
#   API_URL=https://api.example.com \
#   FRONTEND_URL=https://app.example.com \   # optional: skip if the SPA is hosted elsewhere
#   EXPECTED_VERSION=<commit sha> \          # optional: fail if another release answers
#   scripts/smoke_test.sh
#
# Smoke tests are deliberately few and fast: they answer "is this release alive
# and wired up correctly?", not "is every feature correct" (that is the unit
# test suite's job in CI). Each check prints PASS/FAIL; any FAIL exits 1 so the
# pipeline stops before the release is promoted or marked as healthy.

set -uo pipefail

API_URL="${API_URL:?API_URL is required}"
API_URL="${API_URL%/}"
FRONTEND_URL="${FRONTEND_URL:-}"
EXPECTED_VERSION="${EXPECTED_VERSION:-}"
failures=0

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; failures=$((failures + 1)); }

# 1. Health: app is up AND can reach its database.
health=$(curl -s -w '\n%{http_code}' "$API_URL/api/health/")
code=$(echo "$health" | tail -n1)
body=$(echo "$health" | sed '$d')
if [ "$code" = "200" ] && echo "$body" | grep -q '"status": *"ok"'; then
  pass "health endpoint reports ok ($body)"
else
  fail "health endpoint returned HTTP $code: $body"
fi

# 2. Version: the release we just deployed is the one answering.
if [ -n "$EXPECTED_VERSION" ]; then
  if echo "$body" | grep -q "\"version\": *\"$EXPECTED_VERSION\""; then
    pass "running version is $EXPECTED_VERSION"
  else
    fail "expected version $EXPECTED_VERSION, got: $body"
  fi
fi

# 3. CSRF bootstrap: the SPA cannot log anyone in without this.
csrf=$(curl -s -w '\n%{http_code}' "$API_URL/api/csrf/")
if [ "$(echo "$csrf" | tail -n1)" = "200" ] && echo "$csrf" | grep -q 'csrfToken'; then
  pass "CSRF endpoint issues a token"
else
  fail "CSRF endpoint did not return a token"
fi

# 4. Security: patient data endpoints must reject anonymous requests.
for path in /api/user/ /api/medical-records/ /api/me/export/; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$API_URL$path")
  if [ "$code" = "401" ] || [ "$code" = "403" ]; then
    pass "$path rejects anonymous users (HTTP $code)"
  else
    fail "$path returned HTTP $code to an anonymous user (expected 401/403)"
  fi
done

# 5. Frontend: the SPA shell loads (only where the SPA is served).
if [ -n "$FRONTEND_URL" ]; then
  page=$(curl -s -w '\n%{http_code}' "${FRONTEND_URL%/}/")
  if [ "$(echo "$page" | tail -n1)" = "200" ] && echo "$page" | grep -q 'id="root"'; then
    pass "frontend serves the app shell"
  else
    fail "frontend did not serve the app shell"
  fi
fi

echo "----"
if [ "$failures" -gt 0 ]; then
  echo "$failures smoke test(s) failed"
  exit 1
fi
echo "All smoke tests passed"
