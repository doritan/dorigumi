#!/usr/bin/env bash
set -euo pipefail

base=/home/ubuntu/dorigumi
archive=/tmp/dorigumi-ui-player-note-20260927-1405.tgz
release="$base/releases/release-20260927-ui-player-note-1405"
expected_sha=b7541a69104caac7e06b861d45c04b7949596bbed2517739688a11138516d303
old_release="$base/releases/release-20260927-ui-dmbus-default-1355"
next_link="$base/current.next-ui-player-note-1405"

actual_sha="$(sha256sum "$archive")"
actual_sha="${actual_sha%% *}"
test "$actual_sha" = "$expected_sha"
test "$(readlink -f "$base/current")" = "$old_release"
test ! -e "$release"
test ! -e "$next_link"

mkdir "$release"
tar -xzf "$archive" -C "$release"
test -s "$release/dist/index.html"
test -s "$release/dist-server/node-server.mjs"
test -s "$release/package.json"
test -s "$release/dist/assets/index-CYFH39hj-ui-20260927-player-note-1405.js"
test -s "$release/dist/assets/index-DFAx2ZwC-ui-20260927-player-note-1405.css"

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
