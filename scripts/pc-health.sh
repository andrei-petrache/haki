#!/usr/bin/env bash
# Says whether prod, staging and ArgoCD are up on this PC, layer by layer:
# Docker, the kind node, Kubernetes, each environment, ArgoCD's applications.
# It only reads. After a restart, --wait gives them time to come back. It also
# shows the last run of scripts/offsite-backup.sh, and warns when that failed,
# is over a day old, or the newest copy is two days old or more.
#
# Usage: scripts/pc-health.sh [--wait <minutes>]     (default: check once)
# Exit code 0 when everything is up, 1 when something is not. A late copy does
# not change it, because the app is up; the last line says it.
set -uo pipefail
PATH="$HOME/.local/bin:$PATH"

minutes=0
case "${1:-}" in
  "") ;;
  --wait) minutes="${2:?usage: $0 [--wait <minutes>]}" ;;
  *) echo "usage: $0 [--wait <minutes>]" >&2; exit 2 ;;
esac
[[ "$minutes" =~ ^[0-9]+$ ]] || { echo "--wait takes whole minutes" >&2; exit 2; }

node="${HAKI_NODE:-haki-control-plane}"
k=(kubectl --context kind-haki --request-timeout=10s)
report=""
bad=0

line() { report+="$(printf '%-5s %-18s %s' "$1" "$2" "$3")"$'\n'; }
ok() { line ok "$1" "$2"; }
down() { line DOWN "$1" "$2"; bad=1; }

check_workloads() { # <namespace>: every Deployment and StatefulSet has all its pods
  local list missing
  list="$("${k[@]}" -n "$1" get deployments,statefulsets \
    -o jsonpath='{range .items[*]}{.metadata.name} {.spec.replicas} {.status.readyReplicas}{"\n"}{end}' 2> /dev/null)"
  missing="$(awk '$3 + 0 < $2 {printf "%s %d/%d  ", $1, $3, $2}' <<< "$list")"
  if [[ -z "$list" ]]; then
    down "$1" "nothing found"
  elif [[ -n "$missing" ]]; then
    down "$1" "not ready: $missing"
  else
    ok "$1" "all $(wc -l <<< "$list") workloads ready"
  fi
}

check_app() { # <namespace>: the frontend reaches the backend, and it its database
  local answer
  answer="$("${k[@]}" get --raw "/api/v1/namespaces/$1/services/haki-frontend:8080/proxy/api/ready" 2> /dev/null)"
  if [[ "$answer" == *'"status":"ready"'* ]]; then
    ok "$1 app" "answers, database included"
  else
    down "$1 app" "does not answer"
  fi
}

check() {
  report=""
  bad=0
  local started apps
  if ! timeout 20 docker info > /dev/null 2>&1; then
    down Docker "not running: is Docker Desktop started?"
    return
  fi
  ok Docker "running"
  started="$(docker inspect -f '{{if .State.Running}}{{.State.StartedAt}}{{end}}' "$node" 2> /dev/null)"
  if [[ -z "$started" ]]; then
    down "kind node" "$node is not running (docker start $node)"
    return
  fi
  ok "kind node" "up since $(date -d "$started" '+%F %H:%M')"
  if ! "${k[@]}" get --raw /readyz > /dev/null 2>&1; then
    down Kubernetes "the API does not answer"
    return
  fi
  ok Kubernetes "the API answers"
  check_workloads haki
  check_app haki
  check_workloads haki-staging
  check_app haki-staging
  check_workloads argocd
  apps="$("${k[@]}" -n argocd get applications.argoproj.io \
    -o jsonpath='{range .items[*]}{.metadata.name} {.status.health.status} {.status.sync.status}{"\n"}{end}' 2> /dev/null)"
  [[ -n "$apps" ]] || down "ArgoCD apps" "none found"
  while read -r name health sync; do
    [[ -n "$name" ]] || continue
    if [[ "$health" == Healthy ]]; then
      ok "app $name" "$health, $sync"
    else
      down "app $name" "$health, $sync"
    fi
  done <<< "$apps"
}

end=$((SECONDS + minutes * 60))
check
while ((bad)) && ((SECONDS < end)); do
  echo "$(date +%T) not up yet: $(grep '^DOWN' <<< "$report" | head -n 1 | tr -s ' ')"
  sleep 15
  check
done
printf '%s' "$report"

state="${HAKI_OFFSITE_STATE:-$HOME/.local/state/haki-offsite}"
late=""
warn() {
  echo "WARNING: $1"
  late=", but the copy of the backup off the PC needs you (WARNING above)"
}
if [[ -s "$state/status.txt" ]]; then
  status="$(cat "$state/status.txt")"
  echo "Copy off the PC, last run: $status"
  now="$(date +%s)"
  age=$((now - $(stat -c %Y "$state/status.txt")))
  # Negative: written while the clock was ahead
  if ((age >= 86400 || age < -600)); then
    warn "that run is old: it should run every hour. Is the scheduled task still there, and the PC's clock right?"
  fi
  [[ "$status" == *" OK: "* ]] || warn "the last copy failed"
  copied="$(cat "$state/copied" 2> /dev/null)"
  if [[ ! "$copied" =~ ^[0-9]{1,12}$ ]]; then
    warn "no backup is known to be off the PC"
  elif ((now - copied >= 2 * 86400)); then
    warn "the newest copy off the PC is $(((now - copied) / 86400)) days old. Old copies are deleted even when no new one comes: after $(date -d "@$((copied + 27 * 86400))" +%F) there may be none"
  fi
elif [[ -d "$state" ]]; then
  warn "the copy off the PC has started, but could not write its result: is the disk full?"
else
  echo "Copy off the PC: never run (docs/go-live/pc.md, part 4)"
fi
if ((bad)); then
  echo "RESULT: something is DOWN$late"
  exit 1
fi
echo "RESULT: prod, staging and ArgoCD are up$late"
