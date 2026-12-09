"""Exercise the C1 workflow and worker without invoking Apple tooling."""

from contextlib import nullcontext
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
from textwrap import dedent
import unittest
from unittest.mock import Mock, patch


SCRIPT = Path(__file__).resolve().parents[3] / "scripts/ios/run-ios-standard-runtime.py"
spec = importlib.util.spec_from_file_location("standard_runtime", SCRIPT)
runtime = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = runtime
spec.loader.exec_module(runtime)
WORKFLOWS = SCRIPT.parents[4] / ".github/workflows"
WORKFLOW = (WORKFLOWS / "ios-standard-runtime.yml").read_text()
REVISION = "a" * 40
DEVICE = "12345678-0000-0000-0000-123456789ABC"
BINARY_UUID = "56789ABC-0000-0000-0000-123456789ABC"
PID = 2468
SECRET = "fixture-token-private-abcdef"
BINARY = b"synthetic Mach-O"
BUNDLE = b"synthetic Hermes bundle"
KEYCHAIN_GROUP = "ABCDE12345.fr.bunnytalks.mobile.cryptoqualification"


def receiver_snapshot():
    cases = runtime.PASSWORD_RANGE_CASES
    connections = [{"id": number, "destination": "A", "tls": "TLSv1.3", "closedAtMs": 3000}
                   for number in range(len(cases))]
    events = []
    for number, name in enumerate(cases):
        events.append({"path": name, "destination": "A", "passwordRangeRequest": True,
                       "connectionId": number if name != "cut-reused" else number - 1,
                       "startedAtMs": 1000 if name == "deadline" else 2600,
                       "closed": True, "finished": name not in ("deadline", "cancel", "cut-after-headers", "cut-reused"),
                       "responseStarted": name != "cut-reused", "headersSent": name != "cut-reused",
                       "configuredFraming": "chunked" if name == "oversize" else "length",
                       "responseStatus": 307 if name == "redirect" else 200,
                       "fixtureCut": name in ("cut-after-headers", "cut-reused")})
    return {"events": events, "connections": connections, "overflow": False}


def workflow_shell(name, workflow=WORKFLOW):
    step = workflow.split(f"      - name: {name}\n", 1)[1].split("\n      - name: ", 1)[0]
    return dedent(step.split("\n        run: |\n", 1)[1])


class FakeTools:
    def __init__(self, scratch, home, fault, *, bundle_id=runtime.BUNDLE_ID):
        self.scratch = scratch
        self.home = home
        self.fault = fault
        self.bundle_id = bundle_id
        self.pid = PID
        self.device_set = scratch / "simulators"
        self.built_app = scratch / "DerivedData/Build/Products/Release-iphonesimulator/BunnyTalks.app"
        self.installed_app = (self.device_set / DEVICE /
                              "data/Containers/Bundle/Application/example/BunnyTalks.app")
        self.calls = []
        self.device_state = None
        self.inventory_calls = 0
        self.running = False
        self.captures = 0
        self.process_queries = 0

    def app_fixture(self, path, *, bundle_id=None, binary=BINARY, bundle=BUNDLE):
        path.mkdir(parents=True)
        (path / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleIdentifier": bundle_id or self.bundle_id, "CFBundleExecutable": runtime.EXECUTABLE,
        }))
        (path / runtime.EXECUTABLE).write_bytes(binary)
        (path / "main.jsbundle").write_bytes(bundle)

    def process_path(self, pid):
        if pid != self.pid:
            return Path(sys.executable)
        if self.fault == "process-identity-unavailable":
            return None
        return self.installed_app / runtime.EXECUTABLE

    def __call__(self, args, **kwargs):
        self.calls.append(args)
        result = runtime.CommandResult
        fixed_versions = {
            ("uname", "-m"): "arm64",
            ("xcodebuild", "-version"): "Xcode 26.6\nBuild version 17F113",
            ("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"): "26.5",
            ("xcrun", "--sdk", "iphonesimulator", "--show-sdk-build-version"): "23F81a",
            ("node", "--version"): "v24.22.3",
            ("sw_vers", "-productVersion"): "26.7.2",
            ("sw_vers", "-buildVersion"): "25G332",
            ("pnpm", "--version"): "10.34.9",
            ("pod", "--version"): "1.17.0",
        }
        if args in fixed_versions:
            return result(0, fixed_versions[args])
        if args[:3] == ("xcrun", "simctl", "list"):
            if self.fault == "runtime-inventory-timeout":
                raise subprocess.TimeoutExpired(args, kwargs["timeout"], output=SECRET)
            rows = [{
                "identifier": runtime.RUNTIME, "version": "26.5", "buildversion": "23F77",
                "isAvailable": self.fault != "runtime-unavailable", "untrusted": SECRET,
            }] if args[3] == "runtimes" else ([] if self.fault == "device-type-unavailable" else [
                {"identifier": runtime.DEVICE_TYPE},
            ])
            return result(0, json.dumps({args[3]: rows}))
        if args[:3] == ("xcrun", "simctl", "--set"):
            if args[3] != str(self.device_set):
                raise AssertionError("Expected the run's private device set")
            return self.simulator(args[4:], kwargs["timeout"])
        if args[:2] == ("xcrun", "swift"):
            if self.fault == "bad-ocr-output":
                return result(0, f"MATCH\n{SECRET}")
            if self.fault == "ocr-unavailable":
                return result(2, SECRET)
            matched = self.fault == "baseline-match" or (
                self.captures > 1 and self.fault != "no-render"
            )
            return result(0, "MATCH" if matched else "NO_MATCH")
        if args[0] == "/bin/ps":
            self.process_queries += 1
            if not self.running:
                return result(1)
            return result(0, "S")
        if args[:2] == ("xcodebuild", "build"):
            kwargs["output"].write_text(SECRET)
            if self.fault in ("build-rejected", "build-diagnostics-interrupted"):
                if self.bundle_id == runtime.CRYPTO_BUNDLE_ID:
                    (self.scratch / "build.xcresult").mkdir()
                return runtime.run_command((
                    sys.executable, "-c",
                    "import os, sys; assert 'GH_TOKEN' not in os.environ; "
                    "print(\"error: no such module 'Argon2Swift'\", file=sys.stderr); "
                    "print('x' * 80000 + '\\nend of build log'); sys.exit(65)",
                ), **{**kwargs, "cwd": self.scratch})
            if self.fault == "build-interrupted":
                raise runtime.Interrupted
            if self.fault != "app-missing":
                self.app_fixture(self.built_app, bundle_id=(
                    "fr.bunnytalks.other" if self.fault == "bundle-id-mismatch" else self.bundle_id))
            return result(0)
        if args[:4] == ("python3", "-IB", "scripts/ios/inspect-ios-standard.py", "release"):
            failures = {
                "static-inspection-unavailable": ("NOT_RUN", None),
                "static-inspection-known-unavailable": ("NOT_RUN", "inspection-command-unavailable"),
                "static-inspection-rejected": ("FAIL", "xctest-resource-in-main-app"),
                "static-inspection-new-reason": ("FAIL", "new-inspector-reason"),
            }
            if self.fault in failures:
                verdict, reason = failures[self.fault]
                kwargs["output"].write_text(json.dumps({"verdict": verdict, "reason": reason}))
                return result(1)
            inspection = {
                "verdict": "PASS", "bundleId": self.bundle_id, "untrusted": SECRET,
                "configuration": "Release", "platform": "IOSSIMULATOR",
                "architecture": "arm64", "minimumOS": "16.4",
                "executableSha256": runtime.digest(self.built_app / runtime.EXECUTABLE),
                "hermesBundleSha256": runtime.digest(self.built_app / "main.jsbundle"),
                "podfileLockSha256": "b" * 64,
            }
            if self.bundle_id == runtime.CRYPTO_BUNDLE_ID:
                inspection["argon2"] = {"machoUuid": BINARY_UUID}
            kwargs["output"].write_text(json.dumps(inspection))
            return result(0)
        if args[:3] == ("xcrun", "xcresulttool", "get"):
            if self.fault == "build-diagnostics-interrupted":
                raise runtime.Interrupted
            kwargs["output"].write_text('{"errors":["native build result"]}')
            return result(0)
        if args[0] in ("corepack", "pnpm", "bash", "python3", "pod", "xcodebuild"):
            return result(0)
        raise AssertionError("Unexpected command")

    def simulator(self, args, timeout):
        result = runtime.CommandResult
        match args[0]:
            case "list":
                self.inventory_calls += 1
                if (self.fault, self.inventory_calls) in (
                    ("initial-inventory-timeout", 1), ("final-inventory-timeout", 2),
                    ("cleanup-inventory-timeout", 3),
                ):
                    raise subprocess.TimeoutExpired(args, timeout, output=SECRET)
                rows = [] if self.device_state is None else [{
                    "udid": DEVICE, "state": self.device_state, "name": runtime.DEVICE_NAME,
                    "untrusted": SECRET,
                }]
                return result(0, json.dumps({"devices": {runtime.RUNTIME: rows}}))
            case "create":
                self.device_state = "Shutdown"
                if self.fault == "create-timeout":
                    raise subprocess.TimeoutExpired(args, timeout, output=SECRET)
                if self.fault == "interrupted-after-create":
                    raise runtime.Interrupted
                return result(0, DEVICE)
            case "boot":
                if self.fault == "boot-refused":
                    return result(11, SECRET)
                self.device_state = "Booting"
                if self.fault == "boot-timeout":
                    raise subprocess.TimeoutExpired(args, timeout, output=SECRET)
            case "bootstatus":
                if self.fault == "interrupted-during-boot":
                    raise runtime.Interrupted
                if self.fault == "bootstatus-timeout-booting":
                    raise subprocess.TimeoutExpired(args, timeout, output=SECRET)
                if self.fault == "bootstatus-refused":
                    return result(19, SECRET)
                if self.fault != "booting-after-readiness":
                    self.device_state = SECRET if self.fault == "unknown-state" else "Booted"
                if self.fault == "bootstatus-timeout-booted":
                    raise subprocess.TimeoutExpired(args, timeout, output=SECRET)
            case "install":
                if self.fault == "installation-refused":
                    return result(42, SECRET)
                if self.fault != "installed-app-missing":
                    self.app_fixture(
                        self.installed_app,
                        bundle_id=SECRET if self.fault == "installed-bundle-id-mismatch" else self.bundle_id,
                        binary=b"divergent" if self.fault == "installed-executable-mismatch" else BINARY,
                        bundle=b"divergent" if self.fault == "installed-bundle-mismatch" else BUNDLE,
                    )
            case "get_app_container":
                return result(0, str(self.installed_app))
            case "io":
                self.captures += 1
                Path(args[-1]).write_text(SECRET)
            case "launch":
                if self.fault == "launch-refused":
                    return result(17, SECRET)
                if self.bundle_id == runtime.CRYPTO_BUNDLE_ID:
                    self.pid += 1
                    phase = args[-1]
                    row = {"phase": phase, "verdict": "PASS", "durationMs": 500}
                    if phase == "hibp":
                        row.update(provider="PASS", explicitDecisions=True,
                                   fixtureCases=[True] * len(runtime.PASSWORD_RANGE_CASES))
                    else:
                        row["keychainGroup"] = KEYCHAIN_GROUP
                    if phase == "vault" and self.fault == "vault-failed":
                        row["verdict"] = "FAIL"
                    (self.scratch / f"{phase}.log").write_text(
                        f"BunnyTalks[{self.pid}:1] {runtime.CRYPTO_MARKER}DONE {json.dumps(row)}\n")
                self.running = self.fault not in ("crash", "exit-without-crash-report")
                if self.fault in ("crash", "exit-without-crash-report"):
                    directory = self.home / "Library/Logs/DiagnosticReports"
                    directory.mkdir(parents=True)
                    path = (self.installed_app if self.fault == "crash" else self.home) / runtime.EXECUTABLE
                    (directory / "BunnyTalks-example.ips").write_text(
                        '{"bug_type":"309"}\n' + json.dumps({
                            "pid": PID, "bundleInfo": {"CFBundleIdentifier": runtime.BUNDLE_ID},
                            "procPath": str(path), "exception": {"signal": "SIGABRT"}, "untrusted": SECRET,
                            "termination": {"indicator": "native fixture abort"},
                        }))
                return result(0, f"{self.bundle_id}: {self.pid}")
            case "terminate":
                if self.fault == "stop-refused":
                    return result(3, SECRET)
                self.running = False
            case "shutdown":
                if self.fault == "shutdown-refused":
                    return result(6, SECRET)
                self.device_state = "Shutdown"
            case "delete":
                if self.fault == "delete-refused":
                    return result(5, SECRET)
                if self.fault != "delete-without-proof":
                    self.device_state = None
            case _:
                raise AssertionError("Unexpected simulator command")
        return result(0)


class RuntimeTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def execute(self, fault=None, *, crypto=False):
        scratch = self.root / "bunny-ios-c1"
        proof = self.root / "report.json"
        home = self.root / "fixture-home"
        scratch.mkdir()
        env = {
            "GITHUB_SHA": REVISION, "REVIEWED_SHA": REVISION, "CHECKED_OUT_SHA": REVISION,
            "RUNNER_ENVIRONMENT": "github-hosted", "GITHUB_REPOSITORY": "ntapiaDev/bunny-talks",
            "GITHUB_RUN_ATTEMPT": "1", "GITHUB_RUN_ID": "1234", "EXPO_NO_DOTENV": "1", "EXPO_OFFLINE": "1",
            "EXAMPLE_SECRET": SECRET,
        }
        if fault == "bad-sha":
            env["REVIEWED_SHA"] = SECRET
        if fault == "checkout-sha-mismatch":
            env["CHECKED_OUT_SHA"] = "b" * 40
        if fault == "qualification-override":
            env["BUNNY_IOS_HTTPS_QUALIFICATION"] = ""
        if fault == "unapproved-runner":
            env["RUNNER_ENVIRONMENT"] = "self-hosted"
        bundle_id = runtime.CRYPTO_BUNDLE_ID if crypto else runtime.BUNDLE_ID
        tools = FakeTools(scratch, home, fault, bundle_id=bundle_id)
        # Advance observation without sleeping while still exercising both end checks.
        ticks = iter((0, 0, runtime.STABILITY_SECONDS))
        with patch.object(runtime.Path, "home", return_value=home), \
             patch.object(runtime, "process_path", side_effect=tools.process_path), \
             patch.object(runtime.time, "monotonic", side_effect=lambda: 0 if crypto else next(ticks)), \
             patch.object(runtime.time, "sleep"), \
             patch.object(runtime.RuntimeRun, "password_range_fixture", return_value=nullcontext(Mock(
                 poll=Mock(return_value=None)))), \
             patch.object(runtime, "password_range_snapshot", side_effect=receiver_snapshot):
            code = runtime.RuntimeRun(scratch, proof, env, tools, crypto=crypto).run()
        report = json.loads(proof.read_text())
        for stage in runtime.OUT_OF_SCOPE:
            self.assertEqual(report["stages"][stage], {"verdict": "NOT_RUN"})
        for private in (SECRET, str(self.root), DEVICE):
            self.assertNotIn(private, proof.read_text())
        return code, report, tools

    def test_wrong_approved_sha_runs_no_external_command(self):
        code, report, tools = self.execute("bad-sha")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["revision"]["code"], "reviewed-sha-mismatch")
        self.assertEqual(report["stages"]["build"]["verdict"], "NOT_RUN")
        self.assertEqual(tools.calls, [])

    def test_wrong_checkout_sha_runs_no_external_command(self):
        code, report, tools = self.execute("checkout-sha-mismatch")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["revision"]["code"], "checkout-sha-mismatch")
        self.assertEqual(tools.calls, [])

    def test_toolchain_rejects_unapproved_runner_and_overrides_before_tools(self):
        for fault, crypto, expected in (
            ("qualification-override", False, "runtime-environment-overrides"),
            ("unapproved-runner", True, "runner-not-approved"),
        ):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault, crypto=crypto)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["toolchain"]["code"], expected)
                self.assertEqual(tools.calls, [])

    def test_standard_runtime_uses_foundation_without_vendor_archive(self):
        code, report, tools = self.execute()
        self.assertEqual(code, 0)
        self.assertNotIn("archive", report["stages"])
        self.assertIn(("bash", "scripts/ios/preflight-ios-standard.sh"), tools.calls)
        self.assertFalse(any("xcframework" in " ".join(args) for args in tools.calls))

    def test_runtime_unavailable_stops_before_build(self):
        code, report, tools = self.execute("runtime-unavailable")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorAvailability"]["code"], "runtime-unavailable")
        self.assert_build_not_started(report, tools)
        self.assertIsNone(tools.device_state)

    def test_device_type_unavailable_stops_before_build(self):
        code, report, tools = self.execute("device-type-unavailable")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorAvailability"]["code"], "device-type-unavailable")
        self.assert_build_not_started(report, tools)

    def test_runtime_inventory_timeout_stops_before_private_simulator_and_build(self):
        code, report, tools = self.execute("runtime-inventory-timeout")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorAvailability"],
                         {"verdict": "FAIL", "code": "simulator-inventory-timeout"})
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
        self.assert_build_not_started(report, tools)
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertEqual(tools.inventory_calls, 0)

    def test_build_failure_preserves_native_diagnostics_and_cleans_prepared_simulator(self):
        for crypto in (False, True):
            with self.subTest(crypto=crypto):
                diagnostics_path = self.root / "diagnostics.txt"
                diagnostics_path.unlink(missing_ok=True)
                code, report, tools = self.execute("build-rejected", crypto=crypto)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["build"],
                                 {"verdict": "FAIL", "code": "xcodebuild-failed", "exitCode": 65})
                self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
                self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertTrue(report["evidence"]["simulatorRemoved"])
                self.assertIsNone(tools.device_state)
                self.assertFalse(tools.scratch.exists())
                diagnostics = diagnostics_path.read_text()
                self.assertIn("error: no such module 'Argon2Swift'", diagnostics)
                self.assertIn("x" * 80000 + "\nend of build log", diagnostics)
                self.assertEqual("native build result" in diagnostics, crypto)

    def test_built_app_missing(self):
        code, report, tools = self.execute("app-missing")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["build"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["staticInspection"]["code"], "built-app-missing-or-ambiguous")
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_built_bundle_identifier_must_be_standard(self):
        code, report, tools = self.execute("bundle-id-mismatch")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["staticInspection"]["code"], "bundle-id-mismatch")
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")

    def test_static_inspection_requires_affirmative_evidence(self):
        for fault, verdict, reason in (
            ("static-inspection-unavailable", "NOT_RUN", None),
            ("static-inspection-known-unavailable", "NOT_RUN", "inspection-command-unavailable"),
            ("static-inspection-rejected", "FAIL", "xctest-resource-in-main-app"),
        ):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                failed = verdict == "FAIL"
                expected = {"verdict": verdict, "code": ("static-inspection-rejected" if failed else
                                                           "static-inspection-unavailable")}
                if reason is not None:
                    expected["reason"] = reason
                self.assertEqual(code, 1 if failed else 2)
                self.assertEqual(report["stages"]["staticInspection"], expected)
                self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
                self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertFalse(tools.scratch.exists())

    def test_synthetic_static_rejection_keeps_the_original_report(self):
        code, report, tools = self.execute("static-inspection-new-reason", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["staticInspection"],
                         {"verdict": "FAIL", "code": "static-inspection-rejected", "reason": "new-inspector-reason"})
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
        self.assertEqual((self.root / "release.json").read_text(),
                         '{"verdict": "FAIL", "reason": "new-inspector-reason"}')
        self.assertFalse(tools.scratch.exists())

    def test_installed_app_missing(self):
        code, report, tools = self.execute("installed-app-missing")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installedExecutable"]["code"], "app-missing")
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")

    def test_installed_wrong_bundle_identifier(self):
        code, report, tools = self.execute("installed-bundle-id-mismatch")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installedExecutable"]["code"], "bundle-id-mismatch")
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")

    def test_installed_executable_divergence_blocks_launch(self):
        code, report, tools = self.execute("installed-executable-mismatch")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installedExecutable"]["code"], "installed-app-mismatch")
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")

    def test_installed_bundle_divergence_blocks_launch(self):
        code, report, tools = self.execute("installed-bundle-mismatch")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installedExecutable"]["code"], "installed-app-mismatch")
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")

    def test_installation_refused_keeps_only_code_and_exit_status(self):
        code, report, tools = self.execute("installation-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installation"],
                         {"verdict": "FAIL", "code": "installation-refused", "exitCode": 42})
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_launch_refused_keeps_only_code_and_exit_status(self):
        code, report, tools = self.execute("launch-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["launch"],
                         {"verdict": "FAIL", "code": "launch-refused", "exitCode": 17})
        self.assertEqual(report["stages"]["reactNativeRendering"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_launch_then_correlated_crash(self):
        code, report, tools = self.execute("crash")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["launch"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["processStability"]["code"], "correlated-crash")
        self.assertEqual(report["evidence"]["crashSignal"], "SIGABRT")
        self.assertEqual(report["stages"]["reactNativeRendering"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["stop"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        diagnostics = (self.root / "diagnostics.txt").read_text()
        self.assertIn("native fixture abort", diagnostics)
        self.assertNotIn(SECRET, diagnostics)

    def test_unrelated_crash_report_does_not_explain_exit(self):
        code, report, tools = self.execute("exit-without-crash-report")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["processStability"]["code"], "process-exited-unexpectedly")
        self.assertNotIn("crashSignal", report["evidence"])
        self.assertFalse((self.root / "diagnostics.txt").exists())

    def test_render_missing_with_stable_process_is_not_run(self):
        code, report, tools = self.execute("no-render")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["reactNativeRendering"],
                         {"verdict": "NOT_RUN", "code": "screen-markers-missing"})
        self.assertEqual(report["stages"]["processStability"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["stop"]["verdict"], "PASS")

    def test_baseline_match_prevents_render_attestation(self):
        code, report, tools = self.execute("baseline-match")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["reactNativeRendering"]["code"], "negative-render-control-unavailable")
        self.assertEqual(tools.captures, 1)

    def test_ocr_output_must_match_a_fixed_value(self):
        code, report, tools = self.execute("bad-ocr-output")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["reactNativeRendering"]["verdict"], "NOT_RUN")

    def test_ocr_unavailable_leaves_render_not_run(self):
        code, report, tools = self.execute("ocr-unavailable")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["reactNativeRendering"]["code"], "negative-render-control-unavailable")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_process_identity_without_path_is_not_run(self):
        code, report, tools = self.execute("process-identity-unavailable")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["processStability"],
                         {"verdict": "NOT_RUN", "code": "process-identity-unavailable"})
        self.assertEqual(report["stages"]["reactNativeRendering"]["verdict"], "NOT_RUN")

    def test_attested_render_stop_and_cleanup_pass_in_one_build(self):
        code, report, tools = self.execute()
        self.assertEqual(code, 0)
        self.assertTrue(report["complete"])
        self.assertEqual(report["verdict"], "PASS")
        self.assertEqual(report["run"], 1234)
        self.assertEqual(report["evidence"]["inspectedApp"], report["evidence"]["installedApp"])
        self.assertEqual(report["evidence"]["simulator"]["iOSBuild"], "23F77")
        self.assertEqual(report["evidence"]["simulatorBootExitCode"], 0)
        self.assertEqual(report["evidence"]["simulatorBootstatusExitCode"], 0)
        self.assertEqual(report["evidence"]["simulatorState"], "Booted")
        self.assertEqual(sum(args[:2] == ("xcodebuild", "build") for args in tools.calls), 1)
        private_calls = [args[4:] for args in tools.calls if args[:3] == ("xcrun", "simctl", "--set")]
        self.assertEqual([args[0] for args in private_calls],
                         ["list", "create", "boot", "bootstatus", "list", "install",
                          "get_app_container", "io", "launch", "io", "terminate", "list",
                          "shutdown", "delete", "list"])
        self.assertTrue(all(args[1] == DEVICE for args in private_calls
                            if args[0] not in ("list", "create")))
        sim = ("xcrun", "simctl", "--set", str(tools.device_set))
        readiness_index = tools.calls.index(sim + ("bootstatus", DEVICE, "-b"))
        self.assertEqual(tools.calls[readiness_index + 1], sim + ("list", "devices", "--json"))
        self.assertLess(readiness_index + 1, tools.calls.index(("corepack", "enable")))
        compile_index = next(i for i, args in enumerate(tools.calls) if args[:2] == ("xcodebuild", "build"))
        self.assertLess(compile_index, tools.calls.index(sim + ("install", DEVICE, str(tools.built_app))))
        self.assertEqual(tools.captures, 2)
        self.assertGreaterEqual(tools.process_queries, 4)
        self.assertIsNone(tools.device_state)
        self.assertFalse(tools.scratch.exists())

    def test_stop_failure_remains_visible_after_device_removal(self):
        code, report, tools = self.execute("stop-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["reactNativeRendering"]["verdict"], "PASS")
        self.assertEqual(report["evidence"]["renderingMethod"],
                         "simulator-screenshot-vision-ocr-product-witness")
        self.assertEqual(report["evidence"]["renderingWitness"], "Bunny Talks")
        self.assertEqual(report["stages"]["stop"]["code"], "stop-refused")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_cleanup_failure_remains_visible_after_successful_launch(self):
        code, report, tools = self.execute("delete-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["stop"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["cleanup"],
                         {"verdict": "FAIL", "code": "simulator-delete-failed", "exitCode": 5})
        self.assertEqual(tools.device_state, "Shutdown")
        self.assertFalse(tools.scratch.exists())

    def test_cleanup_preserves_both_simulator_and_scratch_failures(self):
        with patch.object(runtime.shutil, "rmtree", side_effect=PermissionError(13, "fixture denial")) as remove:
            code, report, tools = self.execute("delete-refused")
        remove.assert_called_once_with(tools.scratch)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["cleanup"],
                         {"verdict": "FAIL", "code": "simulator-delete-failed", "exitCode": 5})
        self.assertEqual(report["evidence"]["scratchCleanup"],
                         {"verdict": "FAIL", "code": "scratch-removal-failed", "errno": 13})

    def test_cleanup_requires_empty_inventory_after_delete(self):
        code, report, tools = self.execute("delete-without-proof")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["cleanup"]["code"], "simulator-still-present")

    def test_shutdown_refusal_stays_visible_after_successful_delete(self):
        code, report, tools = self.execute("shutdown-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["cleanup"]["code"], "simulator-shutdown-failed")
        self.assertIsNone(tools.device_state)
        self.assertFalse(tools.scratch.exists())

    def test_interruption_during_create_recovers_uuid_from_private_inventory(self):
        code, report, tools = self.execute("interrupted-after-create")
        self.assertEqual(code, 2)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["code"], "interrupted")
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
        self.assert_build_not_started(report, tools)
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_interruption_after_boot_leaves_downstream_stages_not_run(self):
        code, report, tools = self.execute("interrupted-during-boot")
        self.assertEqual(code, 2)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["code"], "interrupted")
        self.assertEqual(report["evidence"]["simulatorBootExitCode"], 0)
        self.assert_build_not_started(report, tools)
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_interruption_during_build_preserves_simulator_preparation_and_cleans_device(self):
        code, report, tools = self.execute("build-interrupted")
        self.assertEqual(code, 2)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["build"], {"verdict": "NOT_RUN", "code": "interrupted"})
        self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_interrupted_diagnostics_preserve_known_build_failure_and_clean_device(self):
        code, report, tools = self.execute("build-diagnostics-interrupted", crypto=True)
        self.assertEqual(code, 1)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["build"],
                         {"verdict": "FAIL", "code": "xcodebuild-failed", "exitCode": 65})
        self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def assert_build_not_started(self, report, tools):
        for name in ("dependencies", "project", "build", "staticInspection", "installation",
                     "installedExecutable", "launch", "reactNativeRendering", "processStability", "stop"):
            self.assertEqual(report["stages"][name], {"verdict": "NOT_RUN"}, name)
        self.assertEqual([args for args in tools.calls if args[0] == "xcodebuild"],
                         [("xcodebuild", "-version")])
        self.assertFalse(any(args[0] in ("corepack", "pnpm", "pod") for args in tools.calls))

    def test_simulator_timeouts_remain_failures_even_with_a_later_booted_state(self):
        for fault, error, state, boot_exit, readiness_exit in (
            ("create-timeout", "simulator-create-timeout", "Shutdown", None, None),
            ("boot-timeout", "simulator-boot-timeout", "Booting", None, None),
            ("bootstatus-timeout-booting", "simulator-bootstatus-timeout", "Booting", 0, None),
            ("bootstatus-timeout-booted", "simulator-bootstatus-timeout", "Booted", 0, None),
            ("initial-inventory-timeout", "simulator-inventory-timeout", None, None, None),
            ("final-inventory-timeout", "simulator-inventory-timeout", "Booted", 0, 0),
        ):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["simulatorPreparation"], {"verdict": "FAIL", "code": error})
                self.assertEqual(report["evidence"].get("simulatorStateAfterFailure"), state)
                self.assertEqual(report["evidence"].get("simulatorBootExitCode"), boot_exit)
                self.assertEqual(report["evidence"].get("simulatorBootstatusExitCode"), readiness_exit)
                self.assertNotIn("simulatorBooted", report["evidence"])
                self.assert_build_not_started(report, tools)
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertIsNone(tools.device_state)
                self.assertFalse(tools.scratch.exists())
                self.assertEqual(report["evidence"].get("simulatorRemoved"), True if state else None)

    def test_readiness_requires_booted_inventory_and_redacts_unrecognized_states(self):
        for fault, state in (("booting-after-readiness", "Booting"), ("unknown-state", "unknown")):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["simulatorPreparation"]["code"], "simulator-boot-incomplete")
                self.assertEqual(report["evidence"]["simulatorBootstatusExitCode"], 0)
                self.assertEqual(report["evidence"]["simulatorState"], state)
                self.assertEqual(report["evidence"]["simulatorStateAfterFailure"], state)
                self.assert_build_not_started(report, tools)
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertIsNone(tools.device_state)

    def test_boot_and_bootstatus_refusals_preserve_exact_exit_codes(self):
        for fault, error, exit_code, boot_exit in (
            ("boot-refused", "simulator-boot-failed", 11, None),
            ("bootstatus-refused", "simulator-bootstatus-failed", 19, 0),
        ):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["simulatorPreparation"],
                                 {"verdict": "FAIL", "code": error, "exitCode": exit_code})
                self.assertEqual(report["evidence"].get("simulatorBootExitCode"), boot_exit)
                self.assert_build_not_started(report, tools)
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_cleanup_inventory_timeout_preserves_prior_success_and_is_visible(self):
        code, report, tools = self.execute("cleanup-inventory-timeout")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["stop"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["cleanup"],
                         {"verdict": "FAIL", "code": "simulator-inventory-timeout"})
        self.assertNotIn("simulatorRemoved", report["evidence"])

    def test_shell_gate_and_fallback_match_worker_report_schema(self):
        env = dict(os.environ, RUNNER_TEMP=str(self.root), GITHUB_SHA=REVISION, REVIEWED_SHA=SECRET)
        gate = subprocess.run(["bash", "-eo", "pipefail", "-c", workflow_shell("Gate the reviewed revision")],
                              env=env, text=True, capture_output=True)
        self.assertEqual(gate.returncode, 1)
        self.assertNotIn(SECRET, gate.stdout + gate.stderr)
        fallback = subprocess.run([
            "bash", "-eo", "pipefail", "-c",
            workflow_shell("Preserve a sanitized report when the worker never starts"),
        ], env=dict(env, APPROVAL="failure"), text=True, capture_output=True)
        self.assertEqual(fallback.returncode, 0, fallback.stderr)
        proof = (self.root / "bunny-ios-c1-proof/report.json").read_text()
        report = json.loads(proof)
        self.assertEqual(set(report["stages"]), set(runtime.REQUIRED_STAGES + runtime.OUT_OF_SCOPE))
        self.assertEqual(report["orchestration"], {"verdict": "FAIL", "code": "approval-check-failed"})
        self.assertEqual(report["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["revision"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["build"]["verdict"], "NOT_RUN")
        self.assertNotIn(SECRET, proof)

    def test_workflow_fallbacks_preserve_proof_and_classify_interruption(self):
        for workflow, step, folder in (
            ("ios-standard-runtime", "Preserve a sanitized report when the worker never starts",
             "bunny-ios-c1-proof"),
            ("ios-standard-https-lab", "Preserve a sanitized report when the worker never starts",
             "bunny-ios-https-lab-proof"),
            ("ios-https-candidate", "Remove checkout and preserve a sanitized report", "bunny-ios-c2-b-proof"),
        ):
            with self.subTest(workflow=workflow):
                shell = workflow_shell(step, (WORKFLOWS / f"{workflow}.yml").read_text())
                proof = self.root / folder
                proof.mkdir()
                path = proof / "report.json"
                env = {"PATH": os.environ["PATH"], "RUNNER_TEMP": str(self.root),
                       "GITHUB_SHA": SECRET, "JOB_STATUS": "failure"}

                def run(**outcomes):
                    result = subprocess.run(["bash", "-eo", "pipefail", "-c", shell],
                                            cwd=self.root, env=dict(env, **outcomes),
                                            text=True, capture_output=True)
                    self.assertNotIn(SECRET, result.stdout + result.stderr + path.read_text())
                    return result.returncode, json.loads(path.read_text())

                code, report = run(APPROVAL="failure")
                self.assertEqual(code, 0)
                self.assertEqual(report["verdict"], "NOT_RUN")
                self.assertEqual(report["orchestration"]["verdict"], "FAIL")
                self.assertIsNone(report["revision"])

                # Simulate the runner's ownership check inside this test's private directory.
                checkout = proof / "runner-work" / "workspace"
                checkout.mkdir(parents=True)
                path.unlink()
                code, report = run(CHECKOUT="success", CHECKOUT_MATCH="false", JOB_STATUS="success",
                                   RUNNER_ENVIRONMENT="github-hosted", RUNNER_WORKSPACE=str(checkout.parent),
                                   GITHUB_WORKSPACE=str(checkout))
                self.assertEqual(code, 1)
                self.assertEqual(report["verdict"], "NOT_RUN")
                self.assertEqual(report["orchestration"], {"verdict": "FAIL", "code": "checkout-sha-mismatch"})

                (proof / "attempted").touch()
                path.unlink()
                code, report = run(CAMPAIGN="failure")
                self.assertEqual(code, 0)
                self.assertEqual(report["verdict"], "INCONCLUSIVE")
                self.assertEqual(report["orchestration"]["verdict"], "FAIL")

                path.write_text(json.dumps({"verdict": "PASS", "complete": True}))
                code, report = run(CAMPAIGN="failure")
                self.assertEqual(report["verdict"], "PASS")
                self.assertTrue(report["complete"])
                self.assertEqual(report["orchestration"]["verdict"], "FAIL")

    def test_command_wrapper_keeps_raw_streams_out_of_public_output(self):
        output = self.root / "private.json"
        result = runtime.run_command((
            sys.executable, "-c", f"import sys; print('{{}}'); print('{SECRET}', file=sys.stderr)",
        ), cwd=self.root, timeout=5, output=output, capture=True)
        self.assertEqual(result, runtime.CommandResult(0, "{}"))
        self.assertEqual(output.read_text(), "{}\n")

    def test_synthetic_command_diagnostics_do_not_mix_stderr_into_json(self):
        diagnostics = self.root / "diagnostics.txt"
        result = runtime.run_command((
            sys.executable, "-c",
            "import sys; print('{}'); print('first error', 'x' * 600000, 'last error', file=sys.stderr); sys.exit(7)",
        ), cwd=self.root, timeout=5, capture=True, diagnostics=diagnostics)
        self.assertEqual(result, runtime.CommandResult(7, "{}"))
        summary = diagnostics.read_text()
        self.assertIn("first error", summary)
        self.assertIn("last error", summary)
        self.assertIn("[diagnostic truncated: middle omitted]", summary)

    def test_command_wrapper_times_out_a_blocked_local_process(self):
        with self.assertRaises(subprocess.TimeoutExpired):
            runtime.run_command((sys.executable, "-c", "import time; time.sleep(4)"),
                                cwd=self.root, timeout=0.05, capture=True)

    def test_command_wrapper_reaps_before_collecting_interrupted_output(self):
        diagnostics = self.root / "diagnostics.txt"
        child = Mock(pid=PID, returncode=None)
        child.__enter__ = Mock(return_value=child)
        child.__exit__ = Mock(return_value=None)

        def wait(timeout=None):
            if timeout is not None:
                raise subprocess.TimeoutExpired("observer", timeout)
            kill.assert_called_once_with(PID, runtime.signal.SIGKILL)
            child.returncode = -runtime.signal.SIGKILL

        def start(*args, stderr, **kwargs):
            stderr.write(b"native output before timeout\n")
            return child

        child.wait.side_effect = wait
        with patch.object(runtime.subprocess, "Popen", side_effect=start), \
                patch.object(runtime.os, "killpg") as kill:
            with self.assertRaises(subprocess.TimeoutExpired):
                runtime.run_command(("observer",), cwd=self.root, timeout=1, capture=True, diagnostics=diagnostics)
        self.assertIn("native output before timeout", diagnostics.read_text())

    def test_functional_crypto_runs_all_phases_in_one_release(self):
        reader = Mock()
        reader.poll.side_effect = [None, 0] * len(runtime.CRYPTO_PHASES)
        with patch.object(runtime.subprocess, "Popen", return_value=reader) as start:
            code, report, tools = self.execute(crypto=True)
        self.assertEqual(code, 0)
        self.assertEqual(report["scope"], "ios-crypto-synthetic-functional-j1e")
        self.assertEqual(report["verdict"], "PASS")
        self.assertEqual(report["evidence"]["inspectedApp"], report["evidence"]["installedApp"])
        self.assertEqual(report["evidence"]["argon2"]["machoUuid"], BINARY_UUID)
        for stage in runtime.CRYPTO_REQUIRED:
            self.assertEqual(report["stages"][stage], {"verdict": "PASS"})
        for stage in runtime.CRYPTO_UNOBSERVED:
            self.assertEqual(report["stages"][stage], {"verdict": "NOT_RUN"})
        phases = report["evidence"]["phases"]
        self.assertNotEqual(phases["vault"]["pid"], phases["reopen"]["pid"])
        self.assertEqual(phases["reopen"]["keychainGroup"], KEYCHAIN_GROUP)
        self.assertEqual(phases["hibp"]["provider"], "PASS")
        self.assertTrue(report["evidence"]["hibpWire"]["reusedConnection"])
        self.assertEqual(sum(call[:2] == ("xcodebuild", "build") for call in tools.calls), 1)
        other_campaign_tools = {("xcrun", "xctrace"), ("xcodebuild", "build-for-testing"),
                                ("xcodebuild", "test-without-building")}
        self.assertFalse(any(call[:2] in other_campaign_tools for call in tools.calls))
        self.assertEqual(start.call_count, len(runtime.CRYPTO_PHASES))
        self.assertTrue(all(call.args[0][:6] == ("xcrun", "simctl", "--set", str(tools.device_set), "spawn", DEVICE)
                            for call in start.call_args_list))
        self.assertTrue(all("EXPO_OFFLINE" in call.kwargs["env"] and "EXAMPLE_SECRET" not in call.kwargs["env"]
                            for call in start.call_args_list))
        self.assertIsNone(tools.device_state)

    def test_vault_failure_skips_reopen(self):
        reader = Mock()
        reader.poll.side_effect = [None, 0] * 3
        with patch.object(runtime.subprocess, "Popen", return_value=reader):
            code, report, _ = self.execute("vault-failed", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["vault"]["verdict"], "FAIL")
        self.assertEqual(report["stages"]["reopen"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        phases = report["evidence"]["phases"]
        self.assertEqual(set(phases), {"vault", "hibp"})

    def test_crypto_observation_error_survives_log_reader_cleanup_failure(self):
        reader = Mock()
        reader.poll.side_effect = [None, 0] * 3
        with patch.object(runtime.subprocess, "Popen", return_value=reader), \
                patch.object(runtime, "stop_runtime_log", side_effect=[False, True, True]):
            code, report, _ = self.execute("vault-failed", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["vault"], {
            "verdict": "FAIL", "code": "crypto-phase-observation",
            "logReaderCleanup": {"verdict": "FAIL", "code": "crypto-log-reader-stop-timeout"},
        })
        self.assertIn("crypto-log-reader-stop-timeout", (self.root / "diagnostics.txt").read_text())


class CryptoRuntimeTest(unittest.TestCase):
    def test_only_accepts_a_single_sanitized_result_for_the_requested_phase(self):
        marker = runtime.CRYPTO_MARKER
        row = {"phase": "reopen", "verdict": "PASS", "keychainGroup": KEYCHAIN_GROUP, "durationMs": 5}
        self.assertEqual(runtime.crypto_phase_result([marker + "DONE " + json.dumps(row)], "reopen"), row)
        for invalid in ({**row, "phase": "vault"}, {**row, "private": SECRET},
                        {**row, "keychainGroup": runtime.BUNDLE_ID}):
            with self.assertRaises(runtime.StageError):
                runtime.crypto_phase_result([marker + "DONE " + json.dumps(invalid)], "reopen")
        with self.assertRaises(runtime.StageError) as caught:
            runtime.crypto_phase_result([marker + "DONE " + json.dumps(row)] * 2, "reopen")
        self.assertEqual(caught.exception.record["verdict"], "INCONCLUSIVE")

    def test_receiver_rejects_reemission_and_requires_socket_evidence(self):
        wire = receiver_snapshot()
        self.assertEqual(runtime.password_range_wire(wire)[1], "PASS")
        wire["events"].append(wire["events"][-1].copy())
        self.assertEqual(runtime.password_range_wire(wire)[1:], ("FAIL", "hibp-unexpected-emission"))
        wire["events"].pop()
        wire["events"][-1]["connectionId"] = len(wire["events"]) - 1
        self.assertEqual(runtime.password_range_wire(wire)[1:],
                         ("INCONCLUSIVE", "hibp-reused-connection-unconfirmed"))
        wire["connections"][4]["closedAtMs"] = None
        self.assertEqual(runtime.password_range_wire(wire)[1:], ("FAIL", "hibp-held-trajectory-not-closed"))
        wire["events"][0]["passwordRangeRequest"] = False
        self.assertEqual(runtime.password_range_wire(wire)[1:], ("FAIL", "hibp-unexpected-emission"))

    def test_profile_only_selects_fixed_synthetic_build_environment_and_signing(self):
        with tempfile.TemporaryDirectory() as temporary:
            scratch = Path(temporary)
            env = {"EXPO_NO_DOTENV": "1", "EXPO_OFFLINE": "1"}
            invocations = []

            def command(args, **kwargs):
                invocations.append((args, kwargs))
                return runtime.CommandResult(0)

            standard = runtime.RuntimeRun(scratch, scratch / "report", {**env, "GH_TOKEN": SECRET},
                                          command=command)
            crypto = runtime.RuntimeRun(scratch, scratch / "report", {**env, "GH_TOKEN": SECRET},
                                        command=command, crypto=True)
            for worker in (standard, crypto):
                worker.compile_release(scratch, scratch)
            self.assertEqual(invocations[0][0][:2], ("xcodebuild", "build"))
            self.assertIn("generic/platform=iOS Simulator", invocations[0][0])
            self.assertIn(runtime.EXECUTABLE, invocations[0][0])
            self.assertEqual(invocations[0][1]["env"], env)
            standard_args = invocations[0][0]
            signing = standard_args.index("CODE_SIGNING_ALLOWED=NO")
            self.assertEqual(invocations[1][0], standard_args[:signing] +
                             ("CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-") + standard_args[signing + 1:])
            self.assertEqual(invocations[1][1]["env"], {
                **env, "ENTRY_FILE": str(runtime.MOBILE / runtime.CRYPTO_ENTRY),
                "BUNNY_CRYPTO_QUALIFICATION": "synthetic", "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION": "synthetic",
            })
            self.assertEqual(crypto.bundle_id, runtime.CRYPTO_BUNDLE_ID)

    def test_runtime_log_cleanup_reports_a_forced_stop(self):
        process = Mock(pid=PID)
        process.poll.return_value = None
        process.wait.side_effect = [subprocess.TimeoutExpired("observer", 10), 0]
        with patch.object(runtime.os, "killpg") as kill:
            self.assertFalse(runtime.stop_runtime_log(process))
        self.assertEqual([args.args for args in kill.call_args_list],
                         [(PID, runtime.signal.SIGTERM), (PID, runtime.signal.SIGKILL)])

    def test_workflow_fallback_lists_only_the_selected_profile_stages(self):
        step = workflow_shell("Preserve a sanitized report when the worker never starts")
        with tempfile.TemporaryDirectory() as temporary:
            for profile in ("standard", "crypto-synthetic"):
                root = Path(temporary) / profile
                root.mkdir()
                subprocess.run(["bash", "-eo", "pipefail", "-c", step], check=True,
                               env={**os.environ, "RUNNER_TEMP": str(root), "RUNTIME_PROFILE": profile,
                                    "JOB_STATUS": "cancelled"})
                report = json.loads((root / "bunny-ios-c1-proof/report.json").read_text())
                worker = runtime.RuntimeRun(root, root / "report.json", {}, crypto=profile == "crypto-synthetic")
                self.assertEqual(report["scope"], worker.report["scope"])
                self.assertFalse(report["complete"])
                self.assertEqual(report["stages"], worker.stages)


if __name__ == "__main__":
    unittest.main()
