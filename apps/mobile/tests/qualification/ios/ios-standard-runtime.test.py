"""Exercise the C1 workflow and worker without invoking Apple tooling."""

from contextlib import contextmanager, nullcontext
import hashlib
import importlib.util
from io import BytesIO
import json
import os
from pathlib import Path
import plistlib
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import MagicMock, Mock, patch
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler
from zipfile import ZIP_BZIP2, ZIP_DEFLATED, ZipFile, ZipInfo


SCRIPT = Path(__file__).resolve().parents[3] / "qualification/ios/run-ios-standard-runtime.py"
spec = importlib.util.spec_from_file_location("standard_runtime", SCRIPT)
runtime = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = runtime
spec.loader.exec_module(runtime)
WORKFLOWS = SCRIPT.parents[4] / ".github/workflows"
WORKFLOW = (WORKFLOWS / "ios-standard-runtime.yml").read_text()
CODEMAGIC = (WORKFLOWS.parents[1] / "codemagic.yaml").read_text()
GITHUB = {
    "GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "workflow_dispatch",
    "RUNNER_ENVIRONMENT": "github-hosted", "GITHUB_REPOSITORY": "ntapiaDev/bunny-talks",
    "GITHUB_RUN_ATTEMPT": "1", "GITHUB_RUN_ID": "1234",
}
CODEMAGIC_RUN = "6a2d0c102907f54dd6f55d0a"
CODEMAGIC_ENV = {
    "CM_BUILD_ID": CODEMAGIC_RUN, "CM_REPO_SLUG": "ntapiaDev/bunny-talks",
    "CM_TRIGGER_SOURCE": "api", "CM_PULL_REQUEST": "false", "CM_BRANCH": "main",
}
REVISION = "a" * 40
DEVICE = "12345678-0000-0000-0000-123456789ABC"
BINARY_UUID = "56789ABC-0000-0000-0000-123456789ABC"
PID = 2468
SECRET = "fixture-token-private-abcdef"
ARTIFACT_TOKEN = "synthetic-codemagic-download-token"
BINARY = b"synthetic Mach-O"
BUNDLE = b"synthetic Hermes bundle"
DYLIB_PATH = Path("Frameworks/Fixture.framework/Fixture")


def probe_timings():
    epoch = 1_800_000_000_000
    return {name: [epoch + index * 4000, epoch + index * 4000 + {"deadline": 2005, "cancel": 500}.get(name, 1000)]
            for index, name in enumerate(runtime.PASSWORD_RANGE_CASES, 1)}


def receiver_snapshot():
    connections = []
    events = []
    for number, (name, (started, stopped)) in enumerate(probe_timings().items()):
        held = name in ("deadline", "cancel", "oversize-length")
        cut = name in ("cut-after-headers", "cut-chunked", "cut-reused")
        chunked = name in ("oversize", "exact-chunked", "oversize-streamed", "cut-chunked")
        offered = {"exact": runtime.PASSWORD_RANGE_LIMIT, "exact-chunked": runtime.PASSWORD_RANGE_LIMIT,
                   "oversize": runtime.PASSWORD_RANGE_LIMIT + 1,
                   "oversize-streamed": runtime.PASSWORD_RANGE_LIMIT + 1,
                   "oversize-length": runtime.PASSWORD_RANGE_LIMIT + 1}
        connections.append({"id": number, "destination": "A", "tls": "TLSv1.3", "closedAtMs": stopped + 1})
        events.append({"path": name, "destination": "A", "passwordRangeRequest": True,
                       "connectionId": number if name != "cut-reused" else number - 1,
                       "startedAtMs": started + 10, "closed": True, "finished": not (held or cut),
                       "responseStarted": name != "cut-reused", "headersSent": name != "cut-reused",
                       "configuredFraming": "chunked" if chunked else "length",
                       "passwordRangeBytesOffered": offered.get(name),
                       "responseStatus": 307 if name == "redirect" else 200, "fixtureCut": cut})
    return {"events": events, "connections": connections, "overflow": False}


def build_checkout(root):
    mobile = root / "apps/mobile"
    inspector = mobile / runtime.release.INSPECTOR
    inspector.parent.mkdir(parents=True, exist_ok=True)
    inspector.write_bytes((SCRIPT.parents[2] / runtime.release.INSPECTOR).read_bytes())
    (root / runtime.RELEASE_SOURCE).write_bytes(Path(runtime.release.__file__).read_bytes())
    (root / "pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\n")
    return mobile


class FakeTools:
    def __init__(self, scratch, home, fault, *, bundle_id=runtime.BUNDLE_ID, mobile=None):
        self.scratch = scratch
        self.mobile = mobile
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

    def app_fixture(self, path, *, bundle_id=None, binary=BINARY, bundle=BUNDLE):
        path.mkdir(parents=True)
        (path / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleIdentifier": bundle_id or self.bundle_id, "CFBundleExecutable": runtime.EXECUTABLE,
        }))
        executable = path / runtime.EXECUTABLE
        executable.write_bytes(binary)
        executable.chmod(0o700)
        (path / "main.jsbundle").write_bytes(bundle)
        (path / "resource.txt").write_text("Fixture resource")
        library = path / DYLIB_PATH
        library.parent.mkdir(parents=True)
        library.write_bytes(b"synthetic dynamic library")
        library.chmod(0o700)

    def process_path(self, pid):
        if pid != self.pid:
            return Path(sys.executable)
        if self.fault == "process-identity-unavailable":
            return None
        return self.installed_app / runtime.EXECUTABLE

    def __call__(self, args, **kwargs):
        if ARTIFACT_TOKEN in kwargs["env"].values() or any(ARTIFACT_TOKEN in str(arg) for arg in args):
            raise AssertionError("The artifact token reached a subprocess")
        self.calls.append(args)
        result = runtime.release.CommandResult
        fixed_versions = {
            ("uname", "-m"): "arm64",
            ("xcodebuild", "-version"): "Xcode 26.6\nBuild version 17F113",
            ("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"): "26.5",
            ("xcrun", "--sdk", "iphonesimulator", "--show-sdk-build-version"): "23F81a",
            ("node", "--version"): "v24.24.0",
            ("sw_vers", "-productVersion"): "26.7.2",
            ("sw_vers", "-buildVersion"): "25G333" if self.fault == "host-update" else "25G332",
            ("pnpm", "--version"): "10.34.10",
            ("pod", "--version"): "1.17.0",
            ("ruby", "-e", "print RUBY_VERSION"): "4.0.10",
        }
        if args[0] in ("ruby", "pod"):
            if kwargs["env"].get("RBENV_VERSION") != "4.0.10":
                raise AssertionError("Expected the pinned Ruby selection in the subprocess")
            if "EXAMPLE_SECRET" in kwargs["env"]:
                raise AssertionError("Provider secrets must stay out of tool commands")
            if self.fault == f"{args[0]}-unavailable":
                return result(1)
            if self.fault == f"{args[0]}-mismatch":
                return result(0, "0.0.0")
        if args in fixed_versions:
            return result(0, fixed_versions[args])
        if args == ("git", "diff", "--quiet", "HEAD", "--"):
            return result(1 if self.fault == "dirty-inputs" else 0)
        if args == ("git", "ls-tree", "-rz", "HEAD"):
            checkout = kwargs["cwd"]
            return result(0, "".join(
                f"100644 blob {hashlib.sha1(path.read_bytes()).hexdigest()}\t{path.relative_to(checkout)}\0"
                for path in sorted(checkout.rglob("*")) if path.is_file()
                and "node_modules" not in path.relative_to(checkout).parts
                and not path.is_relative_to(checkout / "apps/mobile/ios")
            ))
        if args[:3] == ("xcrun", "simctl", "list"):
            if self.fault == "runtime-inventory-timeout":
                raise subprocess.TimeoutExpired(args, kwargs["timeout"], output=SECRET)
            rows = [{
                "identifier": runtime.RUNTIME, "version": "26.5", "buildversion": "23F77",
                "isAvailable": self.fault != "runtime-unavailable", "untrusted": SECRET,
            }]
            if args[3:] != ("runtimes", "--json"):
                raise AssertionError("Expected only the runtime inventory")
            return result(0, json.dumps({"runtimes": rows}))
        if args[:3] == ("xcrun", "simctl", "--set"):
            if args[3] != str(self.device_set):
                raise AssertionError("Expected the run's private device set")
            if args[4:8] == ("spawn", DEVICE, "log", "show"):
                if args[-1] != f"processIdentifier == {self.pid}":
                    raise AssertionError("Expected only the launched application PID")
                kwargs["output"].write_text("synthetic native startup trace")
                return result(0)
            return self.simulator(args[4:], kwargs["timeout"])
        if args[0] == "/bin/ps":
            if not self.running:
                return result(1)
            return result(0, "S")
        if args == ("pod", "install"):
            ios = self.mobile / "ios"
            assert kwargs["cwd"] == ios
            (ios / "Pods").mkdir(parents=True)
            (ios / "Podfile.lock").write_text("locked")
            (ios / "Pods/Manifest.lock").write_text(
                "inconsistent" if self.fault == "pod-resolution-mismatch" else "locked")
            if self.bundle_id != runtime.BUNDLE_ID:
                engine = ios / "Pods/Argon2Swift/Sources/Argon2"
                for name in ("include/argon2.h", "src/argon2.c", "src/core.c", "src/thread.c",
                             "src/encoding.c", "src/blake2/blake2b.c", "src/ref.c"):
                    path = engine / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text("synthetic native source")
                bridge = self.mobile / "node_modules/@sonnetstationsolutions/expo-argon2/ios/ExpoArgon2Module.swift"
                bridge.parent.mkdir(parents=True, exist_ok=True)
                bridge.write_text("synthetic bridge")
            return result(0)
        if args[:2] == ("xcodebuild", "-project"):
            kwargs["output"].write_text("[]")
            return result(0)
        if self.fault == "pod-settings-rejected" and args[:4] == ("python3", "-IB", "qualification/ios/inspect-ios-standard.py", "pods"):
            Path(args[4]).write_text(json.dumps([
                {"target": "ApplicationHttps", "buildSettings": {"CONFIGURATION": "Release"}},
                {"target": "ExpoSQLite", "buildSettings": {"CONFIGURATION": "Release"}},
            ]))
            return runtime.run_command((sys.executable, "-IB", str(SCRIPT.with_name("inspect-ios-standard.py")),
                                        *args[3:]), **kwargs)
        if args[:3] == ("xcrun", "dwarfdump", "--uuid"):
            uuid = ("00000000-0000-0000-0000-000000000000"
                    if self.fault == "symbols-mismatch" and ".dSYM/" in args[-1] else BINARY_UUID)
            return result(0, f"UUID: {uuid} (arm64) {args[-1]}")
        if args[0] == "/usr/bin/grep":
            return runtime.run_command(args, **kwargs)
        if args[:2] == ("xcodebuild", "build"):
            kwargs["output"].write_text(SECRET)
            if self.fault in ("build-rejected", "build-diagnostics-interrupted", "build-summary-unavailable"):
                (self.scratch / "build.xcresult").mkdir()
                return runtime.run_command((
                    sys.executable, "-c",
                    "import os, sys; assert 'GH_TOKEN' not in os.environ; "
                    "print('p' * 300000, flush=True); "
                    "print(\"error: no such module 'Argon2Swift'\", file=sys.stderr); "
                    "print('s' * 300000); "
                    "print('x' * 80000 + '\\nend of build log'); sys.exit(65)",
                ), **{**kwargs, "cwd": self.scratch})
            if self.fault == "build-interrupted":
                raise runtime.Interrupted
            if self.fault != "app-missing":
                self.app_fixture(self.built_app, bundle_id=(
                    "fr.bunnytalks.other" if self.fault == "bundle-id-mismatch" else self.bundle_id))
                derived = self.scratch / "DerivedData"
                (derived / f"{runtime.EXECUTABLE}-LinkMap-arm64.txt").write_text("Linker evidence")
                if self.fault == "pod-resolution-changed":
                    for name in ("Podfile.lock", "Pods/Manifest.lock"):
                        (self.mobile / "ios" / name).write_text("changed")
                if self.fault in ("runtime-unavailable", "symbols-mismatch"):
                    dwarf = self.built_app.with_name(self.built_app.name + ".dSYM") / "Contents/Resources/DWARF" / runtime.EXECUTABLE
                    dwarf.parent.mkdir(parents=True)
                    dwarf.write_bytes(b"synthetic DWARF")
                if self.fault != "bundle-map-missing":
                    mapping = {"sources": ["synthetic.ts"], "sourcesContent": ["synthetic source"]}
                    if self.fault != "source-map-unsupported":
                        mapping["mappings"] = "AAAA"
                    (self.scratch / "bundle.map").write_text(json.dumps(mapping))
            return result(0)
        if args[:4] == ("python3", "-IB", "qualification/ios/inspect-ios-standard.py", "release"):
            app, material = map(Path, args[4:6])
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
                "executableSha256": runtime.digest(app / runtime.EXECUTABLE),
                "hermesBundleSha256": runtime.digest(app / "main.jsbundle"),
                "podfileLockSha256": runtime.digest(material / "Podfile.lock"),
                "linkMapSha256": runtime.digest(material / "link-map.txt"),
            }
            if self.bundle_id != runtime.BUNDLE_ID:
                inspection["argon2"] = {"machoUuid": BINARY_UUID}
            if self.bundle_id == runtime.INITIALIZATION_BUNDLE_ID:
                inspection["infoPlistSha256"] = runtime.digest(app / "Info.plist")
            kwargs["output"].write_text(json.dumps(inspection))
            return result(0)
        if args[:3] == ("xcrun", "xcresulttool", "get"):
            if self.fault == "build-diagnostics-interrupted":
                raise runtime.Interrupted
            if self.fault == "build-summary-unavailable":
                return result(1)
            kwargs["output"].write_text('{"errors":["native build result"]}')
            return result(0)
        if args[0] in ("corepack", "pnpm", "bash", "python3", "pod", "xcodebuild"):
            return result(0)
        raise AssertionError("Unexpected command")

    def simulator(self, args, timeout):
        result = runtime.release.CommandResult
        match args[0]:
            case "list":
                self.inventory_calls += 1
                if self.fault == "cleanup-inventory-timeout" and self.inventory_calls == 2:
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
                self.device_state = "Booted"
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
                    if self.fault == "installed-resource":
                        (self.installed_app / "resource.txt").write_text("Unexpected resource")
                    if self.fault == "installed-mode":
                        (self.installed_app / runtime.EXECUTABLE).chmod(0o644)
                    if self.fault == "installed-library-modes":
                        (self.installed_app / DYLIB_PATH).chmod(0o644)
                    if self.fault == "installed-extra-resources":
                        for index in range(20):
                            (self.installed_app / f"extra-{index}.txt").touch()
            case "get_app_container":
                return result(0, str(self.installed_app))
            case "launch":
                if self.fault == "launch-refused":
                    return result(17, SECRET)
                if self.bundle_id == runtime.CRYPTO_BUNDLE_ID:
                    if args[3:] != ("-BunnyCryptoPhase", "hibp"):
                        raise AssertionError("Expected only a targeted HIBP launch")
                    passed = self.fault != "hibp-failed"
                    row = {"phase": "hibp", "verdict": "PASS" if passed else "FAIL", "durationMs": 500,
                           "provider": "PASS", "explicitDecisions": True, "fixtureCases": [
                               [passed, started, stopped] for started, stopped in probe_timings().values()
                           ]}
                    prefix = f"BunnyTalks[{self.pid}:1] {runtime.CRYPTO_MARKER}"
                    detail = prefix + 'DETAIL {"name":"oversize","witness":{"reason":"body"}}\n'
                    log = detail + prefix + "DONE " + json.dumps(row, separators=(",", ":")) + "\n"
                    if self.fault in ("no-marker", "budget-during-observation"):
                        log = ""
                    elif self.fault == "partial-markers":
                        log = detail
                    (self.scratch / "hibp.log").write_text(log)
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

    def execute(self, fault=None, *, crypto=False, codemagic=False, smoke=True, initialization=False):
        scratch = self.root / "bunny-ios-c1"
        proof = self.root / "report.json"
        home = self.root / "fixture-home"
        scratch.mkdir()
        env = {
            **({**CODEMAGIC_ENV, "CM_COMMIT": REVISION} if codemagic else {**GITHUB, "GITHUB_SHA": REVISION}),
            "REVIEWED_SHA": REVISION, "CHECKED_OUT_SHA": REVISION,
            "EXPO_NO_DOTENV": "1", "EXPO_OFFLINE": "1",
            "RBENV_VERSION": "4.0.10",
            "EXAMPLE_SECRET": SECRET,
        }
        env["RUNTIME_MODE"] = "build-and-observe" if smoke else "build"
        if fault == "bad-sha":
            env["REVIEWED_SHA"] = SECRET
        if fault == "checkout-sha-mismatch":
            env["CHECKED_OUT_SHA"] = "b" * 40
        if fault == "qualification-override":
            env["XCODE_XCCONFIG_FILE"] = ""
        if fault == "unapproved-runner":
            env["RUNNER_ENVIRONMENT"] = "self-hosted"
        bundle_id = (runtime.INITIALIZATION_BUNDLE_ID if initialization else
                     runtime.CRYPTO_BUNDLE_ID if crypto else runtime.BUNDLE_ID)
        checkout = tempfile.TemporaryDirectory(dir=self.root)
        self.addCleanup(checkout.cleanup)
        mobile = build_checkout(Path(checkout.name))
        tools = FakeTools(scratch, home, fault, bundle_id=bundle_id, mobile=mobile)
        fixture = nullcontext(Mock(poll=Mock(return_value=None)))
        if fault == "fixture-preflight-failed":
            fixture = MagicMock()
            fixture.__enter__.side_effect = runtime.StageError("hibp-fixture-ca-install")
        clock = [0]

        def advance(seconds):
            if fault in ("no-marker", "partial-markers") and seconds == 0.2:
                clock[0] += 181
            if fault == "budget-during-observation" and seconds == 0.2:
                clock[0] += runtime.CRYPTO_WORK_SECONDS + 1

        with patch.object(runtime, "MOBILE", mobile), patch.object(runtime.release, "MOBILE", mobile), \
             patch.object(runtime.Path, "home", return_value=home), \
             patch.object(runtime, "process_path", side_effect=tools.process_path), \
             patch.object(runtime.time, "monotonic", side_effect=lambda: clock[0]), \
             patch.object(runtime.time, "sleep", side_effect=advance), \
             patch.object(runtime.RuntimeRun, "password_range_fixture", return_value=fixture), \
             patch.object(runtime, "password_range_snapshot", side_effect=[
                 runtime.EMPTY_RECEIVER, receiver_snapshot(),
             ]):
            code = runtime.RuntimeRun(scratch, proof, env, tools, crypto=crypto,
                                      initialization=initialization).run()
        report = json.loads(proof.read_text())
        for stage in (runtime.OUT_OF_SCOPE[1:] if initialization else runtime.OUT_OF_SCOPE):
            self.assertEqual(report["stages"][stage], {"verdict": "NOT_RUN"})
        for private in (SECRET, str(self.root), DEVICE):
            self.assertNotIn(private, proof.read_text())
        return code, report, tools

    def test_initialization_observation_keeps_its_failure_and_last_http_witness(self):
        worker = runtime.RuntimeRun(self.root, self.root / "report.json", {}, initialization=True)
        worker.initialization_ca = self.root / "ca.pem"
        app = self.root / "BunnyTalks.app"
        snapshot = {"requests": {"POST /v1/vault/bootstrap": 1}}
        (self.root / "http.json").write_text(json.dumps(snapshot))

        @contextmanager
        def services():
            try:
                yield
            finally:
                (self.root / "http.json").write_text(json.dumps({"requests": {}}))

        (self.root / "postgres-distribution").mkdir()
        with patch.object(worker, "prepare_initialization", side_effect=lambda fixtures: fixtures.enter_context(services())), \
                patch.object(worker, "install") as install, \
                patch.object(worker, "launch_pid") as launch, \
                patch.object(worker, "initialization_http", wraps=worker.initialization_http) as http, \
                patch.object(worker, "initialization_commit", side_effect=runtime.StageError("sql-failed")):
            def observe(ca):
                install.assert_called_once_with(app)
                self.assertEqual(ca, worker.initialization_ca)
                raise runtime.StageError("observation-failed")

            with patch.object(worker, "observe_initialization", side_effect=observe) as initialization, \
                    self.assertRaises(runtime.StageError) as caught:
                worker.qualify(app)
            initialization.assert_called_once()
            launch.assert_not_called()
            http.assert_called_once_with("last")
        self.assertEqual(caught.exception.record["code"], "observation-failed")
        self.assertEqual(caught.exception.record["initializationLastSql"]["code"], "sql-failed")
        self.assertEqual(worker.evidence["initializationHttp"]["last"], snapshot)

    def test_initialization_requires_open_response_before_stop_and_both_backup_exclusions(self):
        worker = runtime.RuntimeRun(self.root, self.root / "report.json", {}, initialization=True)
        worker.device = DEVICE
        worker.initialization_email = "initialization-test@example.test"
        ca = self.root / "ca.pem"
        witnesses = {"requests": {}, "alternate": 1, "plaintext": 1}
        activation = "POST /v1/vault/bootstrap"
        held = {"originSessionId": DEVICE, "vaultId": "vault"}
        receipt = {"sessionId": DEVICE, "server": {"status": "committed", "source": "server"},
                   "local": {"status": "committed", "source": "local-journal"}}
        final = {**witnesses, "exactReceipt": True, "requests": {activation: 1, activation + "/receipt": 1,
                 **{f"POST /v1/auth/{route}": 1 for route in ("registration/request", "registration/prepare",
                     "registration/complete", "login/descriptor", "login")}}}
        for fault in ("closed", "included", "unavailable", "none"):
            with self.subTest(fault=fault):
                snapshots = {"baseline": witnesses, "untrusted": witnesses,
                             "trusted": {**witnesses, "requests": {"GET /v1/session": 1}},
                             "activation": {"held": held, "requests": {activation: 1}},
                             "beforeActivationStop": {"heldClosedWithoutResponse": True} if fault == "closed" else {},
                             None: {"heldClosedWithoutResponse": True}, "receipt": final}
                exclusions = {"session-installation-v2": "EXCLUDED", "SQLite": {
                    "included": "NOT_EXCLUDED", "unavailable": "UNAVAILABLE",
                }.get(fault, "EXCLUDED")}

                def phase(name, *_args, **_kwargs):
                    worker.pid = PID + int(name == "resume")
                    return [runtime.INITIALIZATION_MARKER + "RECEIPT " + json.dumps(receipt)] if name == "resume" else []

                result = runtime.release.CommandResult
                with patch.object(worker, "initialization_http", side_effect=lambda observation=None: snapshots[observation]), \
                     patch.object(worker, "initialization_commit", return_value={}), \
                     patch.object(runtime, "verify_initialization_commit"), \
                     patch.object(worker, "initialization_phase", side_effect=phase), \
                     patch.object(worker, "initialization_mail", return_value="synthetic-token"), \
                     patch.object(worker, "sim", return_value=result(0, str(worker.device_set / DEVICE / "data"))) as sim, \
                     patch.object(worker, "process_running", side_effect=[True, False] * 5), \
                     patch.object(worker, "stop", wraps=worker.stop) as stop, \
                     patch.object(worker, "observe_partial_initialization") as partial:
                    def observe_backup(*args, **_kwargs):
                        self.assertEqual(stop.call_count, 5)
                        return result(0, json.dumps(exclusions) if args[0] != "xcrun" else "")

                    with patch.object(worker, "call", side_effect=observe_backup):
                        if fault == "none":
                            worker.observe_initialization(ca)
                            partial.assert_called_once()
                        else:
                            code, verdict = {"closed": ("activation-response-closed-before-stop", "INCONCLUSIVE"),
                                             "included": ("initialization-backup-exclusion-missing", "FAIL"),
                                             "unavailable": ("initialization-backup-observation-unavailable", "NOT_RUN")}[fault]
                            with self.assertRaisesRegex(runtime.StageError, code) as caught:
                                worker.observe_initialization(ca)
                            self.assertEqual(caught.exception.record["verdict"], verdict)
                            partial.assert_not_called()
                if fault == "closed":
                    self.assertEqual(sum(call.args[0] == "terminate" for call in sim.call_args_list), 3)
                else:
                    self.assertEqual(worker.evidence["initializationBackupExclusions"], exclusions)

    def test_partial_initialization_requires_the_store_and_preserves_witnesses(self):
        worker = runtime.RuntimeRun(self.root, self.root / "report.json", {}, initialization=True)
        worker.initialization_documents = self.root / "Documents"
        sqlite = worker.initialization_documents / "SQLite"
        sqlite.mkdir(parents=True)
        coordination = sqlite / "bunny-local-crypto-reservations.db"
        scope = hashlib.sha256(b'["account-id","device-id"]').hexdigest()
        store = sqlite / f"bunny-local-crypto-{scope}.db"
        other_store = sqlite / ("bunny-local-crypto-" + "a" * 64 + ".db")
        baseline = {"requests": {"POST /v1/vault/bootstrap": 1}}
        expected = {"requests": {**baseline["requests"], "GET /v1/session": 4}}
        sql = {"publications": 1}
        data = {"password": "Synthetic credential", "sessionId": DEVICE}
        session = {"accountId": "account-id", "deviceId": "device-id", "generation": 1,
                   "expiresAt": "2026-01-01T00:10:00Z", "revokedAt": None, "secondsRemaining": 300}
        unavailable = {"missing-store": "store", "wrong-store": "store", "empty-store": "store",
                       "short-session": "session"}
        for fault in ("none", *unavailable, "local", "changed-store", "missing-session-check", "unexpected-write",
                      "sql", "renewed-session", "expired-session"):
            with self.subTest(fault=fault):
                worker.pid = PID
                store.unlink(missing_ok=True)
                other_store.unlink(missing_ok=True)
                if fault == "wrong-store":
                    other_store.write_bytes(b"S" * 512)
                elif fault != "missing-store":
                    store.write_bytes(b"" if fault == "empty-store" else b"S" * 512)
                coordination.write_text("synthetic reservation")

                def launch(phase, _stage, *, data):
                    self.assertEqual(phase, "partial")
                    self.assertEqual(data["password"], "Synthetic credential")
                    self.assertFalse(coordination.exists())
                    worker.pid += 1
                    if fault == "local":
                        coordination.write_text("unexpected creation")
                    if fault == "changed-store":
                        store.write_bytes(b"T" * 512)

                http = expected
                if fault == "missing-session-check":
                    http = baseline
                elif fault == "unexpected-write":
                    http = {"requests": {**expected["requests"], "POST /v1/vault/bootstrap": 2}}
                before_session = {**session, "secondsRemaining": 5 if fault == "short-session" else 300}
                after_session = {**session, "secondsRemaining": 0 if fault == "expired-session" else 200,
                                 "generation": 2 if fault == "renewed-session" else 1}
                with patch.object(worker, "stop") as stop, patch.object(worker, "initialization_phase", launch), \
                     patch.object(worker, "initialization_http", return_value=http), \
                     patch.object(worker, "initialization_session", side_effect=[before_session, after_session]), \
                     patch.object(worker, "initialization_commit", return_value={} if fault == "sql" else sql):
                    if fault in unavailable:
                        code = f"initialization-partial-{unavailable[fault]}-unavailable"
                        with self.assertRaisesRegex(runtime.StageError, code):
                            worker.observe_partial_initialization(baseline, sql, data)
                        self.assertTrue(coordination.is_file())
                        stop.assert_not_called()
                        continue
                    if fault == "none":
                        worker.observe_partial_initialization(baseline, sql, data)
                        self.assertEqual(worker.evidence["initializationPartialSqlite"]["store"], store.name)
                    elif fault in ("renewed-session", "expired-session"):
                        with self.assertRaisesRegex(runtime.StageError, "initialization-partial-session-changed") as caught:
                            worker.observe_partial_initialization(baseline, sql, data)
                        self.assertEqual(caught.exception.record["verdict"], "INCONCLUSIVE")
                    else:
                        reason = ("local-state-changed" if fault in ("local", "changed-store")
                                  else "emission-or-server-state-changed")
                        with self.assertRaisesRegex(runtime.StageError, reason):
                            worker.observe_partial_initialization(baseline, sql, data)
                    stop.assert_called_once()

    def test_reuses_another_codemagic_run_without_a_build_and_refuses_changed_inputs_or_bytes(self):
        env = {**CODEMAGIC_ENV, "CM_COMMIT": REVISION, "REVIEWED_SHA": REVISION,
               "CHECKED_OUT_SHA": REVISION, "EXPO_NO_DOTENV": "1", "EXPO_OFFLINE": "1",
               "RBENV_VERSION": "4.0.10"}
        checkout = self.root / "checkout"
        mobile = build_checkout(checkout)
        inspector = mobile / runtime.release.INSPECTOR
        inspector_source = inspector.read_text()
        driver = mobile / "qualification/ios/run-ios-standard-runtime.py"
        driver_source = SCRIPT.read_text()
        driver.write_text(driver_source)
        codemagic = checkout / "codemagic.yaml"
        codemagic.write_text(CODEMAGIC)
        recipe = checkout / runtime.RELEASE_SOURCE
        recipe_source = recipe.read_text()
        entry = checkout / "apps/mobile/index.ts"
        entry_source = (runtime.MOBILE / "index.ts").read_text()
        entry.write_text(entry_source)
        ui_test = checkout / "packages/bunny-ui/tests/theme-contrast.test.ts"
        ui_source = checkout / "packages/bunny-ui/src/styles/colors.ts"
        for path in (ui_test, ui_source):
            path.parent.mkdir(parents=True)
            path.write_text("original")
        quality = checkout / ".github/workflows/quality.yml"
        quality.parent.mkdir(parents=True)
        quality.write_text("name: Quality\n")
        for name in ("README.md", "AGENTS.md", "ChatGPT.md"):
            (checkout / name).write_text("Original instructions.\n")
        oracle = checkout / "apps/api/tests/support/initialization-state.sql"
        oracle.parent.mkdir(parents=True)
        for path in (oracle, checkout / "apps/api/src/config.ts",
                     mobile / "qualification/android/initialization-entry.tsx",
                     mobile / "qualification/initialization/initial-device-qualification-host.ts"):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("original")
        for build_only in (True, False):
            with self.subTest(build_only=build_only):
                producer_scratch = self.root / f"producer-{build_only}"
                producer_scratch.mkdir()
                fault = "symbols-mismatch" if build_only else "runtime-unavailable"
                tools = FakeTools(producer_scratch, self.root, fault, mobile=mobile)
                producer = runtime.RuntimeRun(producer_scratch, self.root / f"producer-{build_only}.json", {
                    **env, "RUNTIME_MODE": "build" if build_only else "build-and-observe",
                }, tools)
                with patch.object(runtime, "MOBILE", mobile), patch.object(runtime.release, "MOBILE", mobile), \
                     patch.object(runtime.release, "SOURCE_MAP_LIMIT", 32 if build_only else runtime.release.SOURCE_MAP_LIMIT):
                    self.assertEqual(producer.run(), 0 if build_only else 2)
                shutil.rmtree(mobile / "ios")
                self.assertEqual(producer.stages["build"]["verdict"], "PASS")
                self.assertEqual(producer.stages["staticInspection"]["verdict"], "PASS")
                self.assertEqual(producer.stages["candidateArchive"]["verdict"], "PASS")
                self.assertEqual(producer.stages["simulatorAvailability"],
                                 {"verdict": "NOT_RUN"} if build_only else
                                 {"verdict": "NOT_RUN", "code": "runtime-unavailable"})
                self.assertEqual("hermesSourceMapSha256" in producer.evidence, not build_only)
                if build_only:
                    self.assertEqual(producer.evidence["dSYM"], {"reason": "macho-uuid-mismatch"})
                    self.assertEqual(producer.evidence["hermesSourceMap"], "size-limit")
                    self.assertFalse(any(cmd[:2] == ("xcrun", "simctl") for cmd in tools.calls))
                else:
                    self.assertEqual(producer.evidence["dSYM"]["machoUuid"], BINARY_UUID)
                self.assertFalse(any(cmd[:3] == ("xcrun", "simctl", "--set") for cmd in tools.calls))
        archive = self.root / runtime.CANDIDATE_NAME
        archive_bytes = archive.read_bytes()
        self.assertNotIn(ARTIFACT_TOKEN.encode(), archive_bytes)
        self.assertNotIn(b"synthetic source", archive_bytes)
        with tarfile.open(archive) as tar:
            mapping = tar.extractfile("inspection/bundle.map").read()
            self.assertEqual(json.loads(mapping), {"sources": ["synthetic.ts"], "mappings": "AAAA"})
            self.assertEqual(tar.extractfile("inspection/Podfile.lock").read(), b"locked")
            self.assertEqual(tar.extractfile("inspection/BunnyTalks.app.dSYM/Contents/Resources/DWARF/BunnyTalks").read(),
                             b"synthetic DWARF")

        driver.write_text(driver_source + "\n# Updated candidate retrieval\n")
        codemagic.write_text(CODEMAGIC + "\n# Updated observer inputs\n")

        def artifact_zip(*members):
            output = BytesIO()
            with ZipFile(output, "w", compression=ZIP_DEFLATED) as bundle:
                for name, data in members:
                    bundle.writestr(name, data)
                bundle.writestr("report.json", "{}")
                bundle.writestr("release.json", "{}")
            return output.getvalue()

        candidate = (runtime.CANDIDATE_NAME, archive_bytes)
        bundle = artifact_zip(candidate)
        link = ZipInfo(runtime.CANDIDATE_NAME)
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertWarnsRegex(UserWarning, "Duplicate name"):
            duplicate = artifact_zip(candidate, candidate)
        central_directory = bundle.index(b"PK\x01\x02")
        unsupported_compression = bytearray(bundle)
        struct.pack_into("<H", unsupported_compression, central_directory + 10, ZIP_BZIP2)
        # Increase the declared uncompressed size without changing the member bytes or CRC.
        short_member = bytearray(bundle)
        struct.pack_into("<I", short_member, central_directory + 24, len(archive_bytes) + 1)
        responses = {
            "archive": artifact_zip((runtime.CANDIDATE_NAME, archive_bytes + b"changed")),
            "zip-invalid": archive_bytes,
            "zip-nested": artifact_zip(("proof/candidate.tar", archive_bytes)),
            "zip-duplicate": duplicate,
            "zip-symlink": artifact_zip((link, b"other.tar")),
            "zip-compression": unsupported_compression,
            "zip-short-member": short_member,
        }
        limits = {"zip-download-limit": len(bundle) - 1, "zip-member-limit": len(archive_bytes) - 1}
        url = "https://api.codemagic.io/artifacts/aaaaaaaa/bbbbbbbb/bunny-talks_6_artifacts.zip"

        self.assertIn("ARCHS=arm64", recipe_source)
        for fault, expected in (("oracle", None), ("android", None), ("api", None), ("shared", "candidate-incompatible"), ("inspector", None), ("static-inspection-rejected", "static-inspection-rejected"),
                                ("quality", None), ("documentation", None), ("host-update", None),
                                ("launch-refused", "launch-refused"),
                                ("build-arguments", "candidate-incompatible"),
                                ("embedded-source", "candidate-incompatible"),
                                ("ui-test", None), ("ui-source", "candidate-incompatible"),
                                ("dirty-inputs", "candidate-checkout-modified"),
                                ("archive", "candidate-archive-mismatch"), ("tar-url", "candidate-input-invalid"),
                                ("download-denied", "candidate-download-unavailable"),
                                ("zip-invalid", "candidate-zip-invalid"),
                                ("zip-nested", "candidate-zip-member-invalid"),
                                ("zip-duplicate", "candidate-zip-member-invalid"),
                                ("zip-symlink", "candidate-zip-member-invalid"),
                                ("zip-compression", "candidate-zip-compression-unsupported"),
                                ("zip-download-limit", "candidate-transfer-limit"),
                                ("zip-member-limit", "candidate-zip-member-size"),
                                ("zip-short-member", "candidate-zip-member-size"),
                                ("installed-resource", "installed-candidate-tree-mismatch"),
                                ("installed-library-modes", None)):
            with self.subTest(fault=fault):
                for label, path in (
                    ("oracle", oracle), ("api", checkout / "apps/api/src/config.ts"),
                    ("android", mobile / "qualification/android/initialization-entry.tsx"),
                    ("shared", mobile / "qualification/initialization/initial-device-qualification-host.ts"),
                    ("ui-test", ui_test), ("ui-source", ui_source),
                ):
                    path.write_text("changed" if fault == label else "original")
                recipe.write_text(recipe_source.replace("ARCHS=arm64", "ARCHS=x86_64")
                                  if fault == "build-arguments" else recipe_source)
                entry.write_text(entry_source + ("\nconsole.log('changed entry');\n" if fault == "embedded-source" else ""))
                inspector.write_text(inspector_source + ("\n# Updated inspection\n" if fault in
                                     ("inspector", "static-inspection-rejected") else ""))
                quality.write_text("name: Quality revisited\n" if fault == "quality" else "name: Quality\n")
                for name in ("README.md", "AGENTS.md", "ChatGPT.md"):
                    (checkout / name).write_text("Revised instructions.\n" if fault == "documentation"
                                                 else "Original instructions.\n")
                scratch = self.root / f"consumer-{fault}"
                scratch.mkdir()
                tools = FakeTools(scratch, self.root, fault)

                def download(request, timeout):
                    self.assertEqual(timeout, 20)
                    self.assertEqual(request.get_method(), "GET")
                    self.assertEqual(request.full_url, url)
                    self.assertEqual(request.get_header("X-auth-token"), ARTIFACT_TOKEN)
                    redirect = HTTPRedirectHandler().redirect_request(
                        request, None, 302, "", {}, "https://storage.example.test/artifacts.zip")
                    self.assertIsNone(redirect.get_header("X-auth-token"))
                    if fault == "download-denied":
                        raise HTTPError(request.full_url, 403, ARTIFACT_TOKEN, {}, None)
                    return BytesIO(responses.get(fault, bundle))

                current = "b" * 40
                worker = runtime.RuntimeRun(scratch, self.root / f"consumer-{fault}.json", {
                    **env, "CM_BUILD_ID": "b" * 24, "CM_COMMIT": current, "REVIEWED_SHA": current,
                    "CHECKED_OUT_SHA": current,
                    "CANDIDATE_ARTIFACT": url.rsplit("/", 1)[0] + "/candidate.tar" if fault == "tar-url" else url,
                    "CANDIDATE_SHA256": runtime.digest(archive),
                    "RUNTIME_MODE": "observe",
                }, tools)
                clock = [0]

                def advance(seconds):
                    clock[0] += seconds

                with patch.object(runtime, "MOBILE", mobile), patch.object(runtime.release, "MOBILE", mobile), \
                     patch.object(runtime, "urlopen", side_effect=download), \
                     patch.object(runtime, "CANDIDATE_LIMIT", limits.get(fault, runtime.CANDIDATE_LIMIT)), \
                     patch.object(runtime, "process_path", side_effect=tools.process_path), \
                     patch.object(runtime.time, "monotonic", side_effect=lambda: clock[0]), \
                     patch.object(runtime.time, "sleep", side_effect=advance):
                    code = worker.run(artifact_token=ARTIFACT_TOKEN)
                self.assertEqual(code, 2 if fault == "download-denied" else int(expected is not None))
                self.assertFalse(any(args[:2] == ("xcodebuild", "build") or args[0] in
                                     ("pnpm", "pod", "ruby", "node") for args in tools.calls))
                if fault == "launch-refused":
                    self.assertEqual(worker.stages["launch"]["code"], expected)
                    self.assertEqual(worker.evidence["hermesSourceMapSha256"], hashlib.sha256(mapping).hexdigest())
                    self.assertFalse((self.root / "bundle.map").exists())
                elif fault in ("dirty-inputs", "tar-url"):
                    self.assertEqual(worker.stages["revision"]["code"], expected)
                elif expected:
                    stages = worker.report["stages"]
                    stage = "installedExecutable" if fault == "installed-resource" else "staticInspection"
                    self.assertEqual(stages[stage]["code"], expected)
                    if fault == "download-denied":
                        self.assertEqual(stages[stage]["httpStatus"], 403)
                    self.assertFalse(any("launch" in args for args in tools.calls))
                    if fault != "installed-resource":
                        self.assertEqual(stages["simulatorPreparation"]["verdict"], "NOT_RUN")
                else:
                    self.assertEqual(worker.report["revision"], current)
                    self.assertEqual(worker.evidence["candidate"]["revision"], REVISION)
                    self.assertEqual(worker.evidence["candidate"]["run"], CODEMAGIC_RUN)
                    self.assertEqual(worker.stages["build"]["code"], "verified-candidate-reused")
                    if fault == "installed-library-modes":
                        self.assertEqual(worker.stages["installedExecutable"]["verdict"], "PASS")
                        self.assertEqual(worker.stages["launch"]["verdict"], "PASS")
                    if fault == "inspector":
                        self.assertNotEqual(worker.evidence["inspectionSha256"],
                                            worker.evidence["candidate"]["producerInspectionSha256"])
                    if fault == "host-update":
                        self.assertEqual(worker.evidence["toolchain"]["macOSBuild"], "25G333")
                        self.assertEqual(worker.evidence["candidate"]["producerToolchain"]["macOSBuild"], "25G332")
        for proof in self.root.glob("*.json"):
            self.assertNotIn(ARTIFACT_TOKEN, proof.read_text())
        for diagnostic in self.root.glob("*diagnostics.txt"):
            self.assertNotIn(ARTIFACT_TOKEN, diagnostic.read_text())

    def test_github_observes_only_the_candidate_bound_to_the_selected_run(self):
        _, report, _ = self.execute(smoke=False)
        archive = self.root / runtime.CANDIDATE_NAME
        checkout = self.root / "consumer-checkout"
        mobile = build_checkout(checkout)
        download = self.root / runtime.CANDIDATE_DOWNLOAD_DIRECTORY
        download.mkdir()
        bundle = download / "provider-assigned-name.zip"
        current = "b" * 40
        env = {**GITHUB, **runtime.BUILD_ENV, "RUNNER_TEMP": str(self.root), "GITHUB_RUN_ID": "5678",
               "GITHUB_SHA": current, "REVIEWED_SHA": current, "CHECKED_OUT_SHA": current,
               "RUNTIME_MODE": "observe", "CANDIDATE_RUN_ID": str(report["run"]),
               "CANDIDATE_SHA256": report["evidence"]["candidate"]["sha256"]}
        for fault, expected in (
            ("missing", "candidate-download-unavailable"), ("multiple", "candidate-download-unavailable"),
            ("symlink", "candidate-download-unavailable"), ("zip-limit", "candidate-transfer-limit"),
            ("wrong-hash", "candidate-archive-mismatch"),
            ("other-run", "candidate-origin-invalid"), ("other-provider", "candidate-origin-invalid"),
            ("inputs", "candidate-incompatible"), (None, None),
        ):
            with self.subTest(fault=fault):
                incoming = archive.read_bytes()
                selected = dict(env)
                if fault == "other-run":
                    selected["CANDIDATE_RUN_ID"] = "1235"
                elif fault == "wrong-hash":
                    selected["CANDIDATE_SHA256"] = "0" * 64
                elif fault == "other-provider":
                    updated = BytesIO()
                    with tarfile.open(archive) as source, tarfile.open(fileobj=updated, mode="w") as target:
                        for member in source:
                            stream = source.extractfile(member) if member.isfile() else None
                            if member.name == "candidate.json":
                                metadata = json.load(stream)
                                metadata.update(provider="codemagic", run=CODEMAGIC_RUN)
                                raw = json.dumps(metadata).encode()
                                member.size, stream = len(raw), BytesIO(raw)
                            target.addfile(member, stream)
                    incoming = updated.getvalue()
                    selected["CANDIDATE_SHA256"] = hashlib.sha256(incoming).hexdigest()
                if fault == "symlink":
                    bundle.symlink_to(archive)
                elif fault != "missing":
                    with ZipFile(bundle, "w", compression=ZIP_DEFLATED) as zipped:
                        zipped.writestr(runtime.CANDIDATE_NAME, incoming)
                extra = download / "unexpected"
                if fault == "multiple":
                    extra.touch()
                lock = checkout / "pnpm-lock.yaml"
                if fault == "inputs":
                    lock.write_text("Different lock\n")
                scratch = self.root / "observe-work"
                scratch.mkdir()
                proof = self.root / "observe-proof"
                proof.mkdir(exist_ok=True)
                tools = FakeTools(scratch, self.root, None)
                worker = runtime.RuntimeRun(scratch, proof / "report.json", selected, tools)
                limit = bundle.stat().st_size - 1 if fault == "zip-limit" else runtime.CANDIDATE_LIMIT
                with patch.object(runtime, "MOBILE", mobile), patch.object(runtime.release, "MOBILE", mobile), \
                     patch.object(runtime, "process_path", side_effect=tools.process_path), \
                     patch.object(runtime, "CANDIDATE_LIMIT", limit), \
                     patch.object(runtime.time, "sleep"), patch.object(runtime, "urlopen") as http:
                    self.assertEqual(worker.run(), 2 if fault in ("missing", "multiple", "symlink") else int(bool(expected)))
                    http.assert_not_called()
                self.assertEqual(worker.stages["staticInspection"].get("code"), expected)
                self.assertEqual(worker.stages["installation"]["verdict"], "NOT_RUN" if expected else "PASS")
                if expected is None:
                    reused = worker.evidence["candidate"]
                    self.assertEqual((reused["run"], reused["revision"], reused["sha256"]),
                                     (report["run"], report["revision"], env["CANDIDATE_SHA256"]))
                for stage in runtime.BUILD_STAGES:
                    self.assertEqual(worker.stages[stage], {"verdict": "NOT_RUN", **(
                        {} if expected else {"code": "verified-candidate-reused"})})
                self.assertFalse(any(args[:2] == ("xcodebuild", "build") or args[0] in ("ruby", "pod")
                                     for args in tools.calls))
                self.assertFalse((proof / runtime.CANDIDATE_NAME).exists())
                self.assertFalse(scratch.exists())
                bundle.unlink(missing_ok=True)
                extra.unlink(missing_ok=True)
                if fault == "inputs":
                    lock.write_text("lockfileVersion: '9.0'\n")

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
                stage = "revision" if fault == "unapproved-runner" else "toolchain"
                self.assertEqual(report["stages"][stage]["code"], expected)
                self.assertTrue(all(call[0] == "git" for call in tools.calls))

    def test_standard_inspects_foundation_without_a_simulator_by_default(self):
        code, report, tools = self.execute("source-map-unsupported", smoke=False)
        self.assertEqual(code, 0)
        self.assert_inspected_build_not_installed(report, tools)
        self.assertEqual(report["stages"]["launch"], {"verdict": "NOT_RUN"})
        self.assertFalse(any(args[:2] == ("xcrun", "simctl") for args in tools.calls))
        self.assertIn(("python3", "-IB", "qualification/ios/inspect-ios-standard.py", "urlsession-sources"), tools.calls)
        self.assertFalse(any("xcframework" in " ".join(args) for args in tools.calls))
        self.assertEqual(report["evidence"]["dSYM"], {"reason": "dwarf-missing"})
        self.assertEqual(report["evidence"]["hermesSourceMap"], "unsupported-format")

    def test_runtime_unavailable_stops_before_qualification(self):
        code, report, tools = self.execute("runtime-unavailable")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["simulatorAvailability"]["code"], "runtime-unavailable")
        self.assert_inspected_build_not_installed(report, tools)
        self.assertIsNone(tools.device_state)

    def test_runtime_inventory_timeout_stops_before_private_simulator(self):
        code, report, tools = self.execute("runtime-inventory-timeout")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorAvailability"],
                         {"verdict": "FAIL", "code": "simulator-inventory-timeout"})
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
        self.assert_inspected_build_not_installed(report, tools)
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertEqual(tools.inventory_calls, 0)

    def test_build_failure_preserves_native_diagnostics_before_any_simulator_creation(self):
        for profile in runtime.PROFILES:
            with self.subTest(profile=profile):
                diagnostics_path = self.root / "diagnostics.txt"
                diagnostics_path.unlink(missing_ok=True)
                code, report, tools = self.execute("build-rejected", crypto=profile == "crypto-synthetic",
                                                   initialization=profile == "initialization")
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["build"],
                                 {"verdict": "FAIL", "code": "xcodebuild-failed", "exitCode": 65})
                self.assertEqual(report["evidence"]["podfileLockSha256"], hashlib.sha256(b"locked").hexdigest())
                self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertFalse(any(args[:2] == ("xcrun", "simctl") for args in tools.calls))
                self.assertIsNone(tools.device_state)
                self.assertFalse(tools.scratch.exists())
                diagnostics = diagnostics_path.read_text()
                self.assertIn("error: no such module 'Argon2Swift'", diagnostics)
                self.assertIn("x" * 80000 + "\nend of build log", diagnostics)
                self.assertIn("native build result", diagnostics)
                self.assertEqual(report["evidence"]["xcodeBuildResults"], "collected")

    def test_inconsistent_pod_resolution_or_settings_prevent_compilation(self):
        for fault in ("pod-resolution-mismatch", "pod-settings-rejected"):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["project"]["code"], fault)
                self.assertEqual(report["stages"]["build"]["verdict"], "NOT_RUN")
                self.assertFalse(any(call[:2] == ("xcodebuild", "build") for call in tools.calls))
        self.assertIn("sqlcipher-flags", (self.root / "diagnostics.txt").read_text())

    def test_changed_pod_resolution_prevents_installation(self):
        code, report, _ = self.execute("pod-resolution-changed")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["staticInspection"]["code"], "pod-resolution-changed")
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")

    def test_built_app_missing(self):
        code, report, tools = self.execute("app-missing")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["build"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["staticInspection"]["code"], "built-app-missing-or-ambiguous")
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_missing_map_leaves_source_isolation_unverified(self):
        code, report, _ = self.execute("bundle-map-missing", smoke=False)
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["build"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["staticInspection"],
                         {"verdict": "NOT_RUN", "code": "bundle-source-map-missing"})
        self.assertEqual(report["stages"]["candidateArchive"], {"verdict": "NOT_RUN"})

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
                self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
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

    def test_installed_tree_divergence_blocks_launch(self):
        for fault in ("installed-bundle-id-mismatch", "installed-executable-mismatch",
                      "installed-bundle-mismatch", "installed-resource", "installed-extra-resources"):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["installedExecutable"]["code"],
                                 "installed-candidate-tree-mismatch")
                self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")
                difference = report["evidence"]["installedAppMismatch"]
                count = 20 if fault == "installed-extra-resources" else 1
                self.assertEqual(difference["differenceCount"], count)
                self.assertEqual(len(difference["differences"]), min(16, count))
                if fault == "installed-executable-mismatch":
                    entry = difference["differences"][0]
                    self.assertEqual(entry["path"], runtime.EXECUTABLE)
                    self.assertEqual(entry["source"], ["file", hashlib.sha256(BINARY).hexdigest()])
                    self.assertEqual(entry["installed"], ["file", hashlib.sha256(b"divergent").hexdigest()])
                self.assertFalse(tools.scratch.exists())

    def test_non_executable_installed_program_blocks_launch(self):
        code, report, _ = self.execute("installed-mode")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["installedExecutable"]["code"], "installed-executable-permission-denied")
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
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_launch_then_correlated_crash(self):
        code, report, tools = self.execute("crash")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["launch"]["code"], "correlated-crash")
        self.assertEqual(report["evidence"]["crashSignal"], "SIGABRT")
        self.assertEqual(report["stages"]["stop"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        crash = (self.root / "crash.ips").read_text()
        self.assertIn("native fixture abort", crash)
        self.assertIn(str(PID), crash)

    def test_unrelated_crash_report_does_not_explain_exit(self):
        code, report, tools = self.execute("exit-without-crash-report")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["launch"]["code"], "process-exited-unexpectedly")
        self.assertNotIn("crashSignal", report["evidence"])
        self.assertFalse((self.root / "crash.ips").exists())

    def test_process_identity_without_path_is_not_run(self):
        code, report, tools = self.execute("process-identity-unavailable")
        self.assertEqual(code, 2)
        self.assertEqual(report["stages"]["launch"],
                         {"verdict": "NOT_RUN", "code": "process-identity-unavailable"})

    def test_standard_smoke_installs_launches_and_stops_in_the_private_simulator(self):
        code, report, tools = self.execute()
        self.assertEqual(code, 0)
        self.assertTrue(report["complete"])
        self.assertEqual(report["evidence"]["simulator"]["iOSBuild"], "23F77")
        self.assertEqual(report["evidence"]["launchPid"], PID)
        for stage in ("installedExecutable", "launch", "stop", "cleanup"):
            self.assertEqual(report["stages"][stage], {"verdict": "PASS"})
        sim = ("xcrun", "simctl", "--set", str(tools.device_set))
        self.assertIn(sim + ("launch", DEVICE, runtime.BUNDLE_ID), tools.calls)
        self.assertIn(sim + ("terminate", DEVICE, runtime.BUNDLE_ID), tools.calls)
        self.assertFalse(any(args[:2] == ("xcrun", "swiftc") for args in tools.calls))
        self.assertIsNone(tools.device_state)
        self.assertFalse(tools.scratch.exists())

    def test_stop_failure_remains_visible_after_device_removal(self):
        code, report, tools = self.execute("stop-refused")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["launch"]["verdict"], "PASS")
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
        self.assert_inspected_build_not_installed(report, tools)
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_interruption_after_boot_leaves_downstream_stages_not_run(self):
        code, report, tools = self.execute("interrupted-during-boot")
        self.assertEqual(code, 2)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["code"], "interrupted")
        self.assertEqual(report["evidence"]["simulatorBootExitCode"], 0)
        self.assert_inspected_build_not_installed(report, tools)
        self.assertEqual(report["stages"]["launch"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_interruption_during_build_cleans_scratch_before_any_simulator_creation(self):
        code, report, tools = self.execute("build-interrupted")
        self.assertEqual(code, 2)
        self.assertFalse(report["complete"])
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["build"], {"verdict": "NOT_RUN", "code": "interrupted"})
        self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_unavailable_or_interrupted_diagnostics_preserve_known_build_failure(self):
        for fault in ("build-summary-unavailable", "build-diagnostics-interrupted"):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault, crypto=True)
                self.assertEqual(code, 1)
                self.assertTrue(report["complete"])
                self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["build"],
                                 {"verdict": "FAIL", "code": "xcodebuild-failed", "exitCode": 65})
                self.assertEqual(report["evidence"]["xcodeBuildResults"], "unavailable")
                diagnostics = (self.root / "diagnostics.txt").read_text()
                self.assertIn("[diagnostic truncated: middle omitted]", diagnostics)
                self.assertIn("first Xcode error", diagnostics)
                self.assertIn("error: no such module 'Argon2Swift'", diagnostics)
                self.assertEqual(report["stages"]["staticInspection"]["verdict"], "NOT_RUN")
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertIsNone(tools.device_state)

    def assert_build_not_started(self, report, tools):
        observations = runtime.HIBP_STAGES if report["profile"] == "crypto-synthetic" else ("launch",)
        for name in ("dependencies", "project", "build", "staticInspection", "installation",
                     "installedExecutable", *observations, "stop"):
            self.assertEqual(report["stages"][name], {"verdict": "NOT_RUN"}, name)
        self.assertEqual([args for args in tools.calls if args[0] == "xcodebuild"],
                         [("xcodebuild", "-version")])
        self.assertFalse(any(args[0] in ("corepack", "pnpm") or args[:2] == ("pod", "install")
                             for args in tools.calls))

    def assert_inspected_build_not_installed(self, report, tools):
        for name in ("dependencies", "project", "build", "staticInspection"):
            self.assertEqual(report["stages"][name]["verdict"], "PASS", name)
        self.assertEqual(report["stages"]["installation"]["verdict"], "NOT_RUN")
        self.assertFalse(any(args[:3] == ("xcrun", "simctl", "--set") and args[4] == "install"
                             for args in tools.calls))

    def test_ruby_and_cocoapods_refusals_precede_simulator_and_dependency_setup(self):
        cases = {
            "ruby-unavailable": "ruby-version-unavailable",
            "ruby-mismatch": "ruby-version-mismatch",
            "pod-unavailable": "pods-version-unavailable",
            "pod-mismatch": "cocoapods-version-mismatch",
        }
        for fault, expected in cases.items():
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault, crypto=True, codemagic=True)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["toolchain"]["code"], expected)
                for stage in ("simulatorAvailability", "simulatorPreparation", "hibpFixture"):
                    self.assertEqual(report["stages"][stage]["verdict"], "NOT_RUN")
                self.assertFalse(any(call[:2] == ("xcrun", "simctl") for call in tools.calls))
                self.assert_build_not_started(report, tools)

    def test_simulator_timeouts_remain_failures_even_with_a_later_booted_state(self):
        for fault, error, state, boot_exit, readiness_exit in (
            ("create-timeout", "simulator-create-timeout", "Shutdown", None, None),
            ("boot-timeout", "simulator-boot-timeout", "Booting", None, None),
            ("bootstatus-timeout-booting", "simulator-bootstatus-timeout", "Booting", 0, None),
            ("bootstatus-timeout-booted", "simulator-bootstatus-timeout", "Booted", 0, None),
        ):
            with self.subTest(fault=fault):
                code, report, tools = self.execute(fault)
                self.assertEqual(code, 1)
                self.assertEqual(report["stages"]["simulatorPreparation"], {"verdict": "FAIL", "code": error})
                self.assertEqual(report["evidence"].get("simulatorStateAfterFailure"), state)
                self.assertEqual(report["evidence"].get("simulatorBootExitCode"), boot_exit)
                self.assertEqual(report["evidence"].get("simulatorBootstatusExitCode"), readiness_exit)
                self.assertNotIn("simulatorBooted", report["evidence"])
                self.assert_inspected_build_not_installed(report, tools)
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
                self.assertIsNone(tools.device_state)
                self.assertFalse(tools.scratch.exists())
                self.assertEqual(report["evidence"].get("simulatorRemoved"), True if state else None)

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
                self.assert_inspected_build_not_installed(report, tools)
                self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")

    def test_cleanup_inventory_timeout_preserves_prior_success_and_is_visible(self):
        code, report, tools = self.execute("cleanup-inventory-timeout")
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["simulatorPreparation"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["stop"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["cleanup"],
                         {"verdict": "FAIL", "code": "simulator-inventory-timeout"})
        self.assertNotIn("simulatorRemoved", report["evidence"])

    def test_common_entry_checks_provider_checkout_and_reports_refusals(self):
        for provider in ("github-actions", "codemagic"):
            for fault, expected in {
                "checkout": "checkout-sha-mismatch",
                "approval": "reviewed-sha-mismatch",
                "runner": "runner-not-approved",
                "override": "runtime-environment-overrides",
                "ruby-override": "runtime-environment-overrides",
                "missing-mode": "mode-not-approved",
                "invalid-mode": "mode-not-approved",
                None: None,
            }.items():
                with self.subTest(provider=provider, fault=fault), tempfile.TemporaryDirectory() as temporary:
                    root = Path(temporary)
                    workspace = root / "repo"
                    workspace.mkdir()
                    actual = "b" * 40 if fault == "checkout" else REVISION
                    env = {"REVIEWED_SHA": SECRET if fault == "approval" else REVISION,
                           "RUNTIME_PROFILE": "crypto-synthetic", "RUNTIME_MODE": "build"}
                    if provider == "github-actions":
                        env.update(GITHUB, GITHUB_SHA=REVISION, CHECKED_OUT_SHA=REVISION,
                                   GITHUB_WORKSPACE=str(workspace), RUNNER_TEMP=str(root))
                        if fault == "runner":
                            env["GITHUB_RUN_ATTEMPT"] = "2"
                    else:
                        env.update(CODEMAGIC_ENV, CM_COMMIT=REVISION, CM_BUILD_DIR=str(workspace),
                                   CM_BUILD_OUTPUT_DIR=str(root), TMPDIR=str(root), RBENV_VERSION="4.0.10",
                                   CODEMAGIC_ARTIFACT_TOKEN=ARTIFACT_TOKEN)
                        if fault == "runner":
                            env["CM_TRIGGER_SOURCE"] = "webhook"
                    if fault == "override":
                        env["EXPO_NO_DOTENV"] = "0"
                    if fault == "ruby-override":
                        env["RBENV_VERSION"] = "4.0.3"
                    if fault == "missing-mode":
                        del env["RUNTIME_MODE"]
                    if fault == "invalid-mode":
                        env["RUNTIME_MODE"] = SECRET
                    with patch.dict(os.environ, env, clear=True), patch.object(sys, "argv", [str(SCRIPT)]), \
                         patch.object(runtime, "MOBILE", workspace / "apps/mobile"), \
                         patch.object(runtime, "RuntimeRun") as worker, patch.object(runtime.signal, "signal"), \
                         patch.object(runtime, "checkout_sha", return_value=actual), \
                         patch.object(runtime.os, "umask"):
                        path = root / "bunny-ios-c1-proof/report.json"

                        def complete(*, artifact_token):
                            self.assertEqual(artifact_token, ARTIFACT_TOKEN if provider == "codemagic" else None)
                            self.assertNotIn("CODEMAGIC_ARTIFACT_TOKEN", os.environ)
                            row = runtime.CiContext.read(env).report("crypto-synthetic", "build")
                            row.update(verdict="PASS", complete=True)
                            runtime.write_report(path, row)
                            return 0

                        worker.return_value.run.side_effect = complete
                        self.assertEqual(runtime.main(), 0 if expected is None else 2)
                        self.assertEqual(worker.call_count, int(expected is None))
                        if expected is None:
                            scratch, _, effective = worker.call_args.args
                            self.assertEqual(scratch.parent, root)
                            self.assertEqual(effective["CHECKED_OUT_SHA"], REVISION)
                            self.assertEqual(effective["EXPO_OFFLINE"], "1")
                            self.assertNotIn("CODEMAGIC_ARTIFACT_TOKEN", effective)
                            self.assertNotEqual("GITHUB_ACTIONS" in effective, provider == "codemagic")
                    proof = path.read_text()
                    report = json.loads(proof)
                    self.assertNotIn(SECRET, proof)
                    self.assertEqual(report["provider"], provider)
                    self.assertEqual(report["run"], 1234 if provider == "github-actions" else CODEMAGIC_RUN)
                    self.assertEqual(report["orchestration"]["verdict"], "PASS" if expected is None else "FAIL")
                    self.assertEqual(report["orchestration"].get("code"), expected)
                    self.assertEqual(report["mode"], None if expected == "mode-not-approved" else "build")
                    if expected:
                        self.assertEqual(report["stages"]["build"]["verdict"], "NOT_RUN")

    def test_codemagic_observes_the_same_native_sequence_as_github(self):
        rows = []
        for codemagic in (False, True):
            reader = Mock(poll=Mock(return_value=None))
            with tempfile.TemporaryDirectory() as temporary, patch.object(self, "root", Path(temporary)), \
                    patch.object(runtime.subprocess, "Popen", return_value=reader), \
                    patch.object(runtime, "stop_runtime_log", return_value=True):
                code, report, tools = self.execute(crypto=True, codemagic=codemagic)
                self.assertEqual(code, 0)
                self.assertEqual(report["verdict"], "PASS")
                rows.append((report["stages"], report["evidence"]["phases"],
                             [call[:2] for call in tools.calls]))
        self.assertEqual(*rows)

    def test_provider_declarations_match_the_common_versions_and_deadlines(self):
        self.assertIn(f"node-version: '{runtime.release.NODE_VERSION}'", WORKFLOW)
        self.assertIn(f"Xcode_{runtime.release.XCODE_VERSION}.app", WORKFLOW)
        self.assertIn(f"ruby-version: '{runtime.release.RUBY_VERSION}'", WORKFLOW)
        self.assertIn(f"gem install cocoapods --version '{runtime.release.COCOAPODS_VERSION}'", WORKFLOW)
        for setting, version in (("xcode", runtime.release.XCODE_VERSION), ("node", runtime.release.NODE_VERSION),
                                 ("ruby", runtime.release.RUBY_VERSION),
                                 ("cocoapods", runtime.release.COCOAPODS_VERSION)):
            self.assertIn(f"{setting}: '{version}'", CODEMAGIC)
        synthetic = runtime.JOB_MINUTES["crypto-synthetic"]
        standard = runtime.JOB_MINUTES["standard"]
        self.assertIn(f"inputs.profile == 'crypto-synthetic' && {synthetic} || {standard}", WORKFLOW)
        for profile in runtime.PROFILES:
            declaration = CODEMAGIC.split(f"  ios-{profile}:\n", 1)[1].split("\n  ios-", 1)[0]
            self.assertIn(f"max_build_duration: {runtime.JOB_MINUTES[profile]}", declaration)
            self.assertIn(f"RUNTIME_PROFILE: {profile}", declaration)
        self.assertEqual(runtime.CRYPTO_WORK_SECONDS, 20 * 60)
        self.assertNotIn("triggering:", CODEMAGIC)

    def test_github_checks_reuse_fields_and_finalizes_skipped_or_failed_steps(self):
        env = {**GITHUB, "RUNNER_TEMP": str(self.root), "RUNTIME_PROFILE": "initialization",
               "RUNTIME_MODE": "observe", "CANDIDATE_RUN_ID": "1233", "CANDIDATE_SHA256": "a" * 64}
        for overrides, valid in (
            ({}, True), ({"CANDIDATE_RUN_ID": ""}, False), ({"CANDIDATE_RUN_ID": env["GITHUB_RUN_ID"]}, False),
            ({"CANDIDATE_RUN_ID": "9007199254740992"}, False), ({"CANDIDATE_RUN_ID": "$(exit 1)"}, False),
            ({"CANDIDATE_SHA256": "a" * 63}, False), ({"CANDIDATE_ARTIFACT": "unexpected-url"}, False),
            ({"RUNTIME_MODE": "build"}, False), ({"RUNTIME_MODE": ""}, False),
        ):
            with self.subTest(overrides=overrides), patch.dict(os.environ, {**env, **overrides}, clear=True), \
                 patch.object(sys, "argv", [str(SCRIPT), "--check-inputs"]):
                self.assertEqual(runtime.main(), 0 if valid else 2)
        self.assertFalse((self.root / "bunny-ios-c1-proof").exists())
        for overrides, final_verdict, reason in (
            ({"INPUTS_CHECK": "failure", "CANDIDATE_RUN_ID": "1234"}, "FAIL", "candidate-input-invalid"),
            ({"RUNTIME_MODE": ""}, "FAIL", "mode-not-approved"),
            ({"RUNTIME_MODE": SECRET}, "FAIL", "mode-not-approved"),
            ({"DOWNLOAD_DIRECTORY": "failure"}, "FAIL", "candidate-staging-failed"),
            ({"DOWNLOAD": "failure", "DOWNLOAD_CLEANUP": "failure"}, "FAIL", "candidate-download-unavailable"),
            ({"DOWNLOAD": "cancelled", "DOWNLOAD_CLEANUP": "failure", "JOB_STATUS": "cancelled"},
             "INCONCLUSIVE", "candidate-download-cancelled"),
            ({"DOWNLOAD": "skipped"}, "FAIL", "candidate-download-not-run"),
            ({"RUNTIME_MODE": "build", "CANDIDATE_RUN_ID": "", "CANDIDATE_SHA256": "", "CAMPAIGN": "skipped",
              "DOWNLOAD": "skipped", "DOWNLOAD_CLEANUP": "skipped"}, "NOT_RUN", None),
            ({"DOWNLOAD": "success", "CAMPAIGN": "success"}, "PASS", None),
            ({"DOWNLOAD": "success", "CAMPAIGN": "success", "DOWNLOAD_CLEANUP": "failure"},
             "FAIL", "candidate-download-cleanup-failed"),
            ({"DOWNLOAD": "success", "CAMPAIGN": "success", "DOWNLOAD_CLEANUP": "failure"},
             "FAIL", "campaign-report-missing"),
        ):
            effective = {**env, "RUBY_SETUP": "skipped", "COCOAPODS_SETUP": "skipped", **overrides}
            path = self.root / "bunny-ios-c1-proof/report.json"
            has_report = effective.get("CAMPAIGN") == "success" and reason != "campaign-report-missing"
            if has_report:
                report = runtime.CiContext.read(env).report("initialization", "observe")
                report.update(verdict="PASS", complete=True)
                runtime.write_report(path, report)
            with self.subTest(overrides=overrides, reason=reason), patch.dict(os.environ, effective, clear=True), \
                 patch.object(sys, "argv", [str(SCRIPT), "--finalize"]):
                self.assertEqual(runtime.main(), int(reason in ("candidate-download-not-run", "campaign-report-missing")))
            report = json.loads(path.read_text())
            self.assertEqual(report["mode"], None if reason == "mode-not-approved" else effective["RUNTIME_MODE"])
            orchestration = {"verdict": final_verdict}
            if reason:
                orchestration["code"] = reason
            if reason in ("candidate-download-unavailable", "candidate-download-cancelled", "campaign-report-missing"):
                orchestration["downloadCleanup"] = {"verdict": "FAIL", "code": "candidate-download-cleanup-failed"}
            self.assertEqual(report["orchestration"], orchestration)
            self.assertNotIn(SECRET, path.read_text())
            if has_report:
                self.assertEqual(report["verdict"], "PASS")
            else:
                self.assertEqual(report["verdict"], "INCONCLUSIVE" if reason == "campaign-report-missing" else "NOT_RUN")
                self.assertTrue(all(stage == {"verdict": "NOT_RUN"} for stage in report["stages"].values()))
            path.unlink()

    def test_silent_dependency_timeout_preserves_operation_and_checkpoint(self):
        path = self.root / "report.json"
        def expire(args, **opts):
            record = json.loads(path.read_text())
            self.assertEqual(record["evidence"]["activeCommand"]["operation"], "pnpm-unavailable")
            raise subprocess.TimeoutExpired(args, opts["timeout"])
        worker = runtime.RuntimeRun(self.root, path, {}, command=expire, initialization=True)
        with self.assertRaises(runtime.StageError):
            with worker.stage("dependencies"):
                worker.call("pnpm", "--version", code="pnpm-unavailable", timeout=90)
        record = json.loads(path.read_text())["stages"]["dependencies"]
        self.assertEqual(record["code"], "command-timeout")
        self.assertEqual(record["command"]["timeoutSeconds"], 90)
        self.assertIn("pnpm-unavailable", (self.root / "diagnostics.txt").read_text())

    def test_common_fallback_preserves_progress_and_never_promotes_missing_evidence(self):
        for profile in runtime.PROFILES:
            context = runtime.CiContext.read({**GITHUB, "GITHUB_SHA": REVISION, "REVIEWED_SHA": REVISION})
            worker = runtime.RuntimeRun(self.root, self.root / "report.json", dict(GITHUB),
                                        crypto=profile == "crypto-synthetic",
                                        initialization=profile == "initialization")
            path = self.root / "report.json"
            outcome = {"verdict": "FAIL", "code": "node-setup-failed"}
            runtime.finalize_report(path, context, profile, outcome)
            report = json.loads(path.read_text())
            self.assertEqual(report["scope"], worker.report["scope"])
            self.assertEqual(report["stages"], worker.stages)
            self.assertEqual(report["verdict"], "NOT_RUN")
            self.assertEqual(report["orchestration"], outcome)
            report["stages"]["build"]["code"] = "stage-incomplete"
            runtime.write_report(path, report)
            runtime.finalize_report(path, context, profile, {"verdict": "INCONCLUSIVE", "code": "job-cancelled"})
            self.assertEqual(json.loads(path.read_text())["verdict"], "INCONCLUSIVE")
            path.unlink()
            self.assertEqual(runtime.finalize_report(path, context, profile, {"verdict": "PASS"},
                                                     expect_report=True), 1)
            report = json.loads(path.read_text())
            self.assertEqual(report["orchestration"]["code"], "campaign-report-missing")
            self.assertEqual(report["verdict"], "INCONCLUSIVE")
            path.unlink()

    def test_command_wrapper_keeps_raw_streams_out_of_public_output(self):
        output = self.root / "private.json"
        result = runtime.run_command((
            sys.executable, "-c", f"import sys; print('{{}}'); print('{SECRET}', file=sys.stderr)",
        ), cwd=self.root, timeout=5, output=output, capture=True)
        self.assertEqual(result, runtime.release.CommandResult(0, "{}"))
        self.assertEqual(output.read_text(), "{}\n")

    def test_synthetic_command_diagnostics_do_not_mix_stderr_into_json(self):
        diagnostics = self.root / "diagnostics.txt"
        result = runtime.run_command((
            sys.executable, "-c",
            "import sys; print('{}'); print('first error', 'x' * 600000, 'last error', file=sys.stderr); sys.exit(7)",
        ), cwd=self.root, timeout=5, capture=True, diagnostics=diagnostics)
        self.assertEqual(result, runtime.release.CommandResult(7, "{}"))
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

    def test_refused_fixture_stops_observations_after_build(self):
        code, report, tools = self.execute("fixture-preflight-failed", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["hibpFixture"], {
            "verdict": "FAIL", "code": "hibp-fixture-ca-install",
        })
        self.assert_inspected_build_not_installed(report, tools)
        for stage in ("hibp", "hibpWire", "hibpFixtureStop"):
            self.assertEqual(report["stages"][stage], {"verdict": "NOT_RUN"})
        self.assertEqual(report["stages"]["cleanup"], {"verdict": "PASS"})
        self.assertIsNone(tools.device_state)

    def test_late_phase_diagnostics_survive_full_command_transcript(self):
        (self.root / "diagnostics.txt").write_bytes(b"x" * (4 * 1024 * 1024))
        reader = Mock(poll=Mock(return_value=None))
        with patch.object(runtime.subprocess, "Popen", return_value=reader), \
                patch.object(runtime, "stop_runtime_log", return_value=True):
            code, report, _ = self.execute("hibp-failed", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["hibp"]["verdict"], "FAIL")
        self.assertEqual(report["stages"]["hibpWire"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["hibpFixtureStop"]["verdict"], "PASS")
        self.assertIn('"phase":"hibp","verdict":"FAIL"',
                      (self.root / "phase-diagnostics.txt").read_text())
        self.assertIn('"path": "cut-reused"', (self.root / "phase-diagnostics.txt").read_text())

    def test_missing_hibp_marker_preserves_pid_log_and_map(self):
        with patch.object(runtime.subprocess, "Popen", return_value=Mock(poll=Mock(return_value=None))), \
                patch.object(runtime, "stop_runtime_log", return_value=True):
            code, report, tools = self.execute("no-marker", crypto=True)
        self.assertEqual(code, 3)
        self.assertEqual(report["stages"]["hibp"], {
            "verdict": "INCONCLUSIVE", "code": runtime.LOG_UNAVAILABLE,
        })
        self.assertEqual(report["evidence"]["phases"], {"hibp": {"pid": PID, "markerObserved": False}})
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)
        self.assertIn("synthetic native startup trace", (self.root / "phase-diagnostics.txt").read_text())
        with tarfile.open(self.root / runtime.CANDIDATE_NAME) as tar:
            mapping = tar.extractfile("inspection/bundle.map").read()
        self.assertEqual(report["evidence"]["hermesSourceMapSha256"], hashlib.sha256(mapping).hexdigest())
        self.assertEqual(json.loads(mapping), {"sources": ["synthetic.ts"], "mappings": "AAAA"})

    def test_hibp_timeout_with_markers_remains_inconclusive(self):
        with patch.object(runtime.subprocess, "Popen", return_value=Mock(poll=Mock(return_value=None))), \
                patch.object(runtime, "stop_runtime_log", return_value=True):
            code, report, _ = self.execute("partial-markers", crypto=True)
        self.assertEqual(code, 3)
        self.assertEqual(report["stages"]["hibp"], {
            "verdict": "INCONCLUSIVE", "code": runtime.PHASE_TIMEOUT,
        })
        self.assertTrue(report["evidence"]["phases"]["hibp"]["markerObserved"])

    def test_hibp_work_budget_leaves_cleanup_time(self):
        with patch.object(runtime.subprocess, "Popen", return_value=Mock(poll=Mock(return_value=None))), \
                patch.object(runtime, "stop_runtime_log", return_value=True):
            code, report, tools = self.execute("budget-during-observation", crypto=True)
        self.assertEqual(code, 3)
        self.assertEqual(report["stages"]["hibp"], {
            "verdict": "INCONCLUSIVE", "code": runtime.WORK_BUDGET,
        })
        self.assertEqual(report["stages"]["stop"]["verdict"], "PASS")
        self.assertEqual(report["stages"]["cleanup"]["verdict"], "PASS")
        self.assertIsNone(tools.device_state)

    def test_hibp_observation_keeps_provenance_and_receiver_witnesses(self):
        reader = Mock(poll=Mock(return_value=None))
        with patch.object(runtime.subprocess, "Popen", return_value=reader), \
                patch.object(runtime, "stop_runtime_log", return_value=True):
            code, report, _ = self.execute(crypto=True, codemagic=True)
        self.assertEqual(code, 0)
        self.assertEqual(report["profile"], "crypto-synthetic")
        self.assertEqual(report["observation"], "hibp")
        self.assertEqual(set(report["evidence"]["phases"]), {"hibp"})
        self.assertGreater(report["evidence"]["hibpWire"]["snapshotRequestedAtMs"], 0)
        diagnostics = (self.root / "phase-diagnostics.txt").read_text()
        done = next(line for line in diagnostics.splitlines() if runtime.CRYPTO_MARKER + "DONE " in line)
        self.assertLessEqual(len(done[done.index(runtime.CRYPTO_MARKER):].encode()), 600)
        self.assertEqual(report["evidence"]["phases"]["hibp"]["fixtureTimings"], probe_timings())
        self.assertIn('DETAIL {"name":"oversize","witness":{"reason":"body"}}', diagnostics)
        self.assertIn('"path": "oversize"', diagnostics)
        for stage in ("installedExecutable", "hibpFixture", "hibp", "hibpWire", "stop", "cleanup"):
            self.assertEqual(report["stages"][stage]["verdict"], "PASS")

    def test_crypto_observation_error_survives_log_reader_cleanup_failure(self):
        reader = Mock()
        reader.poll.return_value = None
        stops = [False, True]
        with patch.object(runtime.subprocess, "Popen", return_value=reader), \
                patch.object(runtime, "stop_runtime_log", side_effect=stops):
            code, report, _ = self.execute("hibp-failed", crypto=True)
        self.assertEqual(code, 1)
        self.assertEqual(report["stages"]["hibp"], {
            "verdict": "FAIL", "code": "crypto-phase-observation",
            "logReaderCleanup": {"verdict": "FAIL", "code": "crypto-log-reader-stop-timeout"},
        })
        self.assertIn("crypto-log-reader-stop-timeout", (self.root / "diagnostics.txt").read_text())


class CryptoRuntimeTest(unittest.TestCase):
    def test_only_accepts_a_single_sanitized_hibp_result(self):
        marker = runtime.CRYPTO_MARKER
        row = {"phase": "hibp", "verdict": "PASS", "durationMs": 5, "provider": "PASS",
               "explicitDecisions": True,
               "fixtureCases": [[True, *times] for times in probe_timings().values()]}
        line = marker + "DONE " + json.dumps(row)
        self.assertEqual(runtime.hibp_result([line])["fixtureTimings"], probe_timings())
        for invalid in ({**row, "phase": "vault"}, {**row, "private": SECRET},
                        {**row, "explicitDecisions": False}, {**row, "fixtureCases": []}):
            with self.assertRaises(runtime.StageError):
                runtime.hibp_result([marker + "DONE " + json.dumps(invalid)])
        with self.assertRaises(runtime.StageError) as caught:
            runtime.hibp_result([line] * 2)
        self.assertEqual(caught.exception.record["verdict"], "INCONCLUSIVE")

    def test_receiver_accepts_transparent_reemissions_within_one_operation(self):
        wire = receiver_snapshot()
        timings = probe_timings()
        self.assertEqual(runtime.password_range_wire(wire, timings)[1], "PASS")
        wire["events"][runtime.PASSWORD_RANGE_CASES.index("oversize-length")]["finished"] = True
        first = wire["events"][-1]
        for offset in (3, 5, 6):
            connection = {**wire["connections"][-1], "id": len(wire["connections"])}
            wire["connections"].append(connection)
            wire["events"].append({**first, "connectionId": connection["id"],
                                   "startedAtMs": first["startedAtMs"] + offset})
        summary, verdict, _ = runtime.password_range_wire(wire, timings)
        self.assertEqual(verdict, "PASS")
        self.assertTrue(summary["reusedConnection"])
        self.assertEqual(summary["emissions"]["cut-reused"], 4)

    def test_receiver_rejects_receptions_after_deadline_cancel_or_terminal_result(self):
        timings = probe_timings()
        for name, end_offset in (("deadline", 2000), ("cancel", 500), ("cut-reused", 1000)):
            with self.subTest(name=name):
                wire = receiver_snapshot()
                index = runtime.PASSWORD_RANGE_CASES.index(name)
                duplicate = {**wire["events"][index], "startedAtMs": timings[name][0] + end_offset + 1}
                wire["events"].insert(index + 1, duplicate)
                summary, verdict, code = runtime.password_range_wire(wire, timings)
                self.assertEqual((verdict, code), ("FAIL", "hibp-reception-outside-operation"))
                self.assertIn(name, summary["issues"][code]["detail"])

    def test_receiver_reports_independent_failures_even_after_unexpected_emission(self):
        wire = receiver_snapshot()
        timings = probe_timings()
        wire["events"][0]["passwordRangeRequest"] = False
        wire["events"][1]["passwordRangeBytesOffered"] = 0
        excessive_length = runtime.PASSWORD_RANGE_CASES.index("oversize-length")
        wire["events"][excessive_length]["closed"] = False
        wire["events"][-1]["connectionId"] = len(wire["events"]) - 1
        cancel = runtime.PASSWORD_RANGE_CASES.index("cancel")
        wire["connections"][cancel].update(closedAtMs=None, tls=None)
        summary, verdict, code = runtime.password_range_wire(wire, timings)
        self.assertEqual((verdict, code), ("FAIL", "hibp-unexpected-emission"))
        self.assertEqual(summary["heldTrajectoriesMs"], {"deadline": [1996], "cancel": [None]})
        self.assertFalse(summary["reusedConnection"])
        self.assertEqual(set(summary["issues"]), {
            "hibp-unexpected-emission", "hibp-tls-observation-missing", "hibp-held-trajectory-not-closed",
            "hibp-fixture-response-unconfirmed", "hibp-reused-connection-unconfirmed",
        })
        self.assertEqual(summary["issues"]["hibp-fixture-response-unconfirmed"]["detail"],
                         ["oversize", "oversize-length"])

    def test_receiver_needs_correlated_timing_and_reused_connection(self):
        wire = receiver_snapshot()
        timings = probe_timings()
        wire["events"][-1]["connectionId"] = len(wire["events"]) - 1
        self.assertEqual(runtime.password_range_wire(wire, timings)[1:],
                         ("INCONCLUSIVE", "hibp-reused-connection-unconfirmed"))
        del timings["cut-reused"]
        self.assertEqual(runtime.password_range_wire(wire, timings)[1:],
                         ("INCONCLUSIVE", "hibp-operation-timing-unconfirmed"))
        timings = probe_timings()
        wire["events"][-1]["startedAtMs"] = timings["cut-reused"][1]
        self.assertEqual(runtime.password_range_wire(wire, timings)[1:],
                         ("INCONCLUSIVE", "hibp-operation-timing-unconfirmed"))

    def test_all_profiles_build_without_qualification_services(self):
        env = {**runtime.BUILD_ENV, "GH_TOKEN": SECRET}
        for profile in runtime.PROFILES:
            with self.subTest(profile=profile), tempfile.TemporaryDirectory() as temporary:
                scratch = Path(temporary)
                bundle_id = runtime.release.BUNDLE_IDS[profile]
                mobile = build_checkout(scratch)
                tools = FakeTools(scratch, scratch, None, bundle_id=bundle_id, mobile=mobile)
                builds = []

                def command(args, **kwargs):
                    if args[:2] == ("xcodebuild", "build"):
                        builds.append((args, kwargs["env"]))
                    return tools(args, **kwargs)

                evidence = {}
                with patch.object(runtime.release, "MOBILE", mobile):
                    app, _ = runtime.release.build_release(
                        profile, scratch, scratch, env, evidence, lambda _: nullcontext(), command=command,
                    )
                (args, build_env), = builds
                self.assertEqual(app, tools.built_app)
                self.assertEqual(evidence["inspectedApp"]["bundleId"], bundle_id)
                self.assertIn("generic/platform=iOS Simulator", args)
                self.assertIn(("pod", "install"), tools.calls)
                self.assertFalse(any(call[:2] in (("xcrun", "simctl"), ("xcrun", "swiftc"))
                                     or "@bunny-talks/api..." in call or "@bunny-talks/api^..." in call
                                     for call in tools.calls))
                self.assertNotIn("GH_TOKEN", build_env)
                if profile == "standard":
                    self.assertIn("CODE_SIGNING_ALLOWED=NO", args)
                    self.assertNotIn("ENTRY_FILE", build_env)
                else:
                    self.assertIn("CODE_SIGNING_ALLOWED=YES", args)
                    self.assertIn("CODE_SIGN_IDENTITY=-", args)
                    entry = (runtime.release.INITIALIZATION_ENTRY if profile == "initialization"
                             else runtime.release.CRYPTO_ENTRY)
                    self.assertEqual(build_env["ENTRY_FILE"], str(mobile / entry))
                    selected = "initialization" if profile == "initialization" else "synthetic"
                    self.assertEqual(build_env["BUNNY_CRYPTO_QUALIFICATION"], selected)
                    self.assertEqual(build_env["EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION"], selected)
                    self.assertEqual(build_env.get("BUNNY_IOS_INITIALIZATION"),
                                     "1" if profile == "initialization" else None)

    def test_runtime_log_cleanup_reports_a_forced_stop(self):
        process = Mock(pid=PID)
        process.poll.return_value = None
        process.wait.side_effect = [subprocess.TimeoutExpired("observer", 10), 0]
        with patch.object(runtime.os, "killpg") as kill:
            self.assertFalse(runtime.stop_runtime_log(process))
        self.assertEqual([args.args for args in kill.call_args_list],
                         [(PID, runtime.signal.SIGTERM), (PID, runtime.signal.SIGKILL)])



if __name__ == "__main__":
    unittest.main()
