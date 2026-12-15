"""Check the generated project and summarize scoped Release evidence."""

import argparse
import hashlib
import json
import plistlib
import re
import subprocess
import sys
import traceback
from pathlib import Path


MOBILE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ios_release as release
sys.path.pop(0)
BUNDLE_ID = release.BUNDLE_ID
TARGET = release.EXECUTABLE
CERTIFICATE_SUFFIXES = {".cer", ".crt", ".der", ".key", ".p7b", ".p12", ".pem", ".pfx", ".mobileprovision"}
QUALIFICATION_MARKERS = (
    b"qualificationProfile", b"qualificationCompletion", b"weird-reply-before-headers",
    b"fr.bunnytalks.mobile.httpsqualification", b"bunny-https-libcurl-runtime", b"Bunny fixture",
)
CRYPTO_QUALIFICATION_MARKERS = (
    b"@open-e2ee/signal-protocol-sdk", b"account-vault-v1.json",
    b"key-envelope-recovery.json", b"native-vault-v1.json", release.CRYPTO_MARKER.strip().encode(),
)
CRYPTO_SOURCES = {
    release.CRYPTO_ENTRY.removeprefix("qualification/"),
    "ios/password-range.ts",
}
CRYPTO_NATIVE_MARKERS = (b"executeFixturePasswordRange", b"passwordRangeWitness")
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


def check_initialization_origin(plist):
    check(plist.get("BunnyApplicationHttpsOrigin") == "https://localhost:30443",
          "initialization-origin-mismatch")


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
    checkout = mobile.resolve().parents[1]
    bunny_ui = checkout / "packages/bunny-ui"
    check(not bunny_ui.is_symlink() and bunny_ui.resolve().is_relative_to(checkout), "external-resource-link")
    ui_sources = bunny_ui / "src"
    check(ui_sources.is_dir(), "bunny-ui-source-tree")
    check_resources(ui_sources)
    for root in (mobile / "src", mobile / "assets"):
        if root.exists():
            check_resources(root)
    for path in (
        mobile / "index.ts",
        mobile / "app.json",
        mobile / "package.json",
        mobile / "metro.config.js",
        bunny_ui / "package.json",
    ):
        check(path.is_file() and not path.is_symlink(), "https-source-tree")
        check_resource(path)
    check(not native.is_symlink() and native.resolve().is_relative_to(mobile.resolve()), "external-resource-link")
    for name in ("ApplicationHttps.podspec", "ApplicationHttpsModule.swift", "UrlSessionHttpsTransport.swift"):
        path = native / name
        check(path.is_file() and not path.is_symlink(), "https-source-tree")
        check_resource(path, allow_qualification_markers=True)
    pod = (native / "ApplicationHttps.podspec").read_text()
    sources = re.findall(r"^\s*s\.source_files\s*=\s*(.*)$", pod, re.M)
    check(
        len(sources) == 1
        and {name.strip() for name in sources[0].split(",")}
        == {"'ApplicationHttpsModule.swift'", "'UrlSessionHttpsTransport.swift'"}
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
    plist = read_plist(ios / TARGET / "Info.plist")
    check_ats(plist)
    if bundle_id == release.INITIALIZATION_BUNDLE_ID:
        check_initialization_origin(plist)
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
    check(bool(re.search(r"\bBUNNY_IOS_PASSWORD_RANGE_FIXTURE\b", flags)) == crypto, "crypto-fixture-flags")
    check(
        not re.search(
            r"CURL_STATICLIB|libcurl|openssl|(?:^|\s)-l(?:curl|ssl|crypto)\b",
            flags,
            re.I,
        ),
        "standard-transport-flags",
    )
    sqlite_flags = targets["ExpoSQLite"].get("OTHER_CFLAGS", "").split()
    check({"-DSQLITE_HAS_CODEC=1", "-DSQLCIPHER_CRYPTO_CC"} <= set(sqlite_flags), "sqlcipher-flags")


def check_bundle_sources(sources, *, crypto=False, initialization=False):
    check(isinstance(sources, list) and all(isinstance(name, str) for name in sources), "bundle-sources-invalid")
    sources = ["/" + name.replace("\\", "/").removeprefix("./") for name in sources]
    fixture_sources = {
        name.rsplit("/qualification/", 1)[1]
        for name in sources
        if "/qualification/" in name
    }
    if initialization or crypto:
        check(not any("/src/app/" in name or "/expo-router/" in name for name in sources),
              "qualification-router-js-entry")
    if initialization:
        check(fixture_sources == {
            release.INITIALIZATION_ENTRY.removeprefix("qualification/"),
            "ios/initialization.ts",
            "initialization/initial-device-qualification-host.ts",
            "initialization/initial-device-qualification-runtime.ts",
            "initialization/initial-device-qualification-diagnostics.ts",
        }, "initialization-js-entry")
        check(any(name.endswith("/src/vault/bootstrap/initial-device-application.ts") for name in sources),
              "initialization-product-sources")
        return
    if crypto:
        check(
            fixture_sources == CRYPTO_SOURCES
            and not any(any(marker.decode() in name for marker in CRYPTO_QUALIFICATION_MARKERS)
                        for name in sources),
            "laboratory-js-entry",
        )
        return
    check(any(name == "/index.ts" or name.endswith("/apps/mobile/index.ts") for name in sources)
          and all(any(name.endswith(suffix) for name in sources)
                  for suffix in ("/expo-router/entry.js", "/src/app/_layout.tsx", "/src/app/index.tsx")),
          "standard-js-entry")
    check(not fixture_sources, "qualification-js-entry")
    check(not any(any(marker.decode() in name for marker in CRYPTO_QUALIFICATION_MARKERS)
                  for name in sources), "crypto-qualification-js-entry")


def command(*args):
    try:
        # The parent pilot captures stderr separately from the inspection JSON.
        result = release.run_command(args, cwd=Path.cwd(), timeout=120, capture=True, stderr=None, merge_output=args[0] == "codesign")
    except (OSError, subprocess.SubprocessError, release.StageError):
        traceback.print_exc()
        raise EvidenceUnavailable("inspection-command-unavailable") from None
    if result.exit_code != 0:
        print(f"{Path(args[0]).name} exited with status {result.exit_code}", file=sys.stderr)
        if args[0] == "codesign" and result.output:
            print(result.output, file=sys.stderr)
        raise EvidenceUnavailable("inspection-command-unavailable")
    return result.output


def inspect_argon2(app, material, lock, raw_map, symbols, tool):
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
    uuid = re.compile(rf"^UUID: ({release.UUID}) \(arm64\) ")
    binary_uuid = uuid.match(tool("xcrun", "dwarfdump", "--uuid", str(app / TARGET)))
    check(binary_uuid, "argon2-binary-uuid")
    provenance = release.read_json(material / "argon2-sources.json")
    return {"pods": pods, "bridgeSha256": provenance["bridgeSha256"],
            "engineSourcesSha256": provenance["engineSourcesSha256"], "machoUuid": binary_uuid[1]}


def inspect_release(app, material, *, bundle_id=BUNDLE_ID, crypto=False, tool=None):
    tool = tool if tool is not None else command
    if crypto:
        check(bundle_id == release.CRYPTO_BUNDLE_ID, "crypto-inspection-profile")
    check_pod_settings(json.loads((material / "pod-settings.json").read_bytes()), crypto=crypto)
    initialization = bundle_id == release.INITIALIZATION_BUNDLE_ID
    sources = json.loads((material / "bundle-sources.json").read_bytes())
    check_bundle_sources(sources, crypto=crypto, initialization=initialization)
    plist = read_plist(app / "Info.plist")
    check(plist.get("CFBundleIdentifier") == bundle_id and plist.get("CFBundleDisplayName") == "Bunny Talks",
          "release-identity")
    check(plist.get("MinimumOSVersion") in ("16.4", "16.4.0"), "release-plist-minimum")
    check_ats(plist)
    if initialization:
        check_initialization_origin(plist)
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

    lock = material / "Podfile.lock"
    pods = lock.read_text()
    for name in ("ApplicationHttps", "ExpoSQLite", "ExpoSecureStore", "hermes-engine"):
        check(re.search(rf"^  - {name}(?:\s|:)", pods, re.M), "native-dependencies")
    dependencies = tool("xcrun", "otool", "-L", str(binary))
    check(not re.search(r"(?:libcurl|libssl|libcrypto|libopenssl)(?:\.|/)", dependencies, re.I),
          "dynamic-transport-provider")

    link_map = material / "link-map.txt"
    if link_map.stat().st_size > release.LINK_MAP_LIMIT:
        raise EvidenceUnavailable("release-link-map-too-large")
    raw_map = link_map.read_bytes()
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
    # The synthetic HIBP delegate shares the native diagnostic fields.
    check(not re.search(instrumented_profile, binary_bytes)
          and (crypto or not re.search(diagnostic_fields, binary_bytes)), "qualification-marker")
    check(b"qualificationStoreAccessGroup" not in binary_bytes
          and all((marker in binary_bytes) == crypto for marker in CRYPTO_NATIVE_MARKERS),
          "crypto-native-markers")
    bundle_bytes = bundle.read_bytes()
    check(not re.search(diagnostic_fields, bundle_bytes), "qualification-marker")
    check(not re.search(instrumented_profile, bundle_bytes), "https-laboratory-marker")
    check((b"passwordRangeWitness" in bundle_bytes) == crypto, "crypto-native-markers")
    check((release.INITIALIZATION_MARKER.strip().encode() in bundle_bytes) == initialization,
          "initialization-js-marker")
    if not crypto and not initialization:
        check(not any(marker in bundle_bytes for marker in CRYPTO_QUALIFICATION_MARKERS),
              "crypto-qualification-marker")
    result = {
        "verdict": "PASS", "bundleId": bundle_id, "displayName": "Bunny Talks",
        "configuration": "Release", "platform": "IOSSIMULATOR", "architecture": "arm64",
        "minimumOS": "16.4", "executableSha256": hashlib.sha256(binary_bytes).hexdigest(),
        "hermesBundleSha256": hashlib.sha256(bundle_bytes).hexdigest(), "podfileLockSha256": release.digest(lock),
        "linkMapSha256": hashlib.sha256(raw_map).hexdigest(),
        "ats": "default",
        "transport": "urlsession",
        "qualificationFlagsResourcesAndDiagnostics": (
            "crypto-synthetic-only" if crypto else "absent-in-checked-scope"),
        "sqlcipherReleaseFlags": True, "secureStoreInPodfileLock": True,
    }
    if crypto:
        check(release.CRYPTO_MARKER.strip().encode() in bundle_bytes, "crypto-witness-missing")
    if crypto or initialization:
        tool("codesign", "--verify", "--deep", "--strict", str(app))
        signing = tool("codesign", "-dv", str(app))
        check(re.search(r"(?m)^Signature=adhoc$", signing), "qualification-signature")
    if initialization:
        raw = tool("xcrun", "otool-classic", "-X", "-s", "__TEXT", "__entitlements", str(binary))
        # otool-classic prints an address followed by little-endian words, then any tail bytes.
        section = b"".join(bytes.fromhex(word)[::-1] for line in raw.splitlines() for word in line.split()[1:])
        groups = plistlib.loads(section.rstrip(b"\0"))
        identity = groups.get("application-identifier")
        pattern = rf"(?:[A-Z0-9]{{10}}\.)?{re.escape(bundle_id)}"
        check(isinstance(identity, str) and re.fullmatch(pattern, identity),
              "initialization-keychain-identity")
        check(groups.get("keychain-access-groups", [identity]) == [identity],
              "initialization-keychain-groups")
        result["infoPlistSha256"] = release.digest(app / "Info.plist")
        result["keychainEntitlements"] = {"simulatedXml": identity, "simulatedDer": "NOT_RUN"}
    if crypto or initialization:
        result["argon2"] = inspect_argon2(app, material, pods, raw_map, symbols, tool)
    return result


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="mode", required=True)
    generated = commands.add_parser("generated")
    commands.add_parser("urlsession-sources")
    pods = commands.add_parser("pods")
    pods.add_argument("pod_settings", type=Path)
    release_parser = commands.add_parser("release")
    for parser_for_profile in (generated, pods, release_parser):
        parser_for_profile.add_argument("--profile", choices=release.PROFILES, default="standard")
    for name in ("app", "material"):
        release_parser.add_argument(name, type=Path)
    args = parser.parse_args()
    profile = getattr(args, "profile", "standard")
    bundle_id = release.BUNDLE_IDS[profile]
    status = 0
    try:
        if args.mode == "generated":
            check_generated(MOBILE / "ios", bundle_id=bundle_id)
            result = {"verdict": "PASS", "scope": "generated-project"}
        elif args.mode == "urlsession-sources":
            check_urlsession_sources(MOBILE)
            result = {"verdict": "PASS", "scope": "https-standard-sources", "httpsRuntime": "NOT_RUN"}
        elif args.mode == "pods":
            check_pod_settings(json.loads(args.pod_settings.read_bytes()), crypto=profile == "crypto-synthetic")
            result = {"verdict": "PASS", "scope": "release-pod-settings"}
        else:
            result = inspect_release(args.app, args.material, bundle_id=bundle_id,
                                     crypto=profile == "crypto-synthetic")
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
