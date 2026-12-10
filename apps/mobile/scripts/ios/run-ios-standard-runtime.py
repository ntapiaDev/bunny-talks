"""Build once and observe a Release on a disposable macOS runner."""

import argparse
import base64
from contextlib import closing, contextmanager, ExitStack, nullcontext
import ctypes
import errno
from dataclasses import dataclass
import hashlib
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import traceback


MOBILE = Path(__file__).resolve().parents[2]
BUNDLE_ID = "fr.bunnytalks.mobile"
CRYPTO_BUNDLE_ID = "fr.bunnytalks.mobile.cryptoqualification"
CRYPTO_ENTRY = "qualification/crypto/ios-entry.tsx"
CRYPTO_MARKER = "[BunnyCryptoSynthetic] "
INITIALIZATION_BUNDLE_ID = "fr.bunnytalks.mobile.cryptoinitialization"
INITIALIZATION_ENTRY = "qualification/crypto/ios-initialization-entry.tsx"
INITIALIZATION_MARKER = "[BunnyInitialization] "
POSTGRES_DMG_SIZE = 122645410
POSTGRES_DMG_SHA256 = "e00a4a45e322bb966253bab691c83fac06ec8eacf6833da27c98d4179f5052f6"
CRYPTO_SCOPE = "ios-crypto-synthetic-j2"
DIAGNOSTIC_CASES = {
    "credential": ("derivation", "abandonment"),
    "initialization": ("nominal", "contention", "missingKey", "wrongKey"),
    "interruptionPending": ("checkpoint",),
    "resumePending": ("localStore",),
    "interruptionIdentity": ("checkpoint",),
    "resumeIdentity": ("localStore",),
    "interruptionReady": ("checkpoint",),
    "resumeReady": ("localStore",),
    "exchange": ("directExchange",),
    "exchangeReopen": ("directExchangeAndArchive",),
}
CRYPTO_PHASES = ("vault", "reopen", "background", *DIAGNOSTIC_CASES, "hibp")
COUNTED_PHASES = {"initialization", "interruptionPending", "resumePending",
                  "interruptionIdentity", "resumeIdentity", "interruptionReady", "resumeReady"}
COLD_PREDECESSORS = {
    "reopen": "vault",
    "resumePending": "interruptionPending",
    "resumeIdentity": "interruptionIdentity",
    "resumeReady": "interruptionReady",
    "exchangeReopen": "exchange",
}
PASSWORD_RANGE_CASES = ("exact", "oversize", "exact-chunked", "oversize-length", "oversize-streamed",
                        "redirect", "deadline", "cancel", "cut-after-headers", "cut-chunked", "warm", "cut-reused")
PASSWORD_RANGE_LIMIT = 128 * 1024
PASSWORD_RANGE_DEADLINE_MS = 2000
EMPTY_RECEIVER = {"events": [], "connections": [], "overflow": False}
KEYCHAIN_GROUP = r"(?:[A-Z0-9]{10}\.)?fr\.bunnytalks\.mobile\.cryptoqualification"
EXECUTABLE = "BunnyTalks"
XCODE_BUILD = "17F113"
XCODE_VERSION = "26.6"
SDK_VERSION = "26.5"
SDK_BUILD = "23F81a"
NODE_VERSION = "24.22.3"
PNPM_VERSION = "10.34.9"
RUBY_VERSION = "4.0.5"
COCOAPODS_VERSION = "1.17.0"
REPOSITORY = "ntapiaDev/bunny-talks"
PROFILES = ("standard", "crypto-synthetic", "initialization")
JOB_MINUTES = {"standard": 50, "crypto-synthetic": 25, "initialization": 35}
BUILD_ENV = {
    "CI": "true", "EXPO_NO_DOTENV": "1", "EXPO_NO_GIT_STATUS": "1",
    "EXPO_OFFLINE": "1", "COREPACK_ENABLE_DOWNLOAD_PROMPT": "0",
    "RBENV_VERSION": RUBY_VERSION,
}
RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-26-5"
DEVICE_TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-17"
DEVICE_NAME = "Bunny Talks C1"
STABILITY_SECONDS = 15
CRYPTO_WORK_SECONDS = 20 * 60
INITIALIZATION_WORK_SECONDS = 30 * 60
WORK_BUDGET = "runtime-work-budget-exhausted"
PHASE_TIMEOUT = "qualification-timeout"
LOG_UNAVAILABLE = "crypto-observation-channel-unavailable"
BUILD_NUMBER = r"[0-9]{2}[A-Z][0-9]{1,5}[a-z]?"
SHA256 = r"[0-9a-f]{64}"
UUID = r"[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}"
REQUIRED_STAGES = (
    "revision", "toolchain", "simulatorAvailability", "simulatorPreparation",
    "dependencies", "project", "build", "staticInspection", "installation", "installedExecutable",
    "launch", "reactNativeRendering", "processStability", "stop", "cleanup",
)
INITIALIZATION_PHASES = ("applicationTrust", "applicationRegistration", "applicationActivation", "applicationReceipt")
INITIALIZATION_REQUIRED = REQUIRED_STAGES + ("applicationServices", *INITIALIZATION_PHASES, "applicationServicesStop")
OUT_OF_SCOPE = ("httpsRuntime", "runtimeMinimumIOS", "physicalDevice")
CRYPTO_REQUIRED = tuple(stage for stage in REQUIRED_STAGES if stage not in (
    "launch", "reactNativeRendering", "processStability")) + CRYPTO_PHASES + (
        "hibpFixture", "hibpWire", "hibpFixtureStop",
    )
CRYPTO_UNOBSERVED = ("contextXCTest", "nativeAdmission", "activeAbandon", "activeContext", "nativeReadmission",
                     "nativeUncertain", "workspaceFreeReturn", "realReleaseFailure", "activeKdfBackground",
                     "publicRelayFanout", "previousSdkState", "applicationReceipt")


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


def checked_sha(value):
    return value if re.fullmatch(r"[a-f0-9]{40}", value) else None


def checkout_sha(root):
    """Read the actual checkout without relying on a provider's trigger SHA."""
    metadata = root / ".git"
    head = (metadata / "HEAD").read_text().strip()
    if not head.startswith("ref: "):
        return checked_sha(head)
    ref = head.removeprefix("ref: ")
    target = metadata / ref
    require(ref.startswith("refs/heads/") and target.resolve().is_relative_to(metadata.resolve()),
            "checkout-ref-invalid")
    if target.is_file():
        return checked_sha(target.read_text().strip())
    with (metadata / "packed-refs").open() as refs:
        matches = [line.split()[0] for line in refs if line.rstrip().endswith(" " + ref)]
    return checked_sha(matches[0]) if len(matches) == 1 else None


@dataclass(frozen=True)
class CiContext:
    provider: str
    repository: str
    revision: str | None
    approved: str | None
    run: int | str | None
    workspace: str
    authorized: bool

    @classmethod
    def read(cls, env):
        github = env.get("GITHUB_ACTIONS") == "true"
        codemagic = bool(env.get("CM_BUILD_ID"))
        approved = checked_sha(env.get("REVIEWED_SHA", ""))
        if github and codemagic:
            return cls("unknown", "", None, approved, None, "", False)
        if codemagic:
            repository = env.get("CM_REPO_SLUG", "")
            run = env["CM_BUILD_ID"]
            return cls("codemagic", repository, checked_sha(env.get("CM_COMMIT", "")), approved,
                       run if re.fullmatch(r"(?:[a-f0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})", run)
                       else None, env.get("CM_BUILD_DIR", ""),
                       env.get("CM_TRIGGER_SOURCE") == "api" and env.get("CM_PULL_REQUEST") == "false"
                       and env.get("CM_BRANCH") == "feature/crypto")
        if github:
            repository = env.get("GITHUB_REPOSITORY", "")
            run = env.get("GITHUB_RUN_ID", "")
            return cls("github-actions", repository, checked_sha(env.get("GITHUB_SHA", "")), approved,
                       int(run) if re.fullmatch(r"[1-9][0-9]{0,19}", run) else None,
                       env.get("GITHUB_WORKSPACE", ""),
                       env.get("RUNNER_ENVIRONMENT") == "github-hosted"
                       and env.get("GITHUB_RUN_ATTEMPT") == "1"
                       and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch")
        return cls("unknown", "", None, approved, None, "", False)

    def verify_runner(self):
        require(self.authorized and self.run is not None
                and self.repository.casefold() == REPOSITORY.casefold(), "runner-not-approved")

    def verify_workspace(self):
        require(self.workspace and Path(self.workspace).resolve(strict=True) == MOBILE.parents[1],
                "checkout-workspace-mismatch")

    def report(self, profile, *, hibp_only=False):
        required = CRYPTO_REQUIRED if profile == "crypto-synthetic" else REQUIRED_STAGES
        if profile == "initialization":
            required = INITIALIZATION_REQUIRED
        out_of_scope = (OUT_OF_SCOPE[1:] if profile == "initialization" else OUT_OF_SCOPE) + (CRYPTO_UNOBSERVED if profile == "crypto-synthetic" else ())
        return {
            "schemaVersion": 2,
            "scope": "ios-initialization-j2" if profile == "initialization" else CRYPTO_SCOPE if profile == "crypto-synthetic" else "ios-standard-runtime-c1",
            "profile": profile,
            "provider": self.provider,
            "repository": REPOSITORY if self.repository.casefold() == REPOSITORY.casefold() else None,
            "revision": self.revision,
            "reviewedRevision": self.approved if self.approved == self.revision else None,
            "checkoutRevision": None,
            "run": self.run,
            "limits": {"jobMinutes": JOB_MINUTES.get(profile),
                       "workSeconds": INITIALIZATION_WORK_SECONDS if profile == "initialization" else CRYPTO_WORK_SECONDS if profile == "crypto-synthetic" else None},
            "complete": False,
            "verdict": "NOT_RUN",
            "stages": {name: {"verdict": "NOT_RUN"} for name in required + out_of_scope},
            "evidence": {},
            **({"observation": "hibp"} if hibp_only else {}),
        }


def write_report(path, report):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(report, sort_keys=True, indent=2) + "\n")
    temporary.replace(path)


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def read_json(path):
    with path.open("rb") as handle:
        return json.loads(handle.read(2 * 1024 * 1024 + 1))


def crypto_phase_result(lines, phase):
    done = [line.split(CRYPTO_MARKER, 1)[1][5:] for line in lines if CRYPTO_MARKER + "DONE " in line]
    if not done and any(CRYPTO_MARKER + "UNAVAILABLE" in line for line in lines):
        raise StageError("crypto-bench-unavailable", verdict="NOT_RUN")
    require(len(done) == 1, "crypto-phase-results", verdict="INCONCLUSIVE")
    try:
        result = json.loads(done[0])
    except ValueError:
        raise StageError("crypto-phase-result-invalid") from None
    require(isinstance(result, dict) and result.get("phase") == phase
            and result.get("verdict") in ("PASS", "FAIL", "INCONCLUSIVE")
            and type(result.get("durationMs")) is int and 0 <= result["durationMs"] <= 180_000,
            "crypto-phase-result-invalid")
    base = {"phase", "verdict", "durationMs"}
    if set(result) == base and result["verdict"] == "FAIL":
        return result
    if phase in DIAGNOSTIC_CASES:
        cases = result.get("cases")
        require(set(result) == base | {"cases", "counts"} and isinstance(cases, dict)
                and cases.keys() == set(DIAGNOSTIC_CASES[phase])
                and all(value in ("PASS", "FAIL", "INCONCLUSIVE", "NOT_RUN")
                        for value in cases.values()),
                "crypto-diagnostic-cases-invalid")
        expected = ("FAIL" if "FAIL" in cases.values() else
                    "INCONCLUSIVE" if any(value != "PASS" for value in cases.values()) else "PASS")
        require(result["verdict"] == expected, "crypto-diagnostic-verdict-invalid")
        counts = result["counts"]
        require(isinstance(counts, dict) and counts.keys() <= cases.keys()
                and (all(key in counts for key in cases if cases[key] == "PASS")
                     if phase in COUNTED_PHASES else not counts)
                and all(isinstance(row, dict) and row.keys() == {"kdfs", "freshOpens", "existingOpens"}
                        and all(type(value) is int and 0 <= value <= 100 for value in row.values())
                        for row in counts.values()), "crypto-diagnostic-counts-invalid")
    elif phase == "hibp":
        cases = result.get("fixtureCases")
        require(set(result) == base | {"provider", "explicitDecisions", "fixtureCases"}
                and result["provider"] in ("PASS", "FAIL", "INCONCLUSIVE")
                and type(result["explicitDecisions"]) is bool and isinstance(cases, list)
                and len(cases) == len(PASSWORD_RANGE_CASES)
                and all(isinstance(row, list) and len(row) == 3 and type(row[0]) is bool
                        and all(type(value) is int and 0 <= value < 10**13 for value in row[1:]) for row in cases)
                and result["verdict"] == (
                    result["provider"] if result["explicitDecisions"] and all(row[0] for row in cases)
                    else "FAIL"), "crypto-hibp-result-invalid")
        result["fixtureCases"] = {name: row[0] for name, row in zip(PASSWORD_RANGE_CASES, cases)}
        result["fixtureTimings"] = {name: row[1:] for name, row in zip(PASSWORD_RANGE_CASES, cases)}
    else:
        group = result.get("keychainGroup")
        require(set(result) == base | {"keychainGroup"} and isinstance(group, str)
                and re.fullmatch(KEYCHAIN_GROUP, group), "crypto-keychain-result-invalid")
    return result


def password_range_wire(snapshot, timings):
    events = snapshot["events"]
    connections = {row["id"]: row for row in snapshot["connections"]}
    cases = {name: [] for name in PASSWORD_RANGE_CASES}
    for event in events:
        if event["path"] in cases:
            cases[event["path"]].append(event)
    counts = {name: len(rows) for name, rows in cases.items()}
    paths = [event["path"] for event in events if event["path"] in cases]
    summary = {
        "emissions": counts,  # HTTP requests observed by the receiver.
        "unexpectedEmissions": len(events) - len(paths),
        "otherDestinationConnections": sum(row["destination"] != "A" for row in connections.values()),
        "invalidRequests": sum(event["destination"] != "A" or event.get("passwordRangeRequest") is not True
                               for event in events),
        "issues": {},
        "heldTrajectoriesMs": {},
    }
    issues = summary["issues"]

    def issue(code, verdict, detail=True):
        issues[code] = {"verdict": verdict, "detail": detail}

    if (snapshot["overflow"] or summary["unexpectedEmissions"]
            or summary["otherDestinationConnections"] or summary["invalidRequests"]
            or paths != sorted(paths, key=PASSWORD_RANGE_CASES.index)):
        issue("hibp-unexpected-emission", "FAIL")
    if missing := [name for name, count in counts.items() if not count]:
        issue("hibp-emission-missing", "INCONCLUSIVE", missing)
    if missing_tls := [event["path"] for event in events
                       if connections.get(event.get("connectionId"), {}).get("tls") not in ("TLSv1.2", "TLSv1.3")]:
        issue("hibp-tls-observation-missing", "INCONCLUSIVE", missing_tls)

    late, unresolved = [], []
    for name in cases:
        started, terminal = timings.get(name, (0, 0))
        end = min(started + PASSWORD_RANGE_DEADLINE_MS, terminal)
        for event in cases[name]:
            received = event["startedAtMs"]
            if not started or end <= started or received == end:
                unresolved.append(name)
            elif not started <= received < end:
                late.append(name)
    if late:
        issue("hibp-reception-outside-operation", "FAIL", late)
    if unresolved:
        issue("hibp-operation-timing-unconfirmed", "INCONCLUSIVE", unresolved)

    for name, minimum, maximum in (("deadline", 1200, 3000), ("cancel", 0, 1800)):
        held = summary["heldTrajectoriesMs"][name] = []
        for event in cases[name]:
            closed = connections.get(event.get("connectionId"), {}).get("closedAtMs")
            elapsed = None if closed is None else closed - event["startedAtMs"]
            held.append(elapsed if (event["responseStarted"] and event["closed"]
                                    and not event["finished"] and not event.get("fixtureCut")) else None)
        if any(elapsed is None or not minimum <= elapsed <= maximum for elapsed in held):
            issue("hibp-held-trajectory-not-closed", "FAIL", summary["heldTrajectoriesMs"])

    if unconfirmed := [name for name, rows in cases.items()
                       if any(not password_range_response_offered(name, row) for row in rows)]:
        issue("hibp-fixture-response-unconfirmed", "FAIL", unconfirmed)

    summary["reusedConnection"] = None
    if cases["warm"] and cases["cut-reused"]:
        warm_id = cases["warm"][-1].get("connectionId")
        summary["reusedConnection"] = warm_id is not None and warm_id == cases["cut-reused"][0].get("connectionId")
        if not summary["reusedConnection"]:
            issue("hibp-reused-connection-unconfirmed", "INCONCLUSIVE")
    for verdict in ("FAIL", "INCONCLUSIVE"):
        if code := next((code for code, row in issues.items() if row["verdict"] == verdict), None):
            return summary, verdict, code
    return summary, "PASS", "hibp-wire-observed"


def password_range_response_offered(name, event):
    if name == "cut-reused":
        return event.get("fixtureCut") and not event["headersSent"] and event["closed"] and not event["finished"]
    if name == "redirect":
        return event.get("responseStatus") == 307
    if not event["headersSent"] or event.get("responseStatus") != 200:
        return False

    chunked = name in ("oversize", "exact-chunked", "oversize-streamed", "cut-chunked")
    if event["configuredFraming"] != ("chunked" if chunked else "length"):
        return False
    if name in ("exact", "exact-chunked", "warm"):
        return event["finished"] and (name == "warm" or event.get("passwordRangeBytesOffered") == PASSWORD_RANGE_LIMIT)
    if name in ("oversize", "oversize-streamed"):
        return event.get("passwordRangeBytesOffered") == PASSWORD_RANGE_LIMIT + 1
    if name == "oversize-length":
        return (event.get("passwordRangeBytesOffered") == PASSWORD_RANGE_LIMIT + 1
                and (event["finished"] or event["closed"]) and not event.get("fixtureCut"))
    if name in ("cut-after-headers", "cut-chunked"):
        return event["responseStarted"] and event.get("fixtureCut") and event["closed"] and not event["finished"]
    return event["responseStarted"]


def password_range_snapshot(fixture, *, timeout=1):
    require(fixture.poll() is None, "hibp-fixture-exited")
    with closing(HTTPConnection("127.0.0.1", 29448, timeout=timeout)) as control:
        control.request("GET", "/runtime")
        response = control.getresponse()
        require(response.status == 200 and response.getheader("X-Bunny-Fixture-Pid") == str(fixture.pid),
                "hibp-fixture-owner-mismatch")
        raw = response.read(2 * 1024 * 1024 + 1)
    require(fixture.poll() is None, "hibp-fixture-exited")
    require(len(raw) <= 2 * 1024 * 1024, "hibp-fixture-report-oversize")
    return json.loads(raw)


def simulator_state(value):
    return value if value in ("Shutdown", "Booting", "Booted") else "unknown"


def process_path(pid):
    try:
        query = ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath
    except (OSError, AttributeError):
        return None
    query.argtypes = (ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32)
    query.restype = ctypes.c_int
    # Darwin's PROC_PIDPATHINFO_MAXSIZE is four times MAXPATHLEN (1024).
    buffer = ctypes.create_string_buffer(4096)
    if query(pid, buffer, len(buffer)) <= 0:
        return None
    path = Path(os.fsdecode(buffer.value))
    return path.resolve() if path.is_absolute() else None


@dataclass
class CommandResult:
    exit_code: int
    output: str = ""


def append_diagnostic(path, label, content, *, limit=4 * 1024 * 1024, half=256 * 1024):
    if path is None:
        return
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
                if remaining >= 0:
                    entry = f"\n--- {label} ---\n".encode() + content
                    report.write(entry[:remaining])
                    if len(entry) > remaining:
                        report.write(limit_notice)
    except OSError:
        pass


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


def stop_runtime_log(process):
    def send(signum):
        try:
            os.killpg(process.pid, signum)
        except ProcessLookupError:
            pass

    if process.poll() is None:
        send(signal.SIGTERM)
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        send(signal.SIGKILL)
        process.wait(timeout=5)
        return False
    return True


def start_runtime_log(runner, log, marker):
    with log.open("wb") as output:
        return subprocess.Popen(runner.sim_command(
            "spawn", runner.device, "log", "stream", "--level", "info", "--style", "compact",
            "--predicate", f'eventMessage CONTAINS "{marker.strip()}"'),
            stdout=output, stderr=subprocess.STDOUT, env=runner.process_env, start_new_session=True)


def collect_runtime_log(runner, reader, log, marker, *launch_args, on_progress=None, on_launch=None):
    time.sleep(1)
    runner.pid = runner.launch_pid(*launch_args)
    if on_launch is not None:
        on_launch()
    deadline = time.monotonic() + 180
    while True:
        lines = log.read_text(errors="replace").splitlines()
        # Match the PID reported by simctl, independently of the payload.
        own = [line for line in lines if f"[{runner.pid}:" in line.split(marker, 1)[0] and marker in line]
        try:
            runner.check_alive(explicit_identity=True)
            if (exit_code := reader.poll()) is not None:
                raise StageError("log-reader-exited", exit_code=exit_code)
        except StageError as error:
            return own, error
        if any(marker + "DONE" in line or marker + "UNAVAILABLE" in line for line in own):
            return own, None
        if on_progress is not None and on_progress(own):
            return own, None
        now = time.monotonic()
        if runner.work_deadline is not None and now >= runner.work_deadline:
            return own, StageError(WORK_BUDGET, verdict="INCONCLUSIVE")
        if now >= deadline:
            return own, StageError(PHASE_TIMEOUT, verdict="NOT_RUN")
        time.sleep(0.2)


def initialization_marker(lines, name):
    marker = INITIALIZATION_MARKER + name + " "
    values = [json.loads(line.split(marker, 1)[1]) for line in lines if marker in line]
    require(len(values) <= 1, "initialization-marker-repeated")
    return values[0] if values else None


def verify_initialization_commit(held, snapshot, approval):
    result = held["result"]
    identity = result["identity"]
    require(all(snapshot[field] == 1 for field in ("publications", "operations", "vaults", "bindings", "devices"))
            and result["status"] == "committed"
            and identity["kind"] == "initial-publication" and identity["expectedStorageRevision"] is None
            and identity["expectedCredentialRevision"] == "1"
            and result["cas"] == {"storageRevision": "1", "credentialRevision": "1"}
            and (identity["account"], held["vaultId"], result["publicationDigest"]) ==
                (approval["account"], approval["vaultId"], approval["publicationDigest"])
            and snapshot["exact"] == {
                "accountId": identity["account"], "operationId": identity["operationId"],
                "kind": "initial-publication", "status": "COMMITTED", "expectedStorageRevision": None,
                "expectedCredentialRevision": "1", "resultStorageRevision": "1", "resultCredentialRevision": "1",
                "originSessionId": held["originSessionId"], "vaultId": held["vaultId"],
                "digest": result["publicationDigest"], "bound": True,
            }, "initialization-commit-mismatch")


class RuntimeRun:
    def __init__(self, scratch, report_path, env, command=run_command, *, device_name=DEVICE_NAME,
                 bundle_id=BUNDLE_ID, crypto=False, hibp_only=False, process_env=None, initialization=False):
        self.scratch = scratch
        self.report_path = report_path
        self.env = env
        self.command = command
        self.crypto = crypto
        self.initialization = initialization
        self.crypto_phases = ("hibp",) if hibp_only else CRYPTO_PHASES
        self.work_deadline = None
        if crypto or initialization:
            now = time.time()
            # Scratch is allocated at the start of the common campaign, after runner provisioning.
            started = scratch.stat().st_mtime
            work_seconds = INITIALIZATION_WORK_SECONDS if initialization else CRYPTO_WORK_SECONDS
            self.work_deadline = time.monotonic() + work_seconds - max(0, now - started)
        self.diagnostics = report_path.with_name("diagnostics.txt")
        self.phase_diagnostics = report_path.with_name("phase-diagnostics.txt")
        self.process_env = process_env if process_env is not None else {name: env[name] for name in (
            "HOME", "PATH", "TMPDIR", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "DEVELOPER_DIR",
            "CI", "COREPACK_ENABLE_DOWNLOAD_PROMPT", "RBENV_VERSION",
            "EXPO_NO_DOTENV", "EXPO_NO_GIT_STATUS", "EXPO_OFFLINE",
        ) if name in env}
        self.device_name = device_name
        self.bundle_id = CRYPTO_BUNDLE_ID if crypto else bundle_id
        self.required_stages = CRYPTO_REQUIRED if crypto else REQUIRED_STAGES
        if initialization:
            self.bundle_id = INITIALIZATION_BUNDLE_ID
            self.required_stages = INITIALIZATION_REQUIRED
        if hibp_only:
            self.required_stages = tuple(stage for stage in self.required_stages
                                         if stage not in CRYPTO_PHASES or stage == "hibp")
        self.device_set = scratch / "simulators"
        self.creation_attempted = False
        self.device = None
        self.pid = None
        self.installed = None
        self.context = CiContext.read(env)
        self.report = self.context.report("initialization" if initialization else "crypto-synthetic" if crypto else "standard",
                                          hibp_only=hibp_only)
        self.stages = self.report["stages"]
        self.evidence = self.report["evidence"]

    def checkpoint(self):
        states = [self.stages[name]["verdict"] for name in self.required_stages]
        self.report["verdict"] = (
            "FAIL" if "FAIL" in states else
            "INCONCLUSIVE" if "INCONCLUSIVE" in states else
            "PASS" if self.report["complete"] and all(state == "PASS" for state in states) else
            "NOT_RUN"
        )
        write_report(self.report_path, self.report)

    @contextmanager
    def stage(self, name, *, continue_on_error=False):
        self.stages[name] = {"verdict": "NOT_RUN", "code": "stage-incomplete"}
        self.checkpoint()
        try:
            yield
        except Interrupted:
            self.stages[name]["code"] = "interrupted"
            raise
        except StageError as error:
            self.stages[name] = error.record
            if not continue_on_error:
                raise
        except (OSError, ValueError, TypeError, KeyError, AttributeError, plistlib.InvalidFileException):
            append_diagnostic(self.diagnostics, name, traceback.format_exc().encode(errors="replace"))
            verdict = ("FAIL" if name in ("cleanup", "stop", "hibpFixtureStop", "applicationServicesStop")
                       else self.stages[name]["verdict"])
            self.stages[name] = {"verdict": verdict, "code": "evidence-unavailable"}
            if not continue_on_error:
                raise StageError("evidence-unavailable", verdict=verdict) from None
        except Exception:
            append_diagnostic(self.diagnostics, name, traceback.format_exc().encode(errors="replace"))
            raise
        else:
            self.stages[name] = {"verdict": "PASS"}
        finally:
            self.checkpoint()

    def call(self, *args, code, cwd=MOBILE, timeout=30, output=None, capture=False,
             allowed=(0,), merge_output=False, timeout_code="command-timeout", env=None, budget=True):
        track = ((self.initialization and budget and timeout >= 30)
                 or self.stages.get("dependencies", {}).get("code") == "stage-incomplete")
        limited = budget and self.work_deadline is not None
        if limited:
            remaining = self.work_deadline - time.monotonic()
            require(remaining > 0, WORK_BUDGET, verdict="INCONCLUSIVE")
            limited = remaining < timeout
            timeout = min(timeout, remaining)
        command = None
        if track:
            command = {"operation": code, "family": Path(args[0]).name, "timeoutSeconds": round(timeout, 2)}
            self.evidence["activeCommand"] = command
            self.checkpoint()
        started = time.perf_counter() if command is not None else None
        try:
            result = self.command(args, cwd=cwd, timeout=timeout, output=output, capture=capture,
                                  merge_output=merge_output, env=self.process_env if env is None else env,
                                  diagnostics=self.diagnostics)
        except subprocess.TimeoutExpired:
            error = StageError(WORK_BUDGET, verdict="INCONCLUSIVE") if limited else StageError(timeout_code)
            if command is not None:
                command.update(elapsedSeconds=round(time.perf_counter() - started, 2), outcome="timeout")
                error.record["command"] = command
                append_diagnostic(self.diagnostics, "qualification command timeout", json.dumps(command).encode())
            raise error from None
        except OSError as failure:
            append_diagnostic(self.diagnostics, code, traceback.format_exc().encode(errors="replace"))
            error = StageError("command-unavailable", verdict="NOT_RUN")
            executable = Path(args[0]).name
            families = ("xcrun", "xcodebuild", "node", "corepack", "pnpm", "pod", "ruby", "bash", "ps",
                        "sw_vers", "uname", "lsof", "python3")
            family = executable if executable in families else "other"
            error.record["command"] = {"family": family, "operation": code,
                                       "errno": failure.errno if type(failure.errno) is int else None}
            raise error from None
        if command is not None:
            command.update(elapsedSeconds=round(time.perf_counter() - started, 2),
                           outcome="exited", exitCode=result.exit_code)
            self.checkpoint()
        if result.exit_code not in allowed:
            raise StageError(code, exit_code=result.exit_code)
        return result

    def sim_command(self, *args):
        return ("xcrun", "simctl", "--set", str(self.device_set), *args)

    def sim(self, *args, **kwargs):
        return self.call(*self.sim_command(*args), **kwargs)

    def verify_toolchain(self, *, require_hosted=True):
        if require_hosted:
            self.context.verify_runner()
        forbidden = {
            "BUNNY_IOS_HTTPS_QUALIFICATION", "BUNNY_HTTPS_URLSESSION_QUALIFICATION", "XCODE_XCCONFIG_FILE", "ENTRY_FILE",
            "EXTRA_PACKAGER_ARGS", "BUNDLE_COMMAND", "SKIP_BUNDLING",
        }
        require(not any(name in forbidden or name.startswith(("EXPO_PUBLIC_", "SIMCTL_CHILD_"))
                        for name in self.env), "runtime-environment-overrides")
        require(self.env.get("EXPO_NO_DOTENV") == "1" and self.env.get("EXPO_OFFLINE") == "1",
                "runtime-environment-overrides")
        if self.crypto or self.initialization:
            require("BUNNY_IOS_INITIALIZATION" not in self.env and not any(name.startswith("BUNNY_CRYPTO_") or name in ("NODE_OPTIONS", "NODE_PATH", "BASH_ENV", "ENV")
                            for name in self.env), "crypto-environment-overrides")

        def output(*args):
            return self.call(*args, code="toolchain-command-failed", capture=True).output

        require(output("uname", "-m") == "arm64"
                and output("xcodebuild", "-version") == f"Xcode {XCODE_VERSION}\nBuild version {XCODE_BUILD}"
                and output("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version") == SDK_VERSION
                and output("node", "--version") == f"v{NODE_VERSION}", "toolchain-mismatch")
        macos = output("sw_vers", "-productVersion")
        macos_build = output("sw_vers", "-buildVersion")
        sdk_build = output("xcrun", "--sdk", "iphonesimulator", "--show-sdk-build-version")
        require(re.fullmatch(r"26\.[0-9]{1,2}(?:\.[0-9]{1,2})?", macos)
                and re.fullmatch(BUILD_NUMBER, macos_build)
                and sdk_build == SDK_BUILD, "toolchain-mismatch")
        require(process_path(os.getpid()) is not None, "process-probe-unavailable", verdict="NOT_RUN")
        self.evidence["toolchain"] = {
            "architecture": "arm64", "macOS": macos, "macOSBuild": macos_build,
            "xcode": XCODE_VERSION, "xcodeBuild": XCODE_BUILD, "sdk": SDK_VERSION, "sdkBuild": sdk_build,
            "node": NODE_VERSION,
        }

    def find_runtime(self):
        def inventory(kind):
            return json.loads(self.call("xcrun", "simctl", "list", kind, "--json",
                                        code="simulator-inventory-failed", timeout=90,
                                        timeout_code="simulator-inventory-timeout", capture=True).output)[kind]

        runtime = next((row for row in inventory("runtimes") if row["identifier"] == RUNTIME
                        and row.get("isAvailable") is True), None)
        require(runtime and runtime["version"] == "26.5", "runtime-unavailable")
        require(any(row["identifier"] == DEVICE_TYPE for row in inventory("devicetypes")),
                "device-type-unavailable")
        supported = runtime.get("supportedDeviceTypes")
        if supported is not None:
            require(any(row["identifier"] == DEVICE_TYPE for row in supported), "device-type-unavailable")
        build = runtime.get("buildversion", "")
        require(re.fullmatch(BUILD_NUMBER, build), "runtime-build-unavailable", verdict="NOT_RUN")
        self.evidence["simulator"] = {"model": "iPhone 17", "iOS": "26.5", "iOSBuild": build}

    def prepare_simulator(self):
        with self.stage("toolchain"):
            self.verify_toolchain()
            ruby = self.call("ruby", "-e", "print RUBY_VERSION",
                             code="ruby-version-unavailable", capture=True).output
            require(ruby == RUBY_VERSION, "ruby-version-mismatch")
            self.evidence["toolchain"]["ruby"] = ruby
            pods = self.call("pod", "--version", code="pods-version-unavailable", capture=True).output
            require(pods == COCOAPODS_VERSION, "cocoapods-version-mismatch")
            self.evidence["toolchain"]["cocoaPods"] = pods
        with self.stage("simulatorAvailability"):
            self.find_runtime()
        with self.stage("simulatorPreparation"):
            self.boot()

    def prepare_pnpm(self):
        if not self.initialization:
            self.call("corepack", "enable", code="corepack-failed")
        elif shutil.which("pnpm", path=self.process_env.get("PATH", os.defpath)) is None:
            shims = self.scratch / "package-manager"
            shims.mkdir()
            self.call("corepack", "enable", "--install-directory", str(shims), "pnpm",
                      code="corepack-failed")
            self.process_env["PATH"] = str(shims) + os.pathsep + self.process_env.get("PATH", os.defpath)
        version = self.call("pnpm", "--version", code="pnpm-unavailable", capture=True, timeout=90)
        require(version.output == PNPM_VERSION, "toolchain-mismatch")
        self.evidence["toolchain"]["pnpm"] = PNPM_VERSION

    def preparation_prisma_config(self):
        api = MOBILE.parent / "api"
        config = self.scratch / "prisma.config.mjs"
        config.write_text(
            f"export default {{ schema: {json.dumps(str(api / 'prisma/schema.prisma'))}, "
            f"migrations: {{ path: {json.dumps(str(api / 'prisma/migrations'))} }}, "
            "datasource: { url: process.env.DATABASE_URL } };\n"
        )
        return config

    def prepare_and_build(self, fixtures=None):
        scratch = self.scratch
        inspector = "scripts/ios/inspect-ios-standard.py"
        ios = MOBILE / "ios"
        pod_settings = scratch / "pod-settings.json"
        derived = scratch / "DerivedData"
        source_map = scratch / "bundle.map"
        with self.stage("dependencies"):
            self.prepare_pnpm()
            self.evidence["workspaceLockSha256"] = digest(MOBILE.parents[1] / "pnpm-lock.yaml")
            self.call("pnpm", "install", "--frozen-lockfile", cwd=MOBILE.parents[1],
                      code="dependency-install-failed", timeout=360)
            api_dependencies = ("--filter", "@bunny-talks/api^...") if self.initialization else ()
            self.call("pnpm", "--filter", "@bunny-talks/mobile^...", *api_dependencies, "run", "--if-present", "build",
                      cwd=MOBILE.parents[1], code="package-build-failed", timeout=180)
            self.call("bash", "scripts/ios/preflight-ios-standard.sh",
                      code="standard-preflight-failed", timeout=120)
        if self.initialization:
            api = MOBILE.parent / "api"
            with self.stage("applicationServices"):
                prisma_config = self.preparation_prisma_config()
                self.call("pnpm", "exec", "prisma", "generate", "--config", str(prisma_config),
                          cwd=api, code="prisma-client-generation", timeout=90)
                self.call("pnpm", "build", cwd=api, code="api-build-failed", timeout=180)
                binaries = fixtures.enter_context(self.initialization_postgres())
                self.initialization_ca = fixtures.enter_context(self.initialization_services(binaries, prisma_config))
        with self.stage("project"):
            profile_option = (("--initialization",) if self.initialization else
                              ("--crypto-synthetic",) if self.crypto else ())
            self.call("pnpm", "exec", "expo", "prebuild", "--platform", "ios", "--no-install", "--no-clean",
                      code="expo-prebuild-failed", timeout=180, env=self.crypto_build_env())
            self.call("python3", "-IB", inspector, "generated", *profile_option, code="generated-project-rejected")
            self.call("pod", "install", cwd=ios, code="pods-install-failed", timeout=600,
                      env=self.crypto_build_env())
            self.call("xcodebuild", "-project", "Pods/Pods.xcodeproj", "-target", "ApplicationHttps",
                      "-target", "ExpoSQLite", "-configuration", "Release", "-sdk", "iphonesimulator",
                      "-showBuildSettings", "-json", cwd=ios, output=pod_settings, timeout=120,
                      code="pod-settings-unavailable")
            resolution = self.call("python3", "-IB", inspector, "pods", str(pod_settings), *profile_option,
                                   code="pod-settings-rejected", capture=True)
            lock_hash = json.loads(resolution.output).get("podfileLockSha256", "")
            require(re.fullmatch(SHA256, lock_hash), "pod-resolution-unavailable", verdict="NOT_RUN")
            self.evidence["podfileLockSha256"] = lock_hash
        try:
            with self.stage("build"):
                result = self.compile_release(ios, scratch)
                self.evidence["xcodeExitCode"] = result.exit_code
        except StageError:
            if self.crypto and (scratch / "build.xcresult").is_dir():
                try:
                    self.call("xcrun", "xcresulttool", "get", "build-results", "--path", str(scratch / "build.xcresult"),
                              output=scratch / "xcode-build-results.json", timeout=15, budget=False,
                              code="xcode-build-results-unavailable")
                except StageError:
                    pass
            raise
        with self.stage("staticInspection"):
            apps = list((derived / "Build/Products/Release-iphonesimulator").glob("*.app"))
            require(len(apps) == 1, "built-app-missing-or-ambiguous")
            app = apps[0]
            built = self.app_hashes(app)
            report = (self.report_path.parent if self.crypto or self.initialization else scratch) / "release.json"
            result = self.call("python3", "-IB", inspector, "release", str(derived), str(source_map),
                               str(pod_settings), *profile_option,
                               output=report, timeout=120,
                               allowed=(0, 1), code="inspection-command-failed")
            static = read_json(report)
            verdict = static["verdict"]
            if verdict in ("FAIL", "NOT_RUN"):
                code = "static-inspection-rejected" if verdict == "FAIL" else "static-inspection-unavailable"
                error = StageError(code, verdict=verdict)
                # The inspector emits fixed reason codes in both profiles.
                reason = static.get("reason")
                if isinstance(reason, str):
                    error.record["reason"] = reason
                raise error
            require(result.exit_code == 0 and static["verdict"] == "PASS", "static-inspection-unavailable",
                    verdict="NOT_RUN")
            require(all(static.get(key) == value for key, value in built.items()), "inspected-app-mismatch")
            release_config = {"configuration": "Release", "platform": "IOSSIMULATOR",
                              "architecture": "arm64", "minimumOS": "16.4"}
            require(all(static.get(key) == value for key, value in release_config.items()),
                    "static-inspection-unavailable", verdict="NOT_RUN")
            lock_hash = static.get("podfileLockSha256", "")
            link_map_hash = static.get("linkMapSha256", "")
            require(re.fullmatch(SHA256, lock_hash) and re.fullmatch(SHA256, link_map_hash),
                    "static-inspection-unavailable", verdict="NOT_RUN")
            require(lock_hash == self.evidence["podfileLockSha256"], "pod-resolution-changed")
            self.evidence["linkMapSha256"] = link_map_hash
            self.evidence["inspectedApp"] = built
            self.evidence["release"] = {
                **release_config, "jsEngine": "Hermes", "signing": "ad-hoc" if self.crypto or self.initialization else "disabled",
            }
            if self.crypto or self.initialization:
                self.evidence["argon2"] = static["argon2"]
        return app

    def crypto_build_env(self):
        if self.initialization:
            return {**self.process_env, "BUNNY_CRYPTO_QUALIFICATION": "initialization",
                    "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION": "initialization", "BUNNY_IOS_INITIALIZATION": "1"}
        if self.crypto:
            return {**self.process_env, "BUNNY_CRYPTO_QUALIFICATION": "synthetic",
                    "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION": "synthetic"}
        return None

    def compile_release(self, ios, output, *, verbose=False, dry_run=False):
        env = self.crypto_build_env()
        if env is not None:
            env["ENTRY_FILE"] = str(MOBILE / (INITIALIZATION_ENTRY if self.initialization else CRYPTO_ENTRY))
        signing = ("CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-") if self.crypto or self.initialization else ("CODE_SIGNING_ALLOWED=NO",)
        return self.call(
            "xcodebuild", "-dry-run" if dry_run else "build",
            "-workspace", "BunnyTalks.xcworkspace", "-scheme", EXECUTABLE,
            "-configuration", "Release", "-sdk", "iphonesimulator", "-destination",
            "generic/platform=iOS Simulator",
            "-derivedDataPath", str(output / "DerivedData"), "ARCHS=arm64",
            *signing, "-resultBundlePath", str(output / "build.xcresult"),
            f"SOURCEMAP_FILE={output / 'bundle.map'}", "LD_GENERATE_MAP_FILE=YES",
            "LD_MAP_FILE_PATH=$(TARGET_TEMP_DIR)/$(TARGET_NAME)-LinkMap-$(CURRENT_ARCH).txt",
            *(("-verbose",) if verbose else ()),
            cwd=ios, output=output / "xcodebuild.log", merge_output=True, env=env,
            timeout=180 if dry_run else 1500, code="xcodebuild-failed",
        )

    def app_hashes(self, app):
        require(app.is_dir() and not app.is_symlink(), "app-missing")
        with (app / "Info.plist").open("rb") as handle:
            info = plistlib.load(handle)
        require(info.get("CFBundleIdentifier") == self.bundle_id, "bundle-id-mismatch")
        executable = app / EXECUTABLE
        bundle = app / "main.jsbundle"
        require(info.get("CFBundleExecutable") == EXECUTABLE and executable.is_file()
                and not executable.is_symlink(), "app-executable-invalid")
        require(bundle.is_file() and not bundle.is_symlink(), "hermes-bundle-missing")
        hashes = {"bundleId": self.bundle_id, "executableSha256": digest(executable),
                  "hermesBundleSha256": digest(bundle)}
        if self.initialization:
            hashes["infoPlistSha256"] = digest(app / "Info.plist")
        return hashes

    def devices(self, *, timeout=90):
        output = self.sim("list", "devices", "--json", code="device-list-failed",
                          timeout=timeout,
                          timeout_code="simulator-inventory-timeout", capture=True).output
        result = json.loads(output)["devices"]
        return [row for devices in result.values() for row in devices]

    def boot(self):
        self.device_set.mkdir(mode=0o700)
        require(self.devices() == [], "device-set-not-empty")
        # Cleanup can recover a created device even if the create command never returns its UUID.
        self.creation_attempted = True
        device = self.sim("create", self.device_name, DEVICE_TYPE, RUNTIME, timeout=60,
                          code="simulator-create-failed", timeout_code="simulator-create-timeout",
                          capture=True).output
        require(re.fullmatch(UUID, device), "simulator-uuid-unavailable")
        self.device = device
        self.evidence["simulatorCreated"] = True
        boot = self.sim("boot", device, code="simulator-boot-failed",
                        timeout_code="simulator-boot-timeout", timeout=60)
        self.evidence["simulatorBootExitCode"] = boot.exit_code
        readiness = self.sim("bootstatus", device, "-b", code="simulator-bootstatus-failed",
                             timeout_code="simulator-bootstatus-timeout", timeout=180)
        self.evidence["simulatorBootstatusExitCode"] = readiness.exit_code
        state = next((row.get("state") for row in self.devices() if row["udid"] == device), None)
        self.evidence["simulatorState"] = simulator_state(state)
        require(state == "Booted", "simulator-boot-incomplete")
        self.evidence["simulatorBooted"] = True

    def screen(self, observer):
        screenshot = self.scratch / "screen.png"
        try:
            self.sim("io", self.device, "screenshot", str(screenshot), code="screenshot-unavailable",
                     timeout_code="screenshot-timeout")
            result = self.call(str(observer), str(screenshot),
                               capture=True, code="ocr-unavailable", timeout_code="ocr-timeout")
            require(result.output in ("MATCH", "NO_MATCH"), "ocr-output-invalid")
            return result.output == "MATCH"
        finally:
            screenshot.unlink(missing_ok=True)

    def launch_pid(self, *launch_args):
        result = self.sim("launch", self.device, self.bundle_id, *launch_args, code="launch-refused", capture=True)
        pattern = re.escape(self.bundle_id) + r": ([1-9][0-9]{0,8})"
        match = re.fullmatch(pattern, result.output)
        require(len(re.findall(r"^" + pattern + r"$", result.output, flags=re.M)) <= 1,
                "launch-pid-ambiguous", verdict="NOT_RUN")
        require(match, "launch-pid-unavailable", verdict="NOT_RUN")
        return int(match[1])

    def process_status(self, *, budget=True):
        process = self.call("/bin/ps", "-p", str(self.pid), "-o", "state=",
                            code="process-query-failed", allowed=(0, 1), capture=True, timeout=5, budget=budget)
        if process.exit_code == 1 and not process.output:
            return "absent"
        state = process.output
        require(process.exit_code == 0 and re.fullmatch(r"[A-Za-z<>+\-]{1,12}", state),
                "process-identity-unavailable", verdict="NOT_RUN")
        if state.startswith("Z") or "E" in state:
            return "absent"
        path = process_path(self.pid)
        if path is None:
            return "unconfirmed"
        return "matching" if path == self.installed / EXECUTABLE else "wrong-executable"

    def process_running(self, *, explicit_identity=False, budget=True):
        state = self.process_status(budget=budget)
        if explicit_identity:
            require(state != "wrong-executable", "installed-process-mismatch")
        require(state in ("matching", "absent"),
                "process-identity-unavailable", verdict="NOT_RUN")
        return state == "matching"

    def crash_signal(self):
        # An Apple .ips report can arrive late. Only a correlated fatal report proves a crash.
        directories = (Path.home() / "Library/Logs/DiagnosticReports",
                       self.device_set / self.device / "data/Library/Logs/CrashReporter")
        for directory in directories:
            for path in directory.glob(f"{EXECUTABLE}*.ips"):
                try:
                    if not path.is_file() or path.stat().st_size > 2 * 1024 * 1024:
                        continue
                    with path.open("rb") as handle:
                        header = json.loads(handle.readline())
                        report = json.load(handle)
                    if (str(header.get("bug_type")) != "309" or report.get("pid") != self.pid
                            or report.get("bundleInfo", {}).get("CFBundleIdentifier") != self.bundle_id
                            or report.get("isNonFatal") is True
                            or Path(report["procPath"]).resolve() != self.installed / EXECUTABLE):
                        continue
                    value = report.get("exception", {}).get("signal")
                    # Preserve native crash details without copying the machine inventory.
                    details = {key: report[key] for key in (
                        "exception", "termination", "asi", "lastExceptionBacktrace", "faultingThread", "threads",
                    ) if key in report}
                    append_diagnostic(self.diagnostics, "correlated crash", json.dumps(details, indent=2).encode())
                    return value if value in ("SIGABRT", "SIGBUS", "SIGILL", "SIGKILL",
                                               "SIGSEGV", "SIGTRAP") else "other"
                except (OSError, ValueError, TypeError, KeyError, AttributeError):
                    continue
        return None

    def check_alive(self, *, explicit_identity=False):
        if self.process_running(explicit_identity=explicit_identity):
            return
        for attempt in range(3):
            if attempt:
                time.sleep(1)
            crash_signal = self.crash_signal()
            if crash_signal is not None:
                self.evidence["crashSignal"] = crash_signal
                raise StageError("correlated-crash")
        raise StageError("process-exited-unexpectedly")

    def observe(self, app, fixture=None):
        baseline_error = None
        observer = self.scratch / "observe-screen"
        if not self.crypto:
            try:
                self.call("xcrun", "swiftc", "scripts/ios/observe-ios-standard-screen.swift", "-o", str(observer),
                          timeout=60, code="ocr-compile-failed", timeout_code="ocr-compile-timeout")
                require(not self.screen(observer), "negative-render-control-matched", verdict="NOT_RUN")
            except StageError as error:
                baseline_error = error
        with self.stage("installation"):
            self.sim("install", self.device, str(app), code="installation-refused", timeout=90)
        with self.stage("installedExecutable"):
            location = self.sim("get_app_container", self.device, self.bundle_id, "app",
                                code="installed-app-unavailable", capture=True).output
            self.installed = Path(location).resolve()
            require(Path(location).is_absolute()
                    and self.installed.is_relative_to(self.device_set.resolve() / self.device),
                    "installed-container-mismatch")
            installed = self.app_hashes(self.installed)
            require(installed == self.evidence["inspectedApp"], "installed-app-mismatch")
            self.evidence["installedApp"] = installed

        if self.crypto:
            self.observe_crypto(fixture)
            return
        self.evidence["renderingMethod"] = "simulator-screenshot-vision-ocr-product-witness"
        self.evidence["renderingWitness"] = "Bunny Talks"
        self.evidence["negativeRenderControl"] = baseline_error is None

        with self.stage("launch"):
            self.pid = self.launch_pid()
            self.evidence["launchPid"] = self.pid

        with self.stage("processStability"):
            started = time.monotonic()
            while True:
                self.check_alive()
                if time.monotonic() - started >= STABILITY_SECONDS:
                    break
                time.sleep(1)
            with self.stage("reactNativeRendering", continue_on_error=True):
                try:
                    if baseline_error is not None:
                        raise baseline_error
                    require(self.screen(observer), "screen-markers-missing", verdict="NOT_RUN")
                except StageError as error:
                    if error.record["verdict"] == "FAIL":
                        error.record["verdict"] = "NOT_RUN"
                    raise
            self.check_alive()
            self.evidence["stabilityWindowSeconds"] = STABILITY_SECONDS

    def qualification_certificates(self, temporary, name):
        certs = Path(temporary) / "certificates"
        env = self.process_env.copy()
        version = self.call("openssl", "version", code="openssl-unavailable", capture=True).output
        if not version.startswith("OpenSSL 3."):
            prefix = self.call("brew", "--prefix", "openssl@3",
                               code="openssl-unavailable", capture=True).output
            env["PATH"] = str(Path(prefix) / "bin") + os.pathsep + env["PATH"]
            version = self.call("openssl", "version", code="openssl-unavailable",
                                capture=True, env=env).output
        require(version.startswith("OpenSSL 3."), "openssl-version-mismatch")
        self.call("bash", "qualification/https/certificates.sh", str(certs), env=env,
                  timeout=60, code=f"{name}-fixture-certificates")
        self.call("openssl", "verify", "-CAfile", str(certs / "ca.pem"),
                  "-verify_hostname", "localhost", str(certs / "server.pem"),
                  env=env, code=f"{name}-fixture-hostname")
        return certs

    @contextmanager
    def password_range_fixture(self):
        log = self.scratch / "hibp-fixture.log"
        with tempfile.TemporaryDirectory(prefix="bunny-hibp-", dir="/tmp") as temporary:
            certs = self.qualification_certificates(temporary, "hibp")
            env = self.process_env.copy()
            env.update(BUNNY_HTTPS_STANDARD_JSON="1", BUNNY_HTTPS_PASSWORD_RANGE="1",
                       FIXTURE_PORT="29443", FIXTURE_HOST="127.0.0.1")
            deadline = time.monotonic() + 30
            with log.open("wb") as output:
                fixture = subprocess.Popen(("node", "--experimental-strip-types",
                                            str(MOBILE / "qualification/https/server.ts"), str(certs)),
                                           env=env, stdout=output, stderr=subprocess.STDOUT,
                                           start_new_session=True)
            previous = None
            try:
                while (remaining := deadline - time.monotonic()) > 0:
                    try:
                        snapshot = password_range_snapshot(fixture, timeout=remaining)
                    except ConnectionRefusedError:
                        time.sleep(max(0, min(0.1, deadline - time.monotonic())))
                    else:
                        if time.monotonic() < deadline:
                            break
                else:
                    raise StageError("hibp-fixture-unavailable", verdict="NOT_RUN")
                require(snapshot == EMPTY_RECEIVER, "hibp-fixture-contaminated")
                self.sim("keychain", self.device, "add-root-cert", str(certs / "ca.pem"),
                         code="hibp-fixture-ca-install")
                yield fixture
            except BaseException as error:
                previous = error
                raise
            finally:
                try:
                    require(stop_runtime_log(fixture), "hibp-fixture-stop-timeout")
                except (OSError, StageError, subprocess.SubprocessError) as error:
                    if previous is None:
                        raise
                    if isinstance(previous, StageError) and isinstance(error, StageError):
                        previous.record["fixtureCleanup"] = error.record
                    append_diagnostic(self.diagnostics, "HIBP fixture cleanup",
                                      traceback.format_exc().encode(errors="replace"))
                finally:
                    append_diagnostic(self.phase_diagnostics, "HIBP fixture process",
                                      f"Exit status: {fixture.returncode}\n".encode())

    def observe_crypto(self, fixture):
        phases = self.evidence["phases"] = {}
        for phase in self.crypto_phases:
            predecessor = COLD_PREDECESSORS.get(phase)
            prerequisite = predecessor or ("reopen" if phase == "background" else None)
            if prerequisite and self.stages[prerequisite]["verdict"] != "PASS":
                continue
            with self.stage(phase, continue_on_error=True):
                if phase == "hibp":
                    require(password_range_snapshot(fixture) == EMPTY_RECEIVER, "hibp-fixture-contaminated")
                    try:
                        self.read_crypto_phase(phase, phases)
                    finally:
                        with self.stage("hibpWire", continue_on_error=True):
                            time.sleep(0.6)
                            snapshot_requested_at = time.time_ns() // 1_000_000
                            snapshot = password_range_snapshot(fixture)
                            timings = phases.get(phase, {}).get("fixtureTimings", {})
                            wire, verdict, code = password_range_wire(snapshot, timings)
                            wire["snapshotRequestedAtMs"] = snapshot_requested_at
                            self.evidence["hibpWire"] = wire
                            # Keep the synthetic receiver trace alongside the native oversize witness on success too.
                            events = [{key: row.get(key) for key in (
                                "path", "destination", "connectionId", "passwordRangeRequest", "startedAtMs",
                                "responseStarted", "responseStatus", "headersSent", "finished", "closed",
                                "fixtureCut", "configuredFraming", "passwordRangeBytesOffered",
                            )} for row in snapshot["events"][:64]]
                            connections = [{key: row.get(key) for key in (
                                "id", "destination", "tls", "closedAtMs",
                            )} for row in snapshot["connections"][:64]]
                            append_diagnostic(self.phase_diagnostics, "HIBP receiver",
                                              json.dumps({"events": events, "connections": connections,
                                                          "overflow": snapshot["overflow"]}).encode(),
                                              limit=2 * 1024 * 1024, half=64 * 1024)
                            require(verdict == "PASS", code, verdict=verdict)
                else:
                    self.read_crypto_phase(phase, phases)
                if predecessor:
                    require(self.pid != phases[predecessor]["pid"], "crypto-reopen-pid-not-distinct",
                            verdict="INCONCLUSIVE")
                if phase in ("reopen", "background"):
                    require(phases[phase]["keychainGroup"] == phases["vault"]["keychainGroup"],
                            "crypto-reopen-keychain-group-changed")
            if self.pid is not None:
                with self.stage("stop"):
                    self.stop()
                    self.pid = None
            if self.stages[phase].get("code") in (LOG_UNAVAILABLE, WORK_BUDGET, "crypto-bench-unavailable"):
                break

    def read_crypto_phase(self, phase, phases):
        log = self.scratch / f"{phase}.log"
        reader = start_runtime_log(self, log, CRYPTO_MARKER)
        lifecycle = []
        prior_observation = any("verdict" in row or row.get("markerObserved") for row in phases.values())

        def record_pid():
            phases[phase] = {"pid": self.pid}
            self.checkpoint()

        def drive_background(lines):
            if not lifecycle and any(CRYPTO_MARKER + "LIFECYCLE ready" in line for line in lines):
                self.sim("launch", self.device, "com.apple.Preferences",
                         code="background-settings-launch")
                lifecycle.append("settings")
            elif lifecycle == ["settings"] and any(
                    CRYPTO_MARKER + "LIFECYCLE background" in line for line in lines):
                require(self.launch_pid() == self.pid, "background-pid-changed", verdict="INCONCLUSIVE")
                lifecycle.append("application")

        try:
            lines, error = collect_runtime_log(
                self, reader, log, CRYPTO_MARKER, "-BunnyCryptoPhase", phase,
                on_progress=drive_background if phase == "background" else None, on_launch=record_pid)
            if error:
                phases[phase]["markerObserved"] = bool(lines)
                code = error.record["code"]
                if code == "log-reader-exited" or (code == PHASE_TIMEOUT and not lines and not prior_observation):
                    raise StageError(LOG_UNAVAILABLE, verdict="INCONCLUSIVE",
                                     exit_code=error.record.get("exitCode"))
                if code == PHASE_TIMEOUT:
                    raise StageError(PHASE_TIMEOUT, verdict="INCONCLUSIVE")
                raise error
            result = crypto_phase_result(lines, phase)
            phases[phase] = {"pid": self.pid, **result}
            require(result["verdict"] == "PASS", "crypto-phase-observation", verdict=result["verdict"])
            if phase == "background":
                require(lifecycle == ["settings", "application"], "background-transition-unobserved",
                        verdict="INCONCLUSIVE")
                phases[phase]["samePidAfterBackground"] = True
        finally:
            phase_error = sys.exception()
            try:
                require(stop_runtime_log(reader), "crypto-log-reader-stop-timeout")
            except (OSError, StageError, subprocess.SubprocessError) as error:
                if phase_error is None:
                    raise
                if isinstance(phase_error, StageError) and isinstance(error, StageError):
                    phase_error.record["logReaderCleanup"] = error.record
                append_diagnostic(self.diagnostics, "crypto log reader cleanup",
                                  traceback.format_exc().encode(errors="replace"))
            if phase_error is not None and self.pid is not None:
                native_log = self.scratch / f"{phase}-native.log"
                try:
                    self.sim("spawn", self.device, "log", "show", "--last", "4m", "--style", "compact",
                             "--info", "--predicate", f"processIdentifier == {self.pid}",
                             code="phase-native-log-unavailable", timeout=10, output=native_log, budget=False)
                except StageError as error:
                    phases[phase]["nativeLog"] = error.record

    @contextmanager
    def initialization_cleanup(self, name):
        primary = sys.exception()
        try:
            yield
        except (OSError, StageError, subprocess.SubprocessError) as error:
            if primary is None:
                raise
            if isinstance(primary, StageError) and isinstance(error, StageError):
                primary.record[name] = error.record
            append_diagnostic(self.diagnostics, name, traceback.format_exc().encode(errors="replace"))

    @contextmanager
    def initialization_postgres(self):
        image = self.scratch / "postgres.dmg"
        mount = self.scratch / "postgres-distribution"
        url = "https://github.com/PostgresApp/PostgresApp/releases/download/v2.9.7/Postgres-2.9.7-18.dmg"
        self.call("curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
                  "--output", str(image), url, timeout=120, code="postgres-distribution-unavailable")
        require(image.stat().st_size == POSTGRES_DMG_SIZE, "postgres-distribution-size-mismatch")
        require(digest(image) == POSTGRES_DMG_SHA256, "postgres-distribution-digest-mismatch")
        self.evidence["postgresDistributionSha256"] = POSTGRES_DMG_SHA256
        mount.mkdir()
        device = None
        try:
            self.call("hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint", str(mount),
                      str(image), timeout=45, code="postgres-distribution-mount-failed")
            require(mount.is_mount(), "postgres-distribution-not-mounted")
            device = mount.stat().st_dev
            binaries = mount / "Postgres.app/Contents/Versions/18/bin"
            self.call("xcrun", "lipo", str(binaries / "postgres"), "-verify_arch", "arm64",
                      code="postgres-architecture-mismatch")
            yield binaries
        finally:
            with self.initialization_cleanup("postgresDistributionCleanup"):
                if mount.is_mount():
                    device = mount.stat().st_dev if device is None else device
                    for attempt in range(2):
                        require(mount.stat().st_dev == device, "postgres-distribution-device-changed")
                        try:
                            self.call("hdiutil", "detach", str(mount), timeout=20, budget=False,
                                      code="postgres-distribution-detach-failed")
                            break
                        except StageError as error:
                            if attempt or error.record.get("exitCode") != errno.EBUSY:
                                raise
                            with self.initialization_cleanup("postgresOpenFiles"):
                                files = self.call("lsof", "+f", "--", str(mount), allowed=(0, 1),
                                                  capture=True, timeout=5, budget=False, code="postgres-open-files")
                                append_diagnostic(self.diagnostics, "PostgreSQL volume open files", files.output.encode())
                            if not mount.is_mount():
                                break
                    require(not mount.is_mount(), "postgres-distribution-still-mounted")

    @contextmanager
    def initialization_services(self, pg_bin, prisma_config):
        api = MOBILE.parent / "api"
        require(pg_bin.is_absolute() and pg_bin.is_dir(), "postgres-bin-unavailable", verdict="NOT_RUN")
        for port in (15433, 2465, 8025, 30443, 30444, 30445):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                try:
                    probe.bind(("127.0.0.1", port))
                    probe.listen(1)
                except OSError as cause:
                    if cause.errno != errno.EADDRINUSE:
                        raise
                    error = StageError("initialization-port-in-use", verdict="NOT_RUN")
                    error.record["port"] = port
                    raise error from cause
        lib_env = self.process_env.copy()
        for name in ("initdb", "pg_ctl", "psql", "postgres"):
            version = self.call(str(pg_bin / name), "--version", code="postgres-tool-unavailable",
                                capture=True, env=lib_env).output
            require(re.search(r"\b18\.7(?:\s|$)", version), "postgres-version-mismatch")
        self.evidence["postgres"] = {"version": "18.7", "executableSha256": digest(pg_bin / "postgres")}
        data = self.scratch / "pgdata"
        pg_log = self.scratch / "postgres.log"
        admin, dev, test = (secrets.token_hex(24) for _ in range(3))
        password_file = self.scratch / "postgres.password"
        password_file.write_text(admin + "\n")
        env = {**lib_env, "PGPASSWORD": admin, "POSTGRES_PASSWORD": admin,
               "BUNNY_DEV_PASSWORD": dev, "BUNNY_TEST_PASSWORD": test}
        self.call(str(pg_bin / "initdb"), "-D", str(data), "-U", "bunny_admin", "--auth=scram-sha-256",
                  "--pwfile", str(password_file), "--locale=C", "--encoding=UTF8",
                  code="postgres-init-failed", timeout=60, env=env)
        password_file.unlink()
        pg_ctl = str(pg_bin / "pg_ctl")
        psql = str(pg_bin / "psql")
        admin_sql = (psql, "-XAtw", "-h", "127.0.0.1", "-p", "15433", "-U", "bunny_admin",
                     "-d", "postgres", "-v", "ON_ERROR_STOP=1")
        cluster_started = False
        try:
            self.call(pg_ctl, "start", "-D", str(data), "-l", str(pg_log), "-w", "-t", "25",
                      "-o", "-h 127.0.0.1 -p 15433 -k ''", timeout=30, code="postgres-start-failed", env=env)
            cluster_started = True
            reported = self.call(*admin_sql, "-c", "SHOW data_directory", code="postgres-owner-check",
                                 capture=True, env=env).output
            require(Path(reported).resolve() == data.resolve(), "postgres-data-directory-mismatch")
            self.call(*admin_sql, "-f", str(api / "prisma/local-init/support/provision.sql"),
                      code="postgres-provisioning-failed", env=env)
            database = f"postgresql://bunny_dev:{dev}@127.0.0.1:15433/bunny_talks"
            self.call("pnpm", "exec", "prisma", "migrate", "deploy", "--config", str(prisma_config),
                      cwd=api, code="postgres-migration-failed", timeout=90,
                      env={**lib_env, "DATABASE_URL": database})
            self.initialization_sql = (psql, "-XAtw", "-h", "127.0.0.1", "-p", "15433", "-U", "bunny_dev",
                                       "-d", "bunny_talks", "-v", "ON_ERROR_STOP=1")
            self.initialization_sql_env = {**lib_env, "PGPASSWORD": dev, "PGOPTIONS": "-c statement_timeout=5000"}
            hashes = self.initialization_query(
                """SELECT coalesce(json_object_agg(migration_name, checksum), '{}')
                   FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL""")
            expected = {p.parent.name: digest(p) for p in (api / "prisma/migrations").glob("*/migration.sql")}
            require(hashes == expected and bool(hashes), "postgres-migrations-differ")
            require(self.initialization_query('SELECT count(*) FROM "Account"') == 0, "postgres-not-empty")
            self.evidence["postgres"]["migrations"] = len(hashes)
            self.initialization_email = f"ios-{secrets.token_hex(12)}@example.test"
            with tempfile.TemporaryDirectory(prefix="bunny-initialization-", dir="/tmp") as temporary:
                temporary_root = Path(temporary).resolve(strict=True)
                certs = self.qualification_certificates(temporary_root, "initialization")
                config = {
                    "BUNNY_API_PROFILE": "qualification", "NODE_ENV": "development",
                    "DATABASE_URL": database, "API_PORT": "30443", "API_TLS_MODE": "https",
                    "API_TLS_CERT_FILE": str(certs / "server.pem"), "API_TLS_KEY_FILE": str(certs / "server.key"),
                    "NODE_EXTRA_CA_CERTS": str(certs / "ca.pem"),
                    "REGISTRATION_ENABLED": "true", "LOGIN_ENABLED": "true", "VAULT_BOOTSTRAP_ENABLED": "true",
                    "REGISTRATION_SMTP_HOST": "127.0.0.1", "REGISTRATION_SMTP_PORT": "2465",
                    "REGISTRATION_SMTP_SECURE": "true", "REGISTRATION_SMTP_USER": "qualification",
                    "REGISTRATION_SMTP_PASSWORD": secrets.token_hex(24),
                    "REGISTRATION_SMTP_FROM": "qualification@example.test",
                    "REGISTRATION_HMAC_KEY": secrets.token_hex(32), "LOGIN_HMAC_KEY": secrets.token_hex(32),
                    "VAULT_BOOTSTRAP_QUOTA_KEY": secrets.token_hex(32), "VAULT_RECEIPT_ACTIVE_KEY_ID": "qualification",
                    "VAULT_RECEIPT_KEYS": json.dumps([{"id": "qualification", "key": secrets.token_hex(32)}]),
                }
                log = self.scratch / "initialization-api.log"
                with log.open("wb") as output:
                    fixture = subprocess.Popen(
                        ("node", str(api / "tests/support/ios-initialization.mjs"), str(self.scratch)),
                        env={**lib_env, **config, "TMPDIR": str(temporary_root)}, stdout=output,
                        stderr=subprocess.STDOUT, start_new_session=True)
                try:
                    deadline = min(self.work_deadline, time.monotonic() + 30)
                    while True:
                        if (exit_code := fixture.poll()) is not None:
                            raise StageError("initialization-api-exited", exit_code=exit_code)
                        if (self.scratch / "http.json").is_file():
                            break
                        require(time.monotonic() < deadline, "initialization-api-unavailable", verdict="NOT_RUN")
                        time.sleep(0.1)
                    require(self.initialization_http()["pid"] == fixture.pid, "initialization-api-pid-mismatch")
                    for url, expected_body in (
                        ("https://localhost:30443/health/live", '{"status":"ok"}'),
                        ("https://localhost:30444/", "witness"),
                        ("http://localhost:30445/", "witness"),
                    ):
                        health = self.call("curl", "--noproxy", "*", "--fail", "--silent", "--show-error",
                                           "--cacert", str(certs / "ca.pem"), url, capture=True,
                                           code="initialization-listener-unavailable").output
                        require(health == expected_body, "initialization-listener-mismatch")
                    require(self.initialization_http()["requests"] == {}, "initialization-api-contaminated")
                    self.evidence["qualificationCaSha256"] = digest(certs / "ca.pem")
                    yield certs / "ca.pem"
                finally:
                    if sys.exception() is not None and (self.scratch / "http.json").is_file():
                        with self.initialization_cleanup("initializationHttpCleanup"):
                            self.initialization_http("last")
                    with self.initialization_cleanup("initializationApiCleanup"):
                        try:
                            if fixture.poll() is None or sys.exception() is None:
                                require(stop_runtime_log(fixture), "initialization-api-stop-timeout")
                                if fixture.returncode != 0:
                                    raise StageError("initialization-api-stop-failed", exit_code=fixture.returncode)
                        finally:
                            self.evidence["initializationApiExitCode"] = fixture.returncode
                            with log.open("rb") as stream:
                                append_diagnostic(self.phase_diagnostics, "Initialization API", stream)
        finally:
            with self.initialization_cleanup("postgresCleanup"):
                # pg_ctl can time out after launching the cluster. Only this owned PGDATA may be stopped.
                try:
                    status = self.call(pg_ctl, "status", "-D", str(data), code="postgres-status-failed",
                                       budget=False, allowed=(0, 3), env=env)
                    if status.exit_code == 0:
                        self.call(pg_ctl, "stop", "-D", str(data), "-m", "fast", "-w", "-t", "15",
                                  code="postgres-stop-failed", timeout=20, budget=False, env=env)
                    elif cluster_started:
                        raise StageError("postgres-exited-unexpectedly")
                finally:
                    if pg_log.is_file():
                        with pg_log.open("rb") as stream:
                            append_diagnostic(self.phase_diagnostics, "Initialization PostgreSQL", stream)

    def initialization_query(self, query):
        return json.loads(self.call(*self.initialization_sql, "-c", query, code="postgres-witness-unavailable",
                                    capture=True, env=self.initialization_sql_env).output)

    def initialization_http(self, observation=None):
        snapshot = read_json(self.scratch / "http.json")
        if observation:
            # The receiver publishes only counters and the public receipt. Request bodies stay private.
            self.evidence.setdefault("initializationHttp", {})[observation] = snapshot
        return snapshot

    def initialization_commit(self):
        return self.initialization_query("""
            SELECT json_build_object(
              'publications', (SELECT count(*) FROM "VaultPublication"),
              'operations', (SELECT count(*) FROM "VaultOperation"),
              'bindings', (SELECT count(*) FROM "InitialBootstrapOperation"),
              'vaults', (SELECT count(*) FROM "VaultState"),
              'devices', (SELECT count(*) FROM "Device" WHERE "authorizedAt" IS NOT NULL AND "revokedAt" IS NULL),
              'exact', (SELECT row_to_json(witness) FROM (
                SELECT o."accountId", o."operationId", o.kind, o.status,
                       o."expectedStorageRevision"::text, o."expectedCredentialRevision"::text,
                       o."resultStorageRevision"::text, o."resultCredentialRevision"::text,
                       b."originSessionId", p."vaultId",
                       translate(rtrim(encode(sha256(p.bytes), 'base64'), '='), '+/', '-_') AS digest,
                       o."publicationDigest" = p.digest AND p.digest = sha256(p.bytes)
                       AND v."storageRevision" = o."resultStorageRevision"
                       AND r."bootstrapSessionId" = b."originSessionId" AND r."bootstrapDeviceId" = b."deviceId"
                       AND r."installationId" = d."installationId" AND d."authorizedAt" IS NOT NULL AS bound
                FROM "VaultOperation" o JOIN "InitialBootstrapOperation" b USING ("accountId", "operationId")
                JOIN "EmailRegistration" r USING ("accountId")
                JOIN "Device" d ON d.id = b."deviceId" AND d."accountId" = o."accountId"
                JOIN "VaultState" v ON v."accountId" = o."accountId"
                JOIN "VaultPublication" p ON p.id = v."activePublicationId"
              ) witness)
            )""")

    def initialization_phase(self, phase, stage, *, data=None, progress=None):
        log = self.scratch / f"initialization-{phase}.log"
        if data is not None:
            with (self.initialization_documents / "initialization-input.json").open("x") as stream:
                json.dump(data, stream)
        reader = start_runtime_log(self, log, INITIALIZATION_MARKER)
        try:
            def started():
                self.stages[stage]["verdict"] = "INCONCLUSIVE"
                self.evidence.setdefault("initializationPids", {})[phase] = self.pid
                self.checkpoint()

            lines, error = collect_runtime_log(self, reader, log, INITIALIZATION_MARKER,
                                               "-BunnyInitializationPhase", phase,
                                               on_launch=started, on_progress=progress)
            if error is not None:
                if phase in self.evidence.get("initializationPids", {}):
                    if error.record["verdict"] == "NOT_RUN" or error.record["code"] == "log-reader-exited":
                        error.record["verdict"] = "INCONCLUSIVE"
                raise error
            expected = None if phase == "activation" else {"phase": phase, "verdict": "PASS"}
            require(initialization_marker(lines, "DONE") == expected, "initialization-mobile-observation-failed")
            return lines
        finally:
            with self.initialization_cleanup("initializationLogCleanup"):
                try:
                    require(stop_runtime_log(reader), "initialization-log-stop-failed")
                finally:
                    with log.open("rb") as stream:
                        append_diagnostic(self.phase_diagnostics, f"Initialization {phase}", stream)

    def initialization_mail(self):
        with closing(HTTPConnection("127.0.0.1", 8025, timeout=5)) as connection:
            connection.request("GET", "/messages")
            response = connection.getresponse()
            content = response.read(64 * 1024 + 1)
            require(len(content) <= 64 * 1024, "initialization-mail-response-too-large")
            lines = content.decode().splitlines()
        tokens = [line for line in lines if re.fullmatch(r"e1\.[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}", line)]
        require(response.status == 200 and lines.count(f"À : {self.initialization_email}") == 1
                and len(tokens) == 1, "initialization-mail-proof-missing")
        return tokens[0]

    def observe_initialization(self, ca):
        with self.stage("applicationTrust"):
            baseline = self.initialization_http("baseline")
            self.initialization_phase("untrusted", "applicationTrust")
            self.stop()
            require(self.initialization_http("untrusted") == baseline, "untrusted-request-observed")
            self.sim("keychain", self.device, "add-root-cert", str(ca), code="initialization-ca-install")
            self.initialization_phase("trusted", "applicationTrust")
            self.stop()
            observed = self.initialization_http("trusted")
            require(observed["requests"] == {"GET /v1/session": 1}
                    and observed["alternate"] == observed["plaintext"] == 1,
                    "initialization-confinement-failed")
            self.evidence["applicationTrust"] = {"untrustedHttp": 0, "trustedHttp": 1,
                                                  "otherOriginConnections": 0, "cleartextConnections": 0}

        with self.stage("applicationRegistration"):
            location = Path(self.sim("get_app_container", self.device, self.bundle_id, "data",
                                     code="initialization-data-unavailable", capture=True).output)
            self.initialization_documents = (location / "Documents").resolve()
            require(location.is_absolute() and
                    self.initialization_documents.is_relative_to(self.device_set.resolve() / self.device),
                    "initialization-container-mismatch")
            self.initialization_phase("registration", "applicationRegistration", data={"email": self.initialization_email})
            self.stop()
            token = self.initialization_mail()

        with self.stage("applicationActivation"):
            approval = None
            backup = self.scratch / "independent-recovery-key"
            backup.write_bytes(secrets.token_bytes(32))
            key = backup.read_bytes()
            backup_digest = base64.urlsafe_b64encode(hashlib.sha256(key).digest()).decode().rstrip("=")

            def confirm_and_wait(lines):
                nonlocal approval
                if approval is None:
                    prompt = initialization_marker(lines, "WAIT")
                    if prompt is None:
                        return False
                    require(re.fullmatch(UUID, prompt["nonce"]) and prompt["backupDigest"] == backup_digest,
                            "independent-recovery-backup-mismatch")
                    require(backup.read_bytes() == key, "independent-backup-unreadable")
                    before = self.initialization_commit()
                    self.evidence["applicationBeforeCommit"] = before
                    require(before == {"publications": 0, "operations": 0, "bindings": 0,
                                       "vaults": 0, "devices": 0, "exact": None},
                            "initialization-durable-state-already-present")
                    decision = self.initialization_documents / f"initialization-confirmation-{prompt['nonce']}"
                    temporary = decision.with_suffix(".tmp")
                    temporary.write_text("confirm", encoding="ascii")
                    temporary.replace(decision)
                    approval = prompt
                return "held" in self.initialization_http()

            self.initialization_phase("activation", "applicationActivation", data={
                "email": self.initialization_email, "token": token,
                "password": "Synthetic iOS 1!" + secrets.token_hex(18), "recoveryKey": key.hex(),
            }, progress=confirm_and_wait)
            http = self.initialization_http("activation")
            require(http["requests"].get("POST /v1/vault/bootstrap") == 1
                    and "POST /v1/vault/bootstrap/receipt" not in http["requests"], "activation-emission-mismatch")
            committed = self.initialization_commit()
            self.evidence["applicationCommit"] = committed
            verify_initialization_commit(http["held"], committed, approval)
            activation_pid = self.pid
            self.stop()
            deadline = min(self.work_deadline, time.monotonic() + 5)
            while "heldClosedWithoutResponse" not in self.initialization_http() and time.monotonic() < deadline:
                time.sleep(0.1)
            closed = self.initialization_http().get("heldClosedWithoutResponse")
            self.evidence["activationClosedWithoutResponse"] = closed
            require(closed is True,
                    "activation-response-retention-unproved", verdict="INCONCLUSIVE")

        with self.stage("applicationReceipt"):
            lines = self.initialization_phase("resume", "applicationReceipt")
            receipt = initialization_marker(lines, "RECEIPT")
            self.evidence["initializationReceipt"] = receipt
            final = self.initialization_http("receipt")
            require(self.pid != activation_pid, "initialization-pid-reused", verdict="INCONCLUSIVE")
            require(receipt == {"sessionId": http["held"]["originSessionId"],
                                "server": {"status": "committed", "source": "server"},
                                "local": {"status": "committed", "source": "local-journal"}}
                    and final.get("exactReceipt") is True,
                    "initialization-receipt-mismatch")
            for route in ("registration/request", "registration/prepare", "registration/complete",
                          "login/descriptor", "login"):
                require(final["requests"].get("POST /v1/auth/" + route) == 1, "auth-request-count-mismatch")
            after = self.initialization_commit()
            if after != committed:
                self.evidence["applicationAfterReceipt"] = after
            require(final["requests"].get("POST /v1/vault/bootstrap") == 1
                    and final["requests"].get("POST /v1/vault/bootstrap/receipt") == 1
                    and "unexpected" not in final["requests"]
                    and final["alternate"] == final["plaintext"] == 1
                    and after == committed, "initialization-reemitted")

    def stop(self):
        if not self.process_running(budget=False):
            already_observed = self.stages.get("processStability", {}).get("verdict") == "PASS"
            raise StageError("process-already-exited", verdict="FAIL" if already_observed else "NOT_RUN")
        self.sim("terminate", self.device, self.bundle_id, code="stop-refused", budget=False)
        for _ in range(5):
            if not self.process_running(budget=False):
                return
            time.sleep(1)
        raise StageError("process-still-running")

    def cleanup_device(self):
        shutdown_error = None
        if self.creation_attempted:
            # Reuse the bounded cleanup inventory before mutating the device.
            preparation_failed = self.stages["simulatorPreparation"]["verdict"] != "PASS"
            if preparation_failed:
                self.evidence["simulatorStateAfterFailure"] = "unknown"
            timeout = 20 if self.crypto else 90
            rows = self.devices(timeout=timeout)
            require(len(rows) <= 1, "device-set-ownership-unconfirmed")
            for row in rows:
                device = row["udid"]
                require(row["name"] == self.device_name and re.fullmatch(UUID, device)
                        and (self.device is None or device == self.device), "device-set-ownership-unconfirmed")
                if preparation_failed:
                    self.evidence["simulatorStateAfterFailure"] = simulator_state(row.get("state"))
                if row["state"] != "Shutdown":
                    try:
                        self.sim("shutdown", device, code="simulator-shutdown-failed", timeout=20)
                    except StageError as error:
                        shutdown_error = error
                self.sim("delete", device, code="simulator-delete-failed", timeout=30)
            require(self.devices(timeout=timeout) == [], "simulator-still-present")
            self.evidence["simulatorRemoved"] = True
        return shutdown_error

    def cleanup(self):
        observed_stages = (*self.crypto_phases, "hibpWire") if self.crypto else INITIALIZATION_PHASES
        if (self.evidence.get("phases") or self.evidence.get("initializationPids")) and any(
            self.stages[name]["verdict"] != "PASS" for name in (*observed_stages, "stop")
        ):
            source_map = self.scratch / "bundle.map"
            try:
                if source_map.stat().st_size <= 32 * 1024 * 1024:
                    mapping = json.loads(source_map.read_bytes())
                    mapping.pop("sourcesContent", None)
                    saved = self.report_path.with_name("bundle.map")
                    saved.write_text(json.dumps(mapping, separators=(",", ":")) + "\n")
                    self.evidence["hermesSourceMapSha256"] = digest(saved)
                else:
                    self.evidence["hermesSourceMap"] = "oversize"
            except (OSError, ValueError, AttributeError):
                self.evidence["hermesSourceMap"] = "unavailable"
        if self.crypto:
            # A failed build's transcript was saved by run_command.
            build_logs = ("xcodebuild.log",) if self.stages["build"]["verdict"] == "PASS" else ("xcode-build-results.json",)
            phases = sorted(self.crypto_phases, key=lambda phase: self.stages[phase]["verdict"] == "PASS")
            for name in ("hibp-fixture.log", *(f"{phase}{suffix}.log"
                                                for phase in phases for suffix in ("", "-native"))):
                try:
                    with (self.scratch / name).open("rb") as stream:
                        append_diagnostic(self.phase_diagnostics, name, stream, limit=2 * 1024 * 1024,
                                          half=64 * 1024)
                except OSError:
                    pass
            for name in build_logs:
                try:
                    with (self.scratch / name).open("rb") as stream:
                        append_diagnostic(self.diagnostics, name, stream)
                except OSError:
                    pass
        try:
            simulator_error = self.cleanup_device()
        except Exception as error:
            simulator_error = error
        try:
            require(not (self.scratch / "postgres-distribution").is_mount(), "postgres-distribution-still-mounted")
            require(not (self.scratch / "pgdata/postmaster.pid").exists(), "postgres-stop-unconfirmed")
            shutil.rmtree(self.scratch)
            require(not self.scratch.exists(), "scratch-still-present")
        except (OSError, StageError) as error:
            if simulator_error is None:
                raise
            self.evidence["scratchCleanup"] = error.record if isinstance(error, StageError) else {
                "verdict": "FAIL", "code": "scratch-removal-failed", "errno": error.errno,
            }
            append_diagnostic(self.diagnostics, "scratch cleanup", traceback.format_exc().encode(errors="replace"))
        if simulator_error is not None:
            raise simulator_error

    def run(self):
        try:
            with self.stage("revision"):
                revision = self.context.revision
                require(revision is not None and revision == self.context.approved,
                        "reviewed-sha-mismatch")
                require(revision == self.env.get("CHECKED_OUT_SHA"), "checkout-sha-mismatch")
                self.report["checkoutRevision"] = revision
            self.prepare_simulator()
            with ExitStack() as fixtures:
                fixture = None
                if self.crypto:
                    with self.stage("hibpFixture"):
                        fixture = fixtures.enter_context(self.password_range_fixture())
                try:
                    if self.initialization:
                        self.observe(self.prepare_and_build(fixtures))
                        self.stop()
                        self.observe_initialization(self.initialization_ca)
                    else:
                        self.observe(self.prepare_and_build(), fixture)
                finally:
                    if fixture is not None:
                        with self.stage("hibpFixtureStop", continue_on_error=True):
                            fixtures.close()
                    if self.initialization and (self.scratch / "postgres-distribution").exists():
                        try:
                            if self.pid is not None:
                                with self.stage("stop", continue_on_error=True):
                                    if self.process_status(budget=False) != "absent":
                                        self.stop()
                                    else:
                                        require(self.stages["applicationReceipt"]["verdict"] == "PASS",
                                                "application-already-stopped", verdict="NOT_RUN")
                                    self.pid = None
                        finally:
                            with self.stage("applicationServicesStop", continue_on_error=True):
                                fixtures.close()
        except StageError:
            pass
        except Interrupted:
            self.report["interrupted"] = True
        finally:
            self.work_deadline = None
            try:
                if self.pid is not None and (not self.crypto or "code" not in self.stages["stop"]):
                    with self.stage("stop", continue_on_error=True):
                        self.stop()
            finally:
                with self.stage("cleanup", continue_on_error=True):
                    self.cleanup()
        self.report["complete"] = not self.report.get("interrupted") and not any(
            stage.get("code") in ("interrupted", "stage-incomplete") for stage in self.stages.values()
        )
        self.checkpoint()
        return {"PASS": 0, "FAIL": 1, "NOT_RUN": 2, "INCONCLUSIVE": 3}[self.report["verdict"]]


def interrupt(_signal, _frame):
    # The first signal requests orderly cleanup. Runner teardown may still preempt it.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    raise Interrupted()


def finalize_report(path, context, profile, orchestration, *, expect_report=False, hibp_only=False):
    if path.is_file():
        report = json.loads(path.read_text())
        if not report["complete"] and report["verdict"] == "NOT_RUN" and any(
            stage.get("code") in ("stage-incomplete", "interrupted") for stage in report["stages"].values()
        ):
            report["verdict"] = "INCONCLUSIVE"
    else:
        report = context.report(profile, hibp_only=hibp_only)
        if expect_report:
            report["verdict"] = "INCONCLUSIVE"
            orchestration = {"verdict": "FAIL", "code": "campaign-report-missing"}
    report["orchestration"] = orchestration
    write_report(path, report)
    return 1 if orchestration.get("code") == "campaign-report-missing" else 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--finalize", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    env = dict(os.environ)
    context = CiContext.read(env)
    selected = env.get("RUNTIME_PROFILE")
    profile = selected if selected in PROFILES else None
    observation = env.get("RUNTIME_CRYPTO_OBSERVATIONS", "full")
    hibp_only = profile == "crypto-synthetic" and observation == "hibp"
    try:
        # Only the CI adapter selects a location for proof collection; scratch always lives elsewhere.
        key = {"github-actions": "RUNNER_TEMP", "codemagic": "CM_BUILD_OUTPUT_DIR"}[context.provider]
        base = Path(env[key])
        require(base.is_absolute(), "runner-paths-not-approved")
        base = base.resolve(strict=context.provider == "github-actions")
        proof = base / "bunny-ios-c1-proof"
        proof.mkdir(mode=0o700, parents=context.provider == "codemagic", exist_ok=args.finalize)
        require(not proof.is_symlink() and proof.stat().st_uid == os.getuid(), "runner-paths-not-approved")
    except (OSError, KeyError, StageError):
        print("iOS runtime: runner paths unavailable")
        return 2
    path = proof / "report.json"
    if args.finalize:
        # The provider layer knows whether a step was skipped, failed or was cancelled.
        campaign = env.get("CAMPAIGN")
        if campaign == "cancelled" or env.get("JOB_STATUS") == "cancelled":
            outcome = {"verdict": "INCONCLUSIVE", "code": "job-cancelled"}
        elif env.get("NODE") == "failure":
            outcome = {"verdict": "FAIL", "code": "node-setup-failed"}
        elif env.get("RUBY_SETUP") == "failure":
            outcome = {"verdict": "FAIL", "code": "ruby-setup-failed"}
        elif env.get("COCOAPODS_SETUP") == "failure":
            outcome = {"verdict": "FAIL", "code": "cocoapods-setup-failed"}
        elif campaign == "failure":
            outcome = {"verdict": "FAIL", "code": "campaign-failed"}
        else:
            outcome = {"verdict": "PASS" if campaign == "success" else "NOT_RUN"}
        # Preserve a specific preflight failure already reported by the common entry point.
        if path.is_file() and outcome.get("code") == "campaign-failed":
            outcome = json.loads(path.read_text()).get("orchestration", outcome)
        return finalize_report(path, context, profile, outcome, expect_report=campaign == "success", hibp_only=hibp_only)

    status = 2
    try:
        context.verify_runner()
        context.verify_workspace()
        require(profile is not None, "profile-not-approved")
        require(observation == "full" or hibp_only, "crypto-observations-not-approved")
        require(context.revision is not None and context.revision == context.approved,
                "reviewed-sha-mismatch")
        actual = checkout_sha(Path(context.workspace))
        require(actual == context.revision and (context.provider != "github-actions"
                or env.get("CHECKED_OUT_SHA") == actual), "checkout-sha-mismatch")
        require(not (MOBILE / "ios").exists() and not (MOBILE / "ios").is_symlink(), "native-project-already-present")
        require(not any(env.get(k, v) != v for k, v in BUILD_ENV.items() if k != "CI"),
                "runtime-environment-overrides")
        env.update(BUILD_ENV)
        env["CHECKED_OUT_SHA"] = actual
        temp_root = Path(env["RUNNER_TEMP"] if context.provider == "github-actions" else env["TMPDIR"])
        require(temp_root.is_absolute(), "runner-paths-not-approved")
        temp_root = temp_root.resolve(strict=True)
        signal.signal(signal.SIGINT, interrupt)
        signal.signal(signal.SIGTERM, interrupt)
        scratch = Path(tempfile.mkdtemp(prefix="bunny-ios-c1-", dir=temp_root))
        status = RuntimeRun(scratch, path, env, crypto=profile == "crypto-synthetic", hibp_only=hibp_only,
                            initialization=profile == "initialization").run()
        outcome = {"verdict": "PASS"} if status == 0 else {"verdict": "FAIL", "code": "campaign-failed"}
    except Interrupted:
        outcome = {"verdict": "INCONCLUSIVE", "code": "job-cancelled"}
    except StageError as error:
        outcome = error.record
    except Exception:
        append_diagnostic(proof / "diagnostics.txt", "common runtime", traceback.format_exc().encode(errors="replace"))
        outcome = {"verdict": "FAIL", "code": "campaign-bootstrap-failed"}
    status = finalize_report(path, context, profile, outcome, expect_report=status == 0, hibp_only=hibp_only) or status
    print("iOS runtime", {0: "PASS", 1: "FAIL", 2: "NOT_RUN", 3: "INCONCLUSIVE"}[status])
    return status


if __name__ == "__main__":
    sys.exit(main())
