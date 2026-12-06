"""Local checks for the laboratory staging and Swift invocation evidence."""

import importlib.util
import json
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

MOBILE = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("https_lab", MOBILE / "scripts/ios/run-ios-standard-https-lab.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class LaboratoryTests(unittest.TestCase):
    def test_fixture_failure_is_diagnosable_after_workspace_removal(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            campaign = worker.Campaign(root / "report.json", {"GH_TOKEN": "synthetic-token"})
            campaign.scratch = root / "scratch"
            campaign.scratch.mkdir()
            campaign.mobile = root / "mobile"
            campaign.certs = campaign.scratch / "certificates"

            def start(*args, stdout, stderr, env, **kwargs):
                self.assertEqual(stderr, subprocess.STDOUT)
                self.assertNotIn("GH_TOKEN", env)
                stdout.write(b"native laboratory fixture failure\n")
                return Mock(poll=Mock(return_value=17), returncode=17)

            with patch.object(worker.subprocess, "Popen", side_effect=start):
                with self.assertRaises(worker.c1.StageError) as fixture:
                    campaign.run_phase("before-trust")
            self.assertEqual(fixture.exception.record["exitCode"], 17)
            with self.assertRaises(worker.c1.StageError) as cleanup:
                campaign.cleanup()
            self.assertEqual(cleanup.exception.record["workspaceRemoved"], "PASS")
            self.assertFalse(campaign.scratch.exists())
            diagnostics = (root / "diagnostics.txt").read_text()
            self.assertIn("before-trust-fixture.log", diagnostics)
            self.assertIn("native laboratory fixture failure", diagnostics)

    def test_certificate_cleanup_failure_preserves_the_simulator_error(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            campaign = worker.Campaign(root / "report.json", {})
            campaign.scratch = root / "scratch"
            (campaign.scratch / "certificates").mkdir(parents=True)
            campaign.runner = Mock(pid=None)
            campaign.runner.cleanup_device.side_effect = worker.c1.StageError("simulator-delete-failed", exit_code=5)

            with patch.object(worker.shutil, "rmtree", side_effect=PermissionError("certificate removal denied")):
                with self.assertRaises(worker.c1.StageError) as cleanup:
                    campaign.cleanup()
            self.assertEqual(cleanup.exception.record["simulatorCleanup"]["exitCode"], 5)
            self.assertEqual(cleanup.exception.record["certificatesRemoved"], "FAIL")
            self.assertIn("certificate removal denied", (root / "diagnostics.txt").read_text())

    def test_configuration_delta_is_limited_to_the_lab_identity_origin_and_entry(self):
        with tempfile.TemporaryDirectory() as directory:
            mobile = Path(directory)
            for name in ("app.json", "package.json"):
                (mobile / name).write_bytes((MOBILE / name).read_bytes())
            worker.configure(mobile)
            app = json.loads((mobile / "app.json").read_bytes())
            self.assertEqual(app["expo"]["ios"]["bundleIdentifier"], worker.BUNDLE)
            self.assertEqual(app["expo"]["ios"]["infoPlist"].pop(worker.ORIGIN_KEY), worker.ORIGIN)
            app["expo"]["ios"]["bundleIdentifier"] = worker.inspection.BUNDLE_ID
            self.assertEqual(app, json.loads((MOBILE / "app.json").read_bytes()))
            package = json.loads((mobile / "package.json").read_bytes())
            self.assertEqual(package["main"], worker.ENTRY)
            package["main"] = "index.ts"
            self.assertEqual(package, json.loads((MOBILE / "package.json").read_bytes()))

    def test_compares_scoped_swift_invocation_and_rejects_macro_in_response_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            commands = []
            for name in ("standard", "laboratory"):
                build = root / name
                build.mkdir()
                response = build / "ApplicationHttps.SwiftFileList"
                files = [root / "apps/mobile/modules/application-https/ios" / file
                         for file in worker.NATIVE_FILES if file.endswith(".swift")]
                response.write_text("\n".join(shlex.quote(str(path)) for path in files))
                command = ("swiftc", "-module-name", "ApplicationHttps", "-target",
                           "arm64-apple-ios16.4-simulator", "-sdk", "/Xcode/iPhoneSimulator.sdk",
                           "-O", "@" + str(response))
                log = build / "xcodebuild.log"
                log.write_text("SwiftDriver ApplicationHttps normal arm64 swift (in target "
                               "'ApplicationHttps' from project 'Pods')\n"
                               "    builtin-SwiftDriver -- " + shlex.join(command) + "\n")
                commands.append(worker.swift_driver(log, root, build, planned=name == "standard"))
            self.assertEqual(*commands)
            response.write_text(response.read_text() + "\n-D " + worker.MACRO)
            with self.assertRaises(worker.c1.StageError) as error:
                worker.swift_driver(log, root, build)
            self.assertEqual(error.exception.record["code"], "swift-driver-qualification-flags")

    def test_missing_standard_plan_is_not_conclusive(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            log = root / "xcodebuild.log"
            log.write_text("Build description signature: opaque\n")
            with self.assertRaises(worker.c1.StageError) as error:
                worker.swift_driver(log, root, root, planned=True)
            self.assertEqual(error.exception.record["verdict"], "NOT_RUN")

    def test_build_failure_preserves_the_native_transcript_after_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            scratch = root / "scratch"
            mobile = scratch / "staged/apps/mobile"
            mobile.mkdir(parents=True)
            for name in ("app.json", "package.json"):
                (mobile / name).write_bytes((MOBILE / name).read_bytes())
            campaign = worker.Campaign(root / "report.json", {"GH_TOKEN": "fixture-token"})
            campaign.scratch, campaign.staged, campaign.mobile = scratch, scratch / "staged", mobile
            with patch.object(worker.c1.RuntimeRun, "verify_toolchain"), patch.object(worker.c1.RuntimeRun, "find_runtime"):
                campaign.toolchain()
            campaign.runner.evidence["toolchain"] = {}
            campaign.prepare_dependencies = Mock()
            campaign.native_hashes = {}
            campaign.native_sources = Mock(return_value={})

            def prepare_project(_output, _bundle):
                (mobile / "ios").mkdir()
                (mobile / "ios/Podfile.lock").write_text("identical Pods")
                return {}

            def command(args, **kwargs):
                if args[0] == "pod":
                    return worker.c1.CommandResult(0, "1.17.0")
                if args[:2] == ("xcodebuild", "-dry-run"):
                    return worker.c1.CommandResult(0)
                return worker.c1.run_command((sys.executable, "-c",
                    "import os, sys; assert 'GH_TOKEN' not in os.environ; "
                    "print('lab compiler failure', file=sys.stderr); sys.exit(65)"), **kwargs)

            campaign.prepare_project = prepare_project
            campaign.runner.command = command
            with self.assertRaises(worker.c1.StageError):
                campaign.stage("build", campaign.build)
            self.assertEqual(campaign.report["stages"]["build"], {
                "verdict": "FAIL", "code": "xcodebuild-failed", "exitCode": 65,
            })
            campaign.stage("cleanup", campaign.cleanup)
            self.assertEqual(campaign.report["stages"]["cleanup"]["verdict"], "PASS")
            self.assertFalse(scratch.exists())
            diagnostics = (root / "diagnostics.txt").read_text()
            self.assertIn("lab compiler failure", diagnostics)
            self.assertNotIn("fixture-token", diagnostics)


if __name__ == "__main__":
    unittest.main()
