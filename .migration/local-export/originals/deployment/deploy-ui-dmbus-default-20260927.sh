#!/usr/bin/env bash
set -euo pipefail

base=/home/ubuntu/dorigumi
archive=/tmp/dorigumi-ui-dmbus-default-20260927-1355.tgz
release="$base/releases/release-20260927-ui-dmbus-default-1355"
expected_sha=ce2177322aec0e31f7be6052fc491145db5c8728ca2d7cb9b4c44df7a765113c
old_release="$base/releases/release-20260927-ui-bulk-bottom-1337"
next_link="$base/current.next-ui-dmbus-default-1355"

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
test -s "$release/dist/assets/index-BqLKr6wq-ui-20260927-dmbus-default-1355.js"
test -s "$release/dist/assets/index-DFAx2ZwC-ui-20260927-dmbus-default-1355.css"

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
