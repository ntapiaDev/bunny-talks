"""Build once and observe a Release on a disposable macOS runner."""

import argparse
import base64
from contextlib import closing, contextmanager, ExitStack, suppress
import ctypes
import errno
from dataclasses import dataclass
import hashlib
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import traceback
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile
import zlib


# Isolated Python omits the script directory from imports.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ios_release as release
from ios_release import (
    BUNDLE_ID, BUILD_ENV, BUILD_NUMBER, CRYPTO_BUNDLE_ID, CRYPTO_MARKER, EXECUTABLE,
    INITIALIZATION_BUNDLE_ID, INITIALIZATION_MARKER, Interrupted, PROFILES, SHA256, StageError,
    UUID, WORK_BUDGET, append_diagnostic, call_command, digest,
    read_json, require, run_command,
)
sys.path.pop(0)


MOBILE = Path(__file__).resolve().parents[2]
POSTGRES_DMG_SIZE = 122645410
POSTGRES_DMG_SHA256 = "e00a4a45e322bb966253bab691c83fac06ec8eacf6833da27c98d4179f5052f6"
CRYPTO_SCOPE = "ios-crypto-synthetic-j2"
PASSWORD_RANGE_CASES = ("exact", "oversize", "exact-chunked", "oversize-length", "oversize-streamed",
                        "redirect", "deadline", "cancel", "cut-after-headers", "cut-chunked", "warm", "cut-reused")
PASSWORD_RANGE_LIMIT = 128 * 1024
PASSWORD_RANGE_DEADLINE_MS = 2000
EMPTY_RECEIVER = {"events": [], "connections": [], "overflow": False}
REPOSITORY = "ntapiaDev/bunny-talks"
JOB_MINUTES = {"standard": 50, "crypto-synthetic": 25, "initialization": 35}
OBSERVE_JOB_MINUTES = 35
RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-26-5"
DEVICE_TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-17"
DEVICE_NAME = "Bunny Talks Qualification"
CRYPTO_WORK_SECONDS = 20 * 60
INITIALIZATION_WORK_SECONDS = 30 * 60
PHASE_SECONDS = 180
PHASE_TIMEOUT = "qualification-timeout"
LOG_UNAVAILABLE = "crypto-observation-channel-unavailable"
CODEMAGIC_RUN_ID = r"(?:[a-f0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})"
BUILD_STAGES = ("dependencies", "project", "build")
INSPECTION_STAGES = ("revision", "toolchain", "staticInspection", "cleanup")
MODES = ("build", "observe", "build-and-observe")
SIMULATOR_STAGES = ("simulatorAvailability", "simulatorPreparation", "installation", "installedExecutable", "stop")
INITIALIZATION_PHASES = ("applicationTrust", "applicationRegistration", "applicationActivation",
                         "applicationReceipt", "applicationBackupExclusion", "applicationPartialState")
INITIALIZATION_STAGES = ("applicationServices", *INITIALIZATION_PHASES, "applicationServicesStop")
HIBP_STAGES = ("hibpFixture", "hibp", "hibpWire", "hibpFixtureStop")
OUT_OF_SCOPE = ("httpsRuntime", "runtimeMinimumIOS", "physicalDevice")


def checked_sha(value):
    return value if re.fullmatch(r"[a-f0-9]{40}", value) else None


def checkout_sha(root):
    env = {name: os.environ[name] for name in ("PATH", "HOME") if name in os.environ}
    result = subprocess.run(("git", "rev-parse", "--verify", "HEAD^{commit}"), cwd=root, env=env,
                            check=False, capture_output=True, text=True, timeout=15)
    return checked_sha(result.stdout.strip()) if result.returncode == 0 else None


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
                       run if re.fullmatch(CODEMAGIC_RUN_ID, run)
                       else None, env.get("CM_BUILD_DIR", ""),
                       env.get("CM_TRIGGER_SOURCE") == "api" and env.get("CM_PULL_REQUEST") == "false"
                       and bool(env.get("CM_BRANCH")))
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

    def report(self, profile, mode=None):
        mode = mode if mode in MODES else None
        stages = INSPECTION_STAGES + BUILD_STAGES + ("candidateArchive",) + SIMULATOR_STAGES
        if profile == "initialization":
            stages += INITIALIZATION_STAGES + OUT_OF_SCOPE[1:]
        elif profile == "crypto-synthetic":
            stages += HIBP_STAGES + OUT_OF_SCOPE
        else:
            stages += ("launch",) + OUT_OF_SCOPE
        return {
            "schemaVersion": 2,
            "scope": "ios-initialization-j2" if profile == "initialization" else CRYPTO_SCOPE if profile == "crypto-synthetic" else "ios-standard-runtime-c1",
            "profile": profile,
            "mode": mode,
            "provider": self.provider,
            "repository": REPOSITORY if self.repository.casefold() == REPOSITORY.casefold() else None,
            "revision": self.revision,
            "reviewedRevision": self.approved if self.approved == self.revision else None,
            "checkoutRevision": None,
            "run": self.run,
            "limits": {"jobMinutes": OBSERVE_JOB_MINUTES if mode == "observe" else JOB_MINUTES.get(profile),
                       "workSeconds": INITIALIZATION_WORK_SECONDS if profile == "initialization" else CRYPTO_WORK_SECONDS if profile == "crypto-synthetic" else None},
            "complete": False,
            "verdict": "NOT_RUN",
            "stages": {name: {"verdict": "NOT_RUN"} for name in stages},
            "evidence": {},
            **({"observation": "hibp"} if profile == "crypto-synthetic" else {}),
        }


def write_report(path, report):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(report, sort_keys=True, indent=2) + "\n")
    temporary.replace(path)


CANDIDATE_NAME = "candidate.tar"
CANDIDATE_DOWNLOAD_DIRECTORY = "bunny-ios-c1-download"
CANDIDATE_LIMIT = 1024 ** 3
CANDIDATE_URL = (
    r"https://api\.codemagic\.io/artifacts/[0-9a-f-]{8,64}/[0-9a-f-]{8,64}/"
    r"[A-Za-z0-9._-]+_artifacts\.zip"
)
RELEASE_SOURCE = "apps/mobile/qualification/ios/ios_release.py"
OBSERVATION_ONLY = {
    "AGENTS.md", "ChatGPT.md", "README.md",
    "apps/mobile/qualification/ios/run-ios-standard-runtime.py",
    "apps/mobile/qualification/ios/observe-ios-backup.swift",
    "apps/mobile/qualification/ios/password-range-receiver.ts",
    "apps/mobile/qualification/ios/certificates.sh",
    "apps/mobile/" + release.INSPECTOR,
    ".github/workflows/ios-standard-runtime.yml", "codemagic.yaml",
    ".github/workflows/quality.yml",
    ".github/workflows/postgres.yml",
}
NON_BUILD_DIRECTORIES = (
    "docs/", ".agents/", ".vscode/", "apps/api/", "apps/mobile/tests/",
    "apps/mobile/qualification/android/", "apps/mobile/modules/application-https/android/",
    "scripts/", "observability/", "packages/bunny-ui/tests/",
)
CANDIDATE_TOOLCHAIN = ("architecture", "xcodeBuild", "sdkBuild")
CANDIDATE_EVIDENCE = ("workspaceLockSha256", "dSYM", "hermesSourceMap", "hermesSourceMapSha256")


def check_inputs(context, env):
    mode = env.get("RUNTIME_MODE")
    require(mode in MODES, "mode-not-approved")
    url = env.get("CANDIDATE_ARTIFACT", "")
    run = env.get("CANDIDATE_RUN_ID", "")
    sha = env.get("CANDIDATE_SHA256", "")
    if mode != "observe":
        require(not (url or run or sha), "candidate-input-invalid")
        return
    require(re.fullmatch(SHA256, sha), "candidate-input-invalid")
    if context.provider == "codemagic":
        require(not run and re.fullmatch(CANDIDATE_URL, url), "candidate-input-invalid")
    else:
        # download-artifact uses a JavaScript number for run-id.
        require(context.provider == "github-actions" and not url and re.fullmatch(r"[1-9][0-9]{0,15}", run)
                and int(run) <= 2**53 - 1 and int(run) != context.run, "candidate-input-invalid")


def app_tree_inventory(app):
    entries = {}
    for path in sorted(app.rglob("*")):
        name = path.relative_to(app).as_posix()
        if path.is_symlink():
            require(path.resolve().is_relative_to(app.resolve()), "candidate-app-link-invalid")
            entries[name] = ("link", os.readlink(path))
        elif path.is_file():
            entries[name] = ("file", path.stat().st_mode & 0o111 != 0, digest(path))
        else:
            require(path.is_dir(), "candidate-app-entry-invalid")
            entries[name] = ("directory",)
    return entries


def app_tree_digest(inventory):
    # Keep the order and serialization used by already published candidates.
    rows = [(path, *entry) for path, entry in inventory.items()]
    return hashlib.sha256(json.dumps(rows, separators=(",", ":")).encode()).hexdigest()


def app_tree_contents(inventory):
    return {path: ("file", entry[2]) if entry[0] == "file" else entry for path, entry in inventory.items()}


def download_candidate(url, token, bundle):
    request = Request(url)
    # urllib drops unredirected headers when the provider redirects to its storage.
    request.add_unredirected_header("x-auth-token", token)
    deadline = time.monotonic() + 180
    try:
        with urlopen(request, timeout=20) as response, bundle.open("xb") as target:
            for chunk in iter(lambda: response.read1(1024 * 1024), b""):
                require(time.monotonic() < deadline and target.tell() + len(chunk) <= CANDIDATE_LIMIT,
                        "candidate-transfer-limit")
                target.write(chunk)
            require(time.monotonic() < deadline, "candidate-transfer-limit")
    except HTTPError as error:
        failure = StageError("candidate-download-unavailable", verdict="NOT_RUN")
        failure.record["httpStatus"] = error.code
        with suppress(OSError):
            error.close()
        raise failure from None
    except (OSError, HTTPException):
        raise StageError("candidate-download-unavailable", verdict="NOT_RUN") from None


def extract_candidate_tar(bundle, archive):
    require(0 < bundle.stat().st_size <= CANDIDATE_LIMIT, "candidate-transfer-limit")
    try:
        with ZipFile(bundle) as container:
            members = [member for member in container.infolist() if member.filename == CANDIDATE_NAME]
            require(len(members) == 1, "candidate-zip-member-invalid")
            member = members[0]
            mode = stat.S_IFMT(member.external_attr >> 16)
            require(member.orig_filename == CANDIDATE_NAME and mode in (0, stat.S_IFREG)
                    and not (member.external_attr & stat.FILE_ATTRIBUTE_DIRECTORY),
                    "candidate-zip-member-invalid")
            require(0 < member.file_size <= CANDIDATE_LIMIT, "candidate-zip-member-size")
            # zipfile can decompress an entire input block at once with other codecs.
            require(member.compress_type in (ZIP_STORED, ZIP_DEFLATED), "candidate-zip-compression-unsupported")
            with container.open(member) as source, archive.open("xb") as target:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    require(target.tell() + len(chunk) <= member.file_size, "candidate-zip-member-size")
                    target.write(chunk)
                require(target.tell() == member.file_size, "candidate-zip-member-size")
    except (BadZipFile, EOFError, RuntimeError, ValueError, zlib.error):
        raise StageError("candidate-zip-invalid") from None


def hibp_result(lines):
    done = [line.split(CRYPTO_MARKER, 1)[1][5:] for line in lines if CRYPTO_MARKER + "DONE " in line]
    if not done and any(CRYPTO_MARKER + "UNAVAILABLE" in line for line in lines):
        raise StageError("crypto-bench-unavailable", verdict="NOT_RUN")
    require(len(done) == 1, "crypto-phase-results", verdict="INCONCLUSIVE")
    try:
        result = json.loads(done[0])
    except ValueError:
        raise StageError("crypto-phase-result-invalid") from None
    require(isinstance(result, dict) and result.get("phase") == "hibp"
            and result.get("verdict") in ("PASS", "FAIL", "INCONCLUSIVE")
            and type(result.get("durationMs")) is int and 0 <= result["durationMs"] <= 180_000,
            "crypto-phase-result-invalid")
    base = {"phase", "verdict", "durationMs"}
    if set(result) == base and result["verdict"] == "FAIL":
        return result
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
    deadline = time.monotonic() + PHASE_SECONDS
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
    def __init__(self, scratch, report_path, env, command=run_command, *, crypto=False, initialization=False):
        self.scratch = scratch
        self.report_path = report_path
        self.env = env
        self.command = command
        self.crypto = crypto
        self.initialization = initialization
        self.work_deadline = None
        if crypto or initialization:
            now = time.time()
            # Scratch is allocated at the start of the common campaign, after runner provisioning.
            started = scratch.stat().st_mtime
            work_seconds = INITIALIZATION_WORK_SECONDS if initialization else CRYPTO_WORK_SECONDS
            self.work_deadline = time.monotonic() + work_seconds - max(0, now - started)
        self.diagnostics = report_path.with_name("diagnostics.txt")
        self.phase_diagnostics = report_path.with_name("phase-diagnostics.txt")
        self.process_env = release.tool_environment(env)
        self.bundle_id = CRYPTO_BUNDLE_ID if crypto else BUNDLE_ID
        self.required_stages = INSPECTION_STAGES
        if initialization:
            self.bundle_id = INITIALIZATION_BUNDLE_ID
            self.required_stages += SIMULATOR_STAGES + INITIALIZATION_STAGES
        elif crypto:
            self.required_stages += SIMULATOR_STAGES + HIBP_STAGES
        self.device_set = scratch / "simulators"
        self.creation_attempted = False
        self.device = None
        self.pid = None
        self.installed = None
        self.initialization_ca = None
        self.context = CiContext.read(env)
        self.reuse_candidate = env.get("RUNTIME_MODE") == "observe"
        self.report = self.context.report("initialization" if initialization else "crypto-synthetic" if crypto else "standard",
                                          env.get("RUNTIME_MODE"))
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

    def note_command(self, command):
        self.evidence["activeCommand"] = command
        self.checkpoint()

    def call(self, *args, timeout=30, budget=True, env=None, **options):
        return call_command(
            *args, timeout=timeout, env=self.process_env if env is None else env, command=self.command,
            diagnostics=self.diagnostics, deadline=self.work_deadline if budget else None,
            trace=self.note_command if self.initialization and budget and timeout >= 30 else None,
            **options,
        )

    def sim_command(self, *args):
        return ("xcrun", "simctl", "--set", str(self.device_set), *args)

    def sim(self, *args, **kwargs):
        return self.call(*self.sim_command(*args), **kwargs)

    def find_runtime(self):
        output = self.call("xcrun", "simctl", "list", "runtimes", "--json",
                           code="simulator-inventory-failed", timeout=90,
                           timeout_code="simulator-inventory-timeout", capture=True).output
        runtime = next((row for row in json.loads(output)["runtimes"] if row["identifier"] == RUNTIME
                        and row.get("isAvailable") is True), None)
        require(runtime and runtime["version"] == "26.5", "runtime-unavailable", verdict="NOT_RUN")
        build = runtime.get("buildversion", "")
        require(re.fullmatch(BUILD_NUMBER, build), "runtime-build-unavailable", verdict="NOT_RUN")
        self.evidence["simulator"] = {"model": "iPhone 17", "iOS": "26.5", "iOSBuild": build}

    def preparation_prisma_config(self):
        api = MOBILE.parent / "api"
        config = self.scratch / "prisma.config.mjs"
        config.write_text(
            f"export default {{ schema: {json.dumps(str(api / 'prisma/schema.prisma'))}, "
            f"migrations: {{ path: {json.dumps(str(api / 'prisma/migrations'))} }}, "
            "datasource: { url: process.env.DATABASE_URL } };\n"
        )
        return config

    def prepare_initialization(self, fixtures):
        api = MOBILE.parent / "api"
        with self.stage("applicationServices"):
            api_packages = ("--filter", "@bunny-talks/api^...")
            if self.reuse_candidate:
                self.evidence["toolchain"]["pnpm"] = release.prepare_pnpm(
                    self.call, self.scratch, self.process_env,
                )
            else:
                api_packages += ("--filter", "!@bunny-talks/mobile^...")
            self.call("pnpm", "--filter", "@bunny-talks/api...", "install", "--frozen-lockfile",
                      cwd=MOBILE.parents[1], code="api-dependency-install-failed", timeout=360)
            self.call("pnpm", *api_packages, "run", "--if-present", "build",
                      cwd=MOBILE.parents[1], code="package-build-failed", timeout=180)
            prisma_config = self.preparation_prisma_config()
            self.call("pnpm", "exec", "prisma", "generate", "--config", str(prisma_config),
                      cwd=api, code="prisma-client-generation", timeout=90)
            self.call("pnpm", "build", cwd=api, code="api-build-failed", timeout=180)
            binaries = fixtures.enter_context(self.initialization_postgres())
            self.initialization_ca = fixtures.enter_context(self.initialization_services(binaries, prisma_config))

    def candidate_inputs(self):
        root = MOBILE.parents[1]
        self.call("git", "diff", "--quiet", "HEAD", "--", cwd=root, code="candidate-checkout-modified")
        tree = self.call("git", "ls-tree", "-rz", "HEAD", cwd=root,
                         code="candidate-inputs-unavailable", capture=True).output
        entries = []
        for entry in tree.rstrip("\0").split("\0"):
            _, separator, path = entry.partition("\t")
            require(separator, "candidate-inputs-unavailable")
            if not path.startswith(NON_BUILD_DIRECTORIES) and path not in OBSERVATION_ONLY:
                entries.append(entry)
        require(any(entry.endswith("\t" + RELEASE_SOURCE) for entry in entries), "candidate-inputs-unavailable")
        return hashlib.sha256("\0".join(entries).encode()).hexdigest()

    def candidate_context(self, inputs):
        return {"repository": REPOSITORY, "profile": self.report["profile"],
                "inputsSha256": inputs}

    def publish_candidate(self, app, inputs):
        material = self.scratch / "inspection"
        metadata = self.scratch / "candidate.json"
        record = {**self.candidate_context(inputs), "provider": self.context.provider,
                  "run": self.context.run, "revision": self.context.revision,
                  "toolchain": self.evidence["toolchain"],
                  "appTreeSha256": app_tree_digest(app_tree_inventory(app)),
                  "inspectionSha256": self.evidence["inspectionSha256"]}
        record.update({key: self.evidence[key] for key in CANDIDATE_EVIDENCE if key in self.evidence})
        write_report(metadata, record)
        output = self.report_path.parent / CANDIDATE_NAME
        temporary = output.with_suffix(".partial")
        try:
            with tarfile.open(temporary, "w") as tar:
                tar.add(metadata, arcname=metadata.name)
                tar.add(app, arcname=f"{EXECUTABLE}.app")
                tar.add(material, arcname=material.name)
            require(temporary.stat().st_size <= CANDIDATE_LIMIT, "candidate-transfer-limit")
            archive_digest = digest(temporary)
            temporary.replace(output)
        finally:
            temporary.unlink(missing_ok=True)
        self.evidence["candidate"] = {"run": record["run"], "revision": record["revision"],
                                      "sha256": archive_digest, "appTreeSha256": record["appTreeSha256"]}

    def restore_candidate(self, token, inputs):
        with self.stage("staticInspection"):
            require(hasattr(tarfile, "data_filter"), "candidate-extraction-unavailable", verdict="NOT_RUN")
            expected = self.env["CANDIDATE_SHA256"]
            archive = self.scratch / CANDIDATE_NAME
            if self.context.provider == "codemagic":
                require(token, "candidate-download-auth-unavailable", verdict="NOT_RUN")
                bundle = archive.with_suffix(".zip")
                download_candidate(self.env["CANDIDATE_ARTIFACT"], token, bundle)
            else:
                directory = Path(self.env["RUNNER_TEMP"]) / CANDIDATE_DOWNLOAD_DIRECTORY
                files = list(directory.iterdir()) if not directory.is_symlink() and directory.is_dir() else []
                require(len(files) == 1 and not files[0].is_symlink() and files[0].is_file(),
                        "candidate-download-unavailable", verdict="NOT_RUN")
                bundle = files[0]
            extract_candidate_tar(bundle, archive)
            require(digest(archive) == expected, "candidate-archive-mismatch")
            extracted = self.scratch / "candidate"
            extracted.mkdir()
            try:
                with tarfile.open(archive, "r:") as tar:
                    tar.extractall(extracted, filter="data")
                record = read_json(extracted / "candidate.json")
                require(all(record.get(key) == value for key, value in self.candidate_context(inputs).items()),
                        "candidate-incompatible")
                producer_tools = record["toolchain"]
                require(all(producer_tools.get(key) == self.evidence["toolchain"][key] for key in CANDIDATE_TOOLCHAIN),
                        "candidate-incompatible")
                run = record["run"]
                same_provider = record.get("provider") == self.context.provider
                if self.context.provider == "codemagic":
                    valid_run = isinstance(run, str) and re.fullmatch(CODEMAGIC_RUN_ID, run) and run != self.context.run
                else:
                    valid_run = type(run) is int and run == int(self.env["CANDIDATE_RUN_ID"])
                require(same_provider and valid_run and checked_sha(record["revision"]), "candidate-origin-invalid")
                tree_digest = record["appTreeSha256"]
                require(re.fullmatch(SHA256, record["inspectionSha256"]), "candidate-origin-invalid")
            except (KeyError, TypeError, AttributeError, OSError, ValueError, tarfile.TarError):
                raise StageError("candidate-artifact-invalid") from None
            app = extracted / f"{EXECUTABLE}.app"
            require(app_tree_digest(app_tree_inventory(app)) == tree_digest, "candidate-app-mismatch")
            self.evidence["candidate"] = {"run": record["run"], "revision": record["revision"],
                                          "sha256": expected, "appTreeSha256": tree_digest,
                                          "producerToolchain": producer_tools,
                                          "producerInspectionSha256": record["inspectionSha256"]}
            self.evidence.update({key: record[key] for key in CANDIDATE_EVIDENCE if key in record})
            release.inspect_candidate(self.call, app, extracted / "inspection", self.report_path.parent,
                                      self.evidence, self.report["profile"])
            for name in BUILD_STAGES:
                self.stages[name] = {"verdict": "NOT_RUN", "code": "verified-candidate-reused"}
            return app

    def devices(self, *, timeout=90):
        output = self.sim("list", "devices", "--json", code="device-list-failed",
                          timeout=timeout,
                          timeout_code="simulator-inventory-timeout", capture=True).output
        result = json.loads(output)["devices"]
        return [row for devices in result.values() for row in devices]

    def boot(self):
        self.device_set.mkdir(mode=0o700)
        # Cleanup can recover a created device even if the create command never returns its UUID.
        self.creation_attempted = True
        device = self.sim("create", DEVICE_NAME, DEVICE_TYPE, RUNTIME, timeout=60,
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
        self.evidence["simulatorBooted"] = True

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
                    try:
                        # Keep the correlated .ips intact for Apple tooling and offline symbolication.
                        shutil.copyfile(path, self.report_path.with_name("crash.ips"))
                    except OSError:
                        self.evidence["crashReport"] = "unavailable"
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

    def install(self, app):
        with self.stage("installation"):
            source = app_tree_inventory(app)
            require(app_tree_digest(source) == self.evidence["candidate"]["appTreeSha256"], "candidate-app-mismatch")
            self.sim("install", self.device, str(app), code="installation-refused", timeout=90)
        with self.stage("installedExecutable"):
            location = self.sim("get_app_container", self.device, self.bundle_id, "app",
                                code="installed-app-unavailable", capture=True).output
            self.installed = Path(location).resolve()
            require(Path(location).is_absolute()
                    and self.installed.is_relative_to(self.device_set.resolve() / self.device),
                    "installed-container-mismatch")
            require(self.installed.is_dir(), "app-missing")
            source_contents = app_tree_contents(source)
            installed_contents = app_tree_contents(app_tree_inventory(self.installed))
            if installed_contents != source_contents:
                changed = sorted(path for path in source_contents.keys() | installed_contents.keys()
                                 if source_contents.get(path) != installed_contents.get(path))
                self.evidence["installedAppMismatch"] = {
                    "differenceCount": len(changed),
                    "differences": [{"path": path[:256], "source": source_contents.get(path),
                                     "installed": installed_contents.get(path)} for path in changed[:16]],
                }
                raise StageError("installed-candidate-tree-mismatch")
            require(os.access(self.installed / EXECUTABLE, os.X_OK), "installed-executable-permission-denied")

    def launch_standard(self):
        with self.stage("launch"):
            self.pid = self.launch_pid()
            self.evidence["launchPid"] = self.pid
            try:
                self.check_alive(explicit_identity=True)
            except StageError:
                self.preserve_application_log()
                raise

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
        self.call("bash", "qualification/ios/certificates.sh", str(certs), env=env,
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
            deadline = time.monotonic() + 30
            with log.open("wb") as output:
                fixture = subprocess.Popen(("node", "--experimental-strip-types",
                                            str(MOBILE / "qualification/ios/password-range-receiver.ts"), str(certs)),
                                           env=self.process_env, stdout=output, stderr=subprocess.STDOUT,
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

    def observe_hibp(self, fixture):
        observation = {}
        self.evidence["phases"] = {"hibp": observation}
        with self.stage("hibp", continue_on_error=True):
            require(password_range_snapshot(fixture) == EMPTY_RECEIVER, "hibp-fixture-contaminated")
            try:
                self.read_hibp_result(observation)
            finally:
                with self.stage("hibpWire", continue_on_error=True):
                    time.sleep(0.6)
                    snapshot_requested_at = time.time_ns() // 1_000_000
                    snapshot = password_range_snapshot(fixture)
                    timings = observation.get("fixtureTimings", {})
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
        if self.pid is not None:
            with self.stage("stop"):
                self.stop()
                self.pid = None

    def read_hibp_result(self, observation):
        log = self.scratch / "hibp.log"
        reader = start_runtime_log(self, log, CRYPTO_MARKER)

        def record_pid():
            observation["pid"] = self.pid
            self.checkpoint()

        try:
            lines, error = collect_runtime_log(
                self, reader, log, CRYPTO_MARKER, "-BunnyCryptoPhase", "hibp", on_launch=record_pid)
            if error:
                observation["markerObserved"] = bool(lines)
                code = error.record["code"]
                if code == "log-reader-exited" or (code == PHASE_TIMEOUT and not lines):
                    raise StageError(LOG_UNAVAILABLE, verdict="INCONCLUSIVE",
                                     exit_code=error.record.get("exitCode"))
                if code == PHASE_TIMEOUT:
                    raise StageError(PHASE_TIMEOUT, verdict="INCONCLUSIVE")
                raise error
            result = hibp_result(lines)
            observation.update(result)
            require(result["verdict"] == "PASS", "crypto-phase-observation", verdict=result["verdict"])
        finally:
            phase_error = sys.exception()
            with self.preserve_primary_error("logReaderCleanup"):
                require(stop_runtime_log(reader), "crypto-log-reader-stop-timeout")
            if phase_error is not None and self.pid is not None:
                self.preserve_application_log()

    def preserve_application_log(self):
        log = self.scratch / "failed-application.log"
        with self.preserve_primary_error("applicationNativeLog"):
            self.sim("spawn", self.device, "log", "show", "--last", "4m", "--style", "compact",
                     "--info", "--predicate", f"processIdentifier == {self.pid}",
                     code="phase-native-log-unavailable", timeout=10, output=log, budget=False)
            with log.open("rb") as stream:
                append_diagnostic(self.phase_diagnostics, f"Native log for PID {self.pid}", stream,
                                  limit=2 * 1024 * 1024, half=64 * 1024)

    @contextmanager
    def preserve_primary_error(self, name):
        primary = sys.exception()
        try:
            yield
        except (OSError, ValueError, StageError, subprocess.SubprocessError) as error:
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
            with self.preserve_primary_error("postgresDistributionCleanup"):
                if mount.is_mount():
                    device = mount.stat().st_dev if device is None else device
                    for attempt in range(2):
                        require(mount.stat().st_dev == device, "postgres-distribution-device-changed")
                        try:
                            self.call("hdiutil", "detach", str(mount), timeout=20, budget=False,
                                      code="postgres-distribution-detach-failed",
                                      timeout_code="postgres-distribution-detach-timeout")
                            break
                        except StageError as error:
                            if attempt or error.record.get("exitCode") != errno.EBUSY:
                                raise
                            with self.preserve_primary_error("postgresOpenFiles"):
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
                "-c",
                """SELECT coalesce(json_object_agg(migration_name, checksum), '{}')
                   FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL""")
            expected = {p.parent.name: digest(p) for p in (api / "prisma/migrations").glob("*/migration.sql")}
            require(hashes == expected and bool(hashes), "postgres-migrations-differ")
            require(self.initialization_query('-c', 'SELECT count(*) FROM "Account"') == 0, "postgres-not-empty")
            self.evidence["postgres"]["migrations"] = len(hashes)
            self.initialization_email = f"initialization-{secrets.token_hex(12)}@example.test"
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
                        ("node", str(api / "tests/support/initialization-receiver.mjs"), str(self.scratch)),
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
                except Exception:
                    if (self.scratch / "http.json").is_file():
                        with self.preserve_primary_error("initializationLastHttp"):
                            self.initialization_http("last")
                    raise
                finally:
                    with self.preserve_primary_error("initializationApiCleanup"):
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
            with self.preserve_primary_error("postgresCleanup"):
                # pg_ctl can time out after launching the cluster. Only this owned PGDATA may be stopped.
                try:
                    status = self.call(pg_ctl, "status", "-D", str(data), code="postgres-status-failed",
                                       timeout_code="postgres-status-timeout",
                                       budget=False, allowed=(0, 3), env=env)
                    if status.exit_code == 0:
                        self.call(pg_ctl, "stop", "-D", str(data), "-m", "fast", "-w", "-t", "15",
                                  timeout_code="postgres-stop-timeout",
                                  code="postgres-stop-failed", timeout=20, budget=False, env=env)
                    elif cluster_started:
                        raise StageError("postgres-exited-unexpectedly")
                finally:
                    if pg_log.is_file():
                        with pg_log.open("rb") as stream:
                            append_diagnostic(self.phase_diagnostics, "Initialization PostgreSQL", stream)

    def initialization_query(self, *args, budget=True):
        return json.loads(self.call(*self.initialization_sql, *args, code="postgres-witness-unavailable",
                                    capture=True, env=self.initialization_sql_env, budget=budget, timeout=10).output)

    def initialization_http(self, observation=None):
        snapshot = read_json(self.scratch / "http.json")
        if observation:
            # The receiver publishes only counters and the public receipt. Request bodies stay private.
            self.evidence.setdefault("initializationHttp", {})[observation] = snapshot
        return snapshot

    def initialization_commit(self, *, budget=True):
        return self.initialization_query("-f", str(MOBILE.parent / "api/tests/support/initialization-state.sql"),
                                         budget=budget)

    def initialization_session(self, session_id):
        require(re.fullmatch(UUID, session_id), "initialization-session-id-invalid")
        return self.initialization_query("-c", f'''
            SELECT COALESCE((SELECT json_build_object(
                'accountId', "accountId", 'deviceId', "deviceId", 'generation', generation,
                'expiresAt', "expiresAt", 'revokedAt', "revokedAt",
                'secondsRemaining', floor(extract(epoch FROM "expiresAt" - statement_timestamp()))::int
            ) FROM "Session" WHERE id = '{session_id}'::uuid), '{{}}'::json)
        ''')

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
        except (StageError, Interrupted):
            if phase in self.evidence.get("initializationPids", {}):
                self.preserve_application_log()
            raise
        finally:
            with self.preserve_primary_error("initializationLogCleanup"):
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

            password = "Synthetic Initialization 1!" + secrets.token_hex(18)
            self.initialization_phase("activation", "applicationActivation", data={
                "email": self.initialization_email, "token": token,
                "password": password, "recoveryKey": key.hex(),
            }, progress=confirm_and_wait)
            http = self.initialization_http("activation")
            require(http["requests"].get("POST /v1/vault/bootstrap") == 1
                    and "POST /v1/vault/bootstrap/receipt" not in http["requests"], "activation-emission-mismatch")
            committed = self.initialization_commit()
            self.evidence["applicationCommit"] = committed
            verify_initialization_commit(http["held"], committed, approval)
            activation_pid = self.pid
            self.stop(activation_held=True)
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

        with self.stage("applicationBackupExclusion"):
            self.stop()
            executable = self.scratch / "observe-backup"
            self.call("xcrun", "swiftc", "qualification/ios/observe-ios-backup.swift", "-o", str(executable),
                      timeout=60, code="initialization-backup-observer-build-failed")
            observer = self.call(str(executable), str(self.initialization_documents),
                                 code="initialization-backup-observation-unavailable", capture=True, allowed=(0, 2))
            exclusions = json.loads(observer.output) if observer.exit_code == 0 else {}
            require(isinstance(exclusions, dict) and exclusions.keys() == {"session-installation-v2", "SQLite"}
                    and all(value in ("EXCLUDED", "NOT_EXCLUDED", "UNAVAILABLE") for value in exclusions.values()),
                    "initialization-backup-observation-unavailable", verdict="NOT_RUN")
            self.evidence["initializationBackupExclusions"] = exclusions
            require("NOT_EXCLUDED" not in exclusions.values(), "initialization-backup-exclusion-missing")
            require("UNAVAILABLE" not in exclusions.values(), "initialization-backup-observation-unavailable",
                    verdict="NOT_RUN")

        with self.stage("applicationPartialState"):
            self.observe_partial_initialization(final, committed, {
                "vaultId": http["held"]["vaultId"], "sessionId": http["held"]["originSessionId"],
                "password": password, "recoveryKey": key.hex(),
            })

    def observe_partial_initialization(self, receiver_before, sql_before, data):
        receipt_pid = self.pid
        session_id = data["sessionId"]
        session_before = self.initialization_session(session_id)
        session = {"id": session_id, "before": session_before}
        self.evidence["initializationPartialSession"] = session
        require(session_before and session_before["revokedAt"] is None
                and session_before["secondsRemaining"] >= PHASE_SECONDS,
                "initialization-partial-session-unavailable", verdict="NOT_RUN")
        sqlite = self.initialization_documents / "SQLite"
        coordination = sqlite / "bunny-local-crypto-reservations.db"
        require(not sqlite.is_symlink() and not coordination.is_symlink() and coordination.is_file(),
                "initialization-partial-fixture-unavailable", verdict="NOT_RUN")
        scope = json.dumps([session_before["accountId"], session_before["deviceId"]],
                           ensure_ascii=False, separators=(",", ":")).encode()
        expected_store = f"bunny-local-crypto-{hashlib.sha256(scope).hexdigest()}.db"
        stores = [path for path in sqlite.iterdir()
                  if re.fullmatch(r"bunny-local-crypto-[0-9a-f]{64}\.db", path.name)]
        require(len(stores) == 1 and stores[0].name == expected_store
                and not stores[0].is_symlink() and stores[0].is_file()
                and (size := stores[0].stat().st_size) > 0 and size % 512 == 0,
                "initialization-partial-store-unavailable", verdict="NOT_RUN")
        # The previous receipt run closed its store. Preserve the private coordination file.
        coordination.rename(self.scratch / "coordination-before-partial.db")
        before = app_tree_digest(app_tree_inventory(sqlite))
        self.initialization_phase("partial", "applicationPartialState", data=data)
        require(self.pid != receipt_pid, "initialization-partial-pid-reused", verdict="INCONCLUSIVE")
        self.stop()
        sqlite_after = app_tree_digest(app_tree_inventory(sqlite))
        self.evidence["initializationPartialSqlite"] = {"store": expected_store, "before": before, "after": sqlite_after}
        require(sqlite_after == before, "initialization-partial-local-state-changed")
        session_after = self.initialization_session(session_id)
        session["after"] = session_after
        require(session_after and session_after["secondsRemaining"] > 0
                and all(session_after[key] == session_before[key] for key in session_before if key != "secondsRemaining"),
                "initialization-partial-session-changed", verdict="INCONCLUSIVE")
        requests = receiver_before["requests"].copy()
        requests["GET /v1/session"] = requests.get("GET /v1/session", 0) + 4
        require(self.initialization_http("partial") == {**receiver_before, "requests": requests}
                and self.initialization_commit() == sql_before,
                "initialization-partial-emission-or-server-state-changed")

    def stop(self, *, activation_held=False):
        if not self.process_running(budget=False):
            already_observed = self.stages.get("launch", {}).get("verdict") == "PASS"
            raise StageError("process-already-exited", verdict="FAIL" if already_observed else "NOT_RUN")
        if activation_held:
            require("heldClosedWithoutResponse" not in self.initialization_http("beforeActivationStop"),
                    "activation-response-closed-before-stop", verdict="INCONCLUSIVE")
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
                require(row["name"] == DEVICE_NAME and re.fullmatch(UUID, device)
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
        if self.crypto:
            for name in ("hibp-fixture.log", "hibp.log"):
                try:
                    with (self.scratch / name).open("rb") as stream:
                        append_diagnostic(self.phase_diagnostics, name, stream, limit=2 * 1024 * 1024,
                                          half=64 * 1024)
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

    def run(self, *, artifact_token=None):
        mode = self.report["mode"]
        profile = self.report["profile"]
        if mode == "build":
            self.required_stages = INSPECTION_STAGES
        elif profile == "standard":
            self.required_stages += SIMULATOR_STAGES + ("launch",)
        if not self.reuse_candidate:
            self.required_stages += BUILD_STAGES + ("candidateArchive",)
        try:
            with self.stage("revision"):
                self.context.verify_runner()
                revision = self.context.revision
                require(revision is not None and revision == self.context.approved, "reviewed-sha-mismatch")
                require(revision == self.env.get("CHECKED_OUT_SHA"), "checkout-sha-mismatch")
                self.report["checkoutRevision"] = revision
                check_inputs(self.context, self.env)
                inputs = self.candidate_inputs()
            if self.reuse_candidate:
                with self.stage("toolchain"):
                    self.evidence["toolchain"] = release.verify_toolchain(self.env, profile, self.call, build=False)
                app = self.restore_candidate(artifact_token, inputs)
            else:
                app, self.process_env = release.build_release(
                    profile, self.scratch, self.report_path.parent, self.env, self.evidence, self.stage,
                    command=self.command, deadline=self.work_deadline, trace=self.note_command,
                )
                with self.stage("candidateArchive"):
                    self.publish_candidate(app, inputs)
            if mode != "build":
                with self.stage("simulatorAvailability"):
                    self.find_runtime()
                with self.stage("simulatorPreparation"):
                    self.boot()
                self.qualify(app)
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

    def qualify(self, app):
        with ExitStack() as fixtures:
            fixture = None
            try:
                if self.crypto:
                    with self.stage("hibpFixture"):
                        fixture = fixtures.enter_context(self.password_range_fixture())
                if self.initialization:
                    self.prepare_initialization(fixtures)
                self.install(app)
                if self.initialization:
                    self.observe_initialization(self.initialization_ca)
                elif self.crypto:
                    self.observe_hibp(fixture)
                else:
                    self.launch_standard()
            except Exception:
                if self.initialization_ca is not None:
                    with self.preserve_primary_error("initializationLastHttp"):
                        self.initialization_http("last")
                    with self.preserve_primary_error("initializationLastSql"):
                        self.evidence["applicationLastSql"] = self.initialization_commit(budget=False)
                raise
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


def interrupt(_signal, _frame):
    # The first signal requests orderly cleanup. Runner teardown may still preempt it.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    raise Interrupted()


def finalize_report(path, context, profile, orchestration, *, expect_report=False, mode=None,
                    download_cleanup_failed=False):
    if path.is_file():
        report = json.loads(path.read_text())
        if not report["complete"] and report["verdict"] == "NOT_RUN" and any(
            stage.get("code") in ("stage-incomplete", "interrupted") for stage in report["stages"].values()
        ):
            report["verdict"] = "INCONCLUSIVE"
    else:
        report = context.report(profile, mode)
        if expect_report:
            report["verdict"] = "INCONCLUSIVE"
            orchestration = {"verdict": "FAIL", "code": "campaign-report-missing"}
    if download_cleanup_failed:
        cleanup = StageError("candidate-download-cleanup-failed").record
        orchestration = {**orchestration, "downloadCleanup": cleanup} if "code" in orchestration else cleanup
    report["orchestration"] = orchestration
    write_report(path, report)
    return int(orchestration.get("code") in ("campaign-report-missing", "candidate-download-not-run"))


def main():
    parser = argparse.ArgumentParser()
    operation = parser.add_mutually_exclusive_group()
    operation.add_argument("--check-inputs", action="store_true")
    operation.add_argument("--finalize", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    # Keep the download credential out of even implicitly inherited child environments.
    artifact_token = os.environ.pop("CODEMAGIC_ARTIFACT_TOKEN", None)
    env = dict(os.environ)
    context = CiContext.read(env)
    selected = env.get("RUNTIME_PROFILE")
    profile = selected if selected in PROFILES else None
    mode = env.get("RUNTIME_MODE")
    if args.check_inputs:
        try:
            context.verify_runner()
            require(profile is not None, "profile-not-approved")
            check_inputs(context, env)
        except StageError as error:
            print(f"iOS runtime: {error.record['code']}")
            return 2
        return 0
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
        try:
            if env.get("INPUTS_CHECK") == "failure":
                context.verify_runner()
                require(profile is not None, "profile-not-approved")
                check_inputs(context, env)
                raise StageError("workflow-input-check-failed")
            require(mode in MODES, "mode-not-approved")
            for step, code in (
                ("NODE", "node-setup-failed"), ("RUBY_SETUP", "ruby-setup-failed"),
                ("COCOAPODS_SETUP", "cocoapods-setup-failed"), ("DOWNLOAD_DIRECTORY", "candidate-staging-failed"),
                ("DOWNLOAD", "candidate-download-unavailable"), ("CAMPAIGN", "campaign-failed"),
            ):
                require(env.get(step) != "failure", code)
            if env.get("DOWNLOAD") == "cancelled":
                raise StageError("candidate-download-cancelled", verdict="INCONCLUSIVE")
            if campaign == "cancelled" or env.get("JOB_STATUS") == "cancelled":
                raise StageError("job-cancelled", verdict="INCONCLUSIVE")
            require(mode != "observe" or env.get("DOWNLOAD") == "success", "candidate-download-not-run")
            outcome = {"verdict": "PASS" if campaign == "success" else "NOT_RUN"}
        except StageError as error:
            outcome = error.record
            if path.is_file() and outcome["code"] == "campaign-failed":
                outcome = json.loads(path.read_text()).get("orchestration", outcome)
        return finalize_report(path, context, profile, outcome, expect_report=campaign == "success", mode=mode,
                               download_cleanup_failed=env.get("DOWNLOAD_CLEANUP") == "failure")

    status = 2
    try:
        context.verify_runner()
        context.verify_workspace()
        require(profile is not None, "profile-not-approved")
        require(mode in MODES, "mode-not-approved")
        require(context.revision is not None and context.revision == context.approved,
                "reviewed-sha-mismatch")
        actual = checkout_sha(Path(context.workspace))
        require(actual == context.revision and (context.provider != "github-actions"
                or env.get("CHECKED_OUT_SHA") == actual), "checkout-sha-mismatch")
        require(not any(env.get(k, v) != v for k, v in BUILD_ENV.items() if k != "CI"),
                "runtime-environment-overrides")
        if mode != "observe":
            require(env.get("RBENV_VERSION", release.RUBY_VERSION) == release.RUBY_VERSION,
                    "runtime-environment-overrides")
        env.update(BUILD_ENV)
        env["CHECKED_OUT_SHA"] = actual
        temp_root = Path(env["RUNNER_TEMP"] if context.provider == "github-actions" else env["TMPDIR"])
        require(temp_root.is_absolute(), "runner-paths-not-approved")
        temp_root = temp_root.resolve(strict=True)
        signal.signal(signal.SIGINT, interrupt)
        signal.signal(signal.SIGTERM, interrupt)
        scratch = Path(tempfile.mkdtemp(prefix="bunny-ios-c1-", dir=temp_root))
        status = RuntimeRun(scratch, path, env, crypto=profile == "crypto-synthetic",
                            initialization=profile == "initialization").run(artifact_token=artifact_token)
        outcome = {"verdict": "PASS"} if status == 0 else {"verdict": "FAIL", "code": "campaign-failed"}
    except Interrupted:
        outcome = {"verdict": "INCONCLUSIVE", "code": "job-cancelled"}
    except StageError as error:
        outcome = error.record
    except Exception:
        append_diagnostic(proof / "diagnostics.txt", "common runtime", traceback.format_exc().encode(errors="replace"))
        outcome = {"verdict": "FAIL", "code": "campaign-bootstrap-failed"}
    status = finalize_report(path, context, profile, outcome, expect_report=status == 0,
                             mode=mode) or status
    print("iOS runtime", {0: "PASS", 1: "FAIL", 2: "NOT_RUN", 3: "INCONCLUSIVE"}[status])
    return status


if __name__ == "__main__":
    sys.exit(main())
