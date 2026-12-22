#!/usr/bin/env bash
# Proves that the copy off the PC can be restored: downloads the newest dump
# and erasure log, decrypts them with the private key, restores them into a
# throwaway PostgreSQL that lives in memory, applies the erasure log, prints
# how many rows each table has, and removes everything. It never touches prod.
#
# Usage: scripts/offsite-restore-test.sh [private key file]
# Without a file it asks for the key, so that the key never reaches a disk.
# Reads the settings of scripts/offsite-backup.sh. The images come from the
# cluster's CronJob; without a cluster (a new PC) give them in PG_IMAGE and
# BACKEND_IMAGE. Needs age, rclone, docker.
set -euo pipefail
umask 077
PATH="$HOME/.local/bin:$PATH"

if (($#)); then
  key="$(cat "$1")"
else
  read -rsp "Paste the private key (AGE-SECRET-KEY-1..., it is not shown), then Enter: " key
  echo
fi
[[ "$key" == *AGE-SECRET-KEY-* ]] || { echo "That is not an age private key" >&2; exit 1; }
config="${HAKI_OFFSITE_CONFIG:-$HOME/.config/haki/offsite.env}"
set -a
# shellcheck source=/dev/null
. "$config"
set +a
export RCLONE_CONFIG=/dev/null

image_of() {
  kubectl --context kind-haki -n haki get cronjob haki-backup \
    -o jsonpath="{.spec.jobTemplate.spec.template.spec.$1[0].image}"
}
pg_image="${PG_IMAGE:-$(image_of initContainers)}"
backend_image="${BACKEND_IMAGE:-$(image_of containers)}"

tmp="$(mktemp -d /dev/shm/haki-restore.XXXXXX)"
db="haki-restore-test-$$"
trap 'docker rm -f "$db" > /dev/null 2>&1 || true; rm -rf "${tmp:?}"' EXIT

newest() { rclone lsf --files-only "$OFFSITE_REMOTE" | grep -E "$1" | sort | tail -n 1; }
dump="$(newest '^haki-[0-9]{8}-[0-9]{6}\.dump\.age$')" \
  || { echo "No dump in $OFFSITE_REMOTE" >&2; exit 1; }
log="$(newest '^erasures-[0-9]{8}-[0-9]{6}\.jsonl\.age$')" \
  || { echo "No erasure log in $OFFSITE_REMOTE" >&2; exit 1; }
echo "== $dump and $log, from $OFFSITE_REMOTE"
for f in "$dump" "$log"; do
  rclone copyto "$OFFSITE_REMOTE/$f" "$tmp/$f"
  age -d -i - -o "$tmp/${f%.age}" "$tmp/$f" <<< "$key"
done
echo "== Decrypted"

# In memory, without a network: only containers that join it reach it
export POSTGRES_PASSWORD="$RANDOM$RANDOM$RANDOM" POSTGRES_DB=haki_restore_test
docker run -d --name "$db" --network none --tmpfs /var/lib/postgresql \
  -e POSTGRES_PASSWORD -e POSTGRES_DB "$pg_image" > /dev/null
# Over TCP: the socket answers while the image is still setting up
for _ in $(seq 60); do
  docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d haki_restore_test && break
  sleep 1
done
docker exec -i "$db" pg_restore --no-owner --no-privileges --exit-on-error \
  -U postgres -d haki_restore_test < "$tmp/${dump%.age}"
echo "== Restored into a throwaway database"

# Through stdin: the image's own user could not read the file
DB_PASSWORD="$POSTGRES_PASSWORD" docker run --rm -i --network "container:$db" \
  -e DB_HOST=127.0.0.1 -e DB_PORT=5432 -e DB_USER=postgres \
  -e DB_NAME=haki_restore_test -e DB_PASSWORD \
  "$backend_image" python -m app.erasures reapply /dev/stdin < "$tmp/${log%.age}"

echo "== Rows per table"
docker exec "$db" psql -U postgres -d haki_restore_test -At -F ' ' -c "
  select table_name, (xpath('/row/c/text()',
    query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
echo "RESTORE OK: ${dump%.age}. The throwaway database is removed now."
