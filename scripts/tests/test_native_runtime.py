import importlib.util
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("native_runtime", ROOT / "scripts/configure-native-playback.py")
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
TEMPLATE = (ROOT / "deploy/nginx-dorigumi.conf").read_text()
CONFIG = "server {\n  server_name _;\n  location / {\n    proxy_pass http://127.0.0.1:3000;\n  }\n}\n"


def report(passed=True):
    return {"chromiumPath": "/usr/bin/chromium", "results": [
        {"source": "age", "passed": False},
        {"source": "dmbus", "passed": passed, "checks": [
            {"width": width, "duration": 1400, "continuousSeconds": 30, "target": 700, "restored": 700.1}
            for width in [1280, 390]]}]}


class NativeRuntimeChecks(unittest.TestCase):
    def test_failed_remote_check_still_fetches_its_evidence_and_returns_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / "scripts").mkdir()
            (base / "bin").mkdir()
            script = base / "scripts/check-native-release.sh"
            shutil.copyfile(ROOT / "scripts/check-native-release.sh", script)
            log = base / "copies.log"
            for name, body in {
                "ssh": "#!/bin/sh\ncat > /dev/null\nexit 17\n",
                "scp": '#!/bin/sh\nprintf "%s\\n" "$@" >> "$FIXTURE_COPY_LOG"\n',
            }.items():
                binary = base / "bin" / name
                binary.write_text(body)
                binary.chmod(0o755)
            env = {**os.environ, "PATH": str(base / "bin") + os.pathsep + os.environ["PATH"],
                "FIXTURE_COPY_LOG": str(log), "DORIGUMI_SSH_HOST": "fixture.invalid",
                "DORIGUMI_SSH_KEY_FILE": "/fixture-id", "DORIGUMI_SSH_KNOWN_HOSTS_FILE": "/fixture-hosts"}
            result = subprocess.run(["bash", str(script), "release-test"], env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 17, result.stderr)
            self.assertIn("native-check-release-test/results.json", log.read_text())
            self.assertIn("native-check-release-test/*.png", log.read_text())

    def test_incomplete_browser_proof_is_rejected(self):
        data = report()
        data["results"][1]["checks"][1]["restored"] = 0
        with self.assertRaisesRegex(RuntimeError, "acceptance"):
            runtime.verified_sources(data)

    def test_nginx_patch_is_idempotent_and_keeps_the_application_proxy(self):
        changed = runtime.nginx_with_native_location(CONFIG, TEMPLATE)
        self.assertIn("access_log off;", changed)
        self.assertIn("proxy_buffering off;", changed)
        self.assertIn("location ^~ /api/downloads/", changed)
        download_location = changed.split("location ^~ /api/downloads/", 1)[1].split("}", 1)[0]
        self.assertIn("access_log off;", download_location)
        self.assertEqual(changed.count("location / {"), 1)
        self.assertEqual(runtime.nginx_with_native_location(changed, TEMPLATE), changed)

    def test_other_application_config_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "Unexpected"):
            runtime.nginx_with_native_location(CONFIG.replace("3000", "4000"), TEMPLATE)

    def test_failed_sources_do_not_change_production_settings(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            nginx = base / "nginx.conf"
            nginx.write_text(CONFIG)
            runtime.configure(base, base / "release-test", nginx, base / "dropin.conf", TEMPLATE, report(False))
            self.assertEqual(nginx.read_text(), CONFIG)
            self.assertFalse((base / "native-playback.env").exists())

    def test_success_enables_only_the_verified_source(self):
        self.check_transaction(False)

    def test_health_failure_restores_all_changed_settings(self):
        self.check_transaction(True)

    def check_transaction(self, fail):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            release = base / "releases/release-test"
            release.mkdir(parents=True)
            (base / "incoming").mkdir()
            (base / "current").symlink_to(release)
            nginx, dropin = base / "nginx.conf", base / "dropin.conf"
            nginx.write_text(CONFIG)
            failed = False

            def run(command, **kwargs):
                nonlocal failed
                if fail and command[0] == "python3" and not failed:
                    failed = True
                    raise subprocess.CalledProcessError(1, command)
                return subprocess.CompletedProcess(command, 0)

            with patch.object(runtime.Path, "is_file", return_value=True):
                if fail:
                    with self.assertRaises(subprocess.CalledProcessError):
                        runtime.configure(base, release, nginx, dropin, TEMPLATE, report(), run)
                else:
                    runtime.configure(base, release, nginx, dropin, TEMPLATE, report(), run)
            if fail:
                self.assertEqual(nginx.read_text(), CONFIG)
                self.assertFalse((base / "native-playback.env").exists())
                self.assertFalse(dropin.exists())
            else:
                self.assertIn("DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED=false", (base / "native-playback.env").read_text())
                self.assertIn("DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED=true", (base / "native-playback.env").read_text())
                self.assertIn("EnvironmentFile=", dropin.read_text())


if __name__ == "__main__":
    unittest.main()
