#!/usr/bin/env bash
set -euo pipefail

base=/home/ubuntu/dorigumi
archive=/tmp/dorigumi-ui-20260927-1305.tgz
release="$base/releases/release-20260927-ui-1305"
expected_sha=d5370d8fcd941ada1115bc4e989e3b014655e0ed852bc269142e07bf65b8d36a
old_release="$base/releases/release-20260927-downloads-naming"
next_link="$base/current.next-ui-1305"

actual_sha="$(sha256sum "$archive")"
actual_sha="${actual_sha%% *}"
test "$actual_sha" = "$expected_sha"
test "$(readlink -f "$base/current")" = "$old_release"
test ! -e "$next_link"

if test ! -e "$release"; then
  mkdir "$release"
  tar -xzf "$archive" -C "$release"
fi
test -s "$release/dist/index.html"
test -s "$release/dist-server/node-server.mjs"
test -s "$release/package.json"
test -s "$release/dist/assets/index-Cm7bR9JW-ui-20260927-1305.js"
test -s "$release/dist/assets/index-DoEwJpST-ui-20260927-1305.css"

rollback() {
  status=$?
  trap - ERR
  if test "$(readlink -f "$base/current")" = "$release"; then
    ln -s "$old_release" "$next_link.rollback"
    mv -Tf "$next_link.rollback" "$base/current"
    sudo -n systemctl restart dorigumi || true
  fi
  echo "UI deployment failed; previous release restored" >&2
  exit "$status"
}
trap rollback ERR

ln -s "$release" "$next_link"
mv -Tf "$next_link" "$base/current"
sudo -n systemctl restart dorigumi
sudo -n nginx -t
sudo -n systemctl reload nginx
ready=0
for attempt in $(seq 1 15); do
  if systemctl is-active --quiet dorigumi &&
    curl --fail --silent --max-time 2 http://127.0.0.1:3000/ > /dev/null; then
    ready=1
    break
  fi
  sleep 2
done
test "$ready" -eq 1
trap - ERR
echo "UI deployment active: $(readlink -f "$base/current")"
