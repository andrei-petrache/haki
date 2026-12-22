#!/usr/bin/env bash
# Installs pinned CI tools into a directory, each checked against the SHA-256
# written below (from the release's own checksum file): a changed download
# fails here instead of running.
#
# Usage: scripts/install-tools.sh <dir> <tool>...
# Tools: kustomize, kubeconform, yq, age (with age-keygen), rclone
#
# To update a tool, change its version and checksum together.
set -euo pipefail

dir="${1:?usage: $0 <dir> <tool>...}"
shift
mkdir -p "$dir"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

for tool in "$@"; do
  programs=("$tool")
  case "$tool" in
    kustomize)
      url=https://github.com/kubernetes-sigs/kustomize/releases/download/kustomize%2Fv5.8.3/kustomize_v5.8.3_linux_amd64.tar.gz
      sha256=cb9e31198d3f63b44848bd0afc4c8efc56e6cfef9c93a4a39a211940e6decd61
      ;;
    kubeconform)
      url=https://github.com/yannh/kubeconform/releases/download/v0.8.0/kubeconform-linux-amd64.tar.gz
      sha256=9bc2bffbf71f261128533edaf912153948b7ff238f9a531ae6d34466ec287883
      ;;
    yq)  # mikefarah/yq, the yq GitHub's Ubuntu runners ship
      url=https://github.com/mikefarah/yq/releases/download/v4.54.1/yq_linux_amd64
      sha256=8e34fc298390875de416e6a4afcb8cabeceb25d9aa8506c1a2f9353cf702ea5f
      ;;
    age)  # no checksum file in the release: GitHub's digest of the asset
      url=https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz
      sha256=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd
      programs=(age age-keygen)
      ;;
    rclone)
      url=https://github.com/rclone/rclone/releases/download/v1.76.1/rclone-v1.76.1-linux-amd64.zip
      sha256=76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31
      ;;
    *)
      echo "Unknown tool: $tool" >&2
      exit 1
      ;;
  esac

  file="$work/${url##*/}"
  curl -fsSL -o "$file" "$url"
  echo "$sha256  $file" | sha256sum -c --quiet -
  out="$work/$tool.d"
  mkdir "$out"
  case "$file" in
    *.tar.gz) tar -xzf "$file" -C "$out" ;;
    *.zip) python3 -I -m zipfile -e "$file" "$out" ;;
    *) mv "$file" "$out/$tool" ;;
  esac
  # Some archives keep their programs in a folder
  for program in "${programs[@]}"; do
    install -m 0755 "$(find "$out" -type f -name "$program")" "$dir/$program"
  done
  echo "Installed $tool from $url"
done
