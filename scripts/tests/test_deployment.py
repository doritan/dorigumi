import hashlib
import importlib.util
import io
import json
import os
import subprocess
import tarfile
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


health = load("deployment_health", ROOT / "scripts/check-deployment.py")
settings = load("github_settings", ROOT / ".migration/configure-github.py")


class Response:
    def __init__(self, data, mime, status=200):
        self.data, self.status = data, status
        self.headers = Message()
        self.headers["Content-Type"] = mime

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def read(self):
        return self.data


class HealthChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.release = Path(self.tmp.name)
        (self.release / "dist/assets").mkdir(parents=True)
        self.html = b'<script src="/assets/app.js"></script><link href="/assets/app.css">'
        (self.release / "dist/index.html").write_bytes(self.html)
        (self.release / "dist/assets/app.js").write_bytes(b"export default 1;")
        (self.release / "dist/assets/app.css").write_bytes(b"body{color:white}")
        self.responses = {
            "/": Response(self.html, "text/html"),
            "/assets/app.js": Response(b"export default 1;", "text/javascript"),
            "/assets/app.css": Response(b"body{color:white}", "text/css"),
            "/api/deployment-health-missing": Response(b'{}', "application/json", 404),
            "/api/downloads": Response(b'{}', "application/json", 401),
            "/api/video-sources/native/resolve": Response(b'{}', "application/json", 401),
            "/api/video-sources/native/stream/deployment-health-invalid": Response(b'{}', "application/json", 410),
        }

    def check(self):
        with patch.object(health, "urlopen", side_effect=lambda req, timeout: self.responses[req.full_url.removeprefix("https://fixture.test")]):
            health.check_origin(self.release, "https://fixture.test")

    def test_matching_release_and_guards(self):
        self.check()

    def test_stale_html_rejected(self):
        self.responses["/"] = Response(b'<script src="/assets/old.js"></script>', "text/html")
        with self.assertRaisesRegex(RuntimeError, "HTML"):
            self.check()

    def test_asset_substitution_rejected(self):
        self.responses["/assets/app.js"] = Response(b"wrong release", "text/javascript")
        with self.assertRaisesRegex(RuntimeError, "checksum"):
            self.check()

    def test_html_served_as_javascript_rejected(self):
        self.responses["/assets/app.js"] = Response(b"export default 1;", "text/html")
        with self.assertRaisesRegex(RuntimeError, "MIME"):
            self.check()

    def test_unprotected_downloads_rejected(self):
        self.responses["/api/downloads"] = Response(b'{}', "application/json", 200)
        with self.assertRaisesRegex(RuntimeError, "expected 401"):
            self.check()

    def test_unprotected_native_resolve_rejected(self):
        self.responses["/api/video-sources/native/resolve"] = Response(b'{}', "application/json", 200)
        with self.assertRaisesRegex(RuntimeError, "expected 401"):
            self.check()

    def test_native_route_missing_rejected(self):
        self.responses["/api/video-sources/native/stream/deployment-health-invalid"] = Response(b'{}', "application/json", 404)
        with self.assertRaisesRegex(RuntimeError, "expected 410"):
            self.check()


class ActivationChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.old = self.base / "releases/release-old"
        self.old.mkdir(parents=True)
        (self.base / "current").symlink_to(self.old)
        (self.base / "incoming").mkdir()
        self.bin = self.base / "bin"
        self.bin.mkdir()
        self.env = {**os.environ, "DORIGUMI_DEPLOY_BASE": str(self.base), "PATH": str(self.bin) + os.pathsep + os.environ["PATH"]}
        self.script("sudo", '#!/bin/sh\n[ "$1" != -n ] || shift\nexec "$@"\n')
        self.script("nginx", '#!/bin/sh\nexit 0\n')
        self.script("curl", '#!/bin/sh\nexit 0\n')
        self.script("systemctl", '#!/bin/sh\nprintf "%s\\n" "$*" >> "$DORIGUMI_DEPLOY_BASE/services.log"\nexit 0\n')
        self.archive = self.base / "incoming/release.tgz"
        self.make_archive()
        self.health = self.base / "incoming/check-deployment-release-test.py"
        self.health.write_text("print('fixture health passed')\n")

    def script(self, name, code):
        path = self.bin / name
        path.write_text(code)
        path.chmod(0o755)

    def make_archive(self, extra=None):
        files = {
            "dist/index.html": b"frontend fixture",
            "dist-server/node-server.mjs": b"export const ready = true;",
            "dist-server/node_modules/playwright-core/package.json": b'{"main":"index.cjs"}',
            "dist-server/node_modules/playwright-core/index.cjs": b'module.exports = {};',
            "package.json": b'{}',
        }
        if extra:
            files.update(extra)
        with tarfile.open(self.archive, "w:gz") as bundle:
            for name, content in files.items():
                member = tarfile.TarInfo(name)
                member.size = len(content)
                bundle.addfile(member, io.BytesIO(content))

    def run_activation(self, checksum=None):
        checksum = checksum or hashlib.sha256(self.archive.read_bytes()).hexdigest()
        return subprocess.run(["bash", str(ROOT / "scripts/activate-release.sh"), self.archive.name, "release-test", checksum], env=self.env, text=True, capture_output=True)

    def test_success_retains_old_release(self):
        result = self.run_activation()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.base / "current").resolve(), self.base / "releases/release-test")
        self.assertTrue(self.old.is_dir())

    def test_catalog_cache_is_seeded_and_shared_across_releases(self):
        legacy = self.old / ".cache/anime-catalog.json"
        legacy.parent.mkdir()
        legacy.write_text('{"version":2,"items":[]}')
        result = self.run_activation()
        self.assertEqual(result.returncode, 0, result.stderr)
        shared = self.base / "shared/catalog"
        self.assertEqual((shared / "anime-catalog.json").read_text(), legacy.read_text())
        self.assertEqual((self.base / "current/.cache/catalog").resolve(), shared)
        self.assertEqual(legacy.read_text(), '{"version":2,"items":[]}')

    def test_existing_shared_catalog_is_not_overwritten(self):
        shared = self.base / "shared/catalog"
        shared.mkdir(parents=True)
        (shared / "anime-catalog.json").write_text("current shared cache")
        legacy = self.old / ".cache/anime-catalog.json"
        legacy.parent.mkdir()
        legacy.write_text("old cache")
        result = self.run_activation()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((shared / "anime-catalog.json").read_text(), "current shared cache")

    def test_health_failure_restores_previous_release(self):
        self.health.write_text("raise SystemExit(1)\n")
        result = self.run_activation()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.base / "current").resolve(), self.old)
        self.assertIn("restored previous release", result.stderr)
        self.assertEqual((self.base / "services.log").read_text().count("restart dorigumi"), 2)

    def test_restart_failure_rolls_back(self):
        self.script("systemctl", '#!/bin/sh\nif [ "$1" = restart ] && [ ! -f "$DORIGUMI_DEPLOY_BASE/restarted" ]; then\n touch "$DORIGUMI_DEPLOY_BASE/restarted"\n exit 1\nfi\nexit 0\n')
        result = self.run_activation()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.base / "current").resolve(), self.old)

    def test_checksum_failure_never_activates(self):
        self.assertNotEqual(self.run_activation("0" * 64).returncode, 0)
        self.assertEqual((self.base / "current").resolve(), self.old)
        self.assertFalse((self.base / "releases/release-test").exists())

    def test_archive_traversal_rejected_before_extraction(self):
        self.make_archive({"dist/../../escape": b"bad"})
        self.assertNotEqual(self.run_activation().returncode, 0)
        self.assertFalse((self.base / "escape").exists())
        self.assertFalse((self.base / "releases/release-test").exists())
        self.assertEqual((self.base / "current").resolve(), self.old)

    def test_existing_release_is_not_overwritten(self):
        target = self.base / "releases/release-test"
        target.mkdir()
        sentinel = target / "retained"
        sentinel.write_text("original")
        self.assertNotEqual(self.run_activation().returncode, 0)
        self.assertEqual(sentinel.read_text(), "original")

    def test_archive_symlink_is_rejected(self):
        with tarfile.open(self.archive, "w:gz") as bundle:
            member = tarfile.TarInfo("dist/symlink")
            member.type = tarfile.SYMTYPE
            member.linkname = "../../escape"
            bundle.addfile(member)
        result = self.run_activation()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unsupported release archive entry", result.stderr)
        self.assertEqual((self.base / "current").resolve(), self.old)
        self.assertFalse((self.base / "releases/release-test").exists())

    def test_missing_runtime_dependency_fails_before_activation(self):
        self.make_archive({"dist-server/node_modules/playwright-core/package.json": b'{"main":"missing.cjs"}'})
        result = self.run_activation()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.base / "current").resolve(), self.old)
        self.assertFalse((self.base / "services.log").exists())


class GitHubSettingsChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / "frontend.env"
        self.file.write_text('VITE_SUPABASE_URL=' + settings.PROJECT_URL + '\nVITE_SUPABASE_ANON_KEY=sb_publishable_fixture\n')

    def test_values_go_to_stdin(self):
        with patch.object(settings.subprocess, "run", return_value=subprocess.CompletedProcess([], 0)) as run:
            result = settings.configure(self.file)
        self.assertEqual(result["secrets"], [])
        for call in run.call_args_list:
            self.assertNotIn("sb_publishable_fixture", call.args[0])
        self.assertEqual(run.call_args_list[1].kwargs["input"], "sb_publishable_fixture")

    def test_privileged_key_is_rejected_before_write(self):
        self.file.write_text('VITE_SUPABASE_URL=' + settings.PROJECT_URL + '\nVITE_SUPABASE_ANON_KEY=sb_secret_fixture\n')
        with patch.object(settings.subprocess, "run") as run, self.assertRaises(ValueError):
            settings.configure(self.file)
        run.assert_not_called()

    def test_check_only_does_not_write(self):
        with patch.object(settings.subprocess, "run") as run:
            self.assertEqual(settings.configure(self.file, check_only=True)["mode"], "check-only")
        run.assert_not_called()


class UploadChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.bin = self.base / "bin"
        self.bin.mkdir()
        self.log = self.base / "calls.jsonl"
        for name in ("ssh", "scp"):
            file = self.bin / name
            file.write_text('''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
body = sys.stdin.read() if 'bash -s' in sys.argv[-1] else ''
with open(os.environ['FIXTURE_CALLS'], 'a') as output:
    output.write(json.dumps({'name': Path(sys.argv[0]).name, 'args': sys.argv[1:], 'stdin': body}) + '\\n')
''')
            file.chmod(0o755)
        self.archive = self.base / "release.tgz"
        self.archive.write_bytes(b"upload transport fixture")
        key = self.base / "identity"
        key.write_text("synthetic identity fixture")
        hosts = self.base / "known_hosts"
        hosts.write_text("fixture trusted host data")
        self.env = {**os.environ, "PATH": str(self.bin) + os.pathsep + os.environ["PATH"],
                    "FIXTURE_CALLS": str(self.log), "DORIGUMI_SSH_HOST": "43.160.200.196",
                    "DORIGUMI_SSH_KEY_FILE": str(key), "DORIGUMI_SSH_KNOWN_HOSTS_FILE": str(hosts)}

    def test_upload_and_activation_preserve_host_checks(self):
        result = subprocess.run(["bash", str(ROOT / "scripts/deploy-release.sh"), str(self.archive), "release-fixture"], env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = [json.loads(line) for line in self.log.read_text().splitlines()]
        self.assertEqual([call["name"] for call in calls], ["ssh", "scp", "ssh", "scp", "ssh"])
        for call in calls:
            self.assertIn("StrictHostKeyChecking=yes", call["args"])
            self.assertIn("BatchMode=yes", call["args"])
        self.assertEqual(calls[-1]["stdin"], (ROOT / "scripts/activate-release.sh").read_text())
        self.assertIn(hashlib.sha256(self.archive.read_bytes()).hexdigest(), calls[-1]["args"][-1])

    def test_unsafe_release_identifier_never_uploads(self):
        result = subprocess.run(["bash", str(ROOT / "scripts/deploy-release.sh"), str(self.archive), "release-fixture;touch bad"], env=self.env, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.log.exists())


if __name__ == "__main__":
    unittest.main()
