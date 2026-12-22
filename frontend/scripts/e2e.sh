#!/usr/bin/env bash
# End-to-end tests of the frontend in a real browser, on a throwaway stack.
#
#   frontend/scripts/e2e.sh [output-dir]
#
# Builds this checkout's images as haki-*:<tag>, starts them as a Compose
# project of their own (database in memory, no ports on the host, no fixed
# container names), runs Playwright from its pinned image in the same
# network, then removes the stack, its images and the temporary env file,
# whatever happened. Screenshots and failure traces go to output-dir
# (default: a new directory under /tmp). Never touches the dev stack (haki).
#
# HAKI_E2E_PROJECT names that project: haki-e2e (the default) or
# haki-e2e-<suffix>, so runs from several checkouts at once each get their own
# stack and remove only their own. The tag is the name without "haki-":
# haki-e2e gives haki-*:e2e, haki-e2e-mine gives haki-*:e2e-mine.
#
# HAKI_E2E_PREBUILT=<tag> tests the haki-backend:<tag> and haki-frontend:<tag>
# images already in Docker instead of building any (CI passes the ones its
# docker job built). They only get this run's tag as a second name, and only
# that name is removed at the end.
#
# HAKI_E2E_CONFIG=<file> runs another Playwright config of e2e/ (tour.sh).
#
# Needs: docker with compose, and `npm ci` done in frontend/ (Playwright's
# test runner comes from node_modules).
set -euo pipefail

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"

project="${HAKI_E2E_PROJECT:-haki-e2e}"
# Only names of this shape: each maps to its own tag, valid for Compose and
# Docker, and the cleanup below (down --remove-orphans, image rm) can never
# reach the dev stack or any other project
name_re='^haki-e2e(-[a-z0-9][a-z0-9_-]*)?$'
if ! [[ "$project" =~ $name_re ]]; then
  echo "HAKI_E2E_PROJECT must be haki-e2e or haki-e2e-<suffix> (lowercase" \
    "letters, digits, - and _), not '$project'" >&2
  exit 2
fi
# Exported as well as in the env file: Compose prefers the shell's value, so a
# stray E2E_TAG in the environment must not pick the images
export E2E_TAG="${project#haki-}"
tag="$E2E_TAG"
prebuilt="${HAKI_E2E_PREBUILT:-}"
# Set but empty is a mistake in the caller: refuse it instead of building
if [ -z "$prebuilt" ] && [ -n "${HAKI_E2E_PREBUILT+set}" ]; then
  echo "HAKI_E2E_PREBUILT is set but empty: give it a tag, or unset it to build" >&2
  exit 2
fi
# The cleanup removes this run's tag: it must not be the caller's own
if [ "$prebuilt" = "$tag" ]; then
  echo "HAKI_E2E_PREBUILT must not be this run's own tag, '$tag'" >&2
  exit 2
fi
out="${1:-$(mktemp -d /tmp/haki-e2e.XXXXXX)}"
mkdir -p "$out"
# Outside the repository, readable only by us, deleted on exit
env_file="$(mktemp /tmp/haki-e2e-env.XXXXXX)"
chmod 600 "$env_file"

compose() {
  docker compose -p "$project" --env-file "$env_file" \
    -f compose.yaml -f frontend/e2e/compose.e2e.yaml --profile e2e "$@"
}

cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    compose logs --no-color --tail 50 backend frontend >&2 || true
  fi
  # No -v: the stack has no named volume to delete (tmpfs database)
  compose down --remove-orphans --timeout 5 >/dev/null 2>&1 || true
  docker image rm "haki-backend:$tag" "haki-frontend:$tag" >/dev/null 2>&1 || true
  rm -f "$env_file"
  exit "$status"
}
trap cleanup EXIT

if [ ! -x frontend/node_modules/.bin/playwright ]; then
  echo "Run 'npm ci' in frontend/ first" >&2
  exit 1
fi

# Fresh random values for this run only
{
  echo "POSTGRES_USER=haki"
  echo "POSTGRES_DB=haki"
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)"
  echo "JWT_SECRET_KEY=$(openssl rand -hex 32)"
  echo "E2E_UID=$(id -u)"
  echo "E2E_GID=$(id -g)"
  echo "E2E_OUT_DIR=$out"
  echo "E2E_TAG=$tag"
} >"$env_file"

if [ -n "$prebuilt" ]; then
  # Fails here if one is missing: nothing is built or pulled in its place
  for name in haki-backend haki-frontend; do
    docker tag "$name:$prebuilt" "$name:$tag"
    echo "$name:$prebuilt, not rebuilt: $(docker image inspect --format '{{.Id}}' "$name:$tag")"
  done
else
  compose build backend frontend
fi
compose up -d --no-build --wait --wait-timeout 300 db migrate backend frontend mailpit
# The catalog, as staging and prod get it: the import command in the backend
# image (an upsert from the data files it ships); migrate has the database
# settings and nothing else
compose run --rm --no-deps migrate python -m app.catalog_import
compose run --rm e2e npx --no-install playwright test -c "e2e/${HAKI_E2E_CONFIG:-playwright.config.ts}"

echo "Screenshots: $out/screenshots"
