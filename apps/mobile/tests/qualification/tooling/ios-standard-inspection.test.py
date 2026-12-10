"""Exercise active iOS Release checks with synthetic evidence."""

import importlib.util
import json
import plistlib
from pathlib import Path
import shlex
import sys
import tempfile
import unittest
from unittest.mock import patch


script = Path(__file__).resolve().parents[3] / "scripts/ios/inspect-ios-standard.py"
spec = importlib.util.spec_from_file_location("inspection", script)
inspection = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspection)
lab_spec = importlib.util.spec_from_file_location("https_lab", script.with_name("run-ios-standard-https-lab.py"))
lab = importlib.util.module_from_spec(lab_spec)
lab_spec.loader.exec_module(lab)


def release_fixture(root):
    derived = root / "DerivedData"
    app = derived / "Build/Products/Release-iphonesimulator/BunnyTalks.app"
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
    link_map = derived / "BunnyTalks-LinkMap-arm64.txt"
    link_map.write_bytes(b"UrlSessionHttpsTransport.o\n")
    mobile = root / "apps/mobile"
    (mobile / "ios").mkdir(parents=True)
    (mobile / "ios/Podfile.lock").write_text(
        "  - ApplicationHttps\n  - ExpoSQLite\n  - ExpoSecureStore\n  - hermes-engine\n"
    )
    (mobile / "ios/Pods").mkdir()
    (mobile / "ios/Pods/Manifest.lock").write_bytes((mobile / "ios/Podfile.lock").read_bytes())
    settings = root / "pods.json"
    settings.write_text(json.dumps([
        {"target": "ApplicationHttps", "buildSettings": {"CONFIGURATION": "Release"}},
        {"target": "ExpoSQLite", "buildSettings": {
            "CONFIGURATION": "Release",
            "OTHER_CFLAGS": "-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC",
        }},
    ]))
    source_map = root / "bundle.map"
    source_map.write_text(json.dumps({"sources": [
        "apps/mobile/index.ts", "apps/mobile/src/product/App.tsx",
    ]}))
    return derived, app, mobile, settings, source_map


def apple_command(*args):
    return {"lipo": "arm64", "vtool": "platform IOSSIMULATOR\nminos 16.4",
            "otool": "Foundation.framework/Foundation"}.get(args[1], "")


class StandardInspectionTest(unittest.TestCase):
    def test_initialization_requires_its_fixed_origin(self):
        inspection.check_initialization_origin({"BunnyApplicationHttpsOrigin": "https://localhost:30443"})
        with self.assertRaisesRegex(inspection.CheckFailed, "initialization-origin-mismatch"):
            inspection.check_initialization_origin({})

    def test_pod_resolution_requires_the_installed_manifest_to_match(self):
        with tempfile.TemporaryDirectory() as directory:
            _, _, mobile, _, _ = release_fixture(Path(directory))
            ios = mobile / "ios"
            lock, fingerprint = inspection.pod_resolution(ios)
            self.assertEqual(lock, (ios / "Podfile.lock").read_text())
            self.assertEqual(fingerprint, inspection.digest(ios / "Podfile.lock"))
            (ios / "Pods/Manifest.lock").write_text("different resolution")
            with self.assertRaisesRegex(inspection.CheckFailed, "pod-resolution-mismatch"):
                inspection.pod_resolution(ios)

    def test_command_preserves_apple_stderr_outside_the_inspection_json(self):
        apple = "import sys; print('native inspection failure', file=sys.stderr); sys.exit(9)"
        driver = (
            "import json, runpy, sys\n"
            "inspector = runpy.run_path(sys.argv[1])\n"
            "try:\n"
            "    inspector['command'](sys.executable, '-c', sys.argv[2])\n"
            "except inspector['EvidenceUnavailable']:\n"
            "    print(json.dumps({'verdict': 'NOT_RUN'}))\n"
            "    sys.exit(1)\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            diagnostics = root / "diagnostics.txt"
            result = inspection._runtime.run_command(
                (sys.executable, "-IB", "-c", driver, str(script), apple),
                cwd=root, timeout=5, capture=True, diagnostics=diagnostics,
            )
            self.assertEqual(result.exit_code, 1)
            self.assertEqual(json.loads(result.output), {"verdict": "NOT_RUN"})
            transcript = diagnostics.read_text()
            self.assertIn("native inspection failure", transcript)
            self.assertIn("exited with status 9", transcript)

    def test_release_checks_transport_provenance_and_synthetic_bundle_isolation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            derived, app, mobile, settings, source_map = release_fixture(root)

            probe_linked = False

            def fake_command(*args):
                if args[:3] == ("xcrun", "nm", "-j") and probe_linked:
                    return "_bunny_j1e_arm"
                return apple_command(*args)

            with patch.object(inspection, "command", side_effect=fake_command):
                result = inspection.inspect_release(derived, source_map, settings, mobile=mobile)
            self.assertEqual(result["verdict"], "PASS")
            self.assertEqual(result["transport"], "urlsession")
            executable = app / "BunnyTalks"
            original = executable.read_bytes()
            diagnostic_fields = b"\0qualificationReason\0qualificationStatus\0qualificationBytes"
            crypto_markers = b"\0" + b"\0".join(inspection.CRYPTO_NATIVE_MARKERS)
            with patch.object(inspection, "command", side_effect=fake_command):
                for markers, reason in ((diagnostic_fields, "qualification-marker"),
                                        (crypto_markers, "crypto-native-markers")):
                    executable.write_bytes(original + markers)
                    with self.assertRaisesRegex(inspection.CheckFailed, reason):
                        inspection.inspect_release(derived, source_map, settings, mobile=mobile)

            bundle_id = inspection._runtime.CRYPTO_BUNDLE_ID
            info = app / "Info.plist"
            plist = plistlib.loads(info.read_bytes())
            plist["CFBundleIdentifier"] = bundle_id
            info.write_bytes(plistlib.dumps(plist))
            bundle = app / "main.jsbundle"
            bundle.write_bytes(bundle.read_bytes() + inspection._runtime.CRYPTO_MARKER.strip().encode()
                               + b"passwordRangeWitness")
            source_map.write_text(json.dumps({"sources": [
                f"apps/mobile/qualification/{name}" for name in sorted(inspection.CRYPTO_SOURCES)
            ]}))
            rows = json.loads(settings.read_bytes())
            with self.assertRaisesRegex(inspection.CheckFailed, "crypto-fixture-flags"):
                inspection.check_pod_settings(rows, crypto=True)
            rows[0]["buildSettings"]["SWIFT_ACTIVE_COMPILATION_CONDITIONS"] = "BUNNY_IOS_PASSWORD_RANGE_FIXTURE"
            settings.write_text(json.dumps(rows))
            executable.write_bytes(original + crypto_markers + diagnostic_fields)
            with patch.object(inspection, "command", side_effect=fake_command), \
                 patch.object(inspection, "inspect_argon2", return_value={"machoUuid": "fixture"}):
                result = inspection.inspect_release(derived, source_map, settings, mobile=mobile,
                                                    bundle_id=bundle_id, crypto=True)
                self.assertEqual(result["verdict"], "PASS")
                self.assertEqual(result["argon2"], {"machoUuid": "fixture"})
                for path, marker, reason in (
                    (executable, b"/v1/https-qualification/standard-json/", "qualification-marker"),
                    (bundle, b"Bunny fixture J1!", "qualification-marker"),
                    (bundle, b"qualificationReason", "qualification-marker"),
                    (bundle, b"BunnyHttpsStandardJson", "https-laboratory-marker"),
                ):
                    with self.subTest(artifact=path.name, marker=marker):
                        accepted = path.read_bytes()
                        path.write_bytes(accepted + marker)
                        with self.assertRaisesRegex(inspection.CheckFailed, reason):
                            inspection.inspect_release(derived, source_map, settings, mobile=mobile,
                                                       bundle_id=bundle_id, crypto=True)
                        path.write_bytes(accepted)
                companion = app / "PlugIns" / "BunnyArgon2Contexts.xctest"
                companion.mkdir(parents=True)
                with self.assertRaisesRegex(inspection.CheckFailed, "xctest-resource-in-main-app"):
                    inspection.inspect_release(derived, source_map, settings, mobile=mobile,
                                               bundle_id=bundle_id, crypto=True)
                companion.rmdir()
                probe_linked = True
                with self.assertRaisesRegex(inspection.CheckFailed, "native-evidence-isolation"):
                    inspection.inspect_release(derived, source_map, settings, mobile=mobile,
                                               bundle_id=bundle_id, crypto=True)

    def test_lab_uses_standard_pod_and_release_inspection_contracts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _, app, mobile, settings, source_map = release_fixture(root)
            info = app / "Info.plist"
            plist = plistlib.loads(info.read_bytes())
            info.write_bytes(plistlib.dumps({**plist, "CFBundleIdentifier": lab.BUNDLE, lab.ORIGIN_KEY: lab.ORIGIN}))
            source_map.write_text(json.dumps({"sources": [
                "apps/mobile/" + lab.ENTRY, "apps/mobile/qualification/https/ios-standard-https-lab-plan.ts",
                "apps/mobile/qualification/https/standard-json-scenarios.ts",
            ]}))
            rows = json.loads(settings.read_bytes())
            https = rows[0]["buildSettings"]
            https.update(PRODUCT_MODULE_NAME="ApplicationHttps", IPHONEOS_DEPLOYMENT_TARGET="16.4",
                         SWIFT_OPTIMIZATION_LEVEL="-O")
            settings.write_text(json.dumps(rows))
            swift_sources = [mobile / "modules/application-https/ios" / file for file in lab.NATIVE_FILES
                             if file.endswith(".swift")]
            swift = ["swiftc", "-module-name", "ApplicationHttps", "-target", "arm64-apple-ios16.4-simulator",
                     "-sdk", "/Xcode/iPhoneSimulator.sdk", "-O", *map(str, swift_sources)]
            (root / "xcodebuild.log").write_text(
                "SwiftDriver ApplicationHttps normal arm64 swift (in target 'ApplicationHttps' from project 'Pods')\n"
                "    builtin-SwiftDriver -- " + shlex.join(swift) + "\n"
            )
            bundle = app / "main.jsbundle"
            bundle.write_bytes(bundle.read_bytes() + b"BunnyHttpsStandardJson")
            campaign = lab.Campaign(root / "report.json", {"HOME": str(root), "GH_TOKEN": "fixture-token"})
            campaign.mobile, campaign.staged = mobile, root
            campaign.output, campaign.settings, campaign.app = root, settings, app
            with patch.object(lab.c1.RuntimeRun, "verify_toolchain"), patch.object(lab.c1.RuntimeRun, "find_runtime"):
                campaign.scratch = root
                campaign.toolchain()

            def isolated_apple_command(args, *, env, **kwargs):
                self.assertEqual(env["HOME"], str(root))
                self.assertNotIn("GH_TOKEN", env)
                return lab.c1.CommandResult(0, apple_command(*args))

            campaign.runner.command = isolated_apple_command

            self.assertEqual(lab.pod_settings(settings)["SWIFT_OPTIMIZATION_LEVEL"], "-O")
            with patch.object(lab.inspection, "command", side_effect=AssertionError("unisolated inspection")):
                result = campaign.provenance()
                self.assertEqual(result["verdict"], "PASS")
                self.assertEqual(result["executableSha256"], campaign.hashes["executableSha256"])
                self.assertEqual(result["hermesBundleSha256"], campaign.hashes["hermesBundleSha256"])

                executable = app / "BunnyTalks"
                accepted = executable.read_bytes()
                executable.write_bytes(accepted + b"\0qualificationStatus")
                with self.assertRaisesRegex(lab.inspection.CheckFailed, "qualification-marker"):
                    campaign.provenance()
                executable.write_bytes(accepted)

                https["SWIFT_ACTIVE_COMPILATION_CONDITIONS"] = lab.MACRO
                settings.write_text(json.dumps(rows))
                with self.assertRaisesRegex(lab.inspection.CheckFailed, "standard-transport-flags"):
                    lab.pod_settings(settings)
                with self.assertRaisesRegex(lab.inspection.CheckFailed, "standard-transport-flags"):
                    campaign.provenance()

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
        for setting in ("OTHER_SWIFT_FLAGS", "OTHER_CFLAGS", "SWIFT_ACTIVE_COMPILATION_CONDITIONS"):
            with self.subTest(setting=setting):
                https[setting] = "-D BUNNY_HTTPS_QUALIFICATION"
                with self.assertRaisesRegex(inspection.CheckFailed, "qualification-flags"):
                    inspection.check_pod_settings(settings)
                del https[setting]
        sqlite["OTHER_CFLAGS"] = ""
        with self.assertRaisesRegex(inspection.CheckFailed, "sqlcipher-flags"):
            inspection.check_pod_settings(settings)

    def test_refuses_qualification_bundle_sources(self):
        with tempfile.TemporaryDirectory() as directory:
            source_map = Path(directory) / "bundle.map"
            sources = ["apps/mobile/index.ts", "apps/mobile/src/product/App.tsx"]
            source_map.write_text(json.dumps({"sources": sources}))
            inspection.check_bundle_sources(source_map)
            sources.append("apps/mobile/qualification/https/standard-json-entry.tsx")
            source_map.write_text(json.dumps({"sources": sources}))
            with self.assertRaisesRegex(inspection.CheckFailed, "qualification-js-entry"):
                inspection.check_bundle_sources(source_map)

    def test_refuses_crypto_qualification_sources(self):
        with tempfile.TemporaryDirectory() as directory:
            source_map = Path(directory) / "bundle.map"
            for marker in (
                "node_modules/@open-e2ee/signal-protocol-sdk/client.js",
                "packages/crypto/backup/tests/fixtures/account-vault-v1.json",
            ):
                with self.subTest(marker=marker):
                    source_map.write_text(json.dumps({"sources": [
                        "apps/mobile/index.ts", "apps/mobile/src/product/App.tsx", marker,
                    ]}))
                    with self.assertRaisesRegex(inspection.CheckFailed, "crypto-qualification-js-entry"):
                        inspection.check_bundle_sources(source_map)

    def test_crypto_bundle_allowlist_keeps_product_and_https_entries_out(self):
        with tempfile.TemporaryDirectory() as directory:
            source_map = Path(directory) / "bundle.map"
            required = ["apps/mobile/qualification/" + name for name in sorted(inspection.CRYPTO_SOURCES)]
            source_map.write_text(json.dumps({"sources": required}))
            inspection.check_bundle_sources(source_map, laboratory_sources=inspection.CRYPTO_SOURCES)
            for sources in (required[1:], required + ["apps/mobile/src/product/App.tsx"],
                            required + ["apps/mobile/qualification/https/ios-standard-https-lab-entry.tsx"]):
                source_map.write_text(json.dumps({"sources": sources}))
                with self.assertRaisesRegex(inspection.CheckFailed, "laboratory-js-entry"):
                    inspection.check_bundle_sources(source_map, laboratory_sources=inspection.CRYPTO_SOURCES)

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


if __name__ == "__main__":
    unittest.main()
