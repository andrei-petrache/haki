#!/usr/bin/env bash
# Checks, on the kind cluster, whose address the login limit counts once prod
# is behind the Cloudflare Tunnel (k8s/components/tunnel): each visitor has a
# budget of their own, a header a visitor or a port-forward writes never
# changes the address, and cloudflared can reach the Gateway and nothing else
# in the cluster.
#
# Usage: k8s/scripts/check-client-ip.sh   (from the repository root)
#   K8S_CONTEXT   the cluster (default kind-haki)
#
# It takes prod's own Gateway, route, policies and frontend with the tunnel
# component, renamed into a temporary namespace that it deletes at the end.
# Nothing contacts Cloudflare: a pod with cloudflared's labels, so under its
# NetworkPolicy, sends what Cloudflare's edge would send. That the real edge
# overwrites CF-Connecting-IP is Cloudflare's part; docs/go-live/tunnel.md
# has the check for it once the tunnel runs.
# Needs kubectl, kustomize, yq and curl, and a cluster with Envoy Gateway.
set -euo pipefail

ns="haki-clientip-$$"
port="${PORT:-18098}"
k() { kubectl --context "${K8S_CONTEXT:-kind-haki}" "$@"; }

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

work="$(mktemp -d k8s/overlays/.client-ip-XXXXXX)"
forward=""
cleanup() {
  [[ -z "$forward" ]] || kill "$forward" 2>/dev/null || true
  rm -rf "$work"
  k delete namespace "$ns" --ignore-not-found --wait=false >/dev/null
}
trap cleanup EXIT

# Prod with the component, as a promotion would deliver it
cp k8s/overlays/prod/*.yaml "$work/"
[[ "$(kustomize build "$work")" == *haki-cloudflared* ]] ||
  yq -i '.components += ["../../components/tunnel"]' "$work/kustomization.yaml"
rendered="$(kustomize build "$work")"
backend_image="$(yq -N 'select(.kind == "Deployment" and .metadata.name == "haki-backend")
  | .spec.template.spec.containers[0].image' <<<"$rendered")"

k create namespace "$ns" >/dev/null
# Everything that decides on addresses, as rendered; the namespace appears in
# metadata, in the backend's name and in the NetworkPolicy's Envoy selector
yq 'select((.kind | test("^(Gateway|HTTPRoute|EnvoyProxy|ClientTrafficPolicy|NetworkPolicy)$"))
    or .metadata.name == "haki-frontend*")' <<<"$rendered" |
  sed -E "s/^(  namespace|.*owning-gateway-namespace): haki$/\1: $ns/; s/haki-backend\.haki\./haki-backend.$ns./" |
  k apply -f - >/dev/null

# The stand-ins: a backend that answers with the address Nginx gives it, and
# a pod with cloudflared's labels. Both on the backend's image (it has Python
# and is on the node already).
k apply -n "$ns" -f - >/dev/null <<YAML
apiVersion: v1
kind: Service
metadata: { name: haki-backend }
spec:
  selector: { app: echo }
  ports: [{ port: 8000 }]
---
apiVersion: v1
kind: Pod
metadata: { name: echo, labels: { app: echo } }
spec:
  automountServiceAccountToken: false
  containers:
    - name: echo
      image: $backend_image
      command:
        - python
        - -c
        - |
          from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
          class Echo(BaseHTTPRequestHandler):
              def do_GET(self):
                  self.rfile.read(int(self.headers.get("content-length") or 0))
                  body = self.headers.get("x-real-ip", "none").encode()
                  self.send_response(200)
                  self.send_header("Content-Length", str(len(body)))
                  self.end_headers()
                  self.wfile.write(body)
              do_POST = do_GET
          ThreadingHTTPServer(("0.0.0.0", 8000), Echo).serve_forever()
---
apiVersion: v1
kind: Pod
metadata:
  name: cloudflared
  labels: { app.kubernetes.io/name: haki-cloudflared }
spec:
  automountServiceAccountToken: false
  terminationGracePeriodSeconds: 1
  containers:
    - name: cloudflared
      image: $backend_image
      command: [sleep, "3600"]
YAML
k -n "$ns" wait --for=condition=Ready pod/echo pod/cloudflared --timeout=120s >/dev/null
k -n "$ns" rollout status deployment/haki-frontend --timeout=120s >/dev/null
k -n "$ns" wait --for=condition=Programmed gateway/haki --timeout=120s >/dev/null
envoy="$(k -n envoy-gateway-system get service -o name \
  -l "gateway.envoyproxy.io/owning-gateway-namespace=$ns,gateway.envoyproxy.io/owning-gateway-name=haki")"
gateway="http://${envoy#service/}.envoy-gateway-system.svc.cluster.local"

# visitor <method> <path> <address> [name=value...]: a request as the edge
# passes it on: the visitor's address in CF-Connecting-IP, over anything they
# sent, and at the end of whatever X-Forwarded-For they sent. Prints the
# status and the address that reached the backend.
visitor() {
  k -n "$ns" exec cloudflared -- python -c '
import sys, urllib.error, urllib.request
url, method, address, *sent = sys.argv[1:]
headers = dict(h.split("=", 1) for h in sent)
xff = headers.get("X-Forwarded-For")
headers["X-Forwarded-For"] = f"{xff}, {address}" if xff else address
headers["CF-Connecting-IP"] = address
request = urllib.request.Request(url, method=method, headers=headers)
try:
    answer = urllib.request.urlopen(request, timeout=10)
    print(answer.status, answer.read().decode())
except urllib.error.HTTPError as error:
    print(error.code)
' "$gateway$2" "$1" "${@:3}"
}

expect() {  # expect <what> <got> <wanted>
  printf '%-46s %s\n' "$1" "$2"
  [[ "$2" == "$3" ]] || fail "$1: expected '$3'"
}

# Envoy needs a moment for the route and the frontend's endpoints
for _ in $(seq 1 30); do
  [[ "$(visitor GET /api/ready 203.0.113.250 2>/dev/null)" == "200 203.0.113.250" ]] && break
  sleep 1
done

a=203.0.113.1 b=203.0.113.2
echo "== Through the tunnel"
expect "visitor A" "$(visitor GET /api/x $a)" "200 $a"
expect "visitor B" "$(visitor GET /api/x $b)" "200 $b"
expect "IPv6 visitor" "$(visitor GET /api/x 2001:db8:1:2::5)" "200 2001:db8:1:2::5"
expect "A forges X-Forwarded-For" "$(visitor GET /api/x $a X-Forwarded-For=$b)" "200 $a"
expect "A forges a trusted chain" "$(visitor GET /api/x $a "X-Forwarded-For=$b, 10.244.0.9")" "200 $a"
expect "A forges X-Real-IP" "$(visitor GET /api/x $a X-Real-IP=$b)" "200 $a"

logins=""
for _ in $(seq 1 7); do
  answer="$(visitor POST /api/auth/login $a)"
  logins+="${answer%% *} "
done
expect "A signs in x7" "$logins" "200 200 200 200 200 200 429 "
expect "A again, with a forged address" "$(visitor POST /api/auth/login $a X-Forwarded-For=203.0.113.77)" "429"
expect "B still signs in" "$(visitor POST /api/auth/login $b)" "200 $b"

echo "== Through kubectl port-forward"
# kubectl itself, not k: $! of a function is a subshell, and killing that
# leaves the port-forward running
kubectl --context "${K8S_CONTEXT:-kind-haki}" -n envoy-gateway-system \
  port-forward "$envoy" "$port:80" >/dev/null 2>&1 &
forward=$!
for _ in $(seq 1 20); do
  curl -s -o /dev/null "http://127.0.0.1:$port/health" && break
  sleep 0.5
done
direct() { curl -s "$@" "http://127.0.0.1:$port/api/x"; }
expect "no header" "$(direct)" "127.0.0.1"
expect "forged X-Forwarded-For" "$(direct -H "X-Forwarded-For: $a")" "127.0.0.1"
expect "forged CF-Connecting-IP" "$(direct -H "CF-Connecting-IP: $a")" "127.0.0.1"
expect "both, with a trusted chain" \
  "$(direct -H "CF-Connecting-IP: $a" -H "X-Forwarded-For: $a, 10.244.0.9")" "127.0.0.1"

echo "== What cloudflared's NetworkPolicy lets through"
connects() {  # connects <host> <port>: open or blocked, from cloudflared's pod
  k -n "$ns" exec cloudflared -- python -c '
import socket, sys
try:
    socket.create_connection((sys.argv[1], int(sys.argv[2])), 3).close()
    print("open")
except OSError:
    print("blocked")
' "$1" "$2"
}
expect "the Gateway" "$(connects "${gateway#http://}" 80)" open
expect "the frontend, past the Gateway" "$(connects "haki-frontend.$ns.svc.cluster.local" 8080)" blocked
expect "the backend" "$(connects "haki-backend.$ns.svc.cluster.local" 8000)" blocked
expect "the Kubernetes API" "$(connects kubernetes.default.svc.cluster.local 443)" blocked

echo "OK: the limit counts real visitors, and nobody chooses their address"
