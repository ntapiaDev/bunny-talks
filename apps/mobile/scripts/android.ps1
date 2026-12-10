#Requires -Version 5.1
param(
    [Parameter(Position = 0)]
    [ValidateSet('help', 'status', 'install', 'run', 'sample')]
    [string] $Command = 'help',
    [string] $Avd,
    [ValidatePattern('^emulator-[0-9]+\z')]
    [string] $Serial,
    [ValidateRange(1, 999)]
    [int] $Api,
    [string] $Abi,
    [string] $Profile,
    [string] $BuildInfo,
    [string] $WslDistribution,
    [string] $WslRepository,
    [string] $AdbPath,
    [switch] $Ports,
    [switch] $Replace,
    [switch] $Restart,
    [ValidateSet('Launcher', 'Metro')]
    [string] $Mode = 'Launcher',
    [ValidateSet('Memory', 'Frames')]
    [string] $Kind = 'Memory',
    [switch] $Qualification,
    [ValidatePattern('^[0-9a-fA-F]{64}\z')]
    [string] $ExpectedSha256,
    [ValidatePattern('^[0-9a-fA-F]{64}\z')]
    [string] $PreviousSha256
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$shortTimeoutMs = 12000
$apkTimeoutMs = 180000

function Show-Help {
    @'
bunny-android status [-Ports] [-Avd NAME] [-Serial emulator-N] [-Profile PROFILE]
bunny-android install [-Avd NAME] [-Profile PROFILE] [-Replace]
bunny-android run [-Avd NAME] [-Profile PROFILE] [-Mode Launcher|Metro] [-Restart]
bunny-android sample [-Avd NAME] [-Profile PROFILE] [-Kind Memory|Frames]

Install, run and sample use the standard profile by default. Status with a
profile or build report inspects package presence and compares APK digests.
The local copy checks its files against WSL on every call. -WslDistribution,
-WslRepository and -Avd override local preferences. Use -Avd '' for general
status. An AVD name selects the unique online emulator with that identity.
-Serial, -Api and -Abi can also restrict the target.
Use -BuildInfo for a Windows or UNC report path, or -WslDistribution when
the script is outside WSL. Use -AdbPath to override Windows SDK discovery.
Use -Qualification -Api N -ExpectedSha256 HASH to compare with an independent
reference and verify the installed APK by extraction. The profile supplies the ABI.
Install always checks the source bytes and extracts the installed APK.
-PreviousSha256 checks the APK currently present and is required with -Qualification -Replace.
Metro must already be running. Use Launcher for the native launch path.
'@
}

function Invoke-Native {
    param([string] $Program, [string[]] $Arguments, [int] $TimeoutMs = $shortTimeoutMs)
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $Program
    # Windows PowerShell 5.1 has no ArgumentList API. WSL expects bare option names.
    $start.Arguments = ($Arguments | ForEach-Object {
        if ($_ -and $_ -cnotmatch '[\s"]') { $_ }
        else { '"' + ($_ -creplace '(\\*)"', '$1$1\"' -creplace '(\\+)$', '$1$1') + '"' }
    }) -join ' '
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $client = New-Object Diagnostics.Process
    $client.StartInfo = $start
    $started = $false
    try {
        $watch = [Diagnostics.Stopwatch]::StartNew()
        $started = $client.Start()
        if (!$started) { throw 'Could not execute the native tool.' }
        # Drain both pipes concurrently. A descendant can keep a pipe open after the client exits.
        $stdout = $client.StandardOutput.ReadToEndAsync()
        $stderr = $client.StandardError.ReadToEndAsync()
        if (!$client.WaitForExit([int] [Math]::Max(0, $TimeoutMs - $watch.ElapsedMilliseconds)) -or
            ![Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]] @($stdout, $stderr),
                [int] [Math]::Max(0, $TimeoutMs - $watch.ElapsedMilliseconds))) {
            throw [TimeoutException]::new('Native command timed out; its outcome is unknown. Verify its state before another attempt.')
        }
        [pscustomobject] @{
            Code = $client.ExitCode
            Lines = @($stdout.Result -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
            HasErrorOutput = ![string]::IsNullOrWhiteSpace($stderr.Result)
        }
    } catch [TimeoutException] {
        throw
    } catch {
        if ($started) { throw 'Native result could not be read; command outcome is unknown. Verify its state before another attempt.' }
        throw 'Could not execute the native tool.'
    } finally {
        # Stop only the local client we started. A remote action may already have taken effect.
        if ($started -and !$client.HasExited) {
            try {
                $client.Kill()
                if (!$client.WaitForExit(1000)) { Write-Warning 'Native client termination could not be confirmed.' }
            } catch {
                if (!$client.HasExited) { Write-Warning 'Native client termination could not be confirmed.' }
            }
        }
        $client.Dispose()
    }
}

function Invoke-Adb {
    param([string[]] $Arguments, [int] $TimeoutMs = $shortTimeoutMs)
    # Select the Windows loopback server explicitly, even with ADB environment overrides.
    Invoke-Native $adb (@('-H', '127.0.0.1', '-P', '5037') + $Arguments) $TimeoutMs
}

function Read-One {
    param($Result, [string] $Description)
    if ($Result.Code -ne 0 -or $Result.Lines.Count -ne 1) { throw "$Description unavailable." }
    $Result.Lines[0]
}

function Invoke-Wsl {
    param([string] $Distribution, [string[]] $Arguments)
    if (!$Distribution -or $Distribution.StartsWith('-')) { throw 'Specify a valid -WslDistribution.' }
    $wsl = (Get-Command wsl.exe -CommandType Application | Select-Object -First 1).Source
    Invoke-Native $wsl (@('--distribution', $Distribution, '--exec') + $Arguments)
}

function Assert-LocalCopy {
    param([string] $ProfilesPath)
    if ($WslRepository -cnotmatch '^/[^\r\n]+\z') { throw 'Use an absolute Linux path for -WslRepository.' }
    $source = Read-One (Invoke-Wsl $WslDistribution @('wslpath', '-w', "$WslRepository/apps/mobile")) 'Windows path to the WSL sources'
    $files = @(
        @('scripts/android.ps1', $PSCommandPath),
        @('qualification/android/profiles.json', $ProfilesPath)
    )
    foreach ($pair in $files) {
        $original = Get-FileHash -LiteralPath (Join-Path $source $pair[0]) -Algorithm SHA256
        $copy = Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256
        if ($original.Hash -cne $copy.Hash) { throw 'Windows Android tool differs from WSL. Refresh the local copy before running it.' }
    }
}

function Get-AdbExecutable {
    if ($AdbPath) {
        $file = Get-Item -LiteralPath $AdbPath
        if ($file -isnot [IO.FileInfo] -or $file.Extension -ne '.exe') {
            throw '-AdbPath must name a Windows executable.'
        }
        return $file.FullName
    }
    $roots = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT) | Where-Object { $_ } | Select-Object -Unique
    $candidates = @($roots | ForEach-Object { Join-Path $_ 'platform-tools\adb.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
        ForEach-Object { (Get-Item -LiteralPath $_).FullName } | Select-Object -Unique)
    if ($candidates.Count -gt 1) { throw 'Windows SDK discovery is ambiguous. Use -AdbPath.' }
    if ($candidates.Count -eq 1) { return $candidates[0] }
    $default = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
    if (Test-Path -LiteralPath $default -PathType Leaf) { return $default }
    throw 'Windows ADB not found. Use -AdbPath.'
}

function Get-Devices {
    $result = Invoke-Adb @('devices', '-l')
    if ($result.Code -ne 0 -or $result.Lines.Count -eq 0 -or
        $result.Lines[0] -cne 'List of devices attached') { throw 'ADB inventory unavailable.' }
    foreach ($line in ($result.Lines | Select-Object -Skip 1)) {
        if ($line -cnotmatch '^(\S+)\s+(no permissions|[a-zA-Z-]+)(?:\s+(.*))?$') {
            throw 'Invalid ADB inventory.'
        }
        $deviceSerial = $Matches[1]
        $state = $Matches[2]
        $transport = $null
        if ($Matches.ContainsKey(3) -and $Matches[3] -match '(?:^|\s)transport_id:([0-9]+)(?:\s|$)') {
            $transport = $Matches[1]
        }
        [pscustomobject] @{ Serial = $deviceSerial; State = $state; Transport = $transport }
    }
}

function Get-AvdName {
    param([string] $DeviceSerial)
    $result = Invoke-Adb @('-s', $DeviceSerial, 'emu', 'avd', 'name')
    if ($result.Code -ne 0 -or $result.Lines.Count -ne 2 -or
        $result.Lines[1] -cne 'OK' -or $result.Lines[0] -cnotmatch '^[A-Za-z0-9_.-]+\z') {
        throw 'ADB could not confirm the AVD name.'
    }
    $result.Lines[0]
}

function Invoke-Target {
    param($Target, [string[]] $Arguments, [int] $TimeoutMs = $shortTimeoutMs)
    $selector = @('-s', $Target.Serial)
    if ($Target.Transport) { $selector = @('-t', $Target.Transport) }
    Invoke-Adb ($selector + $Arguments) $TimeoutMs
}

function Read-Target {
    param($Device)
    $name = Get-AvdName $Device.Serial
    $state = Read-One (Invoke-Target $Device @('get-state')) 'ADB state'
    $apiText = Read-One (Invoke-Target $Device @('shell', 'getprop', 'ro.build.version.sdk')) 'Android API'
    $arch = Read-One (Invoke-Target $Device @('shell', 'getprop', 'ro.product.cpu.abi')) 'Android ABI'
    if ($state -cne 'device' -or $apiText -cnotmatch '^[1-9][0-9]{0,2}\z' -or
        $arch -cnotmatch '^[A-Za-z0-9_-]+\z') { throw 'Invalid Android target properties.' }
    if ($name -cne $Avd -or ($Api -and [int] $apiText -ne $Api) -or ($Abi -and $arch -cne $Abi)) {
        throw 'Android target does not match the requested AVD, API or ABI.'
    }
    [pscustomobject] @{
        Serial = $Device.Serial
        Transport = $Device.Transport
        Avd = $name
        Api = [int] $apiText
        Abi = $arch
    }
}

function Assert-Target {
    param($Target)
    $devices = @(Get-Devices | Where-Object { $_.Serial -ceq $Target.Serial })
    if ($devices.Count -ne 1 -or $devices[0].State -cne 'device' -or
        $devices[0].Transport -cne $Target.Transport) { throw 'ADB target changed or disconnected.' }
    $observed = Read-Target $devices[0]
    if ($observed.Api -ne $Target.Api -or $observed.Abi -cne $Target.Abi) {
        throw 'Android target properties changed.'
    }
}

function Get-BuildPath {
    if ($BuildInfo) { return $BuildInfo }
    $distribution = $WslDistribution
    if (!$distribution -and $PSScriptRoot -match '^\\\\(?:wsl\.localhost|wsl\$)\\([^\\]+)\\') {
        $distribution = $Matches[1]
    }
    if (!$distribution -or $distribution.StartsWith('-')) {
        throw 'Use -BuildInfo or specify the originating -WslDistribution.'
    }
    $homePath = Read-One (Invoke-Wsl $distribution @('printenv', 'HOME')) 'WSL home'
    if (!$homePath.StartsWith('/')) { throw 'Invalid WSL home path.' }
    $name = if ($Profile) { $Profile } else { 'standard' }
    Read-One (Invoke-Wsl $distribution @('wslpath', '-w',
        "$homePath/.cache/bunny-talks/android/$name.apk.json")) 'Windows build report path'
}

function Read-Build {
    $info = Get-Item -LiteralPath (Get-BuildPath)
    if ($info -isnot [IO.FileInfo] -or $info.Length -gt 8192) { throw 'Invalid Android build report file.' }
    try { $record = Get-Content -LiteralPath $info.FullName -Raw -Encoding UTF8 | ConvertFrom-Json }
    catch { throw 'Android build report could not be decoded.' }
    $keys = @('version', 'profile', 'package', 'variant', 'abi', 'apk', 'sha256',
        'hermesSha256', 'caSha256', 'signerSha256')
    if ($record -isnot [pscustomobject] -or @($record.PSObject.Properties).Count -ne $keys.Count) {
        throw 'Invalid Android build report shape.'
    }
    foreach ($key in $keys) {
        if (!$record.PSObject.Properties[$key]) { throw 'Invalid Android build report shape.' }
    }
    $entry = $profiles.profiles.PSObject.Properties[[string] $record.profile]
    if ($record.version -isnot [int] -and $record.version -isnot [long]) { throw 'Invalid build report version.' }
    if ($record.version -ne 1 -or !$entry -or $entry.Name -cne $record.profile -or
        ($Profile -and $record.profile -cne $Profile)) { throw 'Unexpected Android build profile or report version.' }
    foreach ($key in @('profile', 'package', 'variant', 'abi', 'apk')) {
        if ($record.$key -isnot [string]) { throw 'Invalid build report properties.' }
    }
    $expected = $entry.Value
    if ($record.package -cne $expected.package -or $record.variant -cne $expected.variant -or
        $record.abi -cne $profiles.abi -or
        $record.apk -cnotin @("$($entry.Name).a.apk", "$($entry.Name).b.apk")) {
        throw 'Build report properties do not match the profile.'
    }
    if ($record.sha256 -isnot [string] -or $record.sha256 -cnotmatch '^[0-9a-f]{64}\z' -or
        $record.signerSha256 -isnot [string] -or $record.signerSha256 -cnotmatch '^[0-9a-f]{64}\z') {
        throw 'Invalid build or signer digest.'
    }
    $embedded = $expected.https -or $expected.variant -ceq 'release'
    foreach ($pair in @(@('hermesSha256', $embedded), @('caSha256', $expected.https))) {
        $value = $record.($pair[0])
        if (($pair[1] -and ($value -isnot [string] -or $value -cnotmatch '^[0-9a-f]{64}\z')) -or
            (!$pair[1] -and $null -ne $value)) { throw 'Unexpected Hermes or CA digest.' }
    }
    if ($ExpectedSha256 -and $record.sha256 -ne $ExpectedSha256) {
        throw 'Build report differs from the independent reference.'
    }
    $apkPath = Join-Path $info.DirectoryName $record.apk
    $file = Get-Item -LiteralPath $apkPath
    if ($file -isnot [IO.FileInfo] -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Invalid APK file beside the build report.'
    }
    [pscustomobject] @{
        Record = $record
        ReportPath = $info.FullName
        Apk = $file.FullName
        MetroPort = $expected.metroPort
    }
}

function Assert-FileHash {
    param([string] $Path, [string] $Digest)
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Digest) {
        throw 'APK SHA-256 mismatch.'
    }
}

function Get-ApkPath {
    param($Target, [string] $Package)
    $path = Read-One (Invoke-Target $Target @('shell', 'pm', 'path', $Package)) 'Single installed APK'
    if ($path -cnotmatch '^package:(/data/app/(?:[A-Za-z0-9_.~+=@-]+/)+base\.apk)\z' -or
        $Matches[1] -match '(?:^|/)\.\.?/') { throw 'Unsupported installed APK path.' }
    $path.Substring('package:'.Length)
}

function Test-PackageInstalled {
    param($Target, [string] $Package)
    $listed = Invoke-Target $Target @('shell', 'pm', 'list', 'packages', $Package)
    if ($listed.Code -ne 0 -or $listed.HasErrorOutput -or ($listed.Lines -cnotmatch '^package:[A-Za-z0-9_.]+\z')) {
        throw 'Existing package state is unknown.'
    }
    $listed.Lines -ccontains "package:$Package"
}

function Read-InstalledApkDigest {
    param($Target, [string] $Path)
    $result = Invoke-Target $Target @('shell', 'toybox', 'sha256sum', $Path)
    $line = Read-One $result 'Installed APK digest'
    if ($result.HasErrorOutput -or $line -cnotmatch '^([0-9a-fA-F]{64})\s+(/\S+)\z' -or $Matches[2] -cne $Path) {
        throw 'Installed APK digest response is invalid.'
    }
    $Matches[1].ToLowerInvariant()
}

function Assert-InstalledApk {
    param($Target, [string] $Package, [string] $Digest, [string] $CopyPath)
    $path = Get-ApkPath $Target $Package
    if ($CopyPath) {
        $result = Invoke-Target $Target @('pull', $path, $CopyPath) $apkTimeoutMs
        if ($result.Code -ne 0) { throw 'Installed APK extraction failed.' }
        Assert-FileHash $CopyPath $Digest
    } elseif ((Read-InstalledApkDigest $Target $path) -ne $Digest) {
        throw 'Installed APK SHA-256 mismatch.'
    }
    Assert-Target $Target
}

function Read-Pid {
    param($Target, [string] $Package)
    $result = Invoke-Target $Target @('shell', 'pidof', $Package)
    if ($result.HasErrorOutput) { throw 'Application PID is unknown because ADB reported an error.' }
    if ($result.Code -eq 1 -and $result.Lines.Count -eq 0) { return $null }
    $pidText = Read-One $result 'Application PID'
    if ($pidText -cnotmatch '^[1-9][0-9]{0,9}\z') { throw 'Application PID is invalid or ambiguous.' }
    $pidText
}

function Get-ReverseMapping {
    param($Target, [string] $Port)
    $result = Invoke-Target $Target @('reverse', '--list')
    if ($result.Code -ne 0) { throw 'ADB reverse mappings unavailable.' }
    $destination = $null
    foreach ($line in $result.Lines) {
        if ($line -cnotmatch '^\S+\s+(\S+)\s+(\S+)\z') { throw 'Invalid ADB reverse mapping.' }
        if ($Matches[1] -ceq $Port) {
            if ($destination) { throw 'Ambiguous ADB reverse mapping.' }
            $destination = $Matches[2]
        }
    }
    $destination
}

function Get-MetroLink {
    param($Build)
    if (!$Build.MetroPort) { throw 'This profile has no supported Metro launch.' }
    $origin = "http://127.0.0.1:$($Build.MetroPort)"
    $url = $origin
    $probe = "$origin/status"
    if ($Build.Record.profile -ceq 'initialization-https') {
        $url = "$origin/apps/mobile/qualification/crypto/entry.bundle?platform=android&dev=true&minify=false&app=$($Build.Record.package)"
        $probe = $url
    }
    $request = [Net.HttpWebRequest]::Create($probe)
    $request.Proxy = $null
    $request.AllowAutoRedirect = $false
    $request.Timeout = 15000
    $request.ReadWriteTimeout = 3000
    try {
        $response = $request.GetResponse()
        try {
            if ([int] $response.StatusCode -ne 200) { throw 'Metro returned an unexpected status.' }
            if ($probe -ne $url) {
                $reader = New-Object IO.StreamReader($response.GetResponseStream())
                try {
                    $buffer = New-Object char[] 23
                    $count = $reader.ReadBlock($buffer, 0, $buffer.Length)
                    if ($count -ne 23 -or (-join $buffer) -cne 'packager-status:running') {
                        throw 'Unexpected Metro status response.'
                    }
                } finally { $reader.Dispose() }
            }
        } finally { $response.Dispose() }
    } catch { throw 'Expected Metro endpoint unavailable.' }
    "exp+bunny-talks://expo-development-client/?url=$([uri]::EscapeDataString($url))"
}

function Start-Application {
    param($Target, $Build, [string] $MetroLink)
    $package = $Build.Record.package
    $launch = @('shell', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN',
        '-c', 'android.intent.category.LAUNCHER', '-n', "$package/.MainActivity")
    $createdMapping = $null
    $port = $null
    $outcomeUncertain = $false
    try {
        if ($MetroLink) {
            $port = "tcp:$($Build.MetroPort)"
            $mapping = Get-ReverseMapping $Target $port
            if ($mapping -and $mapping -cne $port) { throw 'A conflicting ADB reverse mapping already exists.' }
            if (!$mapping) {
                Assert-Target $Target
                $result = Invoke-Target $Target @('reverse', '--no-rebind', $port, $port)
                if ($result.Code -ne 0) { throw 'ADB reverse failed. Check the existing mappings.' }
                $createdMapping = $port
            }
            $launch = @('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', $MetroLink, $package)
        }
        $previousPid = $null
        if ($Restart) {
            $previousPid = Read-Pid $Target $package
            if (!$previousPid) { throw 'The package has no PID to restart.' }
            Assert-Target $Target
            $outcomeUncertain = $true
            $result = Invoke-Target $Target @('shell', 'am', 'force-stop', $package)
            if ($result.Code -ne 0) { throw 'Force-stop outcome is uncertain.' }
            Assert-Target $Target
            for ($attempt = 0; $attempt -lt 10; $attempt++) {
                $remaining = Read-Pid $Target $package
                if (!$remaining) { break }
                Start-Sleep -Milliseconds 100
            }
            if ($remaining) { throw 'Application process did not stop.' }
            $outcomeUncertain = $false
        }
        Assert-Target $Target
        if ($port -and (Get-ReverseMapping $Target $port) -cne $port) { throw 'ADB reverse mapping changed.' }
        $outcomeUncertain = $true
        $result = Invoke-Target $Target $launch 45000
        if ($result.Code -ne 0 -or @($result.Lines | Where-Object { $_ -clike 'Status:*' }).Count -ne 1 -or
            $result.Lines -cnotcontains 'Status: ok' -or ($result.Lines -match '^(Error|Exception)')) {
            throw 'Android launch did not report success. Verify its state before another attempt.'
        }
        $activities = @($result.Lines | Where-Object { $_ -clike 'Activity:*' })
        $expectedActivity = [regex]::Escape($package) + '/'
        $expectedActivity += if ($MetroLink) { '\.?[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*' } else { '(?:' + [regex]::Escape($package) + ')?\.MainActivity' }
        $expoLauncher = $null
        if (!$MetroLink -and $Build.Record.profile -ceq 'initialization-https') {
            # A cold start can draw the Expo launcher before the embedded app is loaded.
            $expoLauncher = "$package/expo.modules.devlauncher.launcher.DevLauncherActivity"
            $expectedActivity += '|' + [regex]::Escape($expoLauncher)
        }
        if ($activities.Count -ne 1 -or $activities[0] -cnotmatch "^Activity: (${expectedActivity})\z") {
            throw 'Android did not confirm the requested activity. Verify its state before another attempt.'
        }
        $activity = $Matches[1]
        $appPid = Read-Pid $Target $package
        Assert-Target $Target
        if (!$appPid -or $appPid -eq $previousPid) { throw 'Application PID after launch is unconfirmed.' }
        if ($activity -ceq $expoLauncher) { Write-Warning 'Expo Development Client is open. Select Load embedded bundle to start the embedded app.' }
        [pscustomobject] @{ PID = $appPid; Activity = $activity; Mode = $Mode; CreatedReverse = $createdMapping }
    } catch {
        if ($createdMapping -and ($outcomeUncertain -or $_.Exception -is [TimeoutException])) {
            Write-Warning 'New ADB reverse mapping retained because the command outcome is unknown.'
        } elseif ($createdMapping) {
            try {
                Assert-Target $Target
                if ((Get-ReverseMapping $Target $port) -ceq $port) {
                    $removal = Invoke-Target $Target @('reverse', '--remove', $port)
                    if ($removal.Code -ne 0) { throw 'Removal failed.' }
                }
            } catch { Write-Warning 'Could not confirm cleanup of the newly created ADB reverse mapping.' }
        }
        throw
    }
}

function Read-TcpPort {
    param($Target, [int] $Port)
    # The marker is printed by the remote shell, not by the ADB host client.
    $probe = 'LC_ALL=C toybox nc -z -w 2 10.0.2.2 {0} 2>&1; printf "BUNNY_TCP:%s\n" "$?"' -f $Port
    $result = Invoke-Target $Target @('shell', $probe)
    $state = 'Unknown'
    if ($result.Code -eq 0) {
        if ($result.Lines.Count -eq 1 -and $result.Lines[0] -ceq 'BUNNY_TCP:0') {
            $state = 'Reachable'
        } elseif ($result.Lines.Count -eq 2 -and $result.Lines[1] -ceq 'BUNNY_TCP:1' -and
            $result.Lines[0] -cmatch '^(?:(?:nc|netcat): )?(?:Timeout|connect: (?:Connection refused|Connection timed out|No route to host|Network is unreachable))\z') {
            $state = 'Unreachable'
        }
    }
    Write-Host "TCP 10.0.2.2:${Port} $state"
    if ($state -eq 'Unknown') { throw "TCP probe state is unknown for port $Port." }
}

function Read-Sample {
    param($Target, [string] $Package)
    $appPid = Read-Pid $Target $Package
    if (!$appPid) { throw 'The package is not running.' }
    $metrics = if ($Kind -eq 'Memory') {
        $result = Invoke-Target $Target @('shell', 'dumpsys', 'meminfo', $appPid)
        $totals = @($result.Lines | Where-Object { $_ -cmatch '^TOTAL PSS:' })
        if ($result.Code -ne 0 -or $totals.Count -ne 1 -or
            $totals[0] -cnotmatch '^TOTAL PSS:\s*([0-9]+)\s+TOTAL RSS:\s*([0-9]+)(?:\s|$)') {
            throw 'Memory totals unavailable.'
        }
        @{ PssKiB = [long] $Matches[1]; RssKiB = [long] $Matches[2] }
    } else {
        $result = Invoke-Target $Target @('shell', 'dumpsys', 'gfxinfo', $Package)
        $total = @($result.Lines | Where-Object { $_ -cmatch '^Total frames rendered:' })
        $janky = @($result.Lines | Where-Object { $_ -cmatch '^Janky frames:' })
        if ($result.Code -ne 0 -or $total.Count -ne 1 -or $janky.Count -ne 1 -or
            $total[0] -cnotmatch '^Total frames rendered:\s*([0-9]+)\z') { throw 'Frame totals unavailable.' }
        $frames = [long] $Matches[1]
        if ($janky[0] -cnotmatch '^Janky frames:\s*([0-9]+)(?:\s|\z)' -or [long] $Matches[1] -gt $frames) {
            throw 'Frame totals are inconsistent.'
        }
        @{ Frames = $frames; Janky = [long] $Matches[1] }
    }
    Assert-Target $Target
    if ((Read-Pid $Target $Package) -ne $appPid) { throw 'Application PID changed during sampling.' }
    $metrics.PID = $appPid
    $metrics.Utc = [DateTime]::UtcNow.ToString('o')
    [pscustomobject] $metrics
}

$temp = $null
try {
    $profilesPath = Join-Path $PSScriptRoot '../qualification/android/profiles.json'
    $localCopy = (Split-Path -Leaf $PSCommandPath) -eq 'bunny-android.ps1'
    if ($localCopy) {
        $settings = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../settings.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($settings -isnot [pscustomobject]) { throw 'Invalid Windows Android tool settings.' }
        foreach ($name in @('WslDistribution', 'WslRepository', 'Avd')) {
            $preference = $settings.PSObject.Properties[$name]
            if ($preference -and $preference.Value -isnot [string]) { throw "Invalid Windows Android tool setting: $name." }
            if (!$PSBoundParameters.ContainsKey($name) -and $preference) { Set-Variable -Name $name -Value $preference.Value }
        }
    }
    if ($localCopy -or $PSBoundParameters.ContainsKey('WslRepository')) { Assert-LocalCopy $profilesPath }
    if ($Command -eq 'help') {
        Show-Help
        exit 0
    }
    if (($Command -ne 'status' -and !$Avd) -or (!$Avd -and ($Serial -or $Api -or $Abi -or $Profile -or $BuildInfo -or $Qualification))) {
        throw 'Specify the expected -Avd name for targeted operations.'
    }
    if ($Avd -and $Avd -cnotmatch '^[A-Za-z0-9_.-]+\z') { throw 'Invalid AVD name.' }
    if ($Qualification -and (!$Api -or !$ExpectedSha256)) {
        throw 'Qualification requires -Api and an independent -ExpectedSha256.'
    }
    if ($ExpectedSha256 -and !$Qualification) { throw 'Use -Qualification with -ExpectedSha256.' }
    if ($PreviousSha256 -and ($Command -ne 'install' -or !$Replace)) {
        throw '-PreviousSha256 requires install -Replace.'
    }
    if ($Qualification -and $Replace -and !$PreviousSha256) {
        throw 'A qualification replacement requires -PreviousSha256.'
    }
    if (($Replace -and $Command -ne 'install') -or ($Ports -and $Command -ne 'status') -or
        ($Command -ne 'run' -and ($Restart -or $Mode -ne 'Launcher')) -or
        ($Command -ne 'sample' -and $PSBoundParameters.ContainsKey('Kind'))) {
        throw 'An option does not apply to this command.'
    }
    $profiles = Get-Content -LiteralPath $profilesPath -Raw | ConvertFrom-Json
    if ($Profile -and $Profile -cnotin @($profiles.profiles.PSObject.Properties.Name)) { throw 'Unknown Android profile.' }
    $build = $null
    if ($Command -ne 'status' -or $BuildInfo -or $Profile -or $Qualification) {
        $build = Read-Build
        if ($Command -ne 'install') { Assert-FileHash $build.Apk $build.Record.sha256 }
    }
    $adb = Get-AdbExecutable
    $devices = @(Get-Devices)
    if ($Command -eq 'status' -and !$Avd) {
        $sdkRoot = Split-Path -Parent (Split-Path -Parent $adb)
        $emulator = Join-Path $sdkRoot 'emulator\emulator.exe'
        if (Test-Path -LiteralPath $emulator -PathType Leaf) {
            $inventory = Invoke-Native $emulator @('-list-avds')
            if ($inventory.Code -ne 0) { throw 'Configured AVD inventory unavailable.' }
            Write-Output ('Configured AVDs: ' + ($inventory.Lines -join ', '))
        }
        $devices | Select-Object Serial, State, Transport
    }
    if ($Ports) {
        $localPorts = @(3000, 8082, 8083, 15432, 15433, 2465, 8025, 30443) + @(29443..29448)
        Get-NetTCPConnection -State Listen | Where-Object { $localPorts -contains $_.LocalPort } |
            Format-Table LocalAddress, LocalPort, OwningProcess | Out-Host
    }
    if (!$Avd) { exit 0 }
    $candidates = @($devices | Where-Object {
        $_.State -ceq 'device' -and $_.Serial -cmatch '^emulator-[0-9]+\z' -and (!$Serial -or $_.Serial -ceq $Serial)
    } | Where-Object { (Get-AvdName $_.Serial) -ceq $Avd })
    if ($candidates.Count -ne 1) { throw 'Expected AVD is offline, absent or ambiguous.' }
    $target = Read-Target $candidates[0]
    if ($Command -in @('install', 'run') -and !$target.Transport) {
        throw 'ADB transport identity is required for mutations.'
    }
    if ($Ports) {
        foreach ($port in @(30443) + @(29443..29447)) {
            Read-TcpPort $target $port
        }
        Assert-Target $target
    }
    if (!$build) {
        $target
        exit 0
    }
    if ($target.Abi -cne $build.Record.abi) { throw 'Target ABI does not match the APK profile.' }
    $package = $build.Record.package
    if ($Command -eq 'status' -and !$Qualification) {
        $present = Test-PackageInstalled $target $package
        $installed = $null
        $matchesBuild = $null
        if ($present) {
            $path = Get-ApkPath $target $package
            $installed = Read-InstalledApkDigest $target $path
            if ((Get-ApkPath $target $package) -cne $path) { throw 'Installed APK path changed during inventory.' }
            $matchesBuild = $installed -ceq $build.Record.sha256
        }
        Assert-Target $target
        $target | Add-Member -NotePropertyMembers @{
            Profile = $build.Record.profile
            Package = $package
            Installed = $present
            InstalledSha256 = $installed
            BuildSha256 = $build.Record.sha256
            MatchesBuild = $matchesBuild
            BuildInfo = $build.ReportPath
        }
        $target
        exit 0
    }
    if ($Command -eq 'install' -or $Qualification) {
        $path = Join-Path ([IO.Path]::GetTempPath()) ('Bunny Android ' + [guid]::NewGuid().ToString('N'))
        $temp = (New-Item -Path $path -ItemType Directory).FullName
    }
    if ($Command -eq 'install') {
        $source = Join-Path $temp 'candidate.apk'
        Copy-Item -LiteralPath $build.Apk -Destination $source
        Assert-FileHash $source $build.Record.sha256
        $present = Test-PackageInstalled $target $package
        if ($present -ne [bool] $Replace) { throw 'Confirm package presence and use -Replace only for an update.' }
        if ($PreviousSha256) {
            Assert-InstalledApk $target $package $PreviousSha256 (Join-Path $temp 'previous.apk')
        }
        Assert-Target $target
        $replaceFlag = if ($Replace) { '-r' } else { '-R' }
        $result = Invoke-Target $target @('install', '--streaming', $replaceFlag, '--pkg', $package, $source) $apkTimeoutMs
        if ($result.Code -ne 0 -or $result.Lines.Count -lt 1 -or $result.Lines[-1] -cne 'Success') {
            throw 'Installation did not report success. Verify its state before another attempt.'
        }
        Assert-Target $target
    }
    $copy = if ($temp) { Join-Path $temp 'installed.apk' } else { '' }
    $metroLink = if ($Command -eq 'run' -and $Mode -eq 'Metro') { Get-MetroLink $build } else { '' }
    Assert-InstalledApk $target $package $build.Record.sha256 $copy
    $verification = if ($Qualification) { 'IndependentReferenceAndExtraction' } elseif ($copy) { 'BuildReportAndExtraction' } else { 'InstalledDigestAgainstBuildReport' }
    $target | Add-Member -NotePropertyMembers @{
        Profile = $build.Record.profile
        Package = $package
        Sha256 = $build.Record.sha256
        ReferenceSha256 = $ExpectedSha256
        BuildInfo = $build.ReportPath
        Verification = $verification
        Variant = $build.Record.variant
    }
    $target
    if ($Command -eq 'run') { Start-Application $target $build $metroLink }
    if ($Command -eq 'sample') { Read-Sample $target $package }
} catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
} finally {
    if ($temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction Stop }
}
exit 0
