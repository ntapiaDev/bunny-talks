"""Check the generated project and summarize scoped Release evidence."""

import argparse
import importlib.util
import json
import plistlib
import re
import subprocess
import sys
import traceback
from pathlib import Path


MOBILE = Path(__file__).resolve().parents[2]
_runtime_spec = importlib.util.spec_from_file_location(
    "standard_runtime_inspection_support", MOBILE / "scripts/ios/run-ios-standard-runtime.py",
)
_runtime = importlib.util.module_from_spec(_runtime_spec)
sys.modules[_runtime_spec.name] = _runtime
_runtime_spec.loader.exec_module(_runtime)
BUNDLE_ID = "fr.bunnytalks.mobile"
TARGET = "BunnyTalks"
CERTIFICATE_SUFFIXES = {".cer", ".crt", ".der", ".key", ".p7b", ".p12", ".pem", ".pfx", ".mobileprovision"}
QUALIFICATION_MARKERS = (
    b"qualificationProfile", b"qualificationCompletion", b"weird-reply-before-headers",
    b"fr.bunnytalks.mobile.httpsqualification", b"bunny-https-libcurl-runtime", b"Bunny fixture",
)
CRYPTO_QUALIFICATION_MARKERS = (
    b"@open-e2ee/signal-protocol-sdk", b"account-vault-v1.json",
    b"key-envelope-recovery.json", b"native-vault-v1.json", _runtime.CRYPTO_MARKER.strip().encode(),
)
CRYPTO_SOURCES = {_runtime.CRYPTO_ENTRY.removeprefix("qualification/"), "https/password-range.ts"}
CRYPTO_NATIVE_MARKERS = (b"executeFixturePasswordRange", b"qualificationStoreAccessGroup")
CERTIFICATE_PAYLOAD = re.compile(
    rb"-----BEGIN (?:(?:(?:TRUSTED|X509) )?CERTIFICATE|(?:[A-Z0-9]+ )*PRIVATE KEY)-----"
    rb"(?:\r?\n|(?:\\r)?\\n)[A-Za-z0-9+/]{32}"
)


class CheckFailed(ValueError):
    pass


class EvidenceUnavailable(ValueError):
    pass


def check(condition, reason):
    if not condition:
        raise CheckFailed(reason)


def read_plist(path):
    with path.open("rb") as handle:
        return plistlib.load(handle)


def check_ats(plist):
    check(plist.get("NSAppTransportSecurity") == {"NSAllowsArbitraryLoads": False}, "ats")


def check_resource(path, *, allow_qualification_markers=False):
    check(path.suffix.lower() not in CERTIFICATE_SUFFIXES, "certificate-resource")
    if path.is_file():
        data = path.read_bytes()
        if not allow_qualification_markers:
            check(not any(marker in data for marker in QUALIFICATION_MARKERS), "qualification-marker")
        check(not CERTIFICATE_PAYLOAD.search(data), "certificate-or-key-payload")


def check_resources(root, *, allow_qualification_markers=False):
    check(not root.is_symlink(), "external-resource-link")
    root = root.resolve()
    for path in root.rglob("*"):
        relative = path.relative_to(root)
        check(not path.is_symlink() or path.resolve().is_relative_to(root), "external-resource-link")
        check(all("qualification" not in part.lower() for part in relative.parts), "qualification-resource")
        check_resource(path, allow_qualification_markers=allow_qualification_markers)


def check_urlsession_sources(mobile):
    native = mobile / "modules/application-https/ios"
    for root in (mobile / "src", mobile / "assets"):
        if root.exists():
            check_resources(root)
    for path in (
        mobile / "index.ts",
        mobile / "app.json",
        mobile / "package.json",
        mobile / "metro.config.js",
    ):
        check(path.is_file() and not path.is_symlink(), "https-source-tree")
        check_resource(path)
    check(not native.is_symlink() and native.resolve().is_relative_to(mobile.resolve()), "external-resource-link")
    for name in ("ApplicationHttps.podspec", "ApplicationHttpsModule.swift", "UrlSessionHttpsTransport.swift"):
        path = native / name
        check(path.is_file() and not path.is_symlink(), "https-source-tree")
        check_resource(path, allow_qualification_markers=True)
    pod = (native / "ApplicationHttps.podspec").read_text()
    check(
        re.findall(r"^\s*s\.source_files\s*=\s*(.*)$", pod, re.M)
        == ["'ApplicationHttpsModule.swift', 'UrlSessionHttpsTransport.swift'"]
        and not re.search(r"libcurl|openssl|vendor|CURL_STATICLIB", pod, re.I),
        "standard-transport-sources",
    )


def check_generated(ios, *, bundle_id=BUNDLE_ID, resources=True):
    properties = json.loads((ios / "Podfile.properties.json").read_bytes())
    check(properties.get("ios.deploymentTarget") == "16.4", "project-minimum-ios")
    check(properties.get("expo.jsEngine") == "hermes", "project-hermes")
    check(properties.get("expo.sqlite.useSQLCipher") == "true", "project-sqlcipher")
    project = (ios / f"{TARGET}.xcodeproj/project.pbxproj").read_text()
    identifiers = re.findall(r'^\s*PRODUCT_BUNDLE_IDENTIFIER = "?([\w.]+)"?;', project, re.M)
    check(set(identifiers) == {bundle_id}, "project-identity")
    check_ats(read_plist(ios / TARGET / "Info.plist"))
    if resources:
        check_resources(ios)


def check_pod_settings(settings, *, crypto=False):
    targets = {entry["target"]: entry["buildSettings"] for entry in settings}
    for name in ("ApplicationHttps", "ExpoSQLite"):
        check(targets[name].get("CONFIGURATION") == "Release", "pod-configuration")
    https = targets["ApplicationHttps"]
    flags = " ".join(
        str(https.get(name, ""))
        for name in (
            "GCC_PREPROCESSOR_DEFINITIONS",
            "SWIFT_ACTIVE_COMPILATION_CONDITIONS",
            "OTHER_CFLAGS",
            "OTHER_CPLUSPLUSFLAGS",
            "OTHER_SWIFT_FLAGS",
            "OTHER_LDFLAGS",
            "LIBRARY_SEARCH_PATHS",
            "FRAMEWORK_SEARCH_PATHS",
        )
    )
    check("BUNNY_HTTPS_QUALIFICATION" not in flags, "qualification-flags")
    check(bool(re.search(r"\bBUNNY_IOS_PASSWORD_RANGE_FIXTURE\b", flags)) == crypto, "crypto-fixture-flags")
    check(
        not re.search(
            r"BUNNY_HTTPS_URLSESSION_QUALIFICATION|CURL_STATICLIB|libcurl|openssl|(?:^|\s)-l(?:curl|ssl|crypto)\b",
            flags,
            re.I,
        ),
        "standard-transport-flags",
    )
    sqlite_flags = targets["ExpoSQLite"].get("OTHER_CFLAGS", "").split()
    check({"-DSQLITE_HAS_CODEC=1", "-DSQLCIPHER_CRYPTO_CC"} <= set(sqlite_flags), "sqlcipher-flags")


def check_bundle_sources(path, *, laboratory_sources=None):
    sources = [name.replace("\\", "/") for name in json.loads(path.read_bytes())["sources"]]
    if laboratory_sources is not None:
        fixture_sources = {
            name.rsplit("/qualification/", 1)[1]
            for name in ("/" + item for item in sources)
            if "/qualification/" in name
        }
        check(
            fixture_sources == laboratory_sources
            and not any(name.endswith("src/product/App.tsx") for name in sources),
            "laboratory-js-entry",
        )
        return
    check(any(name in ("index.ts", "./index.ts") or ("/" + name).endswith("/apps/mobile/index.ts")
              for name in sources)
          and any(name.endswith("src/product/App.tsx") for name in sources), "standard-js-entry")
    check(not any("/qualification/" in "/" + name for name in sources), "qualification-js-entry")
    check(not any(any(marker.decode() in name for marker in CRYPTO_QUALIFICATION_MARKERS)
                  for name in sources), "crypto-qualification-js-entry")


def command(*args):
    try:
        # The parent pilot captures stderr separately from the inspection JSON.
        result = _runtime.run_command(args, cwd=Path.cwd(), timeout=120, capture=True, stderr=None)
    except (OSError, subprocess.SubprocessError, _runtime.StageError):
        traceback.print_exc()
        raise EvidenceUnavailable("inspection-command-unavailable") from None
    if result.exit_code != 0:
        print(f"{Path(args[0]).name} exited with status {result.exit_code}", file=sys.stderr)
        raise EvidenceUnavailable("inspection-command-unavailable")
    return result.output


def digest(path):
    return _runtime.digest(Path(path))


def inspect_argon2(app, mobile, lock, raw_map, symbols, tool):
    ios = mobile / "ios"
    check((ios / "Pods/Manifest.lock").read_bytes() == (ios / "Podfile.lock").read_bytes(), "argon2-pod-lock")
    checksums = lock.split("\nSPEC CHECKSUMS:\n", 1)[-1].split("\n\n", 1)[0]
    pods = {}
    for name in ("ExpoArgon2", "Argon2Swift"):
        version = re.findall(rf"(?m)^  - {name} \(([0-9]+\.[0-9]+\.[0-9]+)\):?$", lock)
        checksum = re.findall(rf"(?m)^  {name}: ([0-9a-f]{{40}})$", checksums)
        check(len(version) == len(checksum) == 1, "argon2-pod-resolution")
        pods[name] = {"version": version[0], "specChecksum": checksum[0]}
    check(re.search(rb"ExpoArgon2[^\n]*(?:ExpoArgon2Module|ExpoArgon2)\.o", raw_map) and
          re.search(rb"Argon2Swift[^\n]*argon2\.o", raw_map) and
          re.search(r"(?m)^_argon2(?:_hash|_ctx|id_ctx)$", symbols), "argon2-linkage")
    source = ios / "Pods/Argon2Swift/Sources/Argon2"
    sources = ("include/argon2.h", "src/argon2.c", "src/core.c", "src/thread.c", "src/encoding.c",
               "src/blake2/blake2b.c", "src/ref.c")
    bridge = mobile / "node_modules/@sonnetstationsolutions/expo-argon2/ios/ExpoArgon2Module.swift"
    uuid = re.compile(rf"^UUID: ({_runtime.UUID}) \(arm64\) ")
    binary_uuid = uuid.match(tool("xcrun", "dwarfdump", "--uuid", str(app / TARGET)))
    check(binary_uuid, "argon2-binary-uuid")
    return {"pods": pods, "manifestLockSha256": digest(ios / "Pods/Manifest.lock"),
            "bridgeSha256": digest(bridge), "engineSourcesSha256": {name: digest(source / name) for name in sources},
            "machoUuid": binary_uuid[1]}


def inspect_release(
    derived,
    source_map,
    pod_settings,
    *,
    mobile=MOBILE,
    bundle_id=BUNDLE_ID,
    laboratory_sources=None,
    crypto=False,
    tool=None,
):
    tool = tool if tool is not None else command
    if crypto:
        check(bundle_id == _runtime.CRYPTO_BUNDLE_ID and laboratory_sources is None, "crypto-inspection-profile")
        laboratory_sources = CRYPTO_SOURCES
    check_pod_settings(json.loads(pod_settings.read_bytes()), crypto=crypto)
    check_bundle_sources(source_map, laboratory_sources=laboratory_sources)
    apps = list((derived / "Build/Products/Release-iphonesimulator").glob("*.app"))
    if not apps:
        raise EvidenceUnavailable("release-application-unavailable")
    check(len(apps) == 1, "release-application")
    app = apps[0]
    plist = read_plist(app / "Info.plist")
    check(plist.get("CFBundleIdentifier") == bundle_id and plist.get("CFBundleDisplayName") == "Bunny Talks",
          "release-identity")
    check(plist.get("MinimumOSVersion") in ("16.4", "16.4.0"), "release-plist-minimum")
    check_ats(plist)
    check_resources(app)

    executable = plist["CFBundleExecutable"]
    check(executable == TARGET, "release-executable")
    binary = app / executable
    check(tool("xcrun", "lipo", "-archs", str(binary)).split() == ["arm64"], "release-architecture")
    build = tool("xcrun", "vtool", "-show-build", str(binary))
    check(re.search(r"^\s*platform\s+IOSSIMULATOR\s*$", build, re.M), "release-platform")
    check(re.search(r"^\s*minos\s+16\.4(?:\.0)?\s*$", build, re.M), "release-macho-minimum")
    bundle = app / "main.jsbundle"
    with bundle.open("rb") as handle:
        check(handle.read(8) == bytes.fromhex("c61fbc03c103191f"), "hermes-bytecode")

    podfile_lock = mobile / "ios/Podfile.lock"
    pods = podfile_lock.read_text()
    for name in ("ApplicationHttps", "ExpoSQLite", "ExpoSecureStore", "hermes-engine"):
        check(re.search(rf"^  - {name}(?:\s|:)", pods, re.M), "native-dependencies")
    dependencies = tool("xcrun", "otool", "-L", str(binary))
    check(not re.search(r"(?:libcurl|libssl|libcrypto|libopenssl)(?:\.|/)", dependencies, re.I),
          "dynamic-transport-provider")

    maps = list(derived.rglob(f"{TARGET}-LinkMap-arm64.txt"))
    if not maps:
        raise EvidenceUnavailable("release-link-map-unavailable")
    check(len(maps) == 1, "release-link-map-ambiguous")
    if maps[0].stat().st_size > 128 * 1024 * 1024:
        raise EvidenceUnavailable("release-link-map-too-large")
    raw_map = maps[0].read_bytes()
    check(
        not re.search(r"libcurl|openssl|ApplicationHttpsLicenses", pods, re.I)
        and not any(
            re.search(r"ApplicationHttpsLicenses|lib(?:curl|openssl|ssl|crypto)\.", path.name, re.I)
            for path in app.rglob("*")
        ),
        "legacy-transport-dependency",
    )
    check(
        re.search(rb"UrlSessionHttpsTransport(?:\.o|[A-Za-z0-9_]+)", raw_map)
        and not re.search(
            rb"CurlHttpsTransport|BunnyHttpsNative|libcurl\.|libopenssl\.|libssl\.|libcrypto\.",
            raw_map,
            re.I,
        ),
        "standard-transport-link-map",
    )
    symbols = tool("xcrun", "nm", "-j", str(binary))
    check("BunnyArgon2Context" not in symbols, "xctest-code-in-main-app")
    check(not any(path.suffix == ".xctest" or path.name in ("context-probe.js", "password-derivation-v1.json")
                  for path in app.rglob("*")), "xctest-resource-in-main-app")
    check("bunny_j1e_" not in symbols, "native-evidence-isolation")
    check(not re.search(r"(?m)^_(?:curl_|SSL_|OPENSSL_|bunny_https_)", symbols)
              and "Foundation.framework/Foundation" in dependencies, "standard-transport-symbols")
    diagnostic_fields = rb"qualificationReason|qualificationStatus|qualificationBytes"
    instrumented_profile = rb"https-qualification/standard-json|BunnyHttpsStandardJson"
    binary_bytes = binary.read_bytes()
    check(not re.search(diagnostic_fields + b"|" + instrumented_profile, binary_bytes), "qualification-marker")
    check(all((marker in binary_bytes) == crypto for marker in CRYPTO_NATIVE_MARKERS),
          "crypto-native-markers")
    js_forbidden = (
        diagnostic_fields + b"|" + instrumented_profile
        if laboratory_sources is None
        else diagnostic_fields
    )
    bundle_bytes = bundle.read_bytes()
    check(not re.search(js_forbidden, bundle_bytes), "qualification-marker")
    if laboratory_sources is None:
        check(not any(marker in bundle_bytes for marker in CRYPTO_QUALIFICATION_MARKERS),
              "crypto-qualification-marker")
    result = {
        "verdict": "PASS", "bundleId": bundle_id, "displayName": "Bunny Talks",
        "configuration": "Release", "platform": "IOSSIMULATOR", "architecture": "arm64",
        "minimumOS": "16.4", "executableSha256": digest(binary),
        "hermesBundleSha256": digest(bundle), "podfileLockSha256": digest(podfile_lock),
        "linkMapSha256": digest(maps[0]),
        "ats": "default",
        "transport": "urlsession",
        "qualificationFlagsResourcesAndDiagnostics": (
            "crypto-synthetic-only" if crypto else "absent-in-checked-scope"),
        "sqlcipherReleaseFlags": True, "secureStoreInPodfileLock": True,
    }
    if crypto:
        check(_runtime.CRYPTO_MARKER.strip().encode() in bundle_bytes, "crypto-witness-missing")
        check(not re.search(instrumented_profile, bundle_bytes), "https-laboratory-marker")
        result["argon2"] = inspect_argon2(app, mobile, pods, raw_map, symbols, tool)
    return result


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="mode", required=True)
    commands.add_parser("generated").add_argument("--crypto-synthetic", action="store_true")
    commands.add_parser("urlsession-sources")
    pods = commands.add_parser("pods")
    pods.add_argument("--crypto-synthetic", action="store_true")
    pods.add_argument("pod_settings", type=Path)
    release = commands.add_parser("release")
    release.add_argument("--crypto-synthetic", action="store_true")
    for name in ("derived", "source_map", "pod_settings"):
        release.add_argument(name, type=Path)
    args = parser.parse_args()
    crypto = getattr(args, "crypto_synthetic", False)
    bundle_id = _runtime.CRYPTO_BUNDLE_ID if crypto else BUNDLE_ID
    status = 0
    try:
        if args.mode == "generated":
            check_generated(MOBILE / "ios", bundle_id=bundle_id)
            result = {"verdict": "PASS", "scope": "generated-project"}
        elif args.mode == "urlsession-sources":
            check_urlsession_sources(MOBILE)
            result = {"verdict": "PASS", "scope": "https-standard-sources", "httpsRuntime": "NOT_RUN"}
        elif args.mode == "pods":
            check_pod_settings(json.loads(args.pod_settings.read_bytes()), crypto=crypto)
            result = {"verdict": "PASS", "scope": "release-pod-settings"}
        else:
            result = inspect_release(args.derived, args.source_map, args.pod_settings,
                                     bundle_id=bundle_id, crypto=crypto)
    except CheckFailed as error:
        result, status = {"verdict": "FAIL", "reason": str(error)}, 1
    except EvidenceUnavailable as error:
        result, status = {"verdict": "NOT_RUN", "reason": str(error)}, 1
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError, plistlib.InvalidFileException):
        result, status = {"verdict": "NOT_RUN", "reason": "missing-or-unreadable-evidence"}, 1
    print(json.dumps(result, sort_keys=True, indent=2))
    return status


if __name__ == "__main__":
    raise SystemExit(main())
