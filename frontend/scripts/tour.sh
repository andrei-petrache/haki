#!/usr/bin/env bash
# Take the pictures of docs/tour.md again, from this checkout's app.
#
#   frontend/scripts/tour.sh
#
# Runs e2e/tour.shots.ts on the throwaway stack of e2e.sh, whose options and
# needs apply here too: HAKI_E2E_PREBUILT=<tag> uses images already in Docker.
set -euo pipefail

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
out="$(mktemp -d /tmp/haki-tour.XXXXXX)"
trap 'rm -rf "$out"' EXIT

HAKI_E2E_PROJECT="${HAKI_E2E_PROJECT:-haki-e2e-tour}" HAKI_E2E_CONFIG=tour.config.ts \
  "$root/frontend/scripts/e2e.sh" "$out"
mkdir -p "$root/docs/tour"
cp "$out"/screenshots/*.png "$root/docs/tour/"
echo "Updated docs/tour: look at the pictures before you commit them"
