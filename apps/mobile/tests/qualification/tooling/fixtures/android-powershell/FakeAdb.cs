using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal static class FakeAdb
{
    private static readonly string Root = Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_DIR");
    private static readonly string Scenario = Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_SCENARIO");
    private static readonly string Package = Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_PACKAGE");
    private const string Remote = "/data/app/~~fixture/fixture/base.apk";

    private static string PathFor(string file) { return Path.Combine(Root, file); }
    private static bool Exists(string file) { return File.Exists(PathFor(file)); }
    private static void Put(string file, string value) { File.WriteAllText(PathFor(file), value); }
    private static bool Is(string scenario) { return Scenario == scenario; }
    private static int Reply(string value) { Console.WriteLine(value); return 0; }

    private static int Hang()
    {
        Put("hung-client", System.Diagnostics.Process.GetCurrentProcess().Id.ToString());
        Thread.Sleep(60000);
        return 46;
    }

    private static int ServeMetro()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        Put("port", ((IPEndPoint)listener.LocalEndpoint).Port.ToString());
        while (true)
        {
            using (var client = listener.AcceptTcpClient())
            using (var stream = client.GetStream())
            using (var reader = new StreamReader(stream, Encoding.ASCII))
            {
                string line = reader.ReadLine();
                if (line == null) continue;
                Put("metro-request", line);
                do { line = reader.ReadLine(); } while (!String.IsNullOrEmpty(line));
                var response = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Length: 23\r\nConnection: close\r\n\r\npackager-status:running");
                stream.Write(response, 0, response.Length);
            }
        }
    }

    private static int Main(string[] argv)
    {
        if (argv.SequenceEqual(new[] { "serve-metro" })) return ServeMetro();
        if (argv.Length >= 4 && argv[0] == "--distribution" && argv[2] == "--exec")
        {
            var wsl = argv.Skip(3).ToArray();
            if (argv[1] == "Fixture Distribution")
            {
                if (wsl.SequenceEqual(new[] { "printenv", "HOME" }))
                    return Is("wsl-timeout") ? Hang() : Reply("/home/fixture with spaces");
                if (wsl.SequenceEqual(new[] { "wslpath", "-w", "/home/fixture with spaces/.cache/bunny-talks/android/standard.apk.json" }))
                    return Reply(Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_REPORT"));
                if (wsl.SequenceEqual(new[] { "wslpath", "-w", "/home/fixture repo/apps/mobile" }))
                    return Reply(Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_SOURCE"));
            }
            if (argv[1] == "Fixture Override" && wsl.SequenceEqual(new[] { "wslpath", "-w", "/other repo/apps/mobile" }))
                return Reply(Environment.GetEnvironmentVariable("BUNNY_ANDROID_TEST_SOURCE"));
            return 45;
        }
        var prefix = new[] { "-H", "127.0.0.1", "-P", "5037" };
        if (!argv.Take(4).SequenceEqual(prefix)) return 40;
        var args = argv.Skip(4).ToArray();
        File.AppendAllText(PathFor("calls"), String.Join("|", args) + "\n");
        if (args.SequenceEqual(new[] { "devices", "-l" }))
        {
            if (Is("adb-timeout")) return Hang();
            if (Is("inventory-stderr")) Console.Error.Write(new string('e', 131072));
            if (Is("rotated-slot")) File.WriteAllText(File.ReadAllText(PathFor("replace-slot")), "new APK in the same slot");
            if (Is("bad-inventory")) return Reply("unrecognized inventory");
            Console.WriteLine("List of devices attached");
            string state = Is("offline") ? "offline" : (Is("unauthorized") ? "unauthorized" : "device");
            bool changed = Is("transport-change") && Exists("preinstall");
            Console.WriteLine("emulator-5554 " + state + " transport_id:" + (changed ? "9" : "7"));
            if (Is("ambiguous")) Console.WriteLine("emulator-5556 device transport_id:8");
            return 0;
        }
        if (args.Length == 5 && args[0] == "-s" && args[2] == "emu")
        {
            return Reply(Is("bad-avd") ? "FixtureAvd" : "FixtureAvd\nOK");
        }
        if (args.Length < 3 || args[0] != "-t" || args[1] != "7") return 41;
        args = args.Skip(2).ToArray();
        var command = String.Join(" ", args);
        if (command == "get-state") return Reply("device");
        if (command == "shell getprop ro.build.version.sdk") return Reply(Is("bad-api") ? "unknown" : "37");
        if (command == "shell getprop ro.product.cpu.abi") return Reply("x86_64");
        if (command == "shell pm list packages " + Package)
        {
            Put("preinstall", "");
            if (Is("unknown-package-state")) return 1;
            if (Is("package-warning")) { Console.Error.WriteLine("Package manager unavailable"); return 0; }
            return Exists("installed") ? Reply("package:" + Package) : 0;
        }
        if (command == "shell pm path " + Package)
        {
            if (!Exists("installed")) return 1;
            if (Is("split")) return Reply("package:" + Remote + "\npackage:/data/app/fixture/split.apk");
            if (Is("bad-path")) return Reply("package:/data/app/../private/base.apk");
            return Reply("package:" + Remote);
        }
        if (command == "shell toybox sha256sum " + Remote)
        {
            if (!Exists("installed")) return 1;
            using (var sha256 = SHA256.Create())
            using (var installed = File.OpenRead(PathFor("installed")))
            {
                string digest = BitConverter.ToString(sha256.ComputeHash(installed)).Replace("-", "").ToLowerInvariant();
                return Reply(digest + "  " + Remote);
            }
        }
        if (args[0] == "install")
        {
            if (args.Length != 6 || args[1] != "--streaming" || args[3] != "--pkg" || args[4] != Package) return 42;
            if (args[2] != (Exists("installed") ? "-r" : "-R")) return 42;
            if (Is("pulled-mismatch")) Put("installed", "different APK");
            else File.Copy(args[args.Length - 1], PathFor("installed"), true);
            if (Is("install-fails")) { Console.WriteLine("Success"); return 9; }
            return Reply("Performing Streamed Install\nSuccess");
        }
        if (args[0] == "pull" && args.Length == 3 && args[1] == Remote)
        {
            if (!Exists("installed")) return 1;
            File.Copy(PathFor("installed"), args[2], true);
            return Reply("1 file pulled");
        }
        if (command == "shell pidof " + Package)
        {
            if (Is("pid-error-after-stop") && Exists("stopped"))
            {
                Console.Error.WriteLine("simulated ADB transport error");
                return 1;
            }
            if (!Exists("running") || Exists("stopped")) return 1;
            return Reply(Exists("new-pid") || (Is("pid-change") && Exists("sampled")) ? "278" : "150");
        }
        if (command == "shell am force-stop " + Package)
        {
            if (!Is("stop-uncertain")) Put("stopped", "");
            return 0;
        }
        if (command.StartsWith("shell am start "))
        {
            if (Is("launch-invalid")) return Reply("Status: timeout");
            Put("running", "");
            if (Exists("stopped"))
            {
                File.Delete(PathFor("stopped"));
                if (!Is("expo-cold-same-pid")) Put("new-pid", "");
            }
            if (Is("wrong-activity")) return Reply("Status: ok\nActivity: fr.unrelated.app/.MainActivity");
            if (Is("expo-error-activity"))
                return Reply("Status: ok\nActivity: " + Package + "/expo.modules.devlauncher.launcher.errors.DevLauncherErrorActivity");
            if (Is("expo-cold-launch") || Is("expo-cold-same-pid"))
                return Reply("Status: ok\nLaunchState: COLD\nActivity: " + Package + "/expo.modules.devlauncher.launcher.DevLauncherActivity\nComplete");
            return Reply("Status: ok\nActivity: " + Package + "/.MainActivity");
        }
        if (command == "shell dumpsys meminfo 150")
        {
            Put("sampled", "");
            return Reply("TOTAL PSS: 125 TOTAL RSS: 420 TOTAL SWAP PSS: 0");
        }
        if (command == "shell dumpsys gfxinfo " + Package)
        {
            return Reply("Total frames rendered: 30\nJanky frames: 4 (13.33%)");
        }
        if (args.Length == 2 && args[0] == "shell" &&
            args[1].EndsWith("2>&1; printf \"BUNNY_TCP:%s\\n\" \"$?\""))
        {
            if (args[1].StartsWith("LC_ALL=C toybox nc -z -w 2 10.0.2.2 30443 "))
                return Reply("BUNNY_TCP:0");
            if (Is("unknown-port")) return Reply("toybox: Unknown command nc\nBUNNY_TCP:127");
            return Reply("nc: connect: Connection refused\nBUNNY_TCP:1");
        }
        if (command == "reverse --list")
        {
            if (!Exists("reverse")) return 0;
            return Reply("host " + File.ReadAllText(PathFor("reverse")));
        }
        if (args.Length == 4 && args[0] == "reverse" && args[1] == "--no-rebind")
        {
            if (Exists("reverse")) return 43;
            Put("reverse", args[2] + " " + args[3]);
            return 0;
        }
        if (args.Length == 3 && args[0] == "reverse" && args[1] == "--remove")
        {
            File.Delete(PathFor("reverse"));
            return 0;
        }
        return 44;
    }
}
