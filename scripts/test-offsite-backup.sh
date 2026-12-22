#!/usr/bin/env bash
# Tests scripts/offsite-backup.sh and offsite-restore-test.sh end to end with
# made-up data: a throwaway database migrated by the backend's image, a dump
# and an erasure log named as the CronJob names them, a copy to a local folder
# and to a local S3 server (rclone's own), a restore from the encrypted copy,
# and the failures that must be loud. It touches neither prod nor the cluster.
#
# Usage: scripts/test-offsite-backup.sh <backend image>
# Needs age, rclone, docker. CI runs it in the job docker (backend).
set -euo pipefail

backend_image="${1:?usage: $0 <backend image>}"
here="$(cd "$(dirname "$0")" && pwd)"
pg_image="$(sed -nE 's/^ *image: *(postgres:[^ ]+).*/\1/p' "$here/../compose.yaml" | head -n 1)"
rclone_image="rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134"
id="haki-offsite-test-$$"
work="$(mktemp -d)"
trap 'docker rm -f "$id-db" "$id-s3" > /dev/null 2>&1 || true; rm -rf "${work:?}"' EXIT

fail() { echo "FAIL: $1" >&2; exit 1; }
pass() { echo "ok  $1"; }

export HAKI_OFFSITE_CONFIG="$work/offsite.env" HAKI_OFFSITE_STATE="$work/state"
export BACKUP_DIR="$work/backups" PG_IMAGE="$pg_image" BACKEND_IMAGE="$backend_image"
mkdir -p "$BACKUP_DIR" "$work/folder" "$work/s3/bucket"

echo "== A made-up database, dump and erasure log"
docker run -d --name "$id-db" --network none --tmpfs /var/lib/postgresql \
  -e POSTGRES_PASSWORD=made-up -e POSTGRES_DB=haki_offsite_test "$pg_image" > /dev/null
for _ in $(seq 60); do
  docker exec "$id-db" pg_isready -q -h 127.0.0.1 -U postgres && break
  sleep 1
done
backend() {
  docker run --rm -i --network "container:$id-db" -e DB_HOST=127.0.0.1 -e DB_PORT=5432 \
    -e DB_USER=postgres -e DB_PASSWORD=made-up -e DB_NAME=haki_offsite_test "$backend_image" "$@"
}
sql() { docker exec "$id-db" psql -qAt -v ON_ERROR_STOP=1 -U postgres -d haki_offsite_test -c "$1"; }
dump_to() { docker exec "$id-db" pg_dump -Fc -U postgres -d haki_offsite_test > "$BACKUP_DIR/haki-$1.dump"; }
log_to() {
  backend sh -c 'python -m app.erasures export /tmp/e.jsonl 2> /dev/null; cat /tmp/e.jsonl' \
    > "$BACKUP_DIR/erasures-$1.jsonl"
}
# This test's plain files in memory: offsite-backup.sh names them after the
# state folder. Other runs on the same machine have their own
plain_files() {
  find /dev/shm -maxdepth 1 -name "haki-offsite.$(realpath "$HAKI_OFFSITE_STATE" | sha256sum | cut -c1-12).*"
}
stamp_of() { date -u -d "$1" +%Y%m%d-%H%M%S; }
backend alembic upgrade head 2> /dev/null
sql "insert into users (email, password_hash)
     select 'user' || n || '@example.com', 'x' from generate_series(1, 5) n"
now="$(stamp_of now)"
dump_to "$now"
# User 5 deletes their account after the dump, before the log is exported
sql "insert into erasures (user_id, user_created_at, kind, erased_at)
     select id, created_at, 'account', now() from users where email = 'user5@example.com'"
log_to "$now"
[[ "$(wc -l < "$BACKUP_DIR/erasures-$now.jsonl")" == 1 ]] || fail "the made-up erasure log should have one line"

age-keygen -o "$work/key.txt" 2> /dev/null
recipient="$(age-keygen -y "$work/key.txt")"
docker run -d --name "$id-s3" -p 127.0.0.1::8080 -v "$work/s3:/data" --user "$(id -u):$(id -g)" \
  "$rclone_image" serve s3 --addr :8080 --auth-key test-id,test-secret /data > /dev/null
port="$(docker port "$id-s3" 8080 | head -n 1 | sed 's/.*://')"

settings() { # <remote>
  cat > "$HAKI_OFFSITE_CONFIG" <<CONF
AGE_RECIPIENT=$recipient
OFFSITE_REMOTE=$1
RCLONE_CONFIG_OFFSITE_TYPE=s3
RCLONE_CONFIG_OFFSITE_PROVIDER=Other
RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=test-id
RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=test-secret
RCLONE_CONFIG_OFFSITE_ENDPOINT=http://127.0.0.1:$port
RCLONE_CONFIG_OFFSITE_FORCE_PATH_STYLE=true
RCLONE_CONFIG_OFFSITE_NO_CHECK_BUCKET=true
CONF
  chmod 600 "$HAKI_OFFSITE_CONFIG"
}
run() { "$here/offsite-backup.sh" > "$work/out" 2>&1; }
metric() { sed -n "s/^haki_offsite_$1 //p" "$HAKI_OFFSITE_STATE/status.prom"; }
must_fail() { # <what> <words in status.txt>
  if run; then fail "$1: the run succeeded"; fi
  grep -q "FAILED: .*$2" "$HAKI_OFFSITE_STATE/status.txt" || fail "$1: $(cat "$HAKI_OFFSITE_STATE/status.txt")"
  [[ "$(metric last_run_success)" == 0 ]] || fail "$1: status.prom says success"
  pass "loud: $1"
}

for kind in folder s3; do
  echo "== Copy to a local $kind"
  rm -rf "${HAKI_OFFSITE_STATE:?}"
  case $kind in
    folder) there="$work/folder"; settings "$there" ;;
    s3) there="$work/s3/bucket"; settings offsite:bucket ;;
  esac
  past="$(stamp_of '29 days ago 1 hour ago')"
  kept="$(stamp_of '28 days ago')"
  touch "$there/haki-$past.dump.age" "$there/erasures-$past.jsonl.age" "$there/haki-$kept.dump.age" "$there/note.txt"
  run || fail "the copy: $(cat "$work/out")"
  want="$(printf '%s\n' "erasures-$now.jsonl.age" "haki-$kept.dump.age" "haki-$now.dump.age" note.txt | sort)"
  [[ "$(find "$there" -type f -printf '%f\n' | sort)" == "$want" ]] || fail "unexpected files: $(ls "$there")"
  pass "copied; 29 days and older deleted; 28 days and other files kept"
  [[ "$(head -c 21 "$there/haki-$now.dump.age")" == age-encryption.org/v1 ]] || fail "the dump is not encrypted"
  if grep -qa 'example.com\|PGDMP' "$there/haki-$now.dump.age"; then fail "plain data in the copy"; fi
  pass "encrypted"
  [[ "$(metric last_run_success)" == 1 && "$(metric dump_timestamp_seconds)" -gt $(($(date +%s) - 3600)) ]] \
    || fail "status.prom: $(cat "$HAKI_OFFSITE_STATE/status.prom")"
  run || fail "a second run: $(cat "$work/out")"
  grep -q "was copied before" "$work/out" || fail "the second run copied again"
  pass "a second run sends nothing"
  # The key as a person gives it: pasted, one line
  grep AGE-SECRET-KEY "$work/key.txt" | "$here/offsite-restore-test.sh" > "$work/out" 2>&1 \
    || fail "the restore: $(cat "$work/out")"
  grep -q '^users 4$' "$work/out" || fail "5 users, 1 erased, should leave 4: $(cat "$work/out")"
  pass "restored from the copy; the account erased after the dump is gone again"
done

echo "== What must be loud"
age-keygen -o "$work/other.txt" 2> /dev/null
if "$here/offsite-restore-test.sh" "$work/other.txt" > "$work/out" 2>&1; then fail "another key opened the copy"; fi
grep -q "no identity matched" "$work/out" || fail "another key: $(cat "$work/out")"
pass "loud: a restore with the wrong key"
next="$(stamp_of '1 minute')"
printf 'half a dump' > "$BACKUP_DIR/haki-$next.dump"
must_fail "a dump without its erasure log" "no erasure log"
cp "$BACKUP_DIR/erasures-$now.jsonl" "$BACKUP_DIR/erasures-$next.jsonl"
size="$(stat -c %s "$BACKUP_DIR/haki-$now.dump")"
head -c $((size - 200)) "$BACKUP_DIR/haki-$now.dump" > "$BACKUP_DIR/haki-$next.dump"
must_fail "a dump cut short" "haki-$next.dump is damaged: pg_restore: error"
cp "$BACKUP_DIR/haki-$now.dump" "$BACKUP_DIR/haki-$next.dump"
echo '{"user_id": 1}' >> "$BACKUP_DIR/erasures-$next.jsonl"
must_fail "a damaged erasure log" "is damaged"
[[ "$(metric dump_timestamp_seconds)" -gt 0 ]] || fail "a failure must keep the last good copy's time"
[[ -z "$(plain_files)" ]] || fail "plain files left in /dev/shm"
rm -- "${BACKUP_DIR:?}"/*
# User 5's erasure is in this dump, so an empty log was cut short
now="$(stamp_of now)"
dump_to "$now"
: > "$BACKUP_DIR/erasures-$now.jsonl"
must_fail "an empty erasure log, though the dump has an erasure" "erasures-$now.jsonl is damaged"
log_to "$now"

fresh() { # an empty folder as the remote, and no memory of earlier runs
  rm -rf "${HAKI_OFFSITE_STATE:?}" "${work:?}/folder"
  mkdir -p "$HAKI_OFFSITE_STATE" "$work/folder"
  settings "$work/folder"
}
there="$work/folder"
files_there() { find "$there" -type f -printf '%f\n' | sort; }
status_says() { grep -q "$1" "$HAKI_OFFSITE_STATE/status.txt" || fail "status.txt: $(cat "$HAKI_OFFSITE_STATE/status.txt")"; }

echo "== Stopped halfway"
for signal in TERM HUP INT; do
  fresh
  # 1 KiB a second: the dump takes minutes
  echo "RCLONE_BWLIMIT=1k" >> "$HAKI_OFFSITE_CONFIG"
  # A shell starts background programs with INT ignored; a real run is not
  env --default-signal=INT "$here/offsite-backup.sh" > "$work/out" 2>&1 &
  pid=$!
  for _ in $(seq 120); do
    if grep -q "^Uploading haki-" "$work/out"; then break; fi
    sleep 0.5
  done
  grep -q "^Uploading haki-" "$work/out" || fail "the slow upload did not start: $(cat "$work/out")"
  plain="$(plain_files)"
  kill -s "$signal" "$pid"
  code=0
  SECONDS=0
  wait "$pid" || code=$?
  ((code != 0 && SECONDS < 20)) || fail "SIG$signal: exit code $code after $SECONDS s"
  status_says "FAILED: stopped by SIG$signal while uploading haki-$now.dump.age"
  [[ "$(metric last_run_success)" == 0 && "$(metric dump_timestamp_seconds)" == 0 ]] || fail "SIG$signal: status.prom claims a copy"
  [[ -n "$plain" ]] || fail "SIG$signal: the run had no files in /dev/shm, so this test looks in the wrong place"
  [[ -z "$(plain_files)" ]] || fail "SIG$signal left plain files in /dev/shm"
  pass "loud: SIG$signal during the upload"
done
settings "$there"
run || fail "the run after a stopped one: $(cat "$work/out")"
status_says "OK: the backup of"
pass "the next run copies"

echo "== A new key"
cp "$HAKI_OFFSITE_CONFIG" "$work/first.env"
sed -i "s/^AGE_RECIPIENT=.*/AGE_RECIPIENT=$(age-keygen -y "$work/other.txt")/" "$HAKI_OFFSITE_CONFIG"
run || fail "the run with a new key: $(cat "$work/out")"
grep -q "copying haki-$now.dump again for the new key" "$work/out" || fail "a new key: $(cat "$work/out")"
for f in "haki-$now.dump" "erasures-$now.jsonl"; do
  age -d -i "$work/other.txt" "$there/$f.age" | cmp -s - "$BACKUP_DIR/$f" || fail "the new key does not open $f.age"
  if age -d -i "$work/key.txt" "$there/$f.age" > /dev/null 2>&1; then fail "the old key still opens $f.age"; fi
done
run || fail "the second run with a new key: $(cat "$work/out")"
grep -q "was copied before" "$work/out" || fail "the second run with a new key copied again"
cp "$work/first.env" "$HAKI_OFFSITE_CONFIG"
pass "a new key: the newest backup is copied again, and only the new key opens it"

echo "== Docker fails, or the PC sleeps"
fresh
mkdir "$work/bin"
printf '#!/bin/sh\necho "Cannot connect to the Docker daemon" >&2\nexit 1\n' > "$work/bin/docker"
chmod 755 "$work/bin/docker"
PATH="$work/bin:$PATH" must_fail "Docker is not running" "could not be checked.*Cannot connect to the Docker daemon"
status_lacks() { if grep -q "$1" "$HAKI_OFFSITE_STATE/status.txt"; then fail "status.txt: $(cat "$HAKI_OFFSITE_STATE/status.txt")"; fi; }
status_lacks damaged
PG_IMAGE=NOT-AN-IMAGE must_fail "the check's image does not start" "could not be checked.*invalid reference"
status_lacks damaged
rm "$work/bin/docker"
# The PC sleeps for 27 hours while the first file is encrypted
cat > "$work/bin/age" <<SH
#!/bin/sh
touch "$work/slept"
exec "$(command -v age)" "\$@"
SH
cat > "$work/bin/date" <<SH
#!/bin/sh
if [ "\$*" = +%s ] && [ -e "$work/slept" ]; then set -- -d '27 hours' +%s; fi
exec "$(command -v date)" "\$@"
SH
chmod 755 "$work/bin/age" "$work/bin/date"
PATH="$work/bin:$PATH" must_fail "the PC slept before the upload" "27 hours old by now"
[[ -z "$(files_there)" ]] || fail "a dump too old by then was sent: $(files_there)"
settings "$there"
run || fail "the run after those: $(cat "$work/out")"

echo "== A full disk, and other runs' files"
: > "$HAKI_OFFSITE_STATE/copied"
chmod 644 "$HAKI_OFFSITE_CONFIG"
must_fail "an empty file 'copied' does not break the report" "mode 600"
settings "$there"
# What is written there fails with "no space left on device"
ln -s /dev/full "$HAKI_OFFSITE_STATE/copied.new"
must_fail "a full disk" "is the disk full"
other="$(mktemp -d /dev/shm/haki-offsite.another-folder.XXXXXX)"
code=0
run || code=$?
rmdir "$other" || fail "a run deleted another state folder's files in /dev/shm"
((code == 0)) || fail "the run beside another one: $(cat "$work/out")"
pass "another state folder's files are left alone"

echo "== Old copies, and a wrong clock"
old_copies() { # <days ago>...
  local d s
  for d in "$@"; do
    s="$(stamp_of "$d days ago")"
    touch "$there/haki-$s.dump.age" "$there/erasures-$s.jsonl.age"
  done
}
fresh
old_copies 40 41 42 43 44
must_fail "more old copies than one run deletes" "10 files are 29 days old or more, and one run deletes 4"
[[ "$(files_there | wc -l)" == 8 ]] || fail "4 of 10 old files should be gone and 2 new there: $(files_there)"
[[ -f "$there/haki-$now.dump.age" ]] || fail "old copies kept the new one from leaving"
[[ -z "$(find "$there" -name "*-$(date -u -d '44 days ago' +%Y%m%d)-*")" ]] || fail "the oldest should go first: $(files_there)"
if run; then fail "6 old files left: the second run should still say so"; fi
run || fail "the third run: $(cat "$work/out")"
[[ "$(files_there | wc -l)" == 2 ]] || fail "old copies left: $(files_there)"
pass "4 files a run, the oldest first, and the new copy leaves"
bad="haki-20261399-000000.dump.age"
touch "$there/$bad"
must_fail "a remote name with an impossible date" "$bad .*delete it by hand.*the newest backup is copied"
fresh
old_copies 40
tomorrow="$(stamp_of '1 day')"
touch "$there/haki-$tomorrow.dump.age"
must_fail "a remote copy from the future" "haki-$tomorrow.dump.age .*has not come"
[[ "$(files_there | wc -l)" == 3 ]] || fail "it should stop before it deletes: $(files_there)"
fresh
cp "$BACKUP_DIR/haki-$now.dump" "$BACKUP_DIR/haki-$tomorrow.dump"
cp "$BACKUP_DIR/erasures-$now.jsonl" "$BACKUP_DIR/erasures-$tomorrow.jsonl"
must_fail "a backup from the future" "haki-$tomorrow.dump .*has not come"
[[ -z "$(files_there)" ]] || fail "something was copied: $(files_there)"

echo "== No new backup"
rm -- "${BACKUP_DIR:?}"/*
old="$(stamp_of '27 hours ago')"
dump_to "$old"
log_to "$old"
must_fail "a backup of 27 hours, not copied" "27 hours old, and it is not copied"
[[ -z "$(files_there)" ]] || fail "an old dump was sent: $(files_there)"
touch "$there/haki-$old.dump.age" "$there/erasures-$old.jsonl.age"
echo "$old $recipient" > "$HAKI_OFFSITE_STATE/verified"
must_fail "a backup of 27 hours, copied in time" "27 hours old: .*(the newest backup is copied)"
if grep -q WARNING "$HAKI_OFFSITE_STATE/status.txt"; then fail "the third day's warning came on the second"; fi

health() { HAKI_NODE="$id-none" "$here/pc-health.sh" > "$work/out" 2>&1 || true; }
health_says() { grep -q "$1" "$work/out" || fail "pc-health.sh should say '$1': $(cat "$work/out")"; }
fresh
health
health_says "^WARNING: .*could not write its result"
date -d '49 hours ago' +%s > "$HAKI_OFFSITE_STATE/copied"
must_fail "the third day without a new copy" "WARNING: the newest copy off the PC is 2 days old"
health
health_says "^WARNING: the last copy failed"
health_says "^WARNING: the newest copy off the PC is 2 days old"
health_says "^RESULT: .*the copy of the backup off the PC needs you"
rm -- "${BACKUP_DIR:?}"/*
now="$(stamp_of now)"
dump_to "$now"
log_to "$now"
run || fail "the copy after days without one: $(cat "$work/out")"
health
if grep -q WARNING "$work/out"; then fail "pc-health.sh warns after a good copy: $(cat "$work/out")"; fi
touch -d '25 hours ago' "$HAKI_OFFSITE_STATE/status.txt"
health
health_says "^WARNING: that run is old"
pass "pc-health.sh warns: failed, third day, no run for a day"

echo "== No way there"
settings offsite:bucket
# rclone tries for minutes; once is enough here
printf '%s\n' RCLONE_RETRIES=1 RCLONE_LOW_LEVEL_RETRIES=1 >> "$HAKI_OFFSITE_CONFIG"
docker stop "$id-s3" > /dev/null
must_fail "the destination is unreachable" "listing the copies"
settings "$work/not-there"
must_fail "the disk is not plugged in" "listing the copies"
chmod 644 "$HAKI_OFFSITE_CONFIG"
must_fail "settings others can read" "mode 600"
echo "PASS"
