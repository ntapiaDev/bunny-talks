"""Build and inspect the shared iOS Release on a disposable macOS checkout."""

from contextlib import nullcontext
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import signal
import subprocess
import tempfile
import time
import traceback


MOBILE = Path(__file__).resolve().parents[2]
BUNDLE_ID = "fr.bunnytalks.mobile"
CRYPTO_BUNDLE_ID = "fr.bunnytalks.mobile.cryptoqualification"
CRYPTO_ENTRY = "qualification/ios/hibp-entry.tsx"
CRYPTO_MARKER = "[BunnyCryptoSynthetic] "
INITIALIZATION_BUNDLE_ID = "fr.bunnytalks.mobile.cryptoinitialization"
INITIALIZATION_ENTRY = "qualification/ios/initialization-entry.tsx"
INITIALIZATION_MARKER = "[BunnyInitialization] "
EXECUTABLE = "BunnyTalks"
XCODE_BUILD = "17F113"
XCODE_VERSION = "26.6"
SDK_VERSION = "26.5"
SDK_BUILD = "23F81a"
NODE_VERSION = "24.24.0"
PNPM_VERSION = "10.34.10"
RUBY_VERSION = "4.0.10"
COCOAPODS_VERSION = "1.17.0"
BUILD_ENV = {
    "CI": "true", "EXPO_NO_DOTENV": "1", "EXPO_NO_GIT_STATUS": "1",
    "EXPO_OFFLINE": "1", "COREPACK_ENABLE_DOWNLOAD_PROMPT": "0",
}
BUILD_NUMBER = r"[0-9]{2}[A-Z][0-9]{1,5}[a-z]?"
SHA256 = r"[0-9a-f]{64}"
UUID = r"[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}"
INSPECTOR = "qualification/ios/inspect-ios-standard.py"
SOURCE_MAP_LIMIT = 32 * 1024 * 1024
LINK_MAP_LIMIT = 128 * 1024 * 1024
DIAGNOSTIC_HALF = 256 * 1024
WORK_BUDGET = "runtime-work-budget-exhausted"
BUNDLE_IDS = {
    "standard": BUNDLE_ID,
    "crypto-synthetic": CRYPTO_BUNDLE_ID,
    "initialization": INITIALIZATION_BUNDLE_ID,
}
PROFILES = tuple(BUNDLE_IDS)


class StageError(Exception):
    def __init__(self, code, *, verdict="FAIL", exit_code=None):
        self.record = {"verdict": verdict, "code": code}
        if exit_code is not None and -255 <= exit_code <= 255:
            self.record["exitCode"] = exit_code


class Interrupted(Exception):
    pass


def require(condition, code, *, verdict="FAIL"):
    if not condition:
        raise StageError(code, verdict=verdict)


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def read_json(path):
    with path.open("rb") as handle:
        return json.loads(handle.read(2 * 1024 * 1024 + 1))


@dataclass
class CommandResult:
    exit_code: int
    output: str = ""


def append_diagnostic(path, label, content, *, limit=4 * 1024 * 1024, half=DIAGNOSTIC_HALF):
    if path is None:
        return False
    try:
        truncation = b"\n[diagnostic truncated: middle omitted]\n"
        if isinstance(content, bytes):
            if len(content) > 2 * half:
                content = content[:half] + truncation + content[-half:]
        else:
            content.seek(0)
            if os.fstat(content.fileno()).st_size > 2 * half:
                head = content.read(half)
                content.seek(-half, os.SEEK_END)
                content = head + truncation + content.read(half)
            else:
                content = content.read(2 * half)
        if content:
            with path.open("ab") as report:
                limit_notice = b"\n[diagnostics truncated: artifact limit reached]\n"
                remaining = limit - len(limit_notice) - report.tell()
                if remaining > 0:
                    entry = f"\n--- {label} ---\n".encode() + content
                    report.write(entry[:remaining])
                    if len(entry) > remaining:
                        report.write(limit_notice)
                    return True
    except OSError:
        pass
    return False


def run_command(command, *, cwd, timeout, output=None, capture=False, merge_output=False, env=None,
                diagnostics=None, stderr=subprocess.DEVNULL):
    with (output.open("w+b") if output else tempfile.TemporaryFile()) as stream, \
            (tempfile.TemporaryFile() if diagnostics and not merge_output else nullcontext()) as errors:
        with subprocess.Popen(command, cwd=cwd, stdin=subprocess.DEVNULL, stdout=stream,
                              stderr=subprocess.STDOUT if merge_output else errors or stderr,
                              start_new_session=True, env=env) as child:
            try:
                child.wait(timeout)
            except (Interrupted, subprocess.TimeoutExpired):
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait()
                raise
            finally:
                if diagnostics and child.returncode != 0:
                    name = Path(command[0]).name
                    if merge_output:
                        append_diagnostic(diagnostics, name, stream)
                    else:
                        for label, saved in (("stderr", errors), ("stdout", stream)):
                            append_diagnostic(diagnostics, f"{name} {label}", saved)
        result = CommandResult(child.returncode)
        if capture:
            stream.seek(0)
            data = stream.read(2 * 1024 * 1024 + 1)
            require(len(data) <= 2 * 1024 * 1024, "command-output-unavailable", verdict="NOT_RUN")
            result.output = data.decode("utf-8").strip()
        return result


def call_command(*args, code, env, diagnostics, command=run_command, cwd=MOBILE, timeout=30,
                 output=None, capture=False, allowed=(0,), merge_output=False,
                 timeout_code="command-timeout", deadline=None, trace=None):
    limited = deadline is not None
    if limited:
        remaining = deadline - time.monotonic()
        require(remaining > 0, WORK_BUDGET, verdict="INCONCLUSIVE")
        limited = remaining < timeout
        timeout = min(timeout, remaining)
    timing = None
    if trace:
        timing = {"operation": code, "family": Path(args[0]).name, "timeoutSeconds": round(timeout, 2)}
        trace(timing)
    started = time.perf_counter() if timing is not None else None
    try:
        result = command(args, cwd=cwd, timeout=timeout, output=output, capture=capture,
                         merge_output=merge_output, env=env, diagnostics=diagnostics)
    except subprocess.TimeoutExpired:
        error = StageError(WORK_BUDGET, verdict="INCONCLUSIVE") if limited else StageError(timeout_code)
        if timing is not None:
            timing.update(elapsedSeconds=round(time.perf_counter() - started, 2), outcome="timeout")
            error.record["command"] = timing
            append_diagnostic(diagnostics, "qualification command timeout", json.dumps(timing).encode())
        raise error from None
    except OSError as failure:
        append_diagnostic(diagnostics, code, traceback.format_exc().encode(errors="replace"))
        error = StageError("command-unavailable", verdict="NOT_RUN")
        executable = Path(args[0]).name
        families = ("xcrun", "xcodebuild", "node", "corepack", "pnpm", "pod", "ruby", "bash", "ps",
                    "sw_vers", "uname", "lsof", "python3")
        family = executable if executable in families else "other"
        error.record["command"] = {"family": family, "operation": code,
                                   "errno": failure.errno if type(failure.errno) is int else None}
        raise error from None
    if timing is not None:
        timing.update(elapsedSeconds=round(time.perf_counter() - started, 2),
                       outcome="exited", exitCode=result.exit_code)
        trace(timing)
    if result.exit_code not in allowed:
        raise StageError(code, exit_code=result.exit_code)
    return result


def tool_environment(env):
    return {name: env[name] for name in (
        "HOME", "PATH", "TMPDIR", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "DEVELOPER_DIR",
        *BUILD_ENV,
    ) if name in env}


def profile_environment(env, profile):
    if profile == "initialization":
        return {**env, "BUNNY_CRYPTO_QUALIFICATION": "initialization",
                "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION": "initialization", "BUNNY_IOS_INITIALIZATION": "1"}
    if profile == "crypto-synthetic":
        return {**env, "BUNNY_CRYPTO_QUALIFICATION": "synthetic",
                "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION": "synthetic"}
    return env


def verify_toolchain(env, profile, call, *, build):
    forbidden = {
        "XCODE_XCCONFIG_FILE", "ENTRY_FILE",
        "EXTRA_PACKAGER_ARGS", "BUNDLE_COMMAND", "SKIP_BUNDLING",
    }
    require(not any(name in forbidden or name.startswith(("EXPO_PUBLIC_", "SIMCTL_CHILD_"))
                    for name in env), "runtime-environment-overrides")
    require(env.get("EXPO_NO_DOTENV") == "1" and env.get("EXPO_OFFLINE") == "1",
            "runtime-environment-overrides")
    if profile != "standard":
        require("BUNNY_IOS_INITIALIZATION" not in env and not any(name.startswith("BUNNY_CRYPTO_") or name in ("NODE_OPTIONS", "NODE_PATH", "BASH_ENV", "ENV")
                        for name in env), "crypto-environment-overrides")

    def output(*args):
        return call(*args, code="toolchain-command-failed", capture=True).output

    require(output("uname", "-m") == "arm64"
            and output("xcodebuild", "-version") == f"Xcode {XCODE_VERSION}\nBuild version {XCODE_BUILD}"
            and output("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version") == SDK_VERSION, "toolchain-mismatch")
    macos = output("sw_vers", "-productVersion")
    macos_build = output("sw_vers", "-buildVersion")
    sdk_build = output("xcrun", "--sdk", "iphonesimulator", "--show-sdk-build-version")
    require(re.fullmatch(r"26\.[0-9]{1,2}(?:\.[0-9]{1,2})?", macos)
            and re.fullmatch(BUILD_NUMBER, macos_build)
            and sdk_build == SDK_BUILD, "toolchain-mismatch")
    tools = {
        "architecture": "arm64", "macOS": macos, "macOSBuild": macos_build,
        "xcode": XCODE_VERSION, "xcodeBuild": XCODE_BUILD, "sdk": SDK_VERSION, "sdkBuild": sdk_build,
    }
    if build or profile != "standard":
        require(output("node", "--version") == f"v{NODE_VERSION}", "toolchain-mismatch")
        tools["node"] = NODE_VERSION
    if build:
        ruby = call("ruby", "-e", "print RUBY_VERSION", code="ruby-version-unavailable", capture=True).output
        require(ruby == RUBY_VERSION, "ruby-version-mismatch")
        pods = call("pod", "--version", code="pods-version-unavailable", capture=True).output
        require(pods == COCOAPODS_VERSION, "cocoapods-version-mismatch")
        tools.update(ruby=ruby, cocoaPods=pods)
    return tools


def prepare_pnpm(call, scratch, env):
    if shutil.which("pnpm", path=env.get("PATH", os.defpath)) is not None:
        version = call("pnpm", "--version", code="pnpm-unavailable", capture=True, timeout=90)
        if version.output == PNPM_VERSION:
            return PNPM_VERSION
    shims = scratch / "package-manager"
    shims.mkdir()
    call("corepack", "enable", "--install-directory", str(shims), "pnpm",
         code="corepack-failed")
    env["PATH"] = str(shims) + os.pathsep + env.get("PATH", os.defpath)
    version = call("pnpm", "--version", code="pnpm-unavailable", capture=True, timeout=90)
    require(version.output == PNPM_VERSION, "toolchain-mismatch")
    return PNPM_VERSION


def pod_resolution(ios):
    lock = (ios / "Podfile.lock").read_bytes()
    require(lock and lock == (ios / "Pods/Manifest.lock").read_bytes(), "pod-resolution-mismatch")
    return lock


def preserve_build_evidence(scratch, material, mobile, evidence, *, qualified):
    ios = mobile / "ios"
    (material / "Podfile.lock").write_bytes(pod_resolution(ios))
    maps = list((scratch / "DerivedData").rglob(f"{EXECUTABLE}-LinkMap-arm64.txt"))
    require(len(maps) == 1 and maps[0].stat().st_size <= LINK_MAP_LIMIT,
            "release-link-map-unavailable", verdict="NOT_RUN")
    maps[0].rename(material / "link-map.txt")
    source_map = scratch / "bundle.map"
    try:
        mapping = json.loads(source_map.read_bytes())
    except FileNotFoundError:
        raise StageError("bundle-source-map-missing", verdict="NOT_RUN") from None
    except (OSError, ValueError):
        raise StageError("bundle-source-map-unreadable", verdict="NOT_RUN") from None
    require(isinstance(mapping, dict) and "sources" in mapping, "bundle-sources-unavailable", verdict="NOT_RUN")
    (material / "bundle-sources.json").write_text(json.dumps(mapping["sources"]))
    if isinstance(mapping.get("mappings"), str) and mapping["mappings"] and "sections" not in mapping:
        mapping.pop("sourcesContent", None)
        try:
            compact = json.dumps(mapping, ensure_ascii=False, separators=(",", ":")).encode()
            if len(compact) > SOURCE_MAP_LIMIT:
                evidence["hermesSourceMap"] = "size-limit"
            else:
                source_map.write_bytes(compact)
                source_map.rename(material / source_map.name)
                evidence["hermesSourceMapSha256"] = hashlib.sha256(compact).hexdigest()
        except (OSError, UnicodeError):
            evidence["hermesSourceMap"] = "copy-failed"
    else:
        evidence["hermesSourceMap"] = "unsupported-format"
    if qualified:
        engine = ios / "Pods/Argon2Swift/Sources/Argon2"
        paths = ("include/argon2.h", "src/argon2.c", "src/core.c", "src/thread.c",
                 "src/encoding.c", "src/blake2/blake2b.c", "src/ref.c")
        bridge = mobile / "node_modules/@sonnetstationsolutions/expo-argon2/ios/ExpoArgon2Module.swift"
        (material / "argon2-sources.json").write_text(json.dumps({
            "bridgeSha256": digest(bridge),
            "engineSourcesSha256": {name: digest(engine / name) for name in paths},
        }))


def app_hashes(app, bundle_id):
    require(app.is_dir() and not app.is_symlink(), "app-missing")
    with (app / "Info.plist").open("rb") as handle:
        info = plistlib.load(handle)
    require(info.get("CFBundleIdentifier") == bundle_id, "bundle-id-mismatch")
    executable = app / EXECUTABLE
    bundle = app / "main.jsbundle"
    require(info.get("CFBundleExecutable") == EXECUTABLE and executable.is_file()
            and not executable.is_symlink(), "app-executable-invalid")
    require(bundle.is_file() and not bundle.is_symlink(), "hermes-bundle-missing")
    hashes = {"bundleId": bundle_id, "executableSha256": digest(executable),
              "hermesBundleSha256": digest(bundle)}
    if bundle_id == INITIALIZATION_BUNDLE_ID:
        hashes["infoPlistSha256"] = digest(app / "Info.plist")
    return hashes


def compile_release(call, ios, output, process_env, profile):
    env = profile_environment(process_env, profile)
    if profile != "standard":
        entry = INITIALIZATION_ENTRY if profile == "initialization" else CRYPTO_ENTRY
        env["ENTRY_FILE"] = str(MOBILE / entry)
    signing = ("CODE_SIGNING_ALLOWED=NO",) if profile == "standard" else (
        "CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-",
    )
    return call(
        "xcodebuild", "build",
        "-workspace", "BunnyTalks.xcworkspace", "-scheme", EXECUTABLE,
        "-configuration", "Release", "-sdk", "iphonesimulator", "-destination",
        "generic/platform=iOS Simulator",
        "-derivedDataPath", str(output / "DerivedData"), "ARCHS=arm64",
        *signing, "-resultBundlePath", str(output / "build.xcresult"),
        f"SOURCEMAP_FILE={output / 'bundle.map'}", "DEBUG_INFORMATION_FORMAT=dwarf-with-dsym",
        "LD_GENERATE_MAP_FILE=YES",
        "LD_MAP_FILE_PATH=$(TARGET_TEMP_DIR)/$(TARGET_NAME)-LinkMap-$(CURRENT_ARCH).txt",
        cwd=ios, output=output / "xcodebuild.log", merge_output=True, env=env,
        timeout=1500, code="xcodebuild-failed",
    )


def inspect_candidate(call, app, material, proof, evidence, profile):
    evidence["inspectionSha256"] = digest(MOBILE / INSPECTOR)
    report = proof / "release.json"
    result = call("python3", "-IB", INSPECTOR, "release", str(app), str(material),
                  "--profile", profile, output=report, timeout=120, allowed=(0, 1),
                  code="inspection-command-failed")
    static = read_json(report)
    verdict = static["verdict"]
    if verdict in ("FAIL", "NOT_RUN"):
        code = "static-inspection-rejected" if verdict == "FAIL" else "static-inspection-unavailable"
        error = StageError(code, verdict=verdict)
        if isinstance(static.get("reason"), str):
            error.record["reason"] = static["reason"]
        raise error
    built = app_hashes(app, BUNDLE_IDS[profile])
    require(result.exit_code == 0 and verdict == "PASS", "static-inspection-unavailable", verdict="NOT_RUN")
    require(all(static.get(key) == value for key, value in built.items()), "inspected-app-mismatch")
    release_config = {"configuration": "Release", "platform": "IOSSIMULATOR",
                      "architecture": "arm64", "minimumOS": "16.4"}
    require(all(static.get(key) == value for key, value in release_config.items()),
            "static-inspection-unavailable", verdict="NOT_RUN")
    for key in ("podfileLockSha256", "linkMapSha256"):
        require(re.fullmatch(SHA256, static.get(key, "")), "static-inspection-unavailable", verdict="NOT_RUN")
        evidence[key] = static[key]
    evidence["inspectedApp"] = built
    evidence["release"] = {
        **release_config, "jsEngine": "Hermes", "signing": "disabled" if profile == "standard" else "ad-hoc",
    }
    if profile != "standard":
        evidence["argon2"] = static["argon2"]


def preserve_symbols(call, app, material):
    dsym = app.with_name(app.name + ".dSYM")
    dwarf = dsym / "Contents/Resources/DWARF" / EXECUTABLE
    try:
        if not dwarf.is_file():
            return {"reason": "dwarf-missing"}
        if sum(p.stat().st_size for p in dsym.rglob("*") if p.is_file()) > LINK_MAP_LIMIT:
            return {"reason": "size-limit"}

        def uuid(path):
            result = call("xcrun", "dwarfdump", "--uuid", str(path), code="symbols-uuid-unavailable",
                          capture=True, budget=False, timeout=10)
            return re.match(rf"^UUID: ({UUID}) \(arm64\) ", result.output)

        binary, symbols = uuid(app / EXECUTABLE), uuid(dwarf)
        if not (binary and symbols):
            return {"reason": "macho-uuid-unavailable"}
        if binary[1] != symbols[1]:
            return {"reason": "macho-uuid-mismatch"}
        fingerprint = digest(dwarf)
        dsym.rename(material / dsym.name)
        return {"machoUuid": binary[1], "sha256": fingerprint}
    except StageError as error:
        return {"reason": error.record["code"]}
    except (OSError, UnicodeError):
        return {"reason": "dwarf-unreadable"}


def build_release(profile, scratch, proof, env, evidence, stage, *, command=run_command, deadline=None, trace=None):
    require(profile in BUNDLE_IDS, "profile-not-approved")
    ios = MOBILE / "ios"
    process_env = {**tool_environment(env), "RBENV_VERSION": RUBY_VERSION}
    tracking = trace if profile == "initialization" else None

    def call(*args, env=process_env, budget=True, **options):
        return call_command(
            *args, env=env, diagnostics=proof / "diagnostics.txt", command=command,
            deadline=deadline if budget else None, trace=tracking if budget else None, **options,
        )

    with stage("toolchain"):
        require(not ios.exists() and not ios.is_symlink(), "native-project-already-present")
        evidence["toolchain"] = verify_toolchain(env, profile, call, build=True)
    qualified = profile != "standard"
    material = scratch / "inspection"
    material.mkdir()
    pod_settings = material / "pod-settings.json"
    derived = scratch / "DerivedData"
    tracking = trace
    with stage("dependencies"):
        evidence["toolchain"]["pnpm"] = prepare_pnpm(call, scratch, process_env)
        evidence["workspaceLockSha256"] = digest(MOBILE.parents[1] / "pnpm-lock.yaml")
        call("pnpm", "--filter", "bunny-talks", "--filter", "@bunny-talks/mobile...", "install", "--frozen-lockfile",
             cwd=MOBILE.parents[1], code="dependency-install-failed", timeout=360)
        call("pnpm", "--filter", "@bunny-talks/mobile^...", "run", "--if-present", "build",
             cwd=MOBILE.parents[1], code="package-build-failed", timeout=180)
        call("python3", "-IB", INSPECTOR, "urlsession-sources", code="standard-preflight-failed", timeout=120)
    tracking = trace if profile == "initialization" else None
    with stage("project"):
        expo_env = profile_environment(process_env, profile)
        call("pnpm", "exec", "expo", "prebuild", "--platform", "ios", "--no-install", "--no-clean",
             code="expo-prebuild-failed", timeout=180, env=expo_env)
        call("python3", "-IB", INSPECTOR, "generated", "--profile", profile, code="generated-project-rejected")
        call("pod", "install", cwd=ios, code="pods-install-failed", timeout=600, env=expo_env)
        lock_hash = hashlib.sha256(pod_resolution(ios)).hexdigest()
        evidence["podfileLockSha256"] = lock_hash
        call("xcodebuild", "-project", "Pods/Pods.xcodeproj", "-target", "ApplicationHttps",
             "-target", "ExpoSQLite", "-configuration", "Release", "-sdk", "iphonesimulator",
             "-showBuildSettings", "-json", cwd=ios, output=pod_settings, timeout=120,
             code="pod-settings-unavailable")
        call("python3", "-IB", INSPECTOR, "pods", str(pod_settings), "--profile", profile,
             code="pod-settings-rejected")
    try:
        with stage("build"):
            result = compile_release(call, ios, scratch, process_env, profile)
            evidence["xcodeExitCode"] = result.exit_code
    except (StageError, Interrupted):
        log = scratch / "xcodebuild.log"
        try:
            if log.is_file() and log.stat().st_size > 2 * DIAGNOSTIC_HALF:
                first = call("/usr/bin/grep", "-a", "-m", "1", "-E",
                             r"(^|:)[[:space:]]*(fatal )?error:", str(log),
                             capture=True, allowed=(0, 1), timeout=5, budget=False, code="xcode-error-unavailable")
                append_diagnostic(proof / "diagnostics.txt", "first Xcode error", first.output.encode())
        except (OSError, UnicodeError, StageError, Interrupted):
            pass
        result_bundle = scratch / "build.xcresult"
        evidence["xcodeBuildResults"] = "unavailable"
        if result_bundle.is_dir():
            summary = scratch / "xcode-build-results.json"
            try:
                call("xcrun", "xcresulttool", "get", "build-results", "--path", str(result_bundle),
                     output=summary, timeout=15, budget=False, code="xcode-build-results-unavailable")
                with summary.open("rb") as stream:
                    if append_diagnostic(proof / "diagnostics.txt", summary.name, stream):
                        evidence["xcodeBuildResults"] = "collected"
            except (OSError, StageError, Interrupted):
                pass
        raise
    with stage("staticInspection"):
        apps = list((derived / "Build/Products/Release-iphonesimulator").glob("*.app"))
        require(len(apps) == 1, "built-app-missing-or-ambiguous")
        app = apps[0]
        preserve_build_evidence(scratch, material, MOBILE, evidence, qualified=qualified)
        require(digest(material / "Podfile.lock") == lock_hash, "pod-resolution-changed")
        inspect_candidate(call, app, material, proof, evidence, profile)
    evidence["dSYM"] = preserve_symbols(call, app, material)
    return app, process_env
