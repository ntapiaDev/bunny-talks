"""Exercise active iOS Release checks with synthetic evidence."""

import importlib.util
import json
import plistlib
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch


script = Path(__file__).resolve().parents[3] / "qualification/ios/inspect-ios-standard.py"
spec = importlib.util.spec_from_file_location("inspection", script)
inspection = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspection)

STANDARD_SOURCES = [
    "apps/mobile/index.ts",
    "node_modules/expo-router/entry.js",
    "apps/mobile/src/app/_layout.tsx",
    "apps/mobile/src/app/index.tsx",
]


def release_fixture(root):
    material = root / "inspection"
    material.mkdir()
    app = root / "BunnyTalks.app"
    app.mkdir(parents=True)
    (app / "Info.plist").write_bytes(plistlib.dumps({
        "CFBundleIdentifier": inspection.BUNDLE_ID,
        "CFBundleDisplayName": "Bunny Talks",
        "MinimumOSVersion": "16.4",
        "NSAppTransportSecurity": {"NSAllowsArbitraryLoads": False},
        "CFBundleExecutable": "BunnyTalks",
    }))
    (app / "BunnyTalks").write_bytes(b"synthetic executable")
    (app / "main.jsbundle").write_bytes(bytes.fromhex("c61fbc03c103191f") + b"synthetic")
    (material / "link-map.txt").write_bytes(b"UrlSessionHttpsTransport.o\n")
    (material / "Podfile.lock").write_text(
        "  - ApplicationHttps\n  - ExpoSQLite\n  - ExpoSecureStore\n  - hermes-engine\n"
    )
    settings = material / "pod-settings.json"
    settings.write_text(json.dumps([
        {"target": "ApplicationHttps", "buildSettings": {"CONFIGURATION": "Release"}},
        {"target": "ExpoSQLite", "buildSettings": {
            "CONFIGURATION": "Release",
            "OTHER_CFLAGS": "-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC",
        }},
    ]))
    sources = material / "bundle-sources.json"
    sources.write_text(json.dumps(STANDARD_SOURCES))
    return app, material, settings, sources


def apple_command(*args):
    if args[:2] == ("codesign", "-dv"):
        return "Signature=adhoc"
    return {"lipo": "arm64", "vtool": "platform IOSSIMULATOR\nminos 16.4",
            "otool": "Foundation.framework/Foundation"}.get(args[1], "")


class StandardInspectionTest(unittest.TestCase):
    def test_initialization_requires_its_fixed_origin(self):
        inspection.check_initialization_origin({"BunnyApplicationHttpsOrigin": "https://localhost:30443"})
        with self.assertRaisesRegex(inspection.CheckFailed, "initialization-origin-mismatch"):
            inspection.check_initialization_origin({})
        for profile in ("initialization", "crypto-synthetic"):
            bundle_id = inspection.release.BUNDLE_IDS[profile]
            with self.subTest(profile=profile), patch.object(sys, "argv", [str(script), "generated", "--profile", profile]), \
                 patch.object(inspection, "check_generated") as check, patch("builtins.print"):
                self.assertEqual(inspection.main(), 0)
                check.assert_called_once_with(inspection.MOBILE / "ios", bundle_id=bundle_id)

    def test_pod_resolution_requires_the_installed_manifest_to_match(self):
        with tempfile.TemporaryDirectory() as directory:
            ios = Path(directory)
            (ios / "Pods").mkdir()
            (ios / "Podfile.lock").write_bytes(b"resolved dependencies")
            manifest = ios / "Pods/Manifest.lock"
            manifest.write_bytes(b"resolved dependencies")
            self.assertEqual(inspection.release.pod_resolution(ios), b"resolved dependencies")
            manifest.write_bytes(b"different resolution")
            with self.assertRaisesRegex(inspection.release.StageError, "pod-resolution-mismatch"):
                inspection.release.pod_resolution(ios)

    def test_command_preserves_apple_stderr_outside_the_inspection_json(self):
        apple = "import sys; print('native inspection failure', file=sys.stderr); sys.exit(9)"
        driver = (
            "import json, runpy, sys\n"
            "inspector = runpy.run_path(sys.argv[1])\n"
            "try:\n"
            "    inspector['command'](sys.argv[3], '-c', sys.argv[2])\n"
            "except inspector['EvidenceUnavailable']:\n"
            "    print(json.dumps({'verdict': 'NOT_RUN'}))\n"
            "    sys.exit(1)\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "codesign").symlink_to(sys.executable)
            for index, tool in enumerate((sys.executable, "codesign")):
                with self.subTest(tool=tool):
                    diagnostics = root / f"diagnostics-{index}.txt"
                    result = inspection.release.run_command(
                        (sys.executable, "-IB", "-c", driver, str(script), apple, tool),
                        cwd=root, timeout=5, capture=True, diagnostics=diagnostics,
                        env={"PATH": str(root)},
                    )
                    self.assertEqual(result.exit_code, 1)
                    self.assertEqual(json.loads(result.output), {"verdict": "NOT_RUN"})
                    transcript = diagnostics.read_text()
                    self.assertIn("native inspection failure", transcript)
                    self.assertIn("exited with status 9", transcript)

    def test_release_checks_transport_provenance_and_synthetic_bundle_isolation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            app, material, settings, sources = release_fixture(root)

            probe_linked = False

            def fake_command(*args):
                if args[:3] == ("xcrun", "nm", "-j") and probe_linked:
                    return "_bunny_j1e_arm"
                return apple_command(*args)

            with patch.object(inspection, "command", side_effect=fake_command):
                result = inspection.inspect_release(app, material)
            self.assertEqual(result["verdict"], "PASS")
            self.assertEqual(result["transport"], "urlsession")
            executable = app / "BunnyTalks"
            for key, path in (("executableSha256", executable), ("hermesBundleSha256", app / "main.jsbundle"),
                              ("linkMapSha256", material / "link-map.txt")):
                self.assertEqual(result[key], inspection.release.digest(path))
            original = executable.read_bytes()
            diagnostic_fields = b"\0qualificationReason\0qualificationStatus\0qualificationBytes"
            crypto_markers = b"\0" + b"\0".join(inspection.CRYPTO_NATIVE_MARKERS)
            with patch.object(inspection, "command", side_effect=fake_command):
                for markers, reason in ((diagnostic_fields, "qualification-marker"),
                                        (crypto_markers, "crypto-native-markers")):
                    executable.write_bytes(original + markers)
                    with self.assertRaisesRegex(inspection.CheckFailed, reason):
                        inspection.inspect_release(app, material)

            bundle_id = inspection.release.CRYPTO_BUNDLE_ID
            info = app / "Info.plist"
            plist = plistlib.loads(info.read_bytes())
            plist["CFBundleIdentifier"] = bundle_id
            info.write_bytes(plistlib.dumps(plist))
            bundle = app / "main.jsbundle"
            bundle.write_bytes(bundle.read_bytes() + inspection.release.CRYPTO_MARKER.strip().encode()
                               + b"passwordRangeWitness")
            sources.write_text(json.dumps([
                f"apps/mobile/qualification/{name}" for name in sorted(inspection.CRYPTO_SOURCES)
            ]))
            rows = json.loads(settings.read_bytes())
            with self.assertRaisesRegex(inspection.CheckFailed, "crypto-fixture-flags"):
                inspection.check_pod_settings(rows, crypto=True)
            rows[0]["buildSettings"]["SWIFT_ACTIVE_COMPILATION_CONDITIONS"] = "BUNNY_IOS_PASSWORD_RANGE_FIXTURE"
            settings.write_text(json.dumps(rows))
            executable.write_bytes(original + crypto_markers + diagnostic_fields)
            with patch.object(inspection, "command", side_effect=fake_command), \
                 patch.object(inspection, "inspect_argon2", return_value={"machoUuid": "fixture"}):
                result = inspection.inspect_release(app, material,
                                                    bundle_id=bundle_id, crypto=True)
                self.assertEqual(result["verdict"], "PASS")
                self.assertEqual(result["argon2"], {"machoUuid": "fixture"})
                for path, marker, reason in (
                    (executable, b"/v1/https-qualification/standard-json/", "qualification-marker"),
                    (executable, b"qualificationStoreAccessGroup", "crypto-native-markers"),
                    (bundle, b"Bunny fixture J1!", "qualification-marker"),
                    (bundle, b"qualificationReason", "qualification-marker"),
                    (bundle, b"BunnyHttpsStandardJson", "https-laboratory-marker"),
                ):
                    with self.subTest(artifact=path.name, marker=marker):
                        accepted = path.read_bytes()
                        path.write_bytes(accepted + marker)
                        with self.assertRaisesRegex(inspection.CheckFailed, reason):
                            inspection.inspect_release(app, material,
                                                       bundle_id=bundle_id, crypto=True)
                        path.write_bytes(accepted)
                companion = app / "PlugIns" / "BunnyArgon2Contexts.xctest"
                companion.mkdir(parents=True)
                with self.assertRaisesRegex(inspection.CheckFailed, "xctest-resource-in-main-app"):
                    inspection.inspect_release(app, material,
                                               bundle_id=bundle_id, crypto=True)
                companion.rmdir()
                probe_linked = True
                with self.assertRaisesRegex(inspection.CheckFailed, "native-evidence-isolation"):
                    inspection.inspect_release(app, material,
                                               bundle_id=bundle_id, crypto=True)

    def test_refuses_qualification_flags_and_plain_sqlite(self):
        https = {"CONFIGURATION": "Release", "GCC_PREPROCESSOR_DEFINITIONS": "CURL_STATICLIB=1"}
        sqlite = {"CONFIGURATION": "Release", "OTHER_CFLAGS": "-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC"}
        settings = [
            {"target": "ApplicationHttps", "buildSettings": https},
            {"target": "ExpoSQLite", "buildSettings": sqlite},
        ]
        with self.assertRaisesRegex(inspection.CheckFailed, "standard-transport-flags"):
            inspection.check_pod_settings(settings)
        https["GCC_PREPROCESSOR_DEFINITIONS"] = ""
        https["SWIFT_ACTIVE_COMPILATION_CONDITIONS"] = "BUNNY_IOS_PASSWORD_RANGE_FIXTURE"
        with self.assertRaisesRegex(inspection.CheckFailed, "crypto-fixture-flags"):
            inspection.check_pod_settings(settings)
        del https["SWIFT_ACTIVE_COMPILATION_CONDITIONS"]
        sqlite["OTHER_CFLAGS"] = ""
        with self.assertRaisesRegex(inspection.CheckFailed, "sqlcipher-flags"):
            inspection.check_pod_settings(settings)

    def test_refuses_qualification_bundle_sources(self):
        inspection.check_bundle_sources(STANDARD_SOURCES)
        for source in STANDARD_SOURCES:
            with self.subTest(source=source), self.assertRaisesRegex(inspection.CheckFailed, "standard-js-entry"):
                inspection.check_bundle_sources([item for item in STANDARD_SOURCES if item != source])
        with self.assertRaisesRegex(inspection.CheckFailed, "qualification-js-entry"):
            inspection.check_bundle_sources(STANDARD_SOURCES + ["apps/mobile/qualification/android/initialization-entry.tsx"])

    def test_refuses_router_sources_in_qualification_bundles(self):
        for flag in ("crypto", "initialization"):
            for source in STANDARD_SOURCES[1:]:
                with self.subTest(flag=flag, source=source), self.assertRaisesRegex(
                    inspection.CheckFailed, "qualification-router-js-entry"
                ):
                    inspection.check_bundle_sources([source], **{flag: True})

    def test_refuses_crypto_qualification_sources(self):
        for marker in (
            "node_modules/@open-e2ee/signal-protocol-sdk/client.js",
            "packages/crypto/backup/tests/fixtures/account-vault-v1.json",
        ):
            with self.subTest(marker=marker), self.assertRaisesRegex(inspection.CheckFailed, "crypto-qualification-js-entry"):
                inspection.check_bundle_sources(STANDARD_SOURCES + [marker])

    def test_crypto_bundle_allowlist_keeps_product_and_https_entries_out(self):
        required = ["apps/mobile/qualification/" + name for name in sorted(inspection.CRYPTO_SOURCES)]
        inspection.check_bundle_sources(required, crypto=True)
        for sources in (required[1:],
                        required + ["apps/mobile/qualification/android/crypto/diagnostics.ts"],
                        required + ["packages/crypto/backup/tests/fixtures/account-vault-v1.json"],
                        required + ["apps/mobile/qualification/ios/initialization-entry.tsx"]):
            with self.assertRaisesRegex(inspection.CheckFailed, "laboratory-js-entry"):
                inspection.check_bundle_sources(sources, crypto=True)

    def test_refuses_qualification_resources_markers_and_ats_exceptions(self):
        inspection.check_ats({"NSAppTransportSecurity": {"NSAllowsArbitraryLoads": False}})
        with self.assertRaisesRegex(inspection.CheckFailed, "ats"):
            inspection.check_ats({"NSAppTransportSecurity": {"NSAllowsArbitraryLoads": True}})
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            app = root / "BunnyTalks"
            app.write_bytes(b"standard content")
            inspection.check_resources(root)
            app.write_bytes(b"qualificationCompletion")
            with self.assertRaisesRegex(inspection.CheckFailed, "qualification-marker"):
                inspection.check_resources(root)
            app.write_bytes(b"-----BEGIN CERTIFICATE-----\\n" + b"A" * 32)
            with self.assertRaisesRegex(inspection.CheckFailed, "certificate-or-key-payload"):
                inspection.check_resources(root)
            app.unlink()
            (root / "ca.cer").touch()
            with self.assertRaisesRegex(inspection.CheckFailed, "certificate-resource"):
                inspection.check_resources(root)
            checkout = root / "checkout"
            mobile = checkout / "apps/mobile"
            mobile.mkdir(parents=True)
            for name in ("index.ts", "app.json", "package.json", "metro.config.js"):
                (mobile / name).touch()
            bunny_ui = checkout / "packages/bunny-ui"
            sources_root = bunny_ui / "src"
            sources_root.mkdir(parents=True)
            manifest = bunny_ui / "package.json"
            manifest.write_text("{}")
            native = mobile / "modules/application-https/ios"
            shutil.copytree(inspection.MOBILE / "modules/application-https/ios", native)
            podspec = native / "ApplicationHttps.podspec"
            pod = podspec.read_text()
            sources = "'ApplicationHttpsModule.swift', 'UrlSessionHttpsTransport.swift'"
            self.assertIn(sources, pod)
            podspec.write_text(pod.replace(sources,
                                           "'UrlSessionHttpsTransport.swift',  'ApplicationHttpsModule.swift'"))
            inspection.check_urlsession_sources(mobile)
            resource = sources_root / "screen.tsx"
            resource.write_bytes(b"qualificationCompletion")
            with self.assertRaisesRegex(inspection.CheckFailed, "qualification-marker"):
                inspection.check_urlsession_sources(mobile)
            resource.unlink()
            manifest.write_bytes(b"Bunny fixture")
            with self.assertRaisesRegex(inspection.CheckFailed, "qualification-marker"):
                inspection.check_urlsession_sources(mobile)
            manifest.write_text("{}")
            outside = root / "outside-checkout"
            bunny_ui.rename(outside)
            bunny_ui.symlink_to(outside, target_is_directory=True)
            with self.assertRaisesRegex(inspection.CheckFailed, "external-resource-link"):
                inspection.check_urlsession_sources(mobile)
            bunny_ui.unlink()
            outside.rename(bunny_ui)
            podspec.write_text(pod.replace("'UrlSessionHttpsTransport.swift'", "'*.swift'"))
            with self.assertRaisesRegex(inspection.CheckFailed, "standard-transport-sources"):
                inspection.check_urlsession_sources(mobile)


if __name__ == "__main__":
    unittest.main()
