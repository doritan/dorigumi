#!/usr/bin/env bash
# Run on the production server; retain the old release and roll back on failure.
set -Eeuo pipefail

name=${1:?Archive basename is required}
release_id=${2:?Release identifier is required}
checksum=${3:?Expected SHA-256 is required}
public_url=${4:-https://anime.dorigumi.com}
[[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$ ]]
[[ "$release_id" =~ ^release-[A-Za-z0-9_-]+$ ]]
[[ "$checksum" =~ ^[a-f0-9]{64}$ ]]
[[ "$public_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$ ]]
base=${DORIGUMI_DEPLOY_BASE:-/home/ubuntu/dorigumi}
[[ "$base" = /* && "$base" != / && "$base" != *'/../'* && "$base" != */.. ]]
[[ -L "$base/current" ]]
base=$(realpath "$base")
old_release=$(readlink -f "$base/current")
[[ "$old_release" = "$base/releases/"* && -d "$old_release" ]]
archive="$base/incoming/$name"
health="$base/incoming/check-deployment-$release_id.py"
release="$base/releases/$release_id"
next_link="$base/current.next-$release_id"
[[ -f "$archive" && ! -L "$archive" && -f "$health" && ! -L "$health" ]]
[[ ! -e "$release" && ! -L "$release" && ! -e "$next_link" && ! -L "$next_link" ]]
command -v flock >/dev/null
exec 9>"$base/.deploy.lock"
flock -n 9
[[ "$(readlink -f "$base/current")" = "$old_release" ]]
printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c -
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) process.exit(1)'

# Validate every member before writing any payload into a new directory.
python3 - "$archive" "$release" <<'PY'
import sys, tarfile
from pathlib import Path, PurePosixPath
archive, destination = map(Path, sys.argv[1:])
with tarfile.open(archive, 'r:gz') as bundle:
    seen, regular_files, total = set(), set(), 0
    for member in bundle.getmembers():
        path = PurePosixPath(member.name)
        if path.is_absolute() or '..' in path.parts or not path.parts or path.parts[0] not in {'dist', 'dist-server', 'package.json'}:
            raise SystemExit('Unsafe release archive path.')
        if str(path) in seen or not (member.isfile() or member.isdir()):
            raise SystemExit('Duplicate or unsupported release archive entry.')
        if path.parts[0] == 'package.json' and (len(path.parts) != 1 or not member.isfile()):
            raise SystemExit('Invalid package.json entry.')
        seen.add(str(path))
        if member.isfile():
            regular_files.add(str(path))
        total += member.size
        if total > 512 * 1024 * 1024 or len(seen) > 20000:
            raise SystemExit('Release archive limit exceeded.')
    required = {'dist/index.html', 'dist-server/node-server.mjs', 'dist-server/node_modules/playwright-core/package.json', 'package.json'}
    if not required <= regular_files:
        raise SystemExit('Release files or standalone dependencies are missing.')
    destination.mkdir(mode=0o755)
    for member in bundle.getmembers():
        target = destination / member.name
        if member.isdir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open('xb') as output, bundle.extractfile(member) as source:
                import shutil
                shutil.copyfileobj(source, output)
            target.chmod(0o755 if member.mode & 0o111 else 0o644)
PY
node --check "$release/dist-server/node-server.mjs"
node -e 'require(require.resolve("playwright-core", {paths: [process.argv[1]]}))' "$release/dist-server"
sudo -n nginx -t

# Keep public catalog metadata across releases. Seed the shared directory from
# the previous release's cache before activating, without overwriting shared data.
mkdir -p "$base/shared/catalog" "$release/.cache"
if [[ ! -e "$base/shared/catalog/anime-catalog.json" && -f "$old_release/.cache/anime-catalog.json" ]]; then
  cp "$old_release/.cache/anime-catalog.json" "$base/shared/catalog/anime-catalog.json"
fi
ln -s "$base/shared/catalog" "$release/.cache/catalog"

rollback() {
  local status=$1
  trap - ERR INT TERM HUP
  if [[ "$(readlink -f "$base/current")" = "$release" ]]; then
    local restore="$base/current.rollback-$release_id"
    if ln -s "$old_release" "$restore" && mv -Tf "$restore" "$base/current" &&
      sudo -n systemctl restart dorigumi && sudo -n systemctl reload nginx; then
      echo "Deployment failed; restored previous release: $old_release" >&2
    else
      echo "Deployment and rollback failed; operator recovery required: $old_release" >&2
    fi
  else
    echo "Deployment failed before activation; current release retained." >&2
  fi
  exit "$status"
}
trap 'rollback "$?"' ERR
trap 'rollback 130' INT
trap 'rollback 143' TERM HUP
[[ "$(readlink -f "$base/current")" = "$old_release" ]]
ln -s "$release" "$next_link"
mv -Tf "$next_link" "$base/current"
sudo -n systemctl restart dorigumi
sudo -n systemctl reload nginx
ready=0
for attempt in {1..20}; do
  if systemctl is-active --quiet dorigumi && curl -fsS --max-time 2 http://127.0.0.1:3000/ >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" = 1 ]]
python3 "$health" "$release" --public-url "$public_url"
trap - ERR INT TERM HUP
echo "Deployment verified: $release"
