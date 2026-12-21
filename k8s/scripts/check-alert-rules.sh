#!/usr/bin/env bash
# Checks Prometheus's alert rules (k8s/monitoring/prometheus/alerts.yml) and
# runs their unit tests (alerts.test.yml) with promtool from the very image
# k8s/monitoring/prometheus.yaml deploys, so the rules are judged by the
# version that evaluates them; then Prometheus's and Alertmanager's
# configuration (amtool, from the image alertmanager.yaml deploys). Without a
# network: nothing is sent.
#
# Usage: k8s/scripts/check-alert-rules.sh   (from the repository root)
# Needs docker and mikefarah/yq (scripts/install-tools.sh).
set -euo pipefail

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

pinned_image() {  # <container, also the file's name>
  local image
  image="$(name="$1" yq -N 'select(.kind == "Deployment") | .spec.template.spec.containers[]
    | select(.name == strenv(name)) | .image' "k8s/monitoring/$1.yaml")"
  [[ "$image" == *:v*@sha256:* ]] \
    || fail "cannot read the pinned image from k8s/monitoring/$1.yaml ('$image')"
  echo "$image"
}

tool() {  # <promtool or amtool> <image> <directory> <arguments...>
  docker run --rm --network none \
    -v "$PWD/k8s/monitoring/$3:/cfg:ro" --entrypoint "$1" "$2" "${@:4}"
}

image="$(pinned_image prometheus)"
echo "== promtool from $image"
tool promtool "$image" prometheus check rules /cfg/alerts.yml
tool promtool "$image" prometheus test rules /cfg/alerts.test.yml
# Syntax only: the service account's token exists in the pod alone
tool promtool "$image" prometheus check config --syntax-only /cfg/prometheus.yml

image="$(pinned_image alertmanager)"
echo "== amtool from $image"
tool amtool "$image" alertmanager check-config /cfg/alertmanager.yml
