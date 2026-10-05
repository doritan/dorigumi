#!/usr/bin/env bash
# Run real-media checks on the production network without changing runtime flags.
set -euo pipefail
release_id=${1:?Release identifier is required}
[[ "$release_id" =~ ^release-[A-Za-z0-9_-]+$ ]]
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
user=${DORIGUMI_SSH_USER:-ubuntu}
port=${DORIGUMI_SSH_PORT:-22}
opts=(-o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ForwardAgent=no
  -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3
  -o "UserKnownHostsFile=$DORIGUMI_SSH_KNOWN_HOSTS_FILE" -i "$DORIGUMI_SSH_KEY_FILE")
if [[ -n "${DORIGUMI_SSH_CONFIG_FILE:-}" ]]; then opts+=(-F "$DORIGUMI_SSH_CONFIG_FILE"); fi
target="$user@$DORIGUMI_SSH_HOST"
scp "${opts[@]}" -P "$port" "$root/scripts/configure-native-playback.py" "$target:/home/ubuntu/dorigumi/incoming/configure-native-$release_id.py"
scp "${opts[@]}" -P "$port" "$root/deploy/nginx-dorigumi.conf" "$target:/home/ubuntu/dorigumi/incoming/native-nginx-$release_id.conf"
ssh "${opts[@]}" -p "$port" "$target" "bash -s -- '$release_id'" <<'REMOTE'
set -euo pipefail
release_id=$1
base=/home/ubuntu/dorigumi
release="$base/releases/$release_id"
[[ "$(readlink -f "$base/current")" = "$release" ]]
node --env-file-if-exists="$base/.env" "$release/dist-server/native-playback-check.mjs" "$base/incoming/native-check-$release_id"
sudo -n python3 "$base/incoming/configure-native-$release_id.py" "$release_id"
systemctl show dorigumi -p FragmentPath -p DropInPaths
sudo -n nginx -T 2>&1 | python3 -c 'import sys; active=False
for line in sys.stdin:
    if line.startswith("# configuration file "): active="/sites-enabled/dorigumi:" in line
    if active: print(line, end="")'
REMOTE
mkdir -p "$root/.cache/native-check-results"
scp "${opts[@]}" -P "$port" "$target:/home/ubuntu/dorigumi/incoming/native-check-$release_id/results.json" "$root/.cache/native-check-results/results.json"
for name in dmbus-1280 dmbus-390 age-1280 age-390; do
  scp "${opts[@]}" -P "$port" "$target:/home/ubuntu/dorigumi/incoming/native-check-$release_id/$name.png" "$root/.cache/native-check-results/$name.png" 2>/dev/null || true
done
