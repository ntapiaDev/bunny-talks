"""Run the standard JSON plan using the existing hosted laboratory utilities."""

import importlib.util
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import signal
import subprocess
import sys
import time
import traceback
import urllib.request

MOBILE = Path(__file__).resolve().parents[2]


def load_support(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


c1 = load_support("standard_runtime", MOBILE / "scripts/ios/run-ios-standard-runtime.py")
provenance = load_support("https_provenance", MOBILE / "scripts/ios/ios-https-provenance.py")
inspection = load_support("standard_inspection", MOBILE / "scripts/ios/inspect-ios-standard.py")
require, StageError = c1.require, c1.StageError
MOBILE_RELATIVE = Path("apps/mobile")
NATIVE = Path("modules/application-https/ios")
SOURCE_EXCLUSIONS = {MOBILE_RELATIVE / "ios", MOBILE_RELATIVE / NATIVE / "vendor"}


def manifest(root):
    return provenance.manifest(root, digest=c1.digest, require=require, excluded=SOURCE_EXCLUSIONS)


def tree_digest(entries):
    return provenance.tree_digest(entries)


def evidence_digest(value):
    return provenance.evidence_digest(value)


def check_environment(env):
    provenance.check_active_environment(env, require)
BUNDLE = "fr.bunnytalks.mobile.httpsqualification.urlsession"
MARKER = "[BunnyHttpsStandardJson] "
PNPM_VERSION = "10.34.9"


class Campaign(provenance.HostedQualification):
    bundle_id = BUNDLE

    def __init__(self, report_path, env):
        super().__init__(report_path, env, runtime=c1, require=require, manifest_fn=manifest,
                         tree_digest_fn=tree_digest, environment_check=check_environment)
        self.process_env.update(CI="true", EXPO_NO_DOTENV="1", EXPO_OFFLINE="1",
                                EXPO_NO_GIT_STATUS="1", COCOAPODS_DISABLE_STATS="true",
                                COREPACK_ENABLE_DOWNLOAD_PROMPT="0")
        self.runner = None
        self.staged = None
        self.reader = None
        self.report.update(scope="ios-urlsession-standard-json-known-length", profile="hosted-observed",
                           networkObservation="NOT_RUN",
                           standardHttpsRuntime="NOT_RUN", runtimeMinimumIOS="NOT_RUN",
                           physicalDevice="NOT_RUN", memory="NOT_RUN", energy="NOT_RUN")
        self.report["stages"] = {name: {"verdict": "NOT_RUN"} for name, _ in self.steps()}
        self.report["stages"]["cleanup"] = {"verdict": "NOT_RUN"}

    def steps(self):
        return (("revision", self.revision), ("source", self.source), ("staging", self.staging),
                ("toolchain", self.toolchain), ("simulator", self.simulator),
                ("build", self.build), ("provenance", self.provenance),
                ("fixture", self.start_fixture), ("runtime", self.runtime))

    def revision(self):
        require(self.env.get("HOSTED_OBSERVED") == "true", "hosted-profile-not-approved")
        return super().revision()

    def staging(self):
        script = self.scratch / "source/apps/mobile/qualification/https/stage-ios-urlsession-campaign.sh"
        self.staged = Path(self.command(("bash", str(script)), capture=True))
        require(self.staged.is_dir() and self.staged.resolve().parent == Path("/tmp").resolve(), "staging-invalid")
        native = self.staged / "apps/mobile/modules/application-https/ios"
        require({p.name for p in native.iterdir()} == {
            "ApplicationHttpsModule.swift", "ApplicationHttps.podspec", "UrlSessionHttpsTransport.swift"},
            "staging-native-mismatch")
        return {"nativeSources": {p.name: c1.digest(p) for p in native.iterdir()}}

    def toolchain(self):
        self.runner = c1.RuntimeRun(self.scratch, self.report_path, self.env,
                                    device_name="Bunny Talks URLSession", bundle_id=self.bundle_id,
                                    process_env=self.process_env)
        self.runner.verify_toolchain()
        self.runner.find_runtime()
        return self.runner.evidence

    def simulator(self):
        self.runner.boot()
        self.runner.stages["simulatorPreparation"] = {"verdict": "PASS"}
        return {"booted": True}

    def prepare_dependencies(self):
        root = self.staged
        mobile = root / "apps/mobile"
        self.process_env["COREPACK_HOME"] = str(self.scratch / "corepack")
        self.runner.call("corepack", "enable", cwd=root, code="corepack-failed")
        version = self.runner.call("pnpm", "--version", cwd=root, capture=True, timeout=120,
                                   code="pnpm-unavailable").output
        if version != PNPM_VERSION:
            error = StageError("pnpm-version-mismatch")
            observed = re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?",
                                    version, flags=re.ASCII) if len(version) <= 64 else None
            error.record.update(expectedPnpmVersion=PNPM_VERSION,
                                observedPnpmVersion=observed[0] if observed else None)
            raise error
        for args, cwd, timeout in (
            (("pnpm", "install", "--frozen-lockfile", "--store-dir", str(self.scratch / "store")), root, 360),
            (("pnpm", "--filter", "@bunny-talks/mobile^...", "run", "--if-present", "build"), root, 180),
        ):
            self.runner.call(*args, cwd=cwd, timeout=timeout, code="project-preparation-failed")

    def build(self):
        self.prepare_dependencies()
        mobile = self.staged / "apps/mobile"
        for args, cwd, timeout in (
            (("pnpm", "exec", "expo", "prebuild", "--platform", "ios", "--no-install", "--no-clean"), mobile, 180),
            (("pod", "install"), mobile / "ios", 600),
        ):
            self.runner.call(*args, cwd=cwd, timeout=timeout, code="project-preparation-failed")
        ios = mobile / "ios"
        workspaces = list(ios.glob("*.xcworkspace"))
        require(len(workspaces) == 1, "workspace-ambiguous")
        self.executable = workspaces[0].stem
        output = self.scratch / "build"
        output.mkdir()
        # The C1 compiler and inspector expect the generated application name.
        c1.EXECUTABLE = self.executable
        self.runner.call("xcodebuild", "build", "-workspace", workspaces[0].name,
                         "-scheme", self.executable, "-configuration", "Release",
                         "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator",
                         "-derivedDataPath", str(output / "DerivedData"), "ARCHS=arm64",
                         "CODE_SIGNING_ALLOWED=NO", "-resultBundlePath", str(output / "build.xcresult"),
                         cwd=ios, timeout=1500, output=output / "xcodebuild.log", merge_output=True,
                         code="xcodebuild-failed")
        self.app = output / "DerivedData/Build/Products/Release-iphonesimulator" / (self.executable + ".app")
        return {"configuration": "Release", "architecture": "arm64"}

    def provenance(self):
        self.hashes = self.runner.app_hashes(self.app)
        require(self.command(("xcrun", "lipo", "-archs", str(self.app / self.executable)),
                             capture=True) == "arm64", "mach-o-architecture-mismatch")
        info = plistlib.loads((self.app / "Info.plist").read_bytes())
        require(info.get("NSAppTransportSecurity", {}) in ({}, {"NSAllowsArbitraryLoads": False}), "ats-exception")
        require((self.app / "main.jsbundle").read_bytes()[:8] == bytes.fromhex("c61fbc03c103191f"),
                "hermes-bytecode-missing")
        load = self.command(("xcrun", "vtool", "-show-build", str(self.app / self.executable)), capture=True)
        require("IOSSIMULATOR" in load and re.search(r"minos\s+16\.4\b", load), "mach-o-target-mismatch")
        symbol_path = self.scratch / "symbols.txt"
        self.command(("xcrun", "nm", "-j", str(self.app / self.executable)), output=symbol_path)
        symbols = symbol_path.read_text()
        require(not re.search(r"(?m)^_(?:curl_|SSL_|OPENSSL_|bunny_https_)", symbols),
                "unexpected-linked-transport")
        pods = (self.staged / "apps/mobile/ios/Podfile.lock").read_text()
        require("ApplicationHttps" in pods and "libcurl" not in pods.lower() and "openssl" not in pods.lower(),
                "unexpected-transport-dependency")
        transcript = (self.scratch / "build/xcodebuild.log").read_text(errors="replace")
        require("UrlSessionHttpsTransport.swift" in transcript and
                "BUNNY_HTTPS_URLSESSION_QUALIFICATION" in transcript and
                "BunnyHttpsNative.c" not in transcript and "CurlHttpsTransport.swift" not in transcript,
                "transport-build-unconfirmed")
        return {**self.hashes, "podfileLockSha256": c1.digest(self.staged / "apps/mobile/ios/Podfile.lock"),
                "minimumIOS": "16.4", "hermes": True, "ats": "PASS",
                "transportSymbolInspection": "PASS"}

    def prepare_certificates(self):
        certs = self.scratch / "certificates"
        version = self.command(("openssl", "version"), capture=True)
        if not version.startswith("OpenSSL 3."):
            prefix = self.command(("brew", "--prefix", "openssl@3"), capture=True)
            self.process_env["PATH"] = prefix + "/bin" + os.pathsep + self.process_env["PATH"]
        mobile = self.staged / "apps/mobile"
        self.command(("bash", str(mobile / "qualification/https/certificates.sh"), str(certs)), timeout=60)
        return certs

    def start_fixture(self):
        certs = self.prepare_certificates()
        mobile = self.staged / "apps/mobile"
        with (self.scratch / "fixture.log").open("wb") as output:
            self.fixture = subprocess.Popen(("node", str(mobile / "qualification/https/server.ts"), str(certs)),
                env={**self.process_env, "BUNNY_HTTPS_STANDARD_JSON": "1", "FIXTURE_PORT": "29443"},
                stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
        evidence = self.wait_for_fixture()
        self.runner.sim("keychain", self.runner.device, "add-root-cert", str(certs / "ca.pem"), code="ca-install-failed")
        return evidence

    def wait_for_fixture(self, *, require_empty_connections=False):
        for _ in range(100):
            if (exit_code := self.fixture.poll()) is not None:
                raise StageError("fixture-exited", exit_code=exit_code)
            try:
                with urllib.request.urlopen("http://127.0.0.1:29448/runtime", timeout=1) as response:
                    snapshot = json.load(response)
                require(snapshot["events"] == [] and snapshot["overflow"] is False, "fixture-contaminated")
                if require_empty_connections:
                    require(snapshot["connections"] == [], "fixture-contaminated")
                break
            except OSError:
                time.sleep(0.1)
        else:
            raise StageError("fixture-unavailable")
        listeners = self.command(("lsof", "-nP", "-a", "-p", str(self.fixture.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"), capture=True)
        addresses = [line[1:] for line in listeners.splitlines() if line.startswith("n")]
        expected = ["127.0.0.1:" + str(port) for port in range(29443, 29449)]
        require(sorted(addresses) == expected, "fixture-listeners-unconfirmed")
        return {"loopbackListeners": len(expected)}

    def install(self):
        runner = self.runner
        runner.sim("install", runner.device, str(self.app), code="installation-refused", timeout=90)
        runner.installed = Path(runner.sim("get_app_container", runner.device, self.bundle_id, "app",
                                        code="installed-app-missing", capture=True).output).resolve()
        require(runner.installed.is_relative_to(runner.device_set / runner.device), "installed-container-mismatch")
        require(runner.app_hashes(runner.installed) == self.hashes, "installed-app-mismatch")

    def collect_runtime(self, log, marker, *launch_args):
        runner = self.runner
        self.reader = c1.start_runtime_log(runner, log, marker)
        own, collection_error = c1.collect_runtime_log(runner, self.reader, log, marker, *launch_args)
        filtered = log.with_name(log.stem + "-filtered.log")
        filtered.write_text("\n".join(own))
        return filtered, collection_error

    def fixture_snapshot(self, wire):
        with urllib.request.urlopen("http://127.0.0.1:29448/runtime", timeout=5) as response:
            snapshot = json.load(response)
        wire.write_text(json.dumps(snapshot))

    def runtime(self):
        self.install()
        runner = self.runner
        filtered, collection_error = self.collect_runtime(self.scratch / "app.log", MARKER)
        wire = self.scratch / "runtime.json"
        self.fixture_snapshot(wire)
        result = self.runner.call("node", str(self.staged / "apps/mobile/qualification/https/verify-standard-json.ts"),
            "ios", str(filtered), str(wire), code="oracle-failed", capture=True, allowed=(0, 1))
        qualification = json.loads(result.output)
        self.report["qualification"] = qualification
        self.report["pid"] = runner.pid
        require(bool(qualification["scenarios"]), "plan-missing")
        if collection_error:
            raise collection_error
        require(qualification["verdict"] == "PASS", "qualification-rejected",
                verdict=qualification["verdict"])
        require(result.exit_code == 0 and qualification.get("appCompleted") is True
                and all(row["verdict"] == "PASS" for row in qualification["scenarios"]), "plan-incomplete")
        return {"installedHashesMatch": True, "scenarios": len(qualification["scenarios"])}

    def cleanup(self):
        evidence = {}
        failed = False
        diagnostics = self.report_path.with_name("diagnostics.txt")
        try:
            for name, process in (("readerStopped", self.reader), ("fixtureStopped", self.fixture)):
                if process is None:
                    continue
                try:
                    if process.poll() is None:
                        os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=15)
                    if name == "fixtureStopped" and process.returncode != 0:
                        raise StageError("fixture-close-unconfirmed", exit_code=process.returncode)
                    evidence[name] = "PASS"
                except Exception as error:
                    failed = True
                    evidence[name] = "FAIL"
                    if isinstance(error, StageError):
                        evidence["fixtureCleanup"] = error.record
                    c1.append_diagnostic(diagnostics, name, traceback.format_exc().encode(errors="replace"))
                    if process.poll() is None:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait(timeout=5)
        finally:
            if self.scratch is not None:
                for log in sorted(self.scratch.glob("*.log")):
                    if log.name.endswith("-filtered.log"):
                        continue
                    try:
                        with log.open("rb") as stream:
                            c1.append_diagnostic(diagnostics, log.name, stream)
                    except OSError:
                        pass
        if self.runner is not None:
            if self.runner.pid is not None:
                try:
                    self.runner.stop()
                    evidence["appStopped"] = "PASS"
                except Exception as error:
                    failed = True
                    evidence["appStopped"] = "FAIL"
                    if isinstance(error, StageError):
                        evidence["appStop"] = error.record
                    c1.append_diagnostic(diagnostics, "app stop", traceback.format_exc().encode(errors="replace"))
            try:
                shutdown_error = self.runner.cleanup_device()
                evidence["simulatorRemoved"] = "PASS"
                if shutdown_error is not None:
                    failed = True
                    evidence["simulatorShutdown"] = shutdown_error.record
            except Exception as error:
                failed = True
                evidence["simulatorRemoved"] = "FAIL"
                if isinstance(error, StageError):
                    evidence["simulatorCleanup"] = error.record
                c1.append_diagnostic(diagnostics, "simulator cleanup", traceback.format_exc().encode(errors="replace"))
        # Preserve owned files when simulator cleanup cannot establish removal.
        if evidence.get("simulatorRemoved") != "FAIL":
            for path in (self.staged, self.scratch):
                if path is not None:
                    try:
                        shutil.rmtree(path)
                    except OSError:
                        failed = True
                        evidence["workspaceRemoved"] = "FAIL"
                        c1.append_diagnostic(diagnostics, "workspace cleanup", traceback.format_exc().encode(errors="replace"))
            evidence.setdefault("workspaceRemoved", "PASS")
        if failed:
            error = StageError("cleanup-unconfirmed")
            error.record.update(evidence)
            raise error
        return evidence


def main():
    os.umask(0o077)
    path = Path(sys.argv[1])
    path.parent.mkdir(parents=True, exist_ok=True)
    for event in (signal.SIGTERM, signal.SIGINT, signal.SIGALRM):
        signal.signal(event, c1.interrupt)
    signal.alarm(5400)
    return Campaign(path, os.environ).run()


if __name__ == "__main__":
    sys.exit(main())
