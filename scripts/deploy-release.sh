#!/usr/bin/env bash
# Upload a verified archive and activate it using the server-side transaction.
set -euo pipefail
archive=${1:?Usage: deploy-release.sh ARCHIVE.tgz RELEASE_ID}
release_id=${2:?Release identifier is required}
[[ "$release_id" =~ ^release-[A-Za-z0-9_-]+$ ]]
public_url=${DORIGUMI_PUBLIC_URL:-https://anime.dorigumi.com}
[[ "$public_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$ ]]
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
bash "$root/scripts/upload-release.sh" "$archive"
name=$(basename "$archive")
checksum=$(sha256sum "$archive")
checksum=${checksum%% *}
user=${DORIGUMI_SSH_USER:-ubuntu}
port=${DORIGUMI_SSH_PORT:-22}
opts=(-o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ForwardAgent=no
  -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3
  -o "UserKnownHostsFile=$DORIGUMI_SSH_KNOWN_HOSTS_FILE" -i "$DORIGUMI_SSH_KEY_FILE")
if [[ -n "${DORIGUMI_SSH_CONFIG_FILE:-}" ]]; then opts+=(-F "$DORIGUMI_SSH_CONFIG_FILE"); fi
target="$user@$DORIGUMI_SSH_HOST"
scp "${opts[@]}" -P "$port" "$root/scripts/check-deployment.py" \
  "$target:/home/ubuntu/dorigumi/incoming/check-deployment-$release_id.py"
ssh "${opts[@]}" -p "$port" "$target" \
  "bash -s -- '$name' '$release_id' '$checksum' '$public_url'" < "$root/scripts/activate-release.sh"
