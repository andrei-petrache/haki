#!/usr/bin/env bash
# Checks that a running Compose stack logs no user data: it searches, asks
# for a day and a barcode and signs up twice with one address, then looks
# for each of them in the logs of every service.
#
# Usage: scripts/check-log-privacy.sh [base URL]   (default http://127.0.0.1:8080)
#
# It creates a throwaway user, like smoke-test.sh: only against a stack whose
# database may keep it. Envoy is not in Compose: check-manifests.sh checks
# that its access log is off.
set -euo pipefail

base="${1:-http://127.0.0.1:8080}"
word="logcheck${RANDOM}${RANDOM}"
email="$word@example.com"
password="$(openssl rand -hex 12)"
day=1987-06-05
barcode=4006381333931

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# call <status> <method> <path> [curl options...]: the body goes to $body
call() {
  local answer
  answer="$(curl -s -w '\n%{http_code}' -X "$2" -H "Referer: $base/?q=$word" "${@:4}" "$base$3")"
  body="${answer%$'\n'*}"
  [[ "${answer##*$'\n'}" == "$1" ]] || fail "$2 $3: expected $1, got ${answer##*$'\n'}"
}

json=(-H 'Content-Type: application/json' -d "{\"email\": \"$email\", \"password\": \"$password\"}")
call 201 POST /api/auth/signup "${json[@]}"
call 409 POST /api/auth/signup "${json[@]}"
call 200 POST /api/auth/login "${json[@]}"
token="$(python3 -c 'import json, sys; print(json.load(sys.stdin)["access_token"])' <<<"$body")"
auth=(-H "Authorization: Bearer $token")
call 200 GET "/api/foods/search?q=$word&language=en" "${auth[@]}"
call 200 GET "/api/summary?date=$day" "${auth[@]}"
# 404 while their features are off, as they are by default; logged all the same
call 404 GET "/api/barcode/$barcode" "${auth[@]}"
call 404 DELETE "/api/weights/$day" "${auth[@]}"

logs="$(docker compose logs --no-color)"
# First that these are the right logs, and still say what happened
for expected in '"GET /api/foods/search HTTP/1.1" 200' '"GET /api/barcode/- HTTP/1.1" 404' \
  'duplicate key value violates unique constraint'; do
  grep -qF -- "$expected" <<<"$logs" || fail "the logs should hold: $expected"
done
for text in "$word" "$day" "$barcode" "$token" "$password"; do
  # The values are made up above, so the line may be shown
  ! grep -m1 -F -- "$text" <<<"$logs" || fail "the logs hold the line above"
done
echo "OK: no search word, e-mail address, day or barcode in the logs"
