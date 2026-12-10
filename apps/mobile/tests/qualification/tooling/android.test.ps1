#Requires -Version 5.1
param([string] $UncFixtureRoot)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$mobile = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$work = Join-Path ([IO.Path]::GetTempPath()) ('Bunny Android tests ' + [guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($work)
$server = $null
$fileRoot = $null
$originalEnvironment = @{}
foreach ($key in @('BUNNY_ANDROID_TEST_DIR', 'BUNNY_ANDROID_TEST_SCENARIO', 'BUNNY_ANDROID_TEST_PACKAGE', 'BUNNY_ANDROID_TEST_REPORT', 'BUNNY_ANDROID_TEST_SOURCE', 'PATH')) {
    $originalEnvironment[$key] = [Environment]::GetEnvironmentVariable($key)
}
$passed = 0

function Assert-True {
    param([bool] $Actual, [string] $Message)
    if (!$Actual) { throw $Message }
}

function Invoke-Case {
    param(
        [string] $Name,
        [string[]] $Arguments,
        [string] $Scenario,
        [string] $Installed,
        [string] $Mapping,
        [string] $ErrorContains,
        [string] $Required,
        [string] $Forbidden,
        [switch] $Running,
        [string] $SlotToReplace,
        [string[]] $OutputContains,
        [string] $ExpectedInstalled,
        [switch] $ByName
    )
    $caseRoot = Join-Path $work $Name
    $null = [IO.Directory]::CreateDirectory($caseRoot)
    if ($Installed) { [IO.File]::WriteAllText((Join-Path $caseRoot 'installed'), $Installed) }
    if ($Running) { New-Item -Path (Join-Path $caseRoot 'running') -ItemType File | Out-Null }
    if ($SlotToReplace) { [IO.File]::WriteAllText((Join-Path $caseRoot 'replace-slot'), $SlotToReplace) }
    if ($Mapping) { [IO.File]::WriteAllText((Join-Path $caseRoot 'reverse'), $Mapping) }
    $env:BUNNY_ANDROID_TEST_DIR = $caseRoot
    $env:BUNNY_ANDROID_TEST_SCENARIO = $Scenario
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $output = if ($ByName) {
        $words = foreach ($argument in $Arguments) {
            if ($argument.StartsWith('-')) { $argument }
            else { "'" + $argument.Replace("'", "''") + "'" }
        }
        $command = "bunny-android $($words -join ' ') -AdbPath '$fake'; exit `$LASTEXITCODE"
        @(& $engine -NoProfile -NonInteractive -Command $command 2>&1) -join "`n"
    } else {
        @(& $engine -NoProfile -NonInteractive -File $script @Arguments -AdbPath $fake 2>&1) -join "`n"
    }
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    $callsPath = Join-Path $caseRoot 'calls'
    $calls = if (Test-Path -LiteralPath $callsPath) { Get-Content -LiteralPath $callsPath -Raw } else { '' }
    if ($ErrorContains) {
        Assert-True ($code -ne 0 -and $output.Contains($ErrorContains)) "$Name expected '$ErrorContains', got $code. $output"
    } else {
        Assert-True ($code -eq 0) "$Name failed with $code. $output"
    }
    if ($Required) { Assert-True ($calls.Contains($Required)) "$Name missing call: $Required" }
    if ($Forbidden) { Assert-True (!$calls.Contains($Forbidden)) "$Name unexpected call: $Forbidden" }
    foreach ($expected in $OutputContains) {
        Assert-True ($output.Contains($expected)) "$Name did not report '$expected'. $output"
    }
    if ($ExpectedInstalled) {
        $observed = [IO.File]::ReadAllText((Join-Path $caseRoot 'installed'))
        Assert-True ($observed -ceq $ExpectedInstalled) "$Name did not preserve the installed bytes."
        Assert-True (@($calls -split '\r?\n' | Where-Object { $_ -like '*|install|*' }).Count -eq 1) "$Name retried installation."
    }
    if ($Scenario -in @('adb-timeout', 'wsl-timeout')) {
        $clientId = [int] [IO.File]::ReadAllText((Join-Path $caseRoot 'hung-client'))
        Assert-True (!(Get-Process -Id $clientId -ErrorAction SilentlyContinue)) "$Name left the hung client running."
    }
    Write-Output "PASS $Name"
    $script:passed++
}

try {
    $fake = Join-Path $work 'Fake Adb.exe'
    $fixture = Join-Path $PSScriptRoot 'fixtures/android-powershell/FakeAdb.cs'
    # Windows PowerShell's full .NET Framework compiler creates a runnable test EXE.
    $compiler = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    & $compiler /nologo /target:exe "/out:$fake" $fixture
    if ($LASTEXITCODE -ne 0) { throw 'Fixture compilation failed.' }
    $engine = (Get-Process -Id $PID).Path
    $scriptDir = Join-Path $work 'mobile/scripts'
    $profileDir = Join-Path $work 'mobile/qualification/android'
    $null = [IO.Directory]::CreateDirectory($scriptDir)
    $null = [IO.Directory]::CreateDirectory($profileDir)
    $script = Join-Path $scriptDir 'android.ps1'
    Copy-Item -LiteralPath (Join-Path $mobile 'scripts/android.ps1') -Destination $script
    $profiles = Get-Content -LiteralPath (Join-Path $mobile 'qualification/android/profiles.json') -Raw | ConvertFrom-Json
    $env:BUNNY_ANDROID_TEST_DIR = $work
    $server = Start-Process -FilePath $fake -ArgumentList 'serve-metro' -PassThru -WindowStyle Hidden
    $portPath = Join-Path $work 'port'
    for ($index = 0; $index -lt 50 -and !(Test-Path -LiteralPath $portPath); $index++) { Start-Sleep -Milliseconds 100 }
    $port = [int] (Get-Content -LiteralPath $portPath -Raw)
    $profiles.profiles.standard.metroPort = $port
    $profiles | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $profileDir 'profiles.json') -Encoding UTF8

    $apkBytes = 'synthetic Android APK bytes'
    $rootForApk = if ($UncFixtureRoot) { $UncFixtureRoot } else { $work }
    $path = Join-Path $rootForApk ('Build fixtures with spaces ' + [guid]::NewGuid().ToString('N'))
    $fileRoot = (New-Item -Path $path -ItemType Directory).FullName
    $apk = Join-Path $fileRoot 'standard.a.apk'
    [IO.File]::WriteAllText($apk, $apkBytes)
    $digest = (Get-FileHash -LiteralPath $apk).Hash.ToLowerInvariant()
    $report = Join-Path $fileRoot 'standard.apk.json'
    $env:BUNNY_ANDROID_TEST_PACKAGE = 'fr.bunnytalks.mobile'
    $record = [ordered] @{
        version = 1; profile = 'standard'; package = $env:BUNNY_ANDROID_TEST_PACKAGE
        variant = 'debug'; abi = 'x86_64'; apk = 'standard.a.apk'; sha256 = $digest
        hermesSha256 = $null; caSha256 = $null; signerSha256 = 'a' * 64
    }
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    $target = @('-Avd', 'FixtureAvd', '-BuildInfo', $report)
    $checks = @('-Qualification', '-Api', '37', '-ExpectedSha256', $digest)
    $windowsReport = Join-Path $work 'standard.apk.json'
    Copy-Item -LiteralPath $report -Destination $windowsReport
    Copy-Item -LiteralPath $apk -Destination (Join-Path $work 'standard.a.apk')
    Invoke-Case windows-path @('status', '-Avd', 'FixtureAvd', '-BuildInfo', $windowsReport) -Installed $apkBytes -Required '|sha256sum|'
    $fakeWsl = Join-Path $work 'wsl.exe'
    Copy-Item -LiteralPath $fake -Destination $fakeWsl
    $env:PATH = "$work;$env:PATH"
    Assert-True ((Get-Command wsl.exe -CommandType Application | Select-Object -First 1).Source -eq $fakeWsl) 'The WSL command is not isolated.'
    $env:BUNNY_ANDROID_TEST_REPORT = $report
    $profileLookup = @('status', '-Avd', 'FixtureAvd', '-Profile', 'standard', '-WslDistribution', 'Fixture Distribution')
    Invoke-Case profile-resolution $profileLookup -Installed $apkBytes -Required '|sha256sum|'
    Invoke-Case wsl-timeout $profileLookup -Scenario wsl-timeout -ErrorContains 'outcome is unknown' -Forbidden 'devices|-l'

    $localRoot = Join-Path $work 'local Android CLI'
    $localBin = Join-Path $localRoot 'bin'
    $localProfileDir = Join-Path $localRoot 'qualification/android'
    $null = [IO.Directory]::CreateDirectory($localBin)
    $null = [IO.Directory]::CreateDirectory($localProfileDir)
    $localEntry = Join-Path $localBin 'bunny-android.ps1'
    $localProfile = Join-Path $localProfileDir 'profiles.json'
    $env:BUNNY_ANDROID_TEST_SOURCE = Join-Path $work 'mobile'
    Copy-Item -LiteralPath $script -Destination $localEntry
    Copy-Item -LiteralPath (Join-Path $profileDir 'profiles.json') -Destination $localProfile
    @{ WslDistribution = 'Fixture Distribution'; WslRepository = '/home/fixture repo'; Avd = 'FixtureAvd' } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $localRoot 'settings.json') -Encoding UTF8
    $env:PATH = "$localBin;$env:PATH"
    $resolved = Get-Command bunny-android -CommandType ExternalScript | Select-Object -First 1
    Assert-True ($resolved.Source -eq $localEntry) 'The command on PATH is not isolated.'
    Invoke-Case named-help @('help') -ByName -OutputContains 'bunny-android status' -Forbidden 'devices|-l'
    Invoke-Case saved-target @('status', '-Profile', 'standard') -ByName -Installed $apkBytes -Required '|sha256sum|' -OutputContains @('MatchesBuild', 'True', $digest)
    Invoke-Case override-origin @('status', '-BuildInfo', $report, '-WslDistribution', 'Fixture Override', '-WslRepository', '/other repo') -ByName -Installed $apkBytes -Required '|sha256sum|'
    Invoke-Case override-target @('status', '-Avd', 'OtherAvd') -ByName -ErrorContains 'offline, absent or ambiguous'
    Invoke-Case global-overrides-target @('status', '-Avd', '') -ByName -Required 'devices|-l' -Forbidden 'emu|avd|name'
    Add-Content -LiteralPath $localProfile -Value ' '
    Invoke-Case stale-profiles @('status') -ByName -ErrorContains 'Refresh the local copy' -Forbidden 'devices|-l'
    Copy-Item -LiteralPath (Join-Path $profileDir 'profiles.json') -Destination $localProfile
    Add-Content -LiteralPath $localEntry -Value '# Stale Windows entry'
    Invoke-Case stale-entry @('help') -ByName -ErrorContains 'Refresh the local copy' -Forbidden 'devices|-l'
    $env:PATH = $originalEnvironment['PATH']
    Invoke-Case inventory @('status') -Scenario inventory-stderr -Required 'devices|-l' -Forbidden 'emu|avd|name'
    Invoke-Case adb-timeout @('status') -Scenario adb-timeout -ErrorContains 'outcome is unknown' -Forbidden 'emu|avd|name'
    Invoke-Case ports @('status', '-Avd', 'FixtureAvd', '-Ports') -OutputContains @('Reachable', 'Unreachable')
    Invoke-Case unknown-port @('status', '-Avd', 'FixtureAvd', '-Ports') -Scenario unknown-port -ErrorContains 'TCP probe state is unknown' -Forbidden '10.0.2.2 29444'
    Invoke-Case unnamed @('run', '-BuildInfo', $report) -ErrorContains 'expected -Avd'
    Invoke-Case install (@('install') + $target) -Required "|pull|" -Forbidden '|am|start'
    Invoke-Case qualification (@('status') + $target + $checks) -Installed $apkBytes -Required '|pull|' -Forbidden '|sha256sum|'
    Invoke-Case light-run (@('run') + $target) -Installed $apkBytes -Required '|sha256sum|' -Forbidden '|pull|'
    Invoke-Case restart (@('run', '-Restart') + $target) -Installed $apkBytes -Running -Required '|am|force-stop|'
    Invoke-Case uncertain-stop (@('run', '-Restart') + $target) -Installed $apkBytes -Running -Scenario stop-uncertain -ErrorContains 'did not stop' -Forbidden '|am|start'
    Invoke-Case ambiguous-pid (@('run', '-Restart') + $target) -Installed $apkBytes -Running -Scenario pid-error-after-stop -ErrorContains 'Application PID is unknown' -Forbidden '|am|start'
    Invoke-Case memory (@('sample') + $target) -Installed $apkBytes -Running -Required '|meminfo|150' -Forbidden '|reset'
    Invoke-Case graphics (@('sample', '-Kind', 'Frames') + $target) -Installed $apkBytes -Running -Required '|gfxinfo|' -Forbidden '|reset'
    Invoke-Case switched-pid (@('sample') + $target) -Installed $apkBytes -Running -Scenario pid-change -ErrorContains 'PID changed'
    Invoke-Case target-reuse (@('install') + $target) -Scenario transport-change -ErrorContains 'target changed' -Forbidden '|install|'
    Invoke-Case ambiguous (@('install') + $target) -Scenario ambiguous -ErrorContains 'offline, absent or ambiguous' -Forbidden '|install|'
    Invoke-Case offline (@('run') + $target) -Scenario offline -ErrorContains 'offline, absent or ambiguous' -Forbidden '|am|start'
    Invoke-Case unauthorized (@('run') + $target) -Scenario unauthorized -ErrorContains 'offline, absent or ambiguous' -Forbidden '|am|start'
    Invoke-Case invalid-inventory (@('run') + $target) -Scenario bad-inventory -ErrorContains 'inventory unavailable' -Forbidden '|am|start'
    Invoke-Case invalid-name (@('run') + $target) -Scenario bad-avd -ErrorContains 'confirm the AVD name' -Forbidden '|am|start'
    Invoke-Case invalid-api (@('run') + $target) -Scenario bad-api -ErrorContains 'Invalid Android target properties' -Forbidden '|am|start'
    Invoke-Case wrong-api (@('run', '-Api', '36') + $target) -ErrorContains 'does not match' -Forbidden '|am|start'
    Invoke-Case unknown-package (@('install') + $target) -Scenario unknown-package-state -ErrorContains 'state is unknown' -Forbidden '|install|'
    Invoke-Case inventory-package-warning (@('status') + $target) -Scenario package-warning -ErrorContains 'state is unknown' -Forbidden '|sha256sum|'
    Invoke-Case inventory-package-absent (@('status') + $target) -OutputContains @('Installed ', 'False', $digest) -Forbidden '|sha256sum|'
    $differentBytes = 'different APK'
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $differentDigest = [BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($differentBytes))).Replace('-', '').ToLowerInvariant() }
    finally { $hasher.Dispose() }
    Invoke-Case inventory-package-diverges (@('status') + $target) -Installed $differentBytes -OutputContains @('MatchesBuild', 'False', $differentDigest, $digest) -Required '|sha256sum|' -Forbidden '|pull|'
    Invoke-Case strict-status-diverges (@('status') + $target + $checks) -Installed $differentBytes -ErrorContains 'APK SHA-256 mismatch' -Required '|pull|'
    Invoke-Case without-replace (@('install') + $target) -Installed $apkBytes -ErrorContains 'use -Replace' -Forbidden '|install|'
    Invoke-Case qualification-replace-without-reference (@('install', '-Replace') + $target + $checks) -Installed $apkBytes -ErrorContains 'requires -PreviousSha256' -Forbidden '|install|'
    Invoke-Case replace (@('install', '-Replace', '-PreviousSha256', $digest) + $target + $checks) -Installed $apkBytes -Required '|install|--streaming|-r|--pkg|'
    Invoke-Case install-exit (@('install') + $target) -Scenario install-fails -ErrorContains 'did not report success' -Forbidden '|pull|' -ExpectedInstalled $apkBytes
    Invoke-Case pulled-mismatch (@('install') + $target) -Scenario pulled-mismatch -ErrorContains 'APK SHA-256 mismatch' -Required '|pull|'
    Invoke-Case absent-apk (@('run') + $target) -ErrorContains 'Single installed APK unavailable' -Forbidden '|am|start'
    Invoke-Case installed-mismatch (@('run') + $target) -Installed 'different APK' -ErrorContains 'Installed APK SHA-256 mismatch' -Forbidden '|am|start'
    Invoke-Case split (@('run') + $target) -Installed $apkBytes -Scenario split -ErrorContains 'Single installed APK unavailable' -Forbidden '|am|start'
    Invoke-Case bad-path (@('run') + $target) -Installed $apkBytes -Scenario bad-path -ErrorContains 'Unsupported installed APK path' -Forbidden '|am|start'
    Invoke-Case mismatched-profile (@('run', '-Profile', 'standard-release') + $target) -ErrorContains 'Unexpected Android build profile'
    Invoke-Case wrong-reference (@('run', '-Qualification', '-Api', '37', '-Abi', 'x86_64', '-ExpectedSha256', ('b' * 64)) + $target) -ErrorContains 'independent reference'
    $metro = @('run', '-Mode', 'Metro') + $target
    Invoke-Case wrong-activity (@('run') + $target) -Installed $apkBytes -Scenario wrong-activity -ErrorContains 'did not confirm the requested activity'
    Invoke-Case metro-new $metro -Installed $apkBytes -Required '|reverse|--no-rebind|' -Forbidden '|reverse|--remove|'
    Invoke-Case metro-conflict $metro -Installed $apkBytes -Mapping "tcp:$port tcp:9999" -ErrorContains 'conflicting ADB reverse' -Forbidden '|reverse|--no-rebind|'
    Invoke-Case metro-borrowed-failure $metro -Installed $apkBytes -Mapping "tcp:$port tcp:$port" -Scenario launch-invalid -ErrorContains 'did not report success' -Forbidden '|reverse|--remove|'
    Invoke-Case metro-owned-failure $metro -Installed $apkBytes -Scenario launch-invalid -ErrorContains 'did not report success' -Forbidden '|reverse|--remove|' -OutputContains 'mapping retained'
    Invoke-Case metro-owned-before-launch ($metro + '-Restart') -Installed $apkBytes -ErrorContains 'no PID to restart' -Required '|reverse|--remove|' -Forbidden '|am|start'
    Assert-True ((Get-Content -LiteralPath (Join-Path $work 'metro-request') -Raw) -eq 'GET /status HTTP/1.1') 'Wrong Metro endpoint.'

    Invoke-Case unexpected-expo-launcher (@('run', '-Restart') + $target) -Installed $apkBytes -Running -Scenario expo-cold-launch -ErrorContains 'did not confirm the requested activity'
    $httpsRecord = $record | ConvertTo-Json | ConvertFrom-Json
    $httpsRecord.profile = 'initialization-https'
    $httpsRecord.package = 'fr.bunnytalks.mobile.cryptoinitialization'
    $httpsRecord.apk = 'initialization-https.a.apk'
    $httpsRecord.hermesSha256 = 'b' * 64
    $httpsRecord.caSha256 = 'c' * 64
    Copy-Item -LiteralPath $apk -Destination (Join-Path $fileRoot $httpsRecord.apk)
    $httpsReport = Join-Path $fileRoot 'initialization-https.apk.json'
    $httpsRecord | ConvertTo-Json | Set-Content -LiteralPath $httpsReport -Encoding UTF8
    $httpsRestart = @('run', '-Restart', '-Avd', 'FixtureAvd', '-Profile', 'initialization-https', '-BuildInfo', $httpsReport)
    $env:BUNNY_ANDROID_TEST_PACKAGE = $httpsRecord.package
    Invoke-Case expo-cold-launch $httpsRestart -Installed $apkBytes -Running -Scenario expo-cold-launch -Required '|am|force-stop|' -OutputContains @('Load embedded bundle', "$($httpsRecord.package)/expo.modules.devlauncher.launcher.DevLauncherActivity", '278')
    Invoke-Case expo-same-pid $httpsRestart -Installed $apkBytes -Running -Scenario expo-cold-same-pid -ErrorContains 'PID after launch is unconfirmed'
    Invoke-Case expo-error-activity $httpsRestart -Installed $apkBytes -Running -Scenario expo-error-activity -ErrorContains 'did not confirm the requested activity'
    $env:BUNNY_ANDROID_TEST_PACKAGE = $record.package

    Invoke-Case rotated-slot (@('install') + $target) -Scenario rotated-slot -SlotToReplace $apk -ErrorContains 'APK SHA-256 mismatch' -Forbidden '|install|'
    Assert-True ([IO.File]::ReadAllText($apk) -ceq 'new APK in the same slot') 'The slot was not replaced during the read.'
    [IO.File]::WriteAllText($apk, 'a mismatched source')
    Invoke-Case source-mismatch (@('run') + $target) -ErrorContains 'APK SHA-256 mismatch' -Forbidden '|am|start'
    $record.apk = '../standard.a.apk'
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    Invoke-Case traversal (@('install') + $target) -ErrorContains 'do not match the profile' -Forbidden '|install|'
    Write-Output "$passed cases passed on PowerShell $($PSVersionTable.PSVersion)."
} finally {
    if ($server -and !$server.HasExited) { $server.Kill(); $server.WaitForExit() }
    foreach ($key in $originalEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key, $originalEnvironment[$key])
    }
    if ($fileRoot) { Remove-Item -LiteralPath $fileRoot -Recurse -Force }
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
