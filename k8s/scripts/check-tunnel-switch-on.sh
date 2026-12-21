#!/usr/bin/env bash
# Rehearses, on a temporary copy, the pull request that switches the
# Cloudflare Tunnel on in prod: exactly the three edits of
# docs/go-live/tunnel.md, step 4. check-manifests.sh must refuse them until
# the last one is made, and pass then. Without this, a check that cannot be
# satisfied would show only on the day of the opening.
#
# Usage: k8s/scripts/check-tunnel-switch-on.sh   (from the repository root)
# Needs what check-manifests.sh needs. No cluster, and nothing is deployed.
set -euo pipefail

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

if [[ "$(kustomize build k8s/overlays/prod)" == *haki-cloudflared* ]]; then
  echo "The tunnel is already in prod's overlay: nothing to rehearse"
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp -r k8s compose.yaml "$work/"
cd "$work"

refused() {  # refused <what> <text the message must hold>
  local out
  if out="$(k8s/scripts/check-manifests.sh 2>&1)"; then
    fail "$1: check-manifests.sh let it pass"
  fi
  grep -qF "$2" <<<"$out" || fail "$1: refused for another reason: $(tail -1 <<<"$out")"
  echo "refused, as it should be: $1"
}

overlay=k8s/overlays/prod/kustomization.yaml
cp "$overlay" before.yaml
yq -i '.components += ["../../components/tunnel/"]' "$overlay"
refused "the component alone, with a slash at the end" "not without Andrei's decision"

# Edit 1: the component in prod's overlay
cp before.yaml "$overlay"
yq -i '.components += ["../../components/tunnel"]' "$overlay"
refused "the component alone" "not without Andrei's decision"

# Edit 2: the check lets prod, and only prod, have it
sed -i 's#^tunnel_overlay=""$#tunnel_overlay=k8s/overlays/prod#' k8s/scripts/check-manifests.sh
refused "the placeholder address" "put the real public address"

# Edit 3: the real address
sed -i 's#https://haki\.example\.com#https://haki.test#' k8s/components/tunnel/kustomization.yaml
k8s/scripts/check-manifests.sh >out.txt 2>&1 ||
  fail "the switch-on as documented does not pass: $(grep -m1 -iE 'fail|error' out.txt || tail -1 out.txt)"
grep -q '^Tunnel: .*allowed in: k8s/overlays/prod$' out.txt || fail "the tunnel was not checked in prod"
echo "OK: the documented switch-on passes check-manifests.sh"
