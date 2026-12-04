#!/usr/bin/env python3
"""Enable only verified sources, retaining runtime and nginx settings for rollback."""
import argparse
import fcntl
import json
import os
import re
import signal
import subprocess
import tempfile
from pathlib import Path


def verified_sources(report):
    rows = report.get("results", [])
    if len(rows) != 2 or {row.get("source") for row in rows} != {"age", "dmbus"}:
        raise RuntimeError("Both source verification results are required.")
    enabled = {}
    for row in rows:
        passed = row.get("passed") is True
        if passed:
            checks = row.get("checks", [])
            if len(checks) != 2 or {check.get("width") for check in checks} != {1280, 390}:
                raise RuntimeError("Desktop and mobile playback checks are required.")
            for check in checks:
                if check["duration"] < 180 or check["continuousSeconds"] < 30 or check["target"] <= 0 or abs(check["restored"] - check["target"]) > 1:
                    raise RuntimeError("Source did not meet the resume acceptance criteria.")
        enabled[row["source"]] = passed
    return enabled


def nginx_with_native_location(config, template):
    for prefix in ["/api/video-sources/native/stream/", "/api/downloads/"]:
        match = re.search(r"(?m)^  location \^~ " + re.escape(prefix) + r" \{[\s\S]*?^  \}", template)
        if not match or any(line not in match[0] for line in ["access_log off;", "proxy_buffering off;", "proxy_pass http://127.0.0.1:3000;"]):
            raise RuntimeError("Media nginx template is incomplete.")
        block = match[0]
        if prefix in config:
            if block not in config:
                raise RuntimeError("Existing media nginx location requires review.")
            continue
        locations = list(re.finditer(r"(?m)^\s*location / \{", config))
        if len(locations) != 1 or len(re.findall(r"(?m)^\s*server\s*\{", config)) != 1 or "proxy_pass http://127.0.0.1:3000;" not in config:
            raise RuntimeError("Unexpected application nginx configuration; no settings changed.")
        index = locations[0].start()
        config = config[:index] + "\n" + block + "\n" + config[index:]
    return config


def atomic_write(path, data, owner, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=".dorigumi-native-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "wb") as output:
            output.write(data)
        os.chmod(name, mode)
        os.chown(name, *owner)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def configure(base, release, nginx, dropin, template, report, run=subprocess.run):
    enabled = verified_sources(report)
    runtime = base / "native-playback.env"
    if not any(enabled.values()) and not runtime.exists():
        print("Native playback remains disabled: no source passed production verification.")
        return
    if (base / "current").resolve() != release.resolve():
        raise RuntimeError("The tested release is no longer active.")
    browser = Path(report["chromiumPath"])
    if str(browser) not in {"/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell", "/usr/bin/chromium"} or not browser.is_file():
        raise RuntimeError("The verified Chromium installation is unavailable.")
    nginx = nginx.resolve(strict=True)
    config = nginx_with_native_location(nginx.read_text(), template)
    flags = "".join(f"DORIGUMI_{source.upper()}_NATIVE_PLAYBACK_ENABLED={str(enabled[source]).lower()}\n" for source in ["age", "dmbus"])
    flags += f"DORIGUMI_CHROMIUM_PATH={browser}\n"
    settings = {nginx: config.encode(), runtime: flags.encode(), dropin: f"[Service]\nEnvironmentFile={runtime}\n".encode()}
    old = {}
    backup = base / "incoming" / f"native-settings-{release.name}"
    backup.mkdir(mode=0o700)
    for index, path in enumerate(settings):
        stat = path.stat() if path.exists() else None
        data = path.read_bytes() if stat else None
        old[path] = (data, (stat.st_uid, stat.st_gid) if stat else None, stat.st_mode & 0o777 if stat else None)
        if data is not None:
            (backup / f"{index}.before").write_bytes(data)
    (backup / "paths.json").write_text(json.dumps([{ "path": str(path), "existed": old[path][0] is not None } for path in settings]))
    base_stat = base.stat()
    try:
        for path, data in settings.items():
            _, owner, mode = old[path]
            atomic_write(path, data, owner or ((base_stat.st_uid, base_stat.st_gid) if path == runtime else (os.getuid(), os.getgid())), mode or (0o600 if path == runtime else 0o644))
        for command in [["nginx", "-t"], ["systemctl", "daemon-reload"], ["systemctl", "restart", "dorigumi"], ["systemctl", "reload", "nginx"]]:
            run(command, check=True)
        # The usual deployment health check verifies this release locally and publicly.
        for _ in range(20):
            if run(["curl", "-fsS", "--max-time", "2", "http://127.0.0.1:3000/"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                break
            import time
            time.sleep(1)
        run(["python3", str(base / "incoming" / f"check-deployment-{release.name}.py"), str(release)], check=True)
    except BaseException:
        for path, (data, owner, mode) in old.items():
            if data is None:
                path.unlink(missing_ok=True)
            else:
                atomic_write(path, data, owner, mode)
        for command in [["nginx", "-t"], ["systemctl", "daemon-reload"], ["systemctl", "restart", "dorigumi"], ["systemctl", "reload", "nginx"]]:
            run(command, check=True)
        print("Native playback activation failed; previous nginx and runtime settings restored.")
        raise
    print("Production native playback: " + json.dumps(enabled, sort_keys=True))
    print(f"Previous settings retained at {backup}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release_id")
    args = parser.parse_args()
    if not re.fullmatch(r"release-[A-Za-z0-9_-]+", args.release_id):
        parser.error("Unsafe release identifier.")
    def interrupted(_number, _frame):
        raise KeyboardInterrupt("Native configuration activation interrupted.")
    signal.signal(signal.SIGTERM, interrupted)
    base = Path("/home/ubuntu/dorigumi")
    with (base / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        configure(base, base / "releases" / args.release_id,
            Path("/etc/nginx/sites-enabled/dorigumi"), Path("/etc/systemd/system/dorigumi.service.d/99-native-playback.conf"),
            (base / "incoming" / f"native-nginx-{args.release_id}.conf").read_text(),
            json.loads((base / "incoming" / f"native-check-{args.release_id}" / "results.json").read_text()))


if __name__ == "__main__":
    main()
