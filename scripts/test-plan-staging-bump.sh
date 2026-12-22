#!/usr/bin/env bash
# Tests scripts/plan-staging-bump.sh on throwaway repositories: a bare
# "origin" and the clone CI would have. Every case builds its own history of
# main, with the real path of the tags' file, and checks the decision.
#
# Usage: scripts/test-plan-staging-bump.sh
# Needs yq.
set -euo pipefail

plan="$(cd "$(dirname "$0")" && pwd)/plan-staging-bump.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
file=k8s/components/images/kustomization.yaml
failures=0

# write_tags <backend SHA> [frontend SHA]
write_tags() {
  mkdir -p "$(dirname "$file")"
  cat > "$file" <<EOF
images:
  - name: ghcr.io/andrei-petrache/haki-backend
    newTag: "$1"
  - name: ghcr.io/andrei-petrache/haki-frontend
    newTag: "${2:-$1}"
EOF
}
save() { git add -A && git commit -qm "$1" && git push -qf origin HEAD; }
head_sha() { git rev-parse HEAD; }

# change <path>: one more commit on main that changes it
change() { mkdir -p "$(dirname "$1")"; echo "$RANDOM$RANDOM" >> "$1"; save "change $1"; }
# deploy <SHA> [frontend SHA]: main's tags move, as merging a tag pull request does
deploy() { write_tags "$@"; save "Move staging to ${1:0:7}"; }
# bot <SHA>: the bot's branch, from main as it is now
bot() {
  git switch -qC bot/bump-staging
  write_tags "$1"
  save "Move staging to ${1:0:7}"
  git switch -q main
}

# start <case>: main with a first version, $v1, that staging runs
start() {
  name="$1"
  cd "$tmp"
  rm -rf origin.git clone
  git init -q --bare -b main origin.git
  git clone -q origin.git clone 2>/dev/null
  cd clone
  git switch -qC main
  change backend/app.py
  v1="$(head_sha)"
  deploy "$v1"
}

# expect <commit> <bump> <carried>, or: expect <commit> error <text>
expect() {
  local out code=0 want
  out="$("$plan" "$1" 2> "$tmp/err")" || code=$?
  if [[ "$2" == error ]]; then
    want="an error with: $3"
    [[ "$code" != 0 && -z "$out" ]] && grep -qF -- "$3" "$tmp/err" && { echo "ok   $name"; return; }
  else
    want="bump=$2 carried=$3"
    [[ "$code" == 0 && "$out" == "bump=$2"$'\n'"carried=$3" ]] && { echo "ok   $name"; return; }
  fi
  echo "FAIL $name: exit $code, got '${out//$'\n'/ }', want $want"
  sed 's/^/     | /' "$tmp/err"
  failures=$((failures + 1))
}

start "merging a tag pull request opens no other"
expect "$(head_sha)" false false

start "a backend change"
change backend/app.py
expect "$(head_sha)" true false

start "a frontend change alone moves both images"
change frontend/src/a.ts
expect "$(head_sha)" true false

start "docs and manifests only"
change docs/a.md
change k8s/base/a.yaml
expect "$(head_sha)" false false

start "a lost run, then a docs-only push: the change still arrives"
change backend/app.py
change docs/a.md
expect "$(head_sha)" true false

start "a lost run, then the merge of an older tag pull request (8e122b2)"
change backend/app.py
v2="$(head_sha)"
change backend/app.py
deploy "$v2"
expect "$(head_sha)" true false

start "an old run, re-run after staging moved past it"
change backend/app.py
v2="$(head_sha)"
change backend/app.py
deploy "$(head_sha)"
expect "$v2" false false

start "an old run, while the bot's branch brings a newer commit"
change backend/app.py
v2="$(head_sha)"
change backend/app.py
bot "$(head_sha)"
expect "$v2" false false

start "bot branch open, then a newer change to the images"
change backend/app.py
bot "$(head_sha)"
change frontend/src/a.ts
expect "$(head_sha)" true false

start "bot branch open, then a docs-only push: the same images"
change backend/app.py
bot "$(head_sha)"
change docs/a.md
expect "$(head_sha)" true true

start "bot branch open, then its change is reverted on main"
change backend/app.py
v2="$(head_sha)"
bot "$v2"
git revert --no-edit "$v2" > /dev/null
git push -q origin main
expect "$(head_sha)" true false

start "the bot's branch left over after its merge"
change backend/app.py
v2="$(head_sha)"
bot "$v2"
deploy "$v2"
expect "$(head_sha)" false false

start "bot branch from before main's tag changed: replaced"
change backend/app.py
v2="$(head_sha)"
change backend/app.py
bot "$(head_sha)"
deploy "$v2"
expect "$(head_sha)" true false

# A rollback: staging ran v2, and its tag goes back to v1
rolled_back() {
  start "$1"
  change backend/app.py
  v2="$(head_sha)"
  deploy "$v2"
  deploy "$v1"
}
rolled_back "a rollback is not undone by its own push"
expect "$(head_sha)" false false

rolled_back "a rollback, then a docs-only push"
change docs/a.md
expect "$(head_sha)" false false

rolled_back "a rollback, then an old run is re-run"
expect "$v2" false false

rolled_back "a rollback, then the fix is merged"
change backend/app.py
expect "$(head_sha)" true false

rolled_back "a lifted rollback brings what was merged meanwhile"
change backend/app.py
fixed="$(head_sha)"
change frontend/src/a.ts
deploy "$fixed"
expect "$(head_sha)" true false

start "a tag that no commit of main has"
deploy 0123456789abcdef0123456789abcdef01234567
expect "$(head_sha)" error "is not a commit of main: cannot tell what changed"

start "backend and frontend on different tags"
change backend/app.py
deploy "$(head_sha)" "$v1"
expect "$(head_sha)" error "different backend and frontend tags"

start "origin cannot be read"
git remote set-url origin "$tmp/missing.git"
expect "$(head_sha)" error "does not appear to be a git repository"

if ((failures > 0)); then
  echo "$failures case(s) failed" >&2
  exit 1
fi
echo "all cases passed"
