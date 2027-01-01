#!/usr/bin/env bash
# Canary analysis for the staging job (ci.yml).
#
# Sends N requests through the canary router and counts, per pool, how many
# answered and how many failed. The candidate is promoted only if:
#   - it answered with its own version (it really received traffic),
#   - its share of traffic is within the expected band around 10%,
#   - neither pool returned a single error.
# Otherwise the script prints "ROLLBACK" and exits 1, which stops the job
# before the images are published or production is touched.
#
# Usage: ROUTER_URL=http://localhost:8081 CANARY_VERSION=<sha> scripts/canary_check.sh

set -uo pipefail

ROUTER_URL="${ROUTER_URL:?ROUTER_URL is required}"
CANARY_VERSION="${CANARY_VERSION:?CANARY_VERSION is required}"
REQUESTS="${REQUESTS:-200}"
MIN_SHARE="${MIN_SHARE:-3}"    # percent
MAX_SHARE="${MAX_SHARE:-20}"   # percent

canary_ok=0; canary_err=0; stable_ok=0; stable_err=0; wrong_version=0

for _ in $(seq 1 "$REQUESTS"); do
  headers=$(mktemp)
  body=$(curl -s -D "$headers" -w '\n%{http_code}' "$ROUTER_URL/api/health/")
  code=$(echo "$body" | tail -n1)
  pool=$(grep -i '^x-canary-pool:' "$headers" | awk '{print $2}' | tr -d '\r')
  rm -f "$headers"
  if [ "$pool" = "canary" ]; then
    if [ "$code" = "200" ]; then
      canary_ok=$((canary_ok + 1))
      echo "$body" | grep -q "\"version\": *\"$CANARY_VERSION\"" || wrong_version=$((wrong_version + 1))
    else
      canary_err=$((canary_err + 1))
    fi
  else
    if [ "$code" = "200" ]; then stable_ok=$((stable_ok + 1)); else stable_err=$((stable_err + 1)); fi
  fi
done

canary_total=$((canary_ok + canary_err))
share=$((canary_total * 100 / REQUESTS))

report() {
  echo "| Pool | Requests | Errors |"
  echo "| --- | --- | --- |"
  echo "| canary (new build) | $canary_total | $canary_err |"
  echo "| stable (current release) | $((stable_ok + stable_err)) | $stable_err |"
  echo
  echo "Canary share: ${share}% (expected ${MIN_SHARE}-${MAX_SHARE}%)"
}

report
verdict="PROMOTE"
reason="canary healthy"
if [ "$canary_total" -eq 0 ]; then verdict="ROLLBACK"; reason="canary received no traffic"
elif [ "$canary_err" -gt 0 ]; then verdict="ROLLBACK"; reason="canary returned $canary_err errors"
elif [ "$wrong_version" -gt 0 ]; then verdict="ROLLBACK"; reason="$wrong_version canary responses came from another version"
elif [ "$stable_err" -gt 0 ]; then verdict="ROLLBACK"; reason="stable pool failed $stable_err times during the canary (shared database?)"
elif [ "$share" -lt "$MIN_SHARE" ] || [ "$share" -gt "$MAX_SHARE" ]; then verdict="ROLLBACK"; reason="traffic split ${share}% outside the expected band"
fi
echo "Verdict: $verdict ($reason)"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "### Canary release"; echo; report; echo; echo "**Verdict: $verdict** ($reason)"; } >> "$GITHUB_STEP_SUMMARY"
fi
[ "$verdict" = "PROMOTE" ]
