using System;
using System.IO;
using System.Linq;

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

    private static int Main(string[] argv)
    {
        var prefix = new[] { "-H", "127.0.0.1", "-P", "5037" };
        if (!argv.Take(4).SequenceEqual(prefix)) return 40;
        var args = argv.Skip(4).ToArray();
        File.AppendAllText(PathFor("calls"), String.Join("|", args) + "\n");
        if (args.SequenceEqual(new[] { "devices", "-l" }))
        {
            if (Is("bad-inventory")) return Reply("unrecognized inventory");
            Console.WriteLine("List of devices attached");
            string state = Is("offline") ? "offline" : (Is("unauthorized") ? "unauthorized" : "device");
            bool changed = Is("transport-change") && Exists("preinstall");
            Console.WriteLine("emulator-5554 " + state + " transport_id:" + (changed ? "9" : "7"));
            return 0;
        }
        if (args.Length == 5 && args[0] == "-s" && args[2] == "emu")
        {
            return Reply(Is("bad-avd") ? "FixtureAvd" : "FixtureAvd\nOK");
        }
        if (args.Length < 3 || args[0] != "-t" || args[1] != "7") return 41;
        args = args.Skip(2).ToArray();
        var command = String.Join(" ", args);
        if (command == "shell getprop ro.build.version.sdk") return Reply(Is("bad-api") ? "unknown" : "37");
        if (command == "shell getprop ro.product.cpu.abi") return Reply(Is("bad-abi") ? "arm64-v8a" : "x86_64");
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
            Console.Error.WriteLine("1 file pulled");
            return 0;
        }
        return 44;
    }
}
