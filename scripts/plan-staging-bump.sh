#!/usr/bin/env bash
# Decides whether staging has to move to a commit whose images CI has just
# published. Compares the commit with the one staging runs now, read fresh
# from origin/main, and not with the previous push: a push whose own run was
# replaced or failed is then picked up by the next run, whatever that one
# changed (8e122b2 was lost that way).
#
# Usage: scripts/plan-staging-bump.sh <full commit SHA of main>
# Prints, for $GITHUB_OUTPUT (the reason goes to stderr):
#   bump=true|false     staging has to move to the commit
#   carried=true|false  with bump=true: the bot's branch already brings the
#                       same images, so a pull request open from it can stay
# Changes nothing but the remote-tracking branches. Needs the full history of
# main and yq (scripts/install-tools.sh). Tests: scripts/test-plan-staging-bump.sh
set -euo pipefail

fail() {
  echo "::error::$1" >&2
  exit 1
}
decide() {
  echo "$3" >&2
  echo "bump=$1"
  echo "carried=$2"
  exit 0
}

sha="${1:?usage: $0 <full commit SHA of main>}"
# Everything the images are built from: the docker job's two build contexts
paths=(backend frontend)
file=k8s/components/images/kustomization.yaml
main=origin/main
bot=origin/bot/bump-staging

# The backend's or the frontend's tag at a revision; empty without the file
tag_of() {
  git cat-file -e "$1:$file" 2>/dev/null || return 0
  git show "$1:$file" \
    | yq ".images[] | select(.name == \"ghcr.io/andrei-petrache/haki-$2\") | .newTag"
}
on_main() { git merge-base --is-ancestor "$1" "$main" 2>/dev/null; }
older() { [[ "$1" != "$2" ]] && git merge-base --is-ancestor "$1" "$2" 2>/dev/null; }
same_images() { git diff --quiet "$1" "$2" -- "${paths[@]}"; }

# The pattern lets the bot's branch be absent without hiding a failed fetch
git fetch -q --prune origin "+refs/heads/main:refs/remotes/$main" \
  "+refs/heads/bot/bump-staging*:refs/remotes/$bot*"

on_main "$sha" || fail "$sha is not a commit of main"
staging="$(tag_of "$main" backend)"
[[ "$(tag_of "$main" frontend)" == "$staging" ]] \
  || fail "Staging runs different backend and frontend tags; bump by hand"
{ [[ "$staging" =~ ^[0-9a-f]{40}$ ]] && on_main "$staging"; } \
  || fail "Staging's tag '$staging' is not a commit of main: cannot tell what changed; bump by hand"

# Never move staging back: a newer commit may already be on main, or on its
# way there on the bot's branch
bot_tag="$(tag_of "$bot" backend)"
for tag in "$staging" "$bot_tag"; do
  if older "$sha" "$tag"; then
    decide false false "Staging already moves to ${tag:0:7}, newer than ${sha:0:7}: no change"
  fi
done

# A tag that last moved back is a rollback, by git revert or with a pin.
# Compared with the older tag, the next push would undo it at once; so what
# counts is what was merged after the rollback.
base="$staging"
while read -r commit; do
  new="$(tag_of "$commit" backend)"
  old="$(tag_of "$commit^" backend)"
  [[ "$new" != "$old" ]] || continue
  if older "$new" "$old"; then
    base="$commit"
    echo "Staging was rolled back to ${new:0:7} by ${commit:0:7}" >&2
  fi
  break
done < <(git log --format=%H -G'newTag:' "$main" -- "$file")
if older "$sha" "$base"; then
  decide false false "${sha:0:7} is from before the rollback: no change"
fi

# Would merging the bot's branch move staging forward? Not if it is already
# merged, or if main's tag changed under it (its pull request then conflicts)
pending=false
if older "$staging" "$bot_tag" \
  && [[ "$(tag_of "$(git merge-base "$main" "$bot")" backend)" == "$staging" ]]; then
  pending=true
fi

if "$pending" && ! same_images "$bot_tag" "$sha"; then
  # Also when the commit is back to what staging runs (a change and its
  # revert): the branch would still bring the change
  decide true false "The bot's branch brings ${bot_tag:0:7}, whose images differ from ${sha:0:7}: bump"
elif same_images "$base" "$sha"; then
  decide false false "No change in ${paths[*]} since ${base:0:7}: staging keeps its images"
else
  git diff --stat "$base" "$sha" -- "${paths[@]}" >&2
  decide true "$pending" "The images changed since ${base:0:7}: bump to ${sha:0:7}"
fi
