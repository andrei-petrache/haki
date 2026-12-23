#!/usr/bin/env bash
# Checks k8s/platform, k8s/argocd, every overlay in k8s/overlays and
# k8s/monitoring: each
# overlay builds with kustomize, every resource matches the API schemas of the
# cluster's Kubernetes version (taken from the node image in
# k8s/kind-config.yaml) or of its custom resource, each ArgoCD project allows
# no more than its one namespace from this repository, haki-apps applies only
# prod's Application and never prunes (prod's Application itself is checked by
# prod-guard, from main), PostgreSQL runs the image pinned
# in compose.yaml, the app images are pinned to a commit SHA, the migration
# Job runs the backend's tag unless a rollback pin says otherwise, and the
# frontend proxies to the backend of its own namespace. The Cloudflare Tunnel
# (k8s/components/tunnel) may be in the overlay tunnel_overlay names, today
# none; it is checked as if prod had it. The edits that switch it on are
# rehearsed by k8s/scripts/check-tunnel-switch-on.sh.
#
# Usage: k8s/scripts/check-manifests.sh   (from the repository root)
# Needs kustomize, kubeconform and mikefarah/yq (scripts/install-tools.sh).
set -euo pipefail

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

# kindest/node:v1.37.0@sha256:... -> 1.37.0
node_image="$(yq '.nodes[0].image' k8s/kind-config.yaml)"
k8s_version="${node_image#*:v}"
k8s_version="${k8s_version%%@*}"
[[ "$k8s_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] \
  || fail "cannot read the Kubernetes version from '$node_image'"

# The API schemas at a fixed commit of yannh/kubernetes-json-schema: the
# default location follows its master branch, which changes at any time.
# When the node image moves to a Kubernetes version this commit has no
# schemas for, every resource fails with "could not find schema": move the
# commit forward too.
schemas_commit=e0c72a1bc5f409d1685c0e1323460c8a98cd7459
schemas="https://raw.githubusercontent.com/yannh/kubernetes-json-schema/$schemas_commit"
schema_location="$schemas/{{ .NormalizedKubernetesVersion }}-standalone{{ .StrictSuffix }}/{{ .ResourceKind }}{{ .KindSuffix }}.json"

# Custom resources (Gateway API, Envoy Gateway, ArgoCD) are not in that
# repository: their schemas come from datreeio/CRDs-catalog, also at a fixed
# commit. Move it forward when Envoy Gateway (and its Gateway API CRDs) or
# ArgoCD is upgraded, and check the schemas still match the installed CRDs.
crd_schemas_commit=27233a506de0085e71c7f9702597806a7f95eb24
crd_schemas="https://raw.githubusercontent.com/datreeio/CRDs-catalog/$crd_schemas_commit"
crd_schema_location="$crd_schemas/{{ .Group }}/{{ .ResourceKind }}_{{ .ResourceAPIVersion }}.json"

validate() {  # validate [files or directories...], else stdin
  # -strict also rejects fields the schema does not know, e.g. a typo
  kubeconform -strict -summary -kubernetes-version "$k8s_version" \
    -schema-location "$schema_location" -schema-location "$crd_schema_location" \
    "$@"
}

db_image="$(yq '.services.db.image' compose.yaml)"
# The app image tags shared by the overlays that include it, relative to k8s/
images_component=components/images
# Public access through a Cloudflare Tunnel, and the one overlay that may
# have it: none until Andrei decides, then k8s/overlays/prod
# (docs/go-live/tunnel.md, step 4)
tunnel_component=components/tunnel
tunnel_overlay=""

# Cluster-wide resources, applied once per cluster, not by an overlay
echo "== k8s/platform (Kubernetes $k8s_version)"
validate k8s/platform

# ArgoCD's projects and applications, applied by hand. The project is the
# boundary ArgoCD enforces, so a change that widens it must fail here first.
echo "== k8s/argocd (Kubernetes $k8s_version)"
validate k8s/argocd
# Without -N: the files stay separate documents (---), not one merged map
argocd="$(yq '.' k8s/argocd/*.yaml)"
project() {  # project <name> <yq expression>: evaluated on that AppProject
  # Picked out first: an expression after select still yields once for each
  # of the other documents (e.g. [] | length gives 0 for them too)
  yq -N "select(.kind == \"AppProject\" and .metadata.name == \"$1\")" <<<"$argocd" |
    yq -N "$2"
}
repo=https://github.com/andrei-petrache/haki.git
# One project per environment, each limited to its own namespace
for pair in haki:haki-staging haki-prod:haki; do
  name="${pair%%:*}" ns="${pair#*:}"
  [[ "$(project "$name" '.metadata.name')" == "$name" ]] \
    || fail "k8s/argocd: the AppProject $name is missing"
  [[ "$(project "$name" '.spec.sourceRepos | join(",")')" == "$repo" ]] \
    || fail "AppProject $name: sourceRepos must be exactly $repo"
  [[ "$(project "$name" '.spec.destinations | map(.server + " " + .namespace) | join(",")')" \
    == "https://kubernetes.default.svc $ns" ]] \
    || fail "AppProject $name: the only destination must be $ns on this cluster"
  [[ "$(project "$name" '.spec.clusterResourceWhitelist
      | map(.group + "/" + .kind + "/" + (.name // "")) | join(",")')" == "/Namespace/$ns" ]] \
    || fail "AppProject $name: the only cluster-scoped resource must be Namespace $ns"
  # test("^[*]$"), not == "*": in yq, == "*" is a wildcard that matches anything
  [[ "$(project "$name" '[.spec.namespaceResourceWhitelist[]
      | select(.kind == "Secret" or .kind == "PersistentVolumeClaim"
        or (.kind | test("^[*]$")) or (.group | test("^[*]$")))] | length')" == 0 ]] \
    || fail "AppProject $name: Secret, PersistentVolumeClaim and wildcards must not be whitelisted"
  echo "AppProject $name: $repo -> $ns"
done
# The platform project (monitoring): its one namespace, and outside it only
# that Namespace and the two monitoring cluster roles with their bindings,
# each by name
monitoring_cluster="/Namespace/monitoring,rbac.authorization.k8s.io/ClusterRole/haki-monitoring-kube-state-metrics,rbac.authorization.k8s.io/ClusterRole/haki-monitoring-prometheus,rbac.authorization.k8s.io/ClusterRoleBinding/haki-monitoring-kube-state-metrics,rbac.authorization.k8s.io/ClusterRoleBinding/haki-monitoring-prometheus"
[[ "$(project platform '[.spec.sourceRepos | join(","),
    (.spec.destinations | map(.server + " " + .namespace) | join(","))] | join(" | ")')" \
  == "$repo | https://kubernetes.default.svc monitoring" ]] \
  || fail "AppProject platform: only $repo, and only the monitoring namespace"
[[ "$(project platform '.spec.clusterResourceWhitelist
    | map(.group + "/" + .kind + "/" + (.name // "")) | sort | join(",")')" == "$monitoring_cluster" ]] \
  || fail "AppProject platform: cluster-scoped, only Namespace monitoring and the two monitoring roles, by name"
[[ "$(project platform '[.spec.namespaceResourceWhitelist[]
    | select(.kind == "Secret" or .kind == "PersistentVolumeClaim"
      or (.kind | test("^[*]$")) or (.group | test("^[*]$")))] | length')" == 0 ]] \
  || fail "AppProject platform: Secret, PersistentVolumeClaim and wildcards must not be whitelisted"
echo "AppProject platform: $repo -> monitoring"
[[ "$(yq -N 'select(.metadata.finalizers) | .metadata.name' <<<"$argocd")" == "" ]] \
  || fail "k8s/argocd: no AppProject or Application may carry finalizers"
[[ "$(project default '(.spec.sourceRepos | length) + (.spec.destinations | length)')" == 0 ]] \
  || fail "AppProject default must allow no repository and no destination"
[[ "$(yq -N 'select(.kind == "Application") | .metadata.name' <<<"$argocd" | sort | tr '\n' ' ')" \
  == "haki-apps haki-prod haki-staging monitoring " ]] \
  || fail "k8s/argocd: the only Applications are haki-staging, haki-prod, haki-apps and monitoring"
# haki-prod itself (k8s/argocd/haki-prod.yaml) is checked by prod-guard,
# from main's copy of scripts/check-prod-app.sh, never from a pull request's

# The staging Application: main of this repository, the staging overlay, the
# haki project, no retries, and none of the sync options that replace,
# force or take over objects
app="$(yq -N 'select(.kind == "Application" and .metadata.name == "haki-staging")' <<<"$argocd")"
source_dest="$(yq -N '[.spec.project, .spec.source.repoURL, .spec.source.targetRevision,
  .spec.source.path, .spec.destination.server, .spec.destination.namespace] | join(" ")' <<<"$app")"
[[ "$source_dest" == "haki $repo main k8s/overlays/staging https://kubernetes.default.svc haki-staging" ]] \
  || fail "Application haki-staging: project, source or destination changed ('$source_dest')"
sync_options="$(yq -N '.spec.syncPolicy.syncOptions // [] | join(",")' <<<"$app")"
[[ ",$sync_options," == *,PruneLast=true,* ]] \
  || fail "Application haki-staging: PruneLast=true is required (prune only once every wave is healthy)"
for option in Replace=true Force=true ServerSideApply=true CreateNamespace=true; do
  [[ ",$sync_options," != *,$option,* ]] \
    || fail "Application haki-staging: sync option $option is not allowed"
done
[[ "$(yq -N '.spec.syncPolicy.retry.limit' <<<"$app")" == 0 ]] \
  || fail "Application haki-staging: retry.limit must be 0 (each retry runs the migration again)"
echo "Application haki-staging: main:k8s/overlays/staging -> haki-staging, sync options $sync_options"

# The monitoring Application: main of this repository, k8s/monitoring, the
# platform project, into monitoring
app="$(yq -N 'select(.kind == "Application" and .metadata.name == "monitoring")' <<<"$argocd")"
[[ "$(yq -N '[.spec.project, .spec.source.repoURL, .spec.source.targetRevision,
    .spec.source.path, .spec.destination.server, .spec.destination.namespace] | join(" ")' <<<"$app")" \
  == "platform $repo main k8s/monitoring https://kubernetes.default.svc monitoring" ]] \
  || fail "Application monitoring: project, source or destination changed"
for option in Replace=true Force=true ServerSideApply=true CreateNamespace=true; do
  [[ ",$(yq -N '.spec.syncPolicy.syncOptions // [] | join(",")' <<<"$app")," != *,$option,* ]] \
    || fail "Application monitoring: sync option $option is not allowed"
done
echo "Application monitoring: main:k8s/monitoring -> monitoring"

# haki-apps (app of apps): Applications only, into argocd only, and only the
# file haki-prod.yaml of main; it never prunes, so haki-prod stays even if
# that file left main
[[ "$(project haki-apps '[.spec.sourceRepos | join(","),
    (.spec.destinations | map(.server + " " + .namespace) | join(",")),
    (.spec.clusterResourceWhitelist // [] | length | tostring),
    (.spec.namespaceResourceWhitelist | map(.group + "/" + .kind) | join(","))] | join(" | ")')" \
  == "$repo | https://kubernetes.default.svc argocd | 0 | argoproj.io/Application" ]] \
  || fail "AppProject haki-apps: only Applications, only into argocd, only from $repo, nothing cluster-scoped"
app="$(yq -N 'select(.kind == "Application" and .metadata.name == "haki-apps")' <<<"$argocd")"
[[ "$(yq -N '[.spec.project, .spec.source.repoURL, .spec.source.targetRevision, .spec.source.path,
    .spec.source.directory.include, (.spec.source.directory.recurse // false | tostring),
    .spec.destination.server, .spec.destination.namespace] | join(" ")' <<<"$app")" \
  == "haki-apps $repo main k8s/argocd haki-prod.yaml false https://kubernetes.default.svc argocd" ]] \
  || fail "Application haki-apps: project, source (main, k8s/argocd, include haki-prod.yaml only) or destination changed"
[[ "$(yq -N '[.spec.syncPolicy.automated.enabled, .spec.syncPolicy.automated.prune,
    .spec.syncPolicy.automated.selfHeal, .spec.syncPolicy.retry.limit] | map(tostring) | join(" ")' <<<"$app")" \
  == "true false true 0" ]] \
  || fail "Application haki-apps: automated with prune false and selfHeal true, retry 0"
echo "Application haki-apps: main:k8s/argocd/haki-prod.yaml -> argocd, prune off"

for overlay in k8s/overlays/*/; do
  overlay="${overlay%/}"
  echo "== $overlay (Kubernetes $k8s_version)"
  rendered="$(kustomize build "$overlay")"

  validate <<<"$rendered"

  # Public access is a decision of its own, like a feature flag in prod: made
  # in this check, not in the overlay alone (docs/go-live/tunnel.md)
  # Read from the result: the component has more than one spelling as a path
  [[ "$rendered" != *haki-cloudflared* || "$overlay" == "$tunnel_overlay" ]] \
    || fail "$overlay: k8s/$tunnel_component opens it to the internet; not without Andrei's decision"
  # Reset links would point at the placeholder
  [[ "$rendered" != *haki.example.com* ]] \
    || fail "$overlay: put the real public address in k8s/$tunnel_component"

  images="$(yq -N '.. | select(has("image")) | .image' <<<"$rendered" | sort -u)"

  k8s_db_image="$(yq -N 'select(.kind == "StatefulSet" and .metadata.name == "haki-db")
    | .spec.template.spec.containers[] | select(.name == "postgres") | .image' \
    <<<"$rendered")"
  [[ "$k8s_db_image" == "$db_image" ]] \
    || fail "$overlay runs PostgreSQL '$k8s_db_image', compose.yaml pins '$db_image'"

  # An overlay without images: would deploy the untagged base image (latest)
  while read -r image; do
    [[ "$image" =~ :[0-9a-f]{40}$ ]] \
      || fail "$overlay: '$image' is not pinned to a full commit SHA"
  done < <(grep '^ghcr.io/andrei-petrache/' <<<"$images")

  # The migration Job runs the backend image under the name haki-migrate,
  # with the backend's tag. Only an active rollback-pin.yaml lets the two
  # differ, and then the backend may run nothing but the pinned tag: no new
  # backend tag reaches the overlay until the pin is lifted.
  image_of() {  # image_of <kind> <name>
    yq -N "select(.kind == \"$1\" and .metadata.name == \"$2\")
      | .spec.template.spec.containers[0].image" <<<"$rendered"
  }
  backend_image="$(image_of Deployment haki-backend)"
  frontend_image="$(image_of Deployment haki-frontend)"
  job_image="$(image_of Job haki-migrate)"
  [[ "$job_image" == ghcr.io/andrei-petrache/haki-backend:* ]] \
    || fail "$overlay: the migration Job runs '$job_image'; list haki-migrate under images: with newName ghcr.io/andrei-petrache/haki-backend"
  backend_tag="${backend_image##*:}" job_tag="${job_image##*:}"
  # The pin lives next to the shared images, for the overlays that use them;
  # an overlay that uses them sets no image of its own, which would override
  # them unseen
  [[ ! -e "$overlay/rollback-pin.yaml" ]] \
    || fail "$overlay/rollback-pin.yaml: a rollback pin belongs in k8s/$images_component"
  pin=""
  # Read first, then compared: a yq error stops the script (set -e)
  uses_images="$(yq ".components // [] | any_c(. == \"../../$images_component\")" \
    "$overlay/kustomization.yaml")"
  if [[ "$uses_images" == true ]]; then
    [[ "$(yq '.images // [] | length' "$overlay/kustomization.yaml")" == 0 ]] \
      || fail "$overlay: uses k8s/$images_component, so it may not list images: of its own"
    pin="k8s/$images_component/rollback-pin.yaml"
  fi
  if [[ -n "$pin" && -e "$pin" ]]; then
    pin_backend="$(yq '.backendTag' "$pin")" pin_migrate="$(yq '.migrateTag' "$pin")"
    [[ "$pin_backend" =~ ^[0-9a-f]{40}$ && "$pin_migrate" =~ ^[0-9a-f]{40}$ ]] \
      || fail "$pin: backendTag and migrateTag must be full commit SHAs"
    [[ "$pin_backend" != "$pin_migrate" ]] \
      || fail "$pin: backendTag and migrateTag are equal, so it pins nothing: delete it"
    [[ -n "$(yq '.reason // ""' "$pin")" ]] || fail "$pin: a reason is required"
    [[ "$(yq '.since' "$pin")" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] \
      || fail "$pin: since must be a date (YYYY-MM-DD)"
    frontend_tag="${frontend_image##*:}"
    [[ "$backend_tag" == "$pin_backend" && "$frontend_tag" == "$pin_backend" ]] \
      || fail "$overlay: a rollback pin is active, so backend and frontend stay on ${pin_backend:0:7} (got ${backend_tag:0:7} and ${frontend_tag:0:7}); lift the pin first"
    [[ "$job_tag" == "$pin_migrate" ]] \
      || fail "$overlay: a rollback pin is active, so the migration Job stays on ${pin_migrate:0:7} (got ${job_tag:0:7})"
    echo "Rollback pin: backend ${pin_backend:0:7}, migration ${pin_migrate:0:7}, since $(yq '.since' "$pin")"
  else
    [[ "$job_tag" == "$backend_tag" ]] \
      || fail "$overlay: the migration Job runs ${job_tag:0:7}, the backend ${backend_tag:0:7}; they must match unless rollback-pin.yaml is active"
  fi

  # The frontend must proxy to the backend of its own namespace, by full
  # name: a copied overlay could otherwise send staging's API calls to prod
  namespace="$(yq -N 'select(.kind == "Deployment" and .metadata.name == "haki-frontend")
    | .metadata.namespace' <<<"$rendered")"
  backend_url="$(yq -N 'select(.kind == "ConfigMap"
    and .metadata.name == "haki-frontend-config*") | .data.BACKEND_URL' <<<"$rendered")"
  expected="http://haki-backend.$namespace.svc.cluster.local:8000"
  [[ "$backend_url" == "$expected" ]] \
    || fail "$overlay: BACKEND_URL is '$backend_url', expected '$expected'"

  # Users' data stays out of the logs: Envoy's access log would hold query
  # strings, PostgreSQL's errors their DETAIL (Key (email)=(...))
  [[ "$(yq -N 'select(.kind == "EnvoyProxy") | .spec.telemetry.accessLog.disable' \
    <<<"$rendered")" == true ]] \
    || fail "$overlay: the EnvoyProxy must keep its access log off"
  [[ "$(yq -N 'select(.kind == "StatefulSet" and .metadata.name == "haki-db")
    | .spec.template.spec.containers[] | select(.name == "postgres") | .args | join(" ")' \
    <<<"$rendered")" == *"-c log_error_verbosity=terse"* ]] \
    || fail "$overlay: PostgreSQL must run with log_error_verbosity=terse"

  # ArgoCD's order and protections (staging syncs through ArgoCD; on prod
  # the annotations are inert). The migration is a Sync hook between the
  # database and the backend, never PreSync (it would start before the new
  # hash-named ConfigMaps exist), and no TTL deletes it before ArgoCD reads
  # its result.
  # Picked out first, then read: see project() above
  migrate="$(yq -N 'select(.kind == "Job" and .metadata.name == "haki-migrate")' <<<"$rendered" |
    yq -N '[.metadata.annotations["argocd.argoproj.io/hook"],
       .metadata.annotations["argocd.argoproj.io/hook-delete-policy"],
       (.spec.ttlSecondsAfterFinished // "no-ttl")] | join(" ")')"
  [[ "$migrate" == "Sync BeforeHookCreation no-ttl" ]] \
    || fail "$overlay: haki-migrate must be a Sync hook with BeforeHookCreation and no TTL (got '$migrate')"
  [[ "$(yq -N 'select(.metadata.annotations["argocd.argoproj.io/hook"] == "PreSync")
    | .metadata.name' <<<"$rendered")" == "" ]] \
    || fail "$overlay: no PreSync hooks"
  # Nor PostSync: anything after the last wave makes ArgoCD wait for the
  # nightly backup's health, and a failed backup would fail the sync
  [[ "$(yq -N 'select(.metadata.annotations["argocd.argoproj.io/hook"] == "PostSync")
    | .metadata.name' <<<"$rendered")" == "" ]] \
    || fail "$overlay: no PostSync hooks (the backup's CronJob must be last)"
  # The catalog import: a Sync hook (after the migration and a healthy
  # backend, see the waves below) on the migration's image, with no TTL and
  # only the database settings, in every overlay.
  import="$(yq -N 'select(.kind == "Job" and .metadata.name == "haki-catalog-import")' <<<"$rendered")"
  [[ -n "$import" ]] || fail "$overlay: haki-catalog-import is missing"
  got="$(yq -N '[.metadata.annotations["argocd.argoproj.io/hook"],
     .metadata.annotations["argocd.argoproj.io/hook-delete-policy"],
     (.spec.ttlSecondsAfterFinished // "no-ttl"),
     (.spec.template.spec.containers[0].command | join(" "))] | join(" ")' <<<"$import")"
  [[ "$got" == "Sync BeforeHookCreation no-ttl python -m app.catalog_import" ]]     || fail "$overlay: haki-catalog-import must be a Sync hook with BeforeHookCreation, no TTL, running python -m app.catalog_import (got '$got')"
  # By name in the file too: rendered, the two match whenever the tags do,
  # and they differ only during a rollback pin
  [[ "$(yq -N '.spec.template.spec.containers[0].image' k8s/base/catalog-import-job.yaml)" == "haki-migrate"     && "$(yq -N '.spec.template.spec.containers[0].image' <<<"$import")" == "$job_image" ]]     || fail "$overlay: haki-catalog-import must run the migration's image (haki-migrate, $job_image)"
  [[ "$(yq -N '[.spec.template.spec.containers[0].env[].name] | join(" ")' <<<"$import")" == "DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD" ]]     || fail "$overlay: haki-catalog-import gets only the database settings"
  # The namespace and the database must survive a prune or a deleted
  # Application: deleting either would delete the data
  while read -r kind; do
    opts="$(yq -N "select(.kind == \"$kind\")" <<<"$rendered" |
      yq -N '.metadata.annotations["argocd.argoproj.io/sync-options"]')"
    [[ "$opts" == "Prune=false,Delete=false" ]] \
      || fail "$overlay: the $kind must carry sync-options Prune=false,Delete=false"
  done <<<$'Namespace\nStatefulSet'
  # Waves in phase order: config, database, migrations, backend, frontend,
  # gateway, catalog import, backup (last and alone). Every resource has one.
  waves="$(yq -N '.kind + "/" + .metadata.name + "=" +
    (.metadata.annotations["argocd.argoproj.io/sync-wave"] // "none")' <<<"$rendered")"
  expected_waves="$(cat <<'EOF'
Namespace=-2
ConfigMap=-2
Service/haki-db=-1
StatefulSet=-1
Job/haki-migrate=0
Service/haki-backend=1
Deployment/haki-backend=1
Service/haki-frontend=2
Deployment/haki-frontend=2
EnvoyProxy=3
Gateway=3
HTTPRoute=3
ClientTrafficPolicy=3
Job/haki-catalog-import=4
CronJob=5
NetworkPolicy=3
Deployment/haki-cloudflared=4
EOF
)"
  while IFS= read -r line; do
    resource="${line%=*}" wave="${line##*=}"
    want=""
    while IFS='=' read -r key value; do
      [[ "$resource" == "$key" || "$resource" == "$key/"* ]] && want="$value"
    done <<<"$expected_waves"
    [[ -n "$want" ]] || fail "$overlay: $resource has no expected sync wave (add it here)"
    [[ "$wave" == "$want" ]] || fail "$overlay: $resource is in wave '$wave', expected '$want'"
  done <<<"$waves"
  # On the object, never in a pod template: there it would restart the pods
  [[ "$(yq -N '.. | select(has("template")) | .template.metadata.annotations // {}
    | keys | .[] | select(test("^argocd\\.argoproj\\.io/"))' <<<"$rendered")" == "" ]] \
    || fail "$overlay: ArgoCD annotations belong on the object, not in its pod template"
  [[ "$(yq -N 'select(.kind == "Secret" or .kind == "PersistentVolumeClaim")
    | .metadata.name' <<<"$rendered")" == "" ]] \
    || fail "$overlay: Secrets and PersistentVolumeClaims stay out of Git"
  # Feature flags stay off in prod: body weight waits for consent, password
  # reset for a real e-mail provider. Turning one on there is a decision of
  # its own, made in this check, not in the overlay alone. Any value
  # pydantic reads as true counts, not only "true": 1, t, true, y, yes, on,
  # in any case.
  if [[ "$overlay" == k8s/overlays/prod ]]; then
    flags="$(yq -N '.. | select(has("containers")) | .containers[] | .env // [] | .[]
      | select(.name | test("_ENABLED$"))
      | select(.value // "" | tostring | test("(?i)^(1|t|true|y|yes|on)$"))
      | .name + "=" + (.value | tostring)' <<<"$rendered")"
    [[ -z "$flags" ]] || fail "$overlay: feature flags must stay off in prod (got: $(tr '\n' ' ' <<<"$flags"))"
  fi
  # The backend is told which environment it runs in, named after the
  # overlay: its guards for prod (a real mail backend before password reset)
  # only work if prod says it is prod
  environment="$(yq -N 'select(.kind == "Deployment" and .metadata.name == "haki-backend")
    | .spec.template.spec.containers[0].env[] | select(.name == "ENVIRONMENT") | .value' <<<"$rendered")"
  [[ "$environment" == "${overlay##*/}" ]] \
    || fail "$overlay: the backend must get ENVIRONMENT=${overlay##*/} (got '$environment')"
  # The nightly backup: in prod only, with the database's own PostgreSQL
  # image for pg_dump, the migration's image for the erasure log, onto the
  # volume created by hand, never two at once
  backup="$(yq -N 'select(.kind == "CronJob" and .metadata.name == "haki-backup")' <<<"$rendered")"
  if [[ "$overlay" == k8s/overlays/prod ]]; then
    [[ -n "$backup" ]] || fail "$overlay: the nightly backup (CronJob haki-backup) is missing"
    got="$(yq -N '[.spec.concurrencyPolicy,
       .spec.jobTemplate.spec.template.spec.initContainers[0].image,
       .spec.jobTemplate.spec.template.spec.containers[0].image,
       .spec.jobTemplate.spec.template.spec.volumes[0].persistentVolumeClaim.claimName] | join(" ")' <<<"$backup")"
    [[ "$got" == "Forbid $db_image $job_image haki-backups" ]] \
      || fail "$overlay: haki-backup must be Forbid, dump with $db_image, log with $job_image, onto haki-backups (got '$got')"
  else
    [[ -z "$backup" ]] || fail "$overlay: the nightly backup belongs to prod only"
  fi

  # The weekly Open Food Facts import: on staging, and in prod only once Andrei
  # decides (then this check changes too). Never two at once, both steps on the
  # migration's image, the download with no settings, the import with only the
  # database's
  off_import="$(yq -N 'select(.kind == "CronJob" and .metadata.name == "haki-off-import")' <<<"$rendered")"
  if [[ "$overlay" == k8s/overlays/staging ]]; then
    got="$(yq -N '.spec.concurrencyPolicy + " " + (.spec.jobTemplate.spec.template.spec
      | [.initContainers[0].image, (.initContainers[0].env // [] | length | tostring),
         .containers[0].image, (.containers[0].env | map(.name) | join(","))] | join(" "))' <<<"$off_import")"
    [[ "$got" == "Forbid $job_image 0 $job_image DB_HOST,DB_PORT,DB_NAME,DB_USER,DB_PASSWORD" ]] \
      || fail "$overlay: haki-off-import must be Forbid, run $job_image, and give only its import the database settings (got '$got')"
    # A policy that selects no pod would leave them open
    [[ "$(yq -N 'select(.kind == "NetworkPolicy" and .metadata.name == "haki-off-import")
        | .spec.podSelector.matchLabels["app.kubernetes.io/name"]' <<<"$rendered")" \
      == "$(yq -N '.spec.jobTemplate.spec.template.metadata.labels["app.kubernetes.io/name"]' <<<"$off_import")" ]] \
      || fail "$overlay: the NetworkPolicy haki-off-import must select the import's pods"
  else
    [[ -z "$off_import" ]] || fail "$overlay: the Open Food Facts import is on staging only"
  fi

  echo "PostgreSQL: $k8s_db_image"
  echo "Backend URL: $backend_url"
  echo "Images: $(tr '\n' ' ' <<<"$images")"
done

# The tunnel, as the pull request that switches it on delivers it: two
# temporary copies of prod's overlay, one with the component and one without,
# whichever of the two prod is today
echo "== k8s/$tunnel_component on prod (Kubernetes $k8s_version)"
tunnel_on="$(mktemp -d k8s/overlays/.tunnel-on-XXXXXX)"
tunnel_off="$(mktemp -d k8s/overlays/.tunnel-off-XXXXXX)"
trap 'rm -rf "$tunnel_on" "$tunnel_off"' EXIT
cp k8s/overlays/prod/*.yaml "$tunnel_off/"
yq -i "del(.components[] | select(test(\"/$tunnel_component/*\$\")))" "$tunnel_off/kustomization.yaml"
cp "$tunnel_off"/*.yaml "$tunnel_on/"
yq -i ".components += [\"../../$tunnel_component\"]" "$tunnel_on/kustomization.yaml"
rendered="$(kustomize build "$tunnel_on")"
validate <<<"$rendered"
# Without the component's own resources and the three objects it patches,
# prod is the same
rest='select(.metadata.name != "haki-cloudflared"
  and .kind != "ClientTrafficPolicy" and .kind != "HTTPRoute"
  and (.kind != "Deployment" or .metadata.name != "haki-backend"))'
diff <(kustomize build "$tunnel_off" | yq "$rest") <(yq "$rest" <<<"$rendered") \
  || fail "k8s/$tunnel_component changes more of prod than the client address and PUBLIC_BASE_URL"
cloudflared="$(yq -N 'select(.kind == "Deployment" and .metadata.name == "haki-cloudflared")
  | .spec.template.spec' <<<"$rendered")"
[[ "$(yq '.containers[0].image' <<<"$cloudflared")" =~ ^cloudflare/cloudflared:[0-9.]+@sha256:[0-9a-f]{64}$ ]] \
  || fail "haki-cloudflared: the image must be pinned by version and digest"
[[ "$(yq '[.securityContext.runAsNonRoot, .containers[0].securityContext.readOnlyRootFilesystem,
    .containers[0].securityContext.allowPrivilegeEscalation,
    (.containers[0].securityContext.capabilities.drop | join(",")),
    (.containers[0].resources.limits.memory != null)] | map(tostring) | join(" ")' <<<"$cloudflared")" \
  == "true true false ALL true" ]] \
  || fail "haki-cloudflared: non-root, a read-only filesystem, no capabilities and a memory limit"
# The token from the Secret, by reference only; the log level that never
# prints request headers
[[ "$(yq '.containers[0].env[] | select(.name == "TUNNEL_TOKEN")
    | [.valueFrom.secretKeyRef.name, .valueFrom.secretKeyRef.key, (has("value") | tostring)] | join(" ")' <<<"$cloudflared")" \
  == "haki-tunnel token false" ]] \
  || fail "haki-cloudflared: TUNNEL_TOKEN must come from the Secret haki-tunnel"
[[ "$(yq '.containers[0].env[] | select(.name == "TUNNEL_LOGLEVEL") | .value' <<<"$cloudflared")" == info ]] \
  || fail "haki-cloudflared: TUNNEL_LOGLEVEL must be info (debug logs request headers)"
# Who the client is: Envoy trusts the same addresses as Nginx, and every rule
# of the route hands Nginx the address Envoy settled on. A rule without that
# filter would let a forged header through a port-forward.
real_ip_from="$(yq -N 'select(.kind == "ConfigMap" and .metadata.name == "haki-frontend-config*")
  | .data.REAL_IP_FROM' <<<"$rendered")"
# Picked out first, then read: see project() above
of_kind() { yq -N "select(.kind == \"$1\")" <<<"$rendered"; }
[[ "$(of_kind ClientTrafficPolicy | yq -N '[(.spec.clientIPDetection.xForwardedFor.trustedCIDRs | join(",")),
       .spec.headers.earlyRequestHeaders.set[0].name, .spec.headers.earlyRequestHeaders.set[0].value]
    | join(" ")')" == "$real_ip_from X-Forwarded-For %REQ(CF-Connecting-IP)%" ]] \
  || fail "k8s/$tunnel_component: Envoy must take the client from CF-Connecting-IP, sent by $real_ip_from only"
[[ "$(of_kind HTTPRoute | yq -N '.spec.rules[]
    | [.filters[]? | select(.type == "RequestHeaderModifier") | .requestHeaderModifier.set[]
      | select(.name == "X-Forwarded-For") | .value] | join(",")' | sort -u)" \
  == "%DOWNSTREAM_REMOTE_ADDRESS_WITHOUT_PORT%" ]] \
  || fail "k8s/$tunnel_component: every rule of the HTTPRoute must set X-Forwarded-For to the address Envoy found"
[[ "$(of_kind NetworkPolicy | yq -N '[.metadata.name, (.spec.policyTypes | join(",")),
    (.spec.ingress | length | tostring)] | join(" ")')" \
  == "haki-cloudflared Ingress,Egress 0" ]] \
  || fail "k8s/$tunnel_component: the NetworkPolicy must close cloudflared both ways, with no ingress"
rm -rf "$tunnel_on" "$tunnel_off"
trap - EXIT
echo "Tunnel: $(yq '.containers[0].image' <<<"$cloudflared"), allowed in: ${tunnel_overlay:-no overlay}"

# Monitoring: deployed by ArgoCD into its own namespace. Nothing reachable
# from outside the cluster, nothing that holds secrets or a volume, strict
# limits on every container, images by digest, and roles that only read.
# test("^[*]$"), not == "*": in yq, == "*" is a wildcard that matches anything
echo "== k8s/monitoring (Kubernetes $k8s_version)"
rendered="$(kustomize build k8s/monitoring)"
validate <<<"$rendered"
[[ "$(yq -N 'select(.metadata.namespace != null and .metadata.namespace != "monitoring")
  | .kind + "/" + .metadata.name' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: every namespaced resource belongs in monitoring"
[[ "$(yq -N 'select(.metadata.namespace == null) | .kind + "/" + .metadata.name' <<<"$rendered" \
  | sort | tr '\n' ',')" == "ClusterRole/haki-monitoring-kube-state-metrics,ClusterRole/haki-monitoring-prometheus,ClusterRoleBinding/haki-monitoring-kube-state-metrics,ClusterRoleBinding/haki-monitoring-prometheus,Namespace/monitoring," ]] \
  || fail "k8s/monitoring: cluster-scoped, only the Namespace and the two roles the platform project allows"
[[ "$(yq -N 'select(.kind == "Secret" or .kind == "PersistentVolumeClaim" or .kind == "Ingress"
  or .kind == "Gateway" or .kind == "HTTPRoute") | .kind + "/" + .metadata.name' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: no Secret, PersistentVolumeClaim, Ingress, Gateway or HTTPRoute"
[[ "$(yq -N 'select(.kind == "Service" and .spec.type != "ClusterIP") | .metadata.name' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: Services are ClusterIP only (no NodePort, no LoadBalancer)"
[[ "$(yq -N '.. | select(has("containers")) | .containers[]
  | select(.resources.limits.cpu == null or .resources.limits.memory == null
    or .resources.requests.cpu == null or .resources.requests.memory == null) | .name' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: every container needs CPU and memory requests and limits"
[[ "$(yq -N '.. | select(has("containers")) | .containers[] | .image
  | select(test("@sha256:[0-9a-f]{64}$") | not)' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: every image must be pinned by digest"
[[ "$(yq -N 'select(.kind == "ClusterRole") | .rules[]
  | select((.verbs - ["get", "list", "watch"] | length) > 0
    or (.resources | any_c(. == "secrets" or test("^[*]$") or . == "nodes/proxy")))
  | .resources | join(",")' <<<"$rendered")" == "" ]] \
  || fail "k8s/monitoring: cluster roles only get, list and watch, never secrets, nodes/proxy or *"
echo "Monitoring: $(yq -N 'select(.kind == "Deployment") | .metadata.name' <<<"$rendered" | tr '\n' ' ')"
