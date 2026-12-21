#!/usr/bin/env bash
# Checks a built frontend image: the Nginx config is valid, Nginx starts
# even when the backend's name does not resolve, an unreachable backend gives
# 503 with Retry-After (not 502), POST login/signup, PUT password change and
# DELETE account are rate limited per client IP, and the rest of the API is
# not (GET and PUT /api/auth/me included). The client IP comes from
# X-Forwarded-For only behind a trusted proxy (REAL_IP_FROM), and an IPv6
# client counts as its /64, an IPv4 one written as IPv6 as its IPv4 address.
# API answers
# carry Cache-Control: no-store unless the backend sent its own.
#
# Usage: frontend/scripts/check-rate-limit.sh <image>
#
# It also checks the logs: the client's address, the path and the status are
# there, a query string, a barcode or a day never is.
#
# No backend is needed. The container runs on a network of its own where
# Docker's DNS resolves "backend" to the container itself (Nginx's resolver
# ignores /etc/hosts, so --add-host would not do), so requests that pass the
# limit find no backend and get 503 from Nginx, limited ones get 429. For
# answers that do reach a backend, a second container of the same image
# stands in for it with fixed answers.
set -euo pipefail

image="${1:?usage: $0 <image>}"
name="haki-rate-limit-check-$$"
stub="haki-rate-limit-stub-$$"
net="haki-rate-limit-check-$$"
port="${PORT:-18080}"
base="http://127.0.0.1:${port}"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

status() {  # status <method> <path> [curl options...]
  # --path-as-is: send // and %XX exactly as written, as an attacker would
  curl -s --path-as-is -o /dev/null -w '%{http_code}' -X "$1" "${@:3}" "$base$2"
}

statuses() {  # statuses <count> <method> <path> [curl options...]
  for _ in $(seq 1 "$1"); do
    printf '%s ' "$(status "${@:2}")"
  done
}

start() {  # start [docker run options...]: one container at a time, on $port
  docker run -d --name "$name" --network "$net" \
    -e NGINX_ENTRYPOINT_QUIET_LOGS=1 -p "127.0.0.1:${port}:8080" \
    "$@" "$image" >/dev/null
  for _ in $(seq 1 30); do
    curl -fs -o /dev/null "$base/" && return 0
    sleep 0.5
  done
  docker logs "$name" >&2
  fail "Nginx did not start"
}

# not_logged <text...>: none of them in the container's logs, both streams
not_logged() {
  local logs text
  logs="$(docker logs "$name" 2>&1)"
  for text in "$@"; do
    [[ "$logs" != *"$text"* ]] ||
      fail "the logs hold '$text': $(grep -m1 -F -- "$text" <<<"$logs")"
  done
}

stop() {
  docker rm -f "$name" >/dev/null 2>&1 || true
}

header() {  # header <name> <headers>: every value of that header, one a line
  awk -F': ' -v h="$1" 'tolower($1) == h {print $2}' <<<"$2"
}

docker network create "$net" >/dev/null
trap 'stop; docker rm -f "$stub" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null' EXIT

docker run --rm --network "$net" -e NGINX_ENTRYPOINT_QUIET_LOGS=1 \
  "$image" nginx -t

# A backend that does not resolve (yet): Nginx still starts and serves the
# app and its own health check; only the API answers 503
start -e BACKEND_URL=http://haki-missing-backend.invalid:8000
app="$(status GET /)"
api="$(status GET /api/health)"
echo "Unresolvable backend:      GET / $app, GET /api/health $api"
[[ "$app" == 200 && "$api" == 503 ]] ||
  fail "expected the app (200) without a backend, and 503 from the API"
health="$(curl -s "$base/health")"
echo "GET /health:               ${health:-<empty>}"
[[ "$health" == ok ]] || fail "/health should answer \"ok\" without the backend"

# The 503 says what the backend says when the database is down, so the
# frontend and other clients treat both alike
headers="$(curl -s -o /tmp/"$name".body -D - "$base/api/health" | tr -d '\r')"
body="$(cat /tmp/"$name".body)"
rm -f /tmp/"$name".body
retry="$(awk -F': ' 'tolower($1) == "retry-after" {print $2}' <<<"$headers")"
type="$(awk -F': ' 'tolower($1) == "content-type" {print $2}' <<<"$headers")"
nosniff="$(awk -F': ' 'tolower($1) == "x-content-type-options" {print $2}' <<<"$headers")"
csp="$(awk -F': ' 'tolower($1) == "content-security-policy" {print $2}' <<<"$headers")"
echo "503 body:                  $body"
echo "503 headers:               Retry-After ${retry:-<missing>}, $type, nosniff ${nosniff:-<missing>}"
[[ "$body" == '{"detail":"Service temporarily unavailable, try again shortly"}' ]] ||
  fail "the 503 should carry the backend's JSON body"
[[ "$retry" == 5 && "$type" == application/json && "$nosniff" == nosniff ]] ||
  fail "the 503 should carry Retry-After: 5, JSON and the security headers"

# The strict Content-Security-Policy, exactly, on the app and on Nginx's own
# answers alike (server level: a location with its own add_header drops it)
want_csp="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
app_csp="$(curl -s -o /dev/null -D - "$base/" | tr -d '\r' | awk -F': ' 'tolower($1) == "content-security-policy" {print $2}')"
health_csp="$(curl -s -o /dev/null -D - "$base/health" | tr -d '\r' | awk -F': ' 'tolower($1) == "content-security-policy" {print $2}')"
echo "CSP on / , /health, 503:   ${app_csp:+set} ${health_csp:+set} ${csp:+set}"
[[ "$app_csp" == "$want_csp" && "$health_csp" == "$want_csp" && "$csp" == "$want_csp" ]] ||
  fail "every answer should carry the strict Content-Security-Policy: got '${app_csp}'"

# API answers are never stored in a shared cache; pages and assets keep
# their own caching ("expires"), with the security headers still there
api_cc="$(awk -F': ' 'tolower($1) == "cache-control" {print $2}' <<<"$headers")"
app_cc="$(curl -s -o /dev/null -D - "$base/" | tr -d '\r' | awk -F': ' 'tolower($1) == "cache-control" {print $2}')"
echo "Cache-Control /api 503, /: ${api_cc:-<missing>}, ${app_cc:-<none>}"
[[ "$api_cc" == no-store && "$app_cc" != *no-store* ]] ||
  fail "API answers should carry Cache-Control: no-store, and pages should not"

# What a person typed stays out of the logs, also when the backend cannot be
# reached (Nginx's own error message would quote the request); the path, the
# status and the referring page stay in
curl -s -o /dev/null -H "Referer: $base/page?q=typed-ref" \
  "$base/api/foods/search?q=typed-word&x=typed%40example.com"
for path in /api/weights/1987-06-05 /api//weights/1987-06-05 /api/catalog/foods/987654 \
  /api/barcode/4006381333931?x=typed; do
  curl -s --path-as-is -o /dev/null "$base$path"
done
not_logged typed 1987-06-05 987654 4006381333931
line="$(docker logs "$name" 2>&1 | grep -F /api/foods/search || true)"
echo "Logged for a search:       $line"
[[ "$line" =~ ^[0-9.]+\ -\ -\ \[ && "$line" == *'"GET /api/foods/search HTTP/1.1" 503 '*"\"$base/page\""* ]] ||
  fail "the access log should keep the address, the path, the status and the referring page"
[[ "$(docker logs "$name" 2>&1 | grep -cE '"GET /api/+(weights|catalog/foods|barcode)/- HTTP/1.1" 503 ')" == 4 ]] ||
  fail "a day, a catalog food and a barcode should be logged as -"
stop

start --network-alias backend

# No restart between checks: login and signup share one budget per IP.
login="$(statuses 8 POST /api/auth/login)"
echo "POST /api/auth/login  x8:  $login"
[[ "$login" == 503\ 503\ 503\ 503\ 503\ 503\ 429\ 429\  ]] ||
  fail "expected 6 requests through (1 + burst of 5), then 429"

signup="$(statuses 1 POST /api/auth/signup)"
echo "POST /api/auth/signup x1:  $signup"
[[ "$signup" == "429 " ]] || fail "signup should share the login budget"

password="$(statuses 1 PUT /api/auth/me/password)"
echo "PUT /api/auth/me/password x1: $password"
[[ "$password" == "429 " ]] || fail "a password change should share the login budget"

delete="$(statuses 1 DELETE /api/auth/me)"
echo "DELETE /api/auth/me x1:    $delete"
[[ "$delete" == "429 " ]] || fail "deleting the account should share the login budget"

logout="$(statuses 1 POST /api/auth/logout-others)"
echo "POST /api/auth/logout-others x1: $logout"
[[ "$logout" == "429 " ]] || fail "logging out the other devices should share the login budget"

export_="$(statuses 1 POST /api/auth/me/export)"
reset="$(statuses 1 POST /api/auth/password-reset) $(statuses 1 POST /api/auth/password-reset/confirm)"
echo "POST export, reset, confirm: $export_$reset"
[[ "$export_$reset" == "429 429  429 " ]] ||
  fail "the data export, a reset request and its confirmation should share the login budget"

# The same routes spelled differently reach the same location: they must
# not escape the limit (a key from the raw request line once let them)
odd="$(status POST /api//auth/login) $(status POST /api/auth/%6cogin) $(status POST /api/auth/sign%75p)"
odd+=" $(status PUT /api/auth//me/password) $(status DELETE /api//auth/me)"
odd+=" $(status POST /api/auth/password%2Dreset) $(status POST /api//auth/me/export)"
odd+=" $(status POST /api/auth/logout%2Dothers)"
echo "Odd spellings x8:          $odd"
[[ "$odd" == "429 429 429 429 429 429 429 429" ]] ||
  fail "a double slash or a percent-encoded letter must not escape the limit"

# A 429 from the limit is an API answer too: no-store, and the CSP kept
limited="$(curl -s -o /dev/null -D - -X POST "$base/api/auth/login" | tr -d '\r')"
limited_cc="$(awk -F': ' 'tolower($1) == "cache-control" {print $2}' <<<"$limited")"
limited_csp="$(awk -F': ' 'tolower($1) == "content-security-policy" {print $2}' <<<"$limited")"
echo "429 Cache-Control, CSP:    ${limited_cc:-<missing>}, ${limited_csp:+set}"
[[ "$limited_cc" == no-store && "$limited_csp" == "$want_csp" ]] ||
  fail "a 429 should carry Cache-Control: no-store and the CSP"

# Barcode lookups have their own budget, apart from the exhausted auth one:
# 30 a minute per IP, a burst of 10, so 11 at once, then 429
barcode="$(statuses 13 GET /api/barcode/4006381333931)"
echo "GET /api/barcode x13:      $barcode"
[[ "$barcode" == "503 503 503 503 503 503 503 503 503 503 503 429 429 " ]] ||
  fail "barcode lookups: 11 through (1 + burst of 10), then 429, whatever the auth budget"

# Its 429 comes from its own location: no-store there too
barcode_429="$(curl -s -o /dev/null -D - "$base/api/barcode/4006381333931" | tr -d '\r')"
barcode_cc="$(header cache-control "$barcode_429")"
echo "Barcode 429 Cache-Control: ${barcode_cc:-<missing>}"
[[ "$barcode_429" == "HTTP/1.1 429"* && "$barcode_cc" == no-store ]] ||
  fail "a barcode 429 should carry Cache-Control: no-store"

# By default nothing is trusted: a client's own X-Forwarded-For does not buy
# it a fresh budget
spoofed=""
for ip in 203.0.113.1 203.0.113.2 203.0.113.3; do
  spoofed+="$(status POST /api/auth/login -H "X-Forwarded-For: $ip") "
done
echo "Spoofed X-Forwarded-For:   $spoofed"
[[ "$spoofed" == "429 429 429 " ]] ||
  fail "X-Forwarded-For from an untrusted client must be ignored"

retry_after="$(curl -s -o /dev/null -D - -X POST "$base/api/auth/login" |
  tr -d '\r' | awk -F': ' 'tolower($1) == "retry-after" {print $2}')"
echo "Retry-After on 429:        ${retry_after:-<missing>}"
[[ "$retry_after" == 60 ]] || fail "429 responses should carry Retry-After: 60"

# Renewing a token runs no Argon2, and a household shares one address: a
# limit on it would sign people out
others="$(statuses 20 GET /api/health) $(statuses 20 POST /api/auth/renew) $(statuses 5 GET /api/auth/login) $(statuses 5 GET /api/auth/me) $(statuses 5 PUT /api/auth/me)"
echo "Not limited (health, auth) x55: $others"
[[ "$others" != *429* ]] || fail "only POST login/signup, PUT password and DELETE account may be rate limited"

# Neither the refused connections nor the rate limit above logged a barcode
not_logged 4006381333931
echo "Logs:                      no query string, day or barcode"

# Behind a trusted proxy. Requests from the host reach the container from
# its network's gateway (Docker's port forwarding), so trusting the
# network's subnet makes the host play the proxy.
subnet="$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' "$net")"
stop
start --network-alias backend -e REAL_IP_FROM="$subnet"

# Each client the proxy reports gets its own budget...
first="$(statuses 7 POST /api/auth/login -H 'X-Forwarded-For: 203.0.113.1')"
echo "Trusted, client A x7:      $first"
[[ "$first" == 503\ 503\ 503\ 503\ 503\ 503\ 429\  ]] ||
  fail "behind a trusted proxy, each client should get 6 requests, then 429"
second="$(status POST /api/auth/login -H 'X-Forwarded-For: 203.0.113.2')"
echo "Trusted, client B x1:      $second"
[[ "$second" == 503 ]] || fail "another client behind the proxy has its own budget"

# ...and what a client wrote into the header itself (left of what the proxy
# appended) does not change which client it is
prepended="$(status POST /api/auth/login \
  -H 'X-Forwarded-For: 198.51.100.7, 203.0.113.1')"
echo "Trusted, A prepending x1:  $prepended"
[[ "$prepended" == 429 ]] || fail "only the entry the proxy appended may count"

# An IPv6 client may use any address of its /64: they share one budget, and
# the next /64 has its own. The first network holds a 0a byte, a newline to
# a regex, and one address of it ends in that byte.
v6=""
for ip in 2001:db8:a0a:1::1 2001:db8:a0a:1::a 2001:db8:a0a:1:ffff::3 \
  2001:db8:a0a:1:1:2:3:4 2001:db8:a0a:1:: 2001:db8:a0a:1::6 2001:db8:a0a:1::7; do
  v6+="$(status POST /api/auth/login -H "X-Forwarded-For: $ip") "
done
v6_next="$(status POST /api/auth/login -H 'X-Forwarded-For: 2001:db8:a0a:2::1')"
echo "IPv6, one /64 x7, next x1: $v6 $v6_next"
[[ "$v6" == "503 503 503 503 503 503 429 " && "$v6_next" == 503 ]] ||
  fail "the addresses of one IPv6 /64 should share a budget, and the next /64 have its own"
# IPv4 addresses written as IPv6 all sit in ::/64, with ::1: each is a client
# of its own, the same one as in its plain IPv4 spelling
mapped=""
for i in $(seq 1 7); do
  mapped+="$(status POST /api/auth/login -H 'X-Forwarded-For: ::ffff:192.0.2.10') "
done
mapped_plain="$(status POST /api/auth/login -H 'X-Forwarded-For: 192.0.2.10')"
mapped_other="$(status POST /api/auth/login -H 'X-Forwarded-For: ::ffff:192.0.2.20')"
mapped_loopback="$(status POST /api/auth/login -H 'X-Forwarded-For: ::1')"
echo "IPv4 as IPv6 x7, plain:    $mapped $mapped_plain; another, ::1: $mapped_other $mapped_loopback"
[[ "$mapped" == "503 503 503 503 503 503 429 " && "$mapped_plain" == 429 ]] ||
  fail "an IPv4 client should have one budget, written as IPv4 or as IPv6"
[[ "$mapped_other" == 503 && "$mapped_loopback" == 503 ]] ||
  fail "IPv4 clients written as IPv6 should not share a budget with each other or ::1"
v6_barcode=""
for i in $(seq 1 12); do
  v6_barcode+="$(status GET /api/barcode/4006381333931 -H "X-Forwarded-For: 2001:db8:a0a:1::$i") "
done
echo "IPv6 barcode, one /64 x12: $v6_barcode"
[[ "$v6_barcode" == "503 503 503 503 503 503 503 503 503 503 503 429 " ]] ||
  fail "barcode lookups from one IPv6 /64 should share a budget"
stop

# Answers that reach a backend: a stand-in (the same image, with a config of
# its own) answers /features with its own Cache-Control, as the real
# backend does, and everything else without one
stub_conf='pid /tmp/stub.pid;
events {}
http {
    access_log off;
    client_body_temp_path /tmp/stub_client;
    server {
        listen 8000;
        default_type application/json;
        location = /features {
            add_header Cache-Control "public, max-age=60";
            return 200 "{}";
        }
        location / {
            return 200 "{}";
        }
    }
}'
docker run -d --name "$stub" --network "$net" --network-alias haki-stub \
  -e STUB_CONF="$stub_conf" --entrypoint sh "$image" \
  -c 'printf "%s\n" "$STUB_CONF" >/tmp/stub.conf && exec nginx -c /tmp/stub.conf -g "daemon off;"' \
  >/dev/null
start -e BACKEND_URL=http://haki-stub:8000
for _ in $(seq 1 30); do
  [[ "$(status GET /api/health)" == 200 ]] && break
  sleep 0.5
done

proxied="$(curl -s -o /dev/null -D - "$base/api/health" | tr -d '\r')"
proxied_cc="$(header cache-control "$proxied")"
echo "Proxied 200 Cache-Control: ${proxied_cc:-<missing>}"
[[ "$proxied" == "HTTP/1.1 200"* && "$proxied_cc" == no-store ]] ||
  fail "a proxied answer without its own Cache-Control should get no-store"

own="$(curl -s -o /dev/null -D - "$base/api/features" | tr -d '\r')"
own_cc="$(header cache-control "$own")"
echo "Backend's own:             ${own_cc:-<missing>}"
[[ "$own" == "HTTP/1.1 200"* && "$own_cc" == "public, max-age=60" ]] ||
  fail "the backend's own Cache-Control should pass unchanged, as the only one"

echo "OK: rate limiting works as configured"
