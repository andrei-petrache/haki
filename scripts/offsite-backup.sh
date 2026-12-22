#!/usr/bin/env bash
# Copies prod's newest nightly backup off the PC, encrypted: the dump and the
# erasure log that the CronJob haki-backup writes (k8s/README.md, "Nightly
# backups"). Safe to run every hour: a backup already copied is not sent
# again, and an old one is deleted on time.
#
#   1. deletes remote copies 29 days old or more, by the date in their name,
#      so none reaches the 30 days a dump may be kept: also when no new copy
#      comes, down to the last one;
#   2. reads the newest dump and its erasure log from the volume, read-only,
#      into memory (/dev/shm), never onto a disk, and checks both;
#   3. encrypts them with age for a public key. The private key is not kept on
#      this PC: nothing here can open a copy;
#   4. uploads them with rclone and reads them back to compare. Never a dump
#      over 26 hours old: the bucket's own rule counts from the upload.
#      A new public key makes it copy the newest backup again;
#   5. writes the result to status.txt and status.prom, and the copied dump's
#      time to a Lease that kube-state-metrics shows to Prometheus.
#
# Any problem, a newest backup over 26 hours old included, ends with exit code
# 1 and the reason in status.txt; from the third day without a new copy with a
# warning too. "OK" is written only by a run that reached its last line.
#
# A wrong clock must not cost the copies: a file named for the future stops
# the run, and one run deletes 4 files (two nights) at most.
#
# Usage: scripts/offsite-backup.sh     (setup: docs/go-live/pc.md)
# Settings, in ~/.config/haki/offsite.env (mode 600, never in the repository):
#   AGE_RECIPIENT        the public key, age1...
#   OFFSITE_REMOTE       where to, as rclone names it: offsite:haki-backups
#   RCLONE_CONFIG_OFFSITE_*   the remote's own settings (key, endpoint)
#   HEARTBEAT_NAMESPACE  the Lease's namespace; empty or unset: no Lease
# For tests: BACKUP_DIR (a folder to read instead of the cluster) or
# BACKUP_NAMESPACE (default haki), PG_IMAGE, HAKI_OFFSITE_CONFIG and
# HAKI_OFFSITE_STATE.
# Needs age, rclone, docker, kubectl, python3.
set -euo pipefail
umask 077
# A scheduled task has no login shell, so no ~/.local/bin
PATH="$HOME/.local/bin:$PATH"

config="${HAKI_OFFSITE_CONFIG:-$HOME/.config/haki/offsite.env}"
state="${HAKI_OFFSITE_STATE:-$HOME/.local/state/haki-offsite}"
day=86400
delete_after=$((29 * day))
too_old=$((26 * 3600))
warn_after=$((2 * day)) # the third day begins
first_gone=$((27 * day)) # the bucket's rule (docs/go-live/pc.md, part 4)
ahead=600 # a file's name may be this much ahead of the clock
max_deletions=4
node=haki-control-plane
k=(kubectl --context kind-haki --request-timeout=20s)

mkdir -p "$state"
exec 9> "$state/lock"
flock -n 9 || { echo "Another run is in progress"; exit 0; }

# Plain files that a killed run left in memory. Named after the state folder,
# because the lock is: another folder's run may be using its own
shm="/dev/shm/haki-offsite.$(realpath "$state" | sha256sum | cut -c1-12)"
rm -rf "$shm".*

# The time of the newest dump known to be off the PC; 0 before the first, and
# when the file is empty (a full disk) or from a clock that was ahead
copied="$(cat "$state/copied" 2> /dev/null || true)"
[[ "$copied" =~ ^[0-9]{1,12}$ ]] || copied=0
((copied <= $(date +%s) + ahead)) || copied=0
reason=""
problems=""
step="starting"
tmp=""
child=""
complete=0

save() { # <file> <text>: whole or not at all, also on a full disk
  if printf '%s\n' "$2" > "$state/$1.new" && mv "$state/$1.new" "$state/$1"; then return 0; fi
  rm -f "$state/$1.new"
  return 1
}

finish() {
  local code=$? ok=0 text now
  set +e
  trap '' TERM HUP INT
  [[ -z "$tmp" ]] || rm -rf "${tmp:?}"
  now="$(date +%s)"
  if ((code == 0 && complete)); then
    ok=1
    text="OK: the backup of $(date -d "@$copied" '+%F %H:%M') is off the PC"
    echo "$text"
  else
    ((code)) || code=1
    text="FAILED: ${reason:-stopped while $step}${problems:+; also: $problems}"
    if ((copied > 0 && now - copied >= warn_after)); then
      text+=". WARNING: the newest copy off the PC is $(((now - copied) / day)) days old. Old copies are deleted even when no new one comes: after $(date -d "@$((copied + first_gone))" +%F) there may be none"
    fi
    echo "$text" >&2
  fi
  if ! save status.txt "$(date '+%F %H:%M') $text"; then
    echo "$state/status.txt could not be written: is the disk full?" >&2
    ok=0
    code=1
  fi
  save status.prom "# HELP haki_offsite_dump_timestamp_seconds When the newest dump off the PC was made (0: none yet).
# TYPE haki_offsite_dump_timestamp_seconds gauge
haki_offsite_dump_timestamp_seconds $copied
# HELP haki_offsite_last_run_timestamp_seconds When scripts/offsite-backup.sh last ran.
# TYPE haki_offsite_last_run_timestamp_seconds gauge
haki_offsite_last_run_timestamp_seconds $now
# HELP haki_offsite_last_run_success Whether that run succeeded.
# TYPE haki_offsite_last_run_success gauge
haki_offsite_last_run_success $ok"
  exit "$code"
}
trap finish EXIT

# The task was ended, its window closed, or Windows is shutting down
stopped() {
  reason="stopped by $1 while $step"
  [[ -z "$child" ]] || kill "$child" 2> /dev/null || true
  exit 143
}
trap 'stopped SIGTERM' TERM
trap 'stopped SIGHUP' HUP
trap 'stopped SIGINT' INT

fail() {
  reason="$1"
  exit 1
}

# What must not keep tonight's copy from leaving; the run still ends as failed
problem() {
  echo "$1" >&2
  problems+="${problems:+; }$1"
}

# 20261222-003000 (UTC, as the CronJob names its files) -> seconds; fails for
# a date that does not exist
epoch() { date -u -d "${1:0:8} ${1:9:2}:${1:11:2}:${1:13:2}" +%s 2> /dev/null; }

future() { # <file> <where>
  fail "$1 in $2 is named for a time that has not come, so nothing was copied or deleted. Is the PC's clock right (type: date)? If it is, that name is wrong: move the file away"
}

step="reading $config"
[[ -r "$config" ]] || fail "$config is missing (docs/go-live/pc.md)"
[[ "$(stat -c %a "$config")" == 600 ]] || fail "$config must have mode 600: it holds a key"
set -a
# shellcheck source=/dev/null
. "$config"
set +a
[[ "${AGE_RECIPIENT:-}" == age1* ]] || fail "AGE_RECIPIENT must be an age public key (age1...)"
[[ -n "${OFFSITE_REMOTE:-}" ]] || fail "OFFSITE_REMOTE is not set"
for tool in age rclone docker python3; do
  command -v "$tool" > /dev/null || fail "$tool is not installed"
done
# The remote's settings come from the environment, not from rclone's file
export RCLONE_CONFIG=/dev/null

# Remote copies as "<stamp> <name>", oldest first, with what an interrupted
# upload to a folder left (.partial); other files there are left alone
remote_copies() {
  rclone lsf --files-only "$OFFSITE_REMOTE" \
    | sed -nE 's/^((haki|erasures)-([0-9]{8}-[0-9]{6})\.(dump|jsonl)\.age(\.[^.]+\.partial)?)$/\3 \1/p' \
    | sort
}

step="listing the copies in $OFFSITE_REMOTE (no network, a wrong key, or the disk is not there?)"
copies="$(remote_copies)"

step="deleting old copies"
now="$(date +%s)"
due=()
while read -r stamp name; do
  [[ -n "$stamp" ]] || continue
  if ! made="$(epoch "$stamp")"; then
    problem "$name in $OFFSITE_REMOTE has a date that does not exist, so it would never be deleted: delete it by hand"
  elif ((made > now + ahead)); then
    future "$name" "$OFFSITE_REMOTE"
  elif ((now - made >= delete_after)); then
    due+=("$name")
  fi
done <<< "$copies"
for name in "${due[@]:0:max_deletions}"; do
  if rclone deletefile "$OFFSITE_REMOTE/$name"; then
    echo "Deleted $name (29 days old or more)"
  else
    problem "$name is 29 days old or more and could not be deleted"
  fi
done
if ((${#due[@]} > max_deletions)); then
  problem "${#due[@]} files are 29 days old or more, and one run deletes $max_deletions. After days with the PC off that is normal, and the next runs delete the rest. Otherwise the PC's clock is wrong (type: date): set it right now, or the copies go"
fi
copies="$(remote_copies)"

step="finding the backups' volume (is the cluster up?)"
if [[ -n "${BACKUP_DIR:-}" ]]; then
  dir="$BACKUP_DIR"
  src=()
else
  volume="$("${k[@]}" -n "${BACKUP_NAMESPACE:-haki}" get pvc haki-backups -o jsonpath='{.spec.volumeName}')"
  [[ -n "$volume" ]] || fail "the volume haki-backups is still empty: no nightly backup has run yet"
  dir="$("${k[@]}" get pv "$volume" -o jsonpath='{.spec.hostPath.path}{.spec.local.path}')"
  src=(docker exec "$node")
fi

step="finding the newest backup"
stamps="$("${src[@]}" find "$dir" -maxdepth 1 -type f -name 'haki-*.dump' -printf '%f\n' \
  | sed -nE 's/^haki-([0-9]{8}-[0-9]{6})\.dump$/\1/p' | sort)"
stamp=""
dump_time=0
while read -r found; do
  [[ -n "$found" ]] || continue
  if ! made="$(epoch "$found")"; then
    problem "haki-$found.dump in $dir has a date that does not exist: ignored"
    continue
  fi
  ((made <= now + ahead)) || future "haki-$found.dump" "$dir"
  stamp="$found"
  dump_time="$made"
done <<< "$stamps"
[[ -n "$stamp" ]] || fail "there is no backup in $dir"
dump="haki-$stamp.dump"
log="erasures-$stamp.jsonl"
hours=$(((now - dump_time) / 3600))

# After a sleep the PC goes on where it was, hours or days later
still_young() {
  now="$(date +%s)"
  hours=$(((now - dump_time) / 3600))
  ((now - dump_time <= too_old)) \
    || fail "$1 is $hours hours old by now, and over 26 is too old to send. The PC slept, or the run was slow: the next run takes the newest backup"
}

# pg_restore in the PostgreSQL that wrote the dump. Only its own error means a
# damaged dump; anything else is Docker's (not running, no image, no memory)
read_dump() { # <file for the output> <pg_restore arguments>...
  local to="$1" code=0 why
  shift
  docker run --rm -i --network none --memory 512m "$image" pg_restore "$@" \
    < "$tmp/$dump" > "$to" 2> "$tmp/errors" || code=$?
  ((code)) || return 0
  cat "$tmp/errors" >&2
  why="$(grep -m1 '^pg_restore: error' "$tmp/errors" || true)"
  [[ -z "$why" ]] || fail "$dump is damaged: $why"
  why="$(grep -vE '^[[:space:]]*$|--help' "$tmp/errors" | tail -n 1 || true)"
  fail "$dump could not be checked, so it was not copied: Docker did not run the check (exit code $code${why:+: $why})"
}

on_remote() { grep -qxF "$stamp $1.age" <<< "$copies"; }
# With the key it was encrypted for: a copy for another key does not count
verified="$(cat "$state/verified" 2> /dev/null || true)"
new_key=""
[[ "$verified" != "$stamp "* || "$verified" == "$stamp $AGE_RECIPIENT" ]] || new_key=" for the new key"
if [[ "$verified" == "$stamp $AGE_RECIPIENT" ]] && on_remote "$dump" && on_remote "$log"; then
  echo "$dump was copied before"
elif ((now - dump_time > too_old)); then
  fail "the newest nightly backup is $hours hours old, and it is not copied$new_key: over 26 hours is too old to send. The CronJob haki-backup has not run since"
else
  [[ -z "$new_key" ]] || echo "AGE_RECIPIENT changed: copying $dump again$new_key"
  step="reading $dump and $log (is Docker running?)"
  tmp="$(mktemp -d "$shm.XXXXXX")"
  there="$("${src[@]}" find "$dir" -maxdepth 1 -type f -name "$log")"
  [[ -n "$there" ]] || fail "$dump has no erasure log: that night's backup failed or is still running"
  for f in "$dump" "$log"; do
    "${src[@]}" cat "$dir/$f" > "$tmp/$f"
    want="$("${src[@]}" sha256sum "$dir/$f" | cut -d' ' -f1)"
    [[ "$(sha256sum < "$tmp/$f" | cut -d' ' -f1)" == "$want" ]] || fail "$f changed while it was read"
  done

  step="checking $dump"
  image="${PG_IMAGE:-$("${k[@]}" -n haki get cronjob haki-backup \
    -o jsonpath='{.spec.jobTemplate.spec.template.spec.initContainers[0].image}')}"
  # All of it, data included, to nowhere
  read_dump /dev/null -f /dev/null
  step="checking $log"
  # An empty log is right while nobody has erased anything. The log is
  # exported after the dump and only grows, so it has at least the entries
  # that the dump's own table has: fewer, and it was cut short
  read_dump "$tmp/erased" --data-only --table=erasures -f -
  entries="$(awk '/^COPY public\.erasures /{on = 1; next} /^\\\.$/{on = 0} on{n++} END{print n + 0}' "$tmp/erased")"
  python3 - "$tmp/$log" "$entries" <<'PY' || fail "$log is damaged"
import json, sys

fields = {"user_id", "user_created_at", "kind", "purpose", "erased_at"}
number = 0
for number, line in enumerate(open(sys.argv[1], encoding="utf-8"), 1):
    try:
        good = set(json.loads(line)) == fields
    except (ValueError, TypeError):
        good = False
    if not good:
        sys.exit(f"line {number} is not an erasure entry")
if number < int(sys.argv[2]):
    sys.exit(f"{number} entries, but the dump made before it has {sys.argv[2]}")
PY

  # The log first: a dump off the PC always has its log next to it
  for f in "$log" "$dump"; do
    step="encrypting $f"
    age -r "$AGE_RECIPIENT" -o "$tmp/$f.age" "$tmp/$f"
    still_young "$dump"
    step="uploading $f.age"
    echo "Uploading $f.age"
    # In the background: bash acts on a signal during wait, but not while a
    # program runs in the foreground
    rclone copyto "$tmp/$f.age" "$OFFSITE_REMOTE/$f.age" &
    child=$!
    wait "$child"
    child=""
    step="reading $f.age back"
    [[ "$(rclone cat "$OFFSITE_REMOTE/$f.age" | sha256sum)" == "$(sha256sum < "$tmp/$f.age")" ]] \
      || fail "the uploaded $f.age differs from the one sent"
  done
  step="noting in $state what was copied (is the disk full?)"
  save verified "$stamp $AGE_RECIPIENT"
  echo "Copied $dump and $log"
fi
step="noting in $state what was copied (is the disk full?)"
copied="$dump_time"
save copied "$copied"

if [[ -n "${HEARTBEAT_NAMESPACE:-}" ]]; then
  step="writing the Lease haki-offsite-copy (the backup itself is copied)"
  "${k[@]}" -n "$HEARTBEAT_NAMESPACE" apply -f - > /dev/null <<YAML
apiVersion: coordination.k8s.io/v1
kind: Lease
metadata:
  name: haki-offsite-copy
  labels: {app.kubernetes.io/part-of: haki, app.kubernetes.io/component: backup}
spec:
  holderIdentity: offsite-backup
  renewTime: "$(date -u -d "@$copied" '+%FT%T.000000Z')"
YAML
fi

now="$(date +%s)"
hours=$(((now - copied) / 3600))
((now - copied <= too_old)) \
  || problem "the newest nightly backup is $hours hours old: the CronJob haki-backup has not run since"
if [[ -n "$problems" ]]; then
  reason="$problems (the newest backup is copied)"
  problems=""
  exit 1
fi
complete=1
