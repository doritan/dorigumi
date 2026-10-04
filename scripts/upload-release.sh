#!/usr/bin/env bash
# Stage an already verified release. Activation is documented separately.
set -euo pipefail

archive=${1:?Usage: upload-release.sh ARCHIVE.tgz}
: "${DORIGUMI_SSH_HOST:?Set the authorized SSH endpoint}"
: "${DORIGUMI_SSH_KEY_FILE:?Bind an SSH key file}"
: "${DORIGUMI_SSH_KNOWN_HOSTS_FILE:?Bind verified known_hosts}"
[[ -f "$archive" && ! -L "$archive" ]]
[[ -f "$DORIGUMI_SSH_KEY_FILE" && -f "$DORIGUMI_SSH_KNOWN_HOSTS_FILE" ]]
name=$(basename "$archive")
[[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$ ]] || { echo "Unsafe archive name" >&2; exit 2; }
user=${DORIGUMI_SSH_USER:-ubuntu}
port=${DORIGUMI_SSH_PORT:-22}
[[ "$user" =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ && "$port" =~ ^[0-9]+$ ]]
[[ "$DORIGUMI_SSH_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]
opts=(-o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes
  -o ConnectTimeout=15 -o "UserKnownHostsFile=$DORIGUMI_SSH_KNOWN_HOSTS_FILE" -i "$DORIGUMI_SSH_KEY_FILE")
if [[ -n "${DORIGUMI_SSH_CONFIG_FILE:-}" ]]; then opts+=(-F "$DORIGUMI_SSH_CONFIG_FILE"); fi
target="$user@$DORIGUMI_SSH_HOST"
checksum=$(python3 - "$archive" <<'PY'
import hashlib, pathlib, sys
print(hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest())
PY
)
ssh "${opts[@]}" -p "$port" "$target" "mkdir -p /home/ubuntu/dorigumi/incoming"
scp "${opts[@]}" -P "$port" "$archive" "$target:/home/ubuntu/dorigumi/incoming/$name"
ssh "${opts[@]}" -p "$port" "$target" \
  "printf '%s  %s\\n' '$checksum' '/home/ubuntu/dorigumi/incoming/$name' | sha256sum -c -"
echo "Uploaded and checksum verified: /home/ubuntu/dorigumi/incoming/$name"
