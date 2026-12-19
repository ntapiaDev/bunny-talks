#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^emulator-[0-9]+\z')]
    [string] $Serial,
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9_.-]+\z')]
    [string] $Avd,
    [Parameter(Mandatory)]
    [string] $Profile,
    [Parameter(Mandatory)]
    [string] $Apk,
    [Parameter(Mandatory)]
    [string] $BuildInfo,
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9a-fA-F]{64}\z')]
    [string] $ExpectedSha256,
    [Parameter(Mandatory)]
    [string] $AdbPath,
    [ValidateRange(1, 999)]
    [int] $Api,
    [switch] $Replace,
    [switch] $Qualification,
    [ValidatePattern('^[0-9a-fA-F]{64}\z')]
    [string] $PreviousSha256
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$shortTimeoutMs = 12000
$apkTimeoutMs = 180000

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
    if ($Result.Code -ne 0 -or $Result.HasErrorOutput -or $Result.Lines.Count -ne 1) { throw "$Description unavailable." }
    $Result.Lines[0]
}

function Read-Transport {
    $result = Invoke-Adb @('devices', '-l')
    if ($result.Code -ne 0 -or $result.HasErrorOutput -or $result.Lines.Count -eq 0 -or
        $result.Lines[0] -cne 'List of devices attached') { throw 'ADB inventory unavailable.' }
    $serialPattern = '^' + [regex]::Escape($Serial) + '\s'
    $entry = @($result.Lines -cmatch $serialPattern)
    if ($entry.Count -ne 1 -or $entry[0] -cnotmatch '^\S+\s+device\s+.*\btransport_id:([0-9]+)\z') {
        throw 'Expected emulator is offline, absent or ambiguous, or lacks a transport ID.'
    }
    $Matches[1]
}

function Invoke-Target {
    param([string[]] $Arguments, [int] $TimeoutMs = $shortTimeoutMs)
    Invoke-Adb (@('-t', $transport) + $Arguments) $TimeoutMs
}

function Assert-Target {
    if ((Read-Transport) -cne $transport) { throw 'ADB target changed or disconnected.' }
    # The emulator console command takes a serial. Package commands pin the transport.
    $name = Invoke-Adb @('-s', $Serial, 'emu', 'avd', 'name')
    if ($name.Code -ne 0 -or $name.HasErrorOutput -or $name.Lines.Count -ne 2 -or
        $name.Lines[0] -cne $Avd -or $name.Lines[1] -cne 'OK') { throw 'ADB did not confirm the expected AVD name.' }
    $observedApi = Read-One (Invoke-Target @('shell', 'getprop', 'ro.build.version.sdk')) 'Android API'
    $observedAbi = Read-One (Invoke-Target @('shell', 'getprop', 'ro.product.cpu.abi')) 'Android ABI'
    if ($observedApi -cnotmatch '^[1-9][0-9]{0,2}\z' -or ($Api -and [int] $observedApi -ne $Api) -or
        $observedAbi -cne $abi) { throw 'Android target does not match the requested API or APK ABI.' }
    $observedApi
}

function Assert-FileHash {
    param([string] $Path, [string] $Digest)
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Digest) { throw 'APK SHA-256 mismatch.' }
}

function Get-InstalledPath {
    $path = Read-One (Invoke-Target @('shell', 'pm', 'path', $package)) 'Single installed APK'
    if ($path -cnotmatch '^package:(/data/app/(?:[A-Za-z0-9_.~+=@-]+/)+base\.apk)\z' -or
        $Matches[1] -match '(?:^|/)\.\.?/') { throw 'Unsupported installed APK path.' }
    $path.Substring('package:'.Length)
}

function Assert-InstalledApk {
    param([string] $Digest, [string] $CopyPath)
    $path = Get-InstalledPath
    $result = Invoke-Target @('pull', $path, $CopyPath) $apkTimeoutMs
    if ($result.Code -ne 0) { throw 'Installed APK extraction failed.' }
    Assert-FileHash $CopyPath $Digest
    if ((Get-InstalledPath) -cne $path) { throw 'Installed APK changed during verification.' }
}

$temp = $null
$installationStarted = $false
try {
    if ($Qualification -and (!$Api -or ($Replace -and !$PreviousSha256))) {
        throw 'Qualification requires -Api and, for an update, -PreviousSha256.'
    }
    if ($PreviousSha256 -and !$Replace) { throw '-PreviousSha256 requires -Replace.' }

    $profiles = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'profiles.json') -Raw |
        ConvertFrom-Json
    $entry = $profiles.profiles.PSObject.Properties[$Profile]
    if (!$entry -or $entry.Name -cne $Profile) { throw 'Unknown Android profile.' }
    $package = $entry.Value.package
    $abi = $profiles.abi
    $report = Get-Item -LiteralPath $BuildInfo
    if ($report -isnot [IO.FileInfo] -or $report.Length -gt 8192) { throw 'Invalid Android build report file.' }
    $record = Get-Content -LiteralPath $report.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($record.version -isnot [int] -and $record.version -isnot [long]) { throw 'Invalid Android build report version.' }
    if ($record.version -notin @(1, 2, 3) -or $Profile -cne $record.profile -or $package -cne $record.package -or
        $abi -cne $record.abi -or $entry.Value.variant -cne $record.variant -or
        $ExpectedSha256 -ne $record.sha256 -or $record.signerSha256 -isnot [string] -or
        $record.signerSha256 -cnotmatch '^[0-9a-f]{64}\z') { throw 'Build report does not match the requested APK profile and digest.' }
    $https = $entry.Value.https
    if ($record.version -eq 3) {
        $origin = $record.PSObject.Properties['applicationOrigin']
        if ($Profile -cne 'standard' -or !$origin -or $origin.Value -cne $profiles.qualificationOrigin) {
            throw 'Unexpected application origin for the APK profile.'
        }
    } elseif ($record.PSObject.Properties['applicationOrigin']) {
        throw 'Unexpected application origin for the APK profile.'
    } elseif ($Profile -ceq 'standard') {
        if ($Qualification) { throw 'Qualification requires the HTTPS Standard Debug candidate.' }
        $https = $false  # Historical Standard Debug reports describe the APK without HTTPS.
    }
    foreach ($pair in @(@('hermesSha256', $entry.Value.embeddedBundle), @('caSha256', $https))) {
        $value = $record.($pair[0])
        if (($pair[1] -and ($value -isnot [string] -or $value -cnotmatch '^[0-9a-f]{64}\z')) -or
            (!$pair[1] -and $null -ne $value)) { throw 'Unexpected Hermes or CA digest for the APK profile.' }
    }

    $file = Get-Item -LiteralPath $Apk
    if ($file -isnot [IO.FileInfo] -or $file.Extension -ne '.apk' -or
        ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Specify a regular APK file.' }
    $tool = Get-Item -LiteralPath $AdbPath
    if ($tool -isnot [IO.FileInfo] -or $tool.Extension -ne '.exe') { throw 'Specify the Windows ADB executable.' }
    $adb = $tool.FullName

    $temp = [IO.Directory]::CreateDirectory((Join-Path ([IO.Path]::GetTempPath()) ('Bunny Android ' + [guid]::NewGuid().ToString('N')))).FullName
    # Freeze the candidate bytes for streaming from a local Windows path.
    $source = Join-Path $temp 'candidate.apk'
    Copy-Item -LiteralPath $file.FullName -Destination $source
    Assert-FileHash $source $ExpectedSha256

    $transport = Read-Transport
    $targetApi = Assert-Target
    $listed = Invoke-Target @('shell', 'pm', 'list', 'packages', $package)
    if ($listed.Code -ne 0 -or $listed.HasErrorOutput -or ($listed.Lines -cnotmatch '^package:[A-Za-z0-9_.]+\z')) {
        throw 'Existing package state is unknown.'
    }
    $present = $listed.Lines -ccontains "package:$package"
    if ($present -ne [bool] $Replace) { throw 'Confirm package presence and use -Replace only for an update.' }
    if ($PreviousSha256) {
        Assert-InstalledApk $PreviousSha256 (Join-Path $temp 'previous.apk')
    }

    if ((Assert-Target) -cne $targetApi) { throw 'Android target properties changed.' }
    $replaceFlag = if ($Replace) { '-r' } else { '-R' }
    $installationStarted = $true
    $result = Invoke-Target @('install', '--streaming', $replaceFlag, '--pkg', $package, $source) $apkTimeoutMs
    if ($result.Code -ne 0 -or $result.Lines.Count -lt 1 -or $result.Lines[-1] -cne 'Success') {
        throw 'Installation did not report success.'
    }
    Assert-InstalledApk $ExpectedSha256 (Join-Path $temp 'installed.apk')
    if ((Assert-Target) -cne $targetApi) { throw 'Android target properties changed.' }

    [pscustomobject] @{
        Avd = $Avd; Serial = $Serial; Transport = $transport; Api = [int] $targetApi; Abi = $abi
        Profile = $Profile; Package = $package; Sha256 = $ExpectedSha256.ToLowerInvariant()
    }
} catch {
    if ($installationStarted) { Write-Warning 'Verify the installed state before another attempt.' }
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
} finally {
    if ($temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction Stop }
}
exit 0
