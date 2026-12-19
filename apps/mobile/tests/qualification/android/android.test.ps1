#Requires -Version 5.1
param([string] $UncFixtureRoot)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$installer = (Resolve-Path (Join-Path $PSScriptRoot '../../../qualification/android/android.ps1')).ProviderPath
$engine = (Get-Process -Id $PID).Path
$work = [IO.Directory]::CreateDirectory((Join-Path ([IO.Path]::GetTempPath()) ('Bunny Android tests ' + [guid]::NewGuid().ToString('N')))).FullName
$fileRoot = $null
$originalEnvironment = @{}
foreach ($key in @('BUNNY_ANDROID_TEST_DIR', 'BUNNY_ANDROID_TEST_SCENARIO', 'BUNNY_ANDROID_TEST_PACKAGE')) {
    $originalEnvironment[$key] = [Environment]::GetEnvironmentVariable($key)
}

function Invoke-Case {
    param(
        [string] $Name,
        [string] $Scenario = 'ok',
        [string] $Installed,
        [string[]] $Options = @(),
        [string] $Profile = 'standard',
        [string] $ErrorContains,
        [int] $InstallCount = 0
    )
    $caseRoot = [IO.Directory]::CreateDirectory((Join-Path $work $Name)).FullName
    $installedPath = Join-Path $caseRoot 'installed'
    if ($Installed) { [IO.File]::WriteAllText($installedPath, $Installed) }
    $env:BUNNY_ANDROID_TEST_DIR = $caseRoot
    $env:BUNNY_ANDROID_TEST_SCENARIO = $Scenario
    $ErrorActionPreference = 'Continue'
    $output = @(& $engine -NoProfile -NonInteractive -File $installer -Serial emulator-5554 -Avd FixtureAvd -Profile $Profile `
        -Apk $apk -BuildInfo $report -ExpectedSha256 $reference -AdbPath $fake @Options 2>&1) -join "`n"
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($ErrorContains) {
        if ($code -eq 0 -or !($output -replace '\s+', ' ').Contains($ErrorContains)) {
            throw "$Name expected '$ErrorContains', got $code. $output"
        }
    } elseif ($code -ne 0 -or !$output.Contains($reference) -or [IO.File]::ReadAllText($installedPath) -cne $apkBytes) {
        throw "$Name did not verify the installed bytes. $output"
    }
    $callsPath = Join-Path $caseRoot 'calls'
    $calls = if (Test-Path -LiteralPath $callsPath) { Get-Content -LiteralPath $callsPath } else { @() }
    if (@($calls -like '*|install|*').Count -ne $InstallCount) { throw "$Name used the wrong number of install calls." }
    if ($InstallCount -eq 0 -and $Installed -and [IO.File]::ReadAllText($installedPath) -cne $Installed) {
        throw "$Name modified the previously installed APK."
    }
    Write-Output "PASS $Name"
}

try {
    $fake = Join-Path $work 'Fake Adb.exe'
    $fixture = (Resolve-Path (Join-Path $PSScriptRoot 'fixtures/android-powershell/FakeAdb.cs')).ProviderPath
    $compiler = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    & $compiler /nologo /target:exe "/out:$fake" $fixture
    if ($LASTEXITCODE -ne 0) { throw 'Fixture compilation failed.' }

    $env:BUNNY_ANDROID_TEST_PACKAGE = 'fr.bunnytalks.mobile'
    $rootForApk = if ($UncFixtureRoot) { $UncFixtureRoot } else { $work }
    $fileRoot = [IO.Directory]::CreateDirectory((Join-Path $rootForApk ('APK fixture ' + [guid]::NewGuid().ToString('N')))).FullName
    $apkBytes = 'synthetic Android APK bytes'
    $apk = Join-Path $fileRoot 'app fixture.apk'
    [IO.File]::WriteAllText($apk, $apkBytes)
    $reference = (Get-FileHash -LiteralPath $apk).Hash.ToLowerInvariant()
    $report = Join-Path $fileRoot 'report.json'
    $record = @{
        version = 2; profile = 'standard'; package = $env:BUNNY_ANDROID_TEST_PACKAGE
        variant = 'debug'; abi = 'x86_64'; sha256 = $reference
        signerSha256 = 'a' * 64; hermesSha256 = $null; caSha256 = $null
    }
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    $previousPath = Join-Path $work 'previous.apk'
    [IO.File]::WriteAllText($previousPath, 'old bytes')
    $previous = (Get-FileHash -LiteralPath $previousPath).Hash.ToLowerInvariant()

    Invoke-Case clean-install -InstallCount 1
    Invoke-Case historical-qualification -Options @('-Qualification', '-Api', '37') -ErrorContains 'requires the HTTPS Standard Debug candidate'
    $record.version = 3
    $record.applicationOrigin = 'https://10.0.2.2:30444'
    $record.caSha256 = 'b' * 64
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    Invoke-Case wrong-application-origin -ErrorContains 'Unexpected application origin'
    $record.applicationOrigin = 'https://10.0.2.2:30443'
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    Invoke-Case strict-update -Installed 'old bytes' -Options @('-Qualification', '-Api', '37', '-Replace', '-PreviousSha256', $previous) -InstallCount 1
    Invoke-Case different-profile-same-package -Profile standard-release -ErrorContains 'Build report does not match'
    [IO.File]::WriteAllText($apk, 'different candidate bytes')
    Invoke-Case changed-candidate -ErrorContains 'APK SHA-256 mismatch'
    [IO.File]::WriteAllText($apk, $apkBytes)
    Invoke-Case wrong-avd -Scenario bad-avd -ErrorContains 'expected AVD name'
    Invoke-Case wrong-abi -Scenario bad-abi -ErrorContains 'APK ABI'
    Invoke-Case wrong-api -Options @('-Qualification', '-Api', '36') -ErrorContains 'requested API'
    Invoke-Case transport-changed -Scenario transport-change -ErrorContains 'target changed'
    Invoke-Case existing-state-unknown -Scenario package-warning -ErrorContains 'package state is unknown'
    Invoke-Case replacement-not-authorized -Installed 'old bytes' -ErrorContains 'use -Replace only for an update'
    Invoke-Case replacement-without-reference -Installed 'old bytes' -Options @('-Qualification', '-Api', '37', '-Replace') -ErrorContains 'requires -Api and, for an update, -PreviousSha256'
    Invoke-Case previous-digest-mismatch -Installed 'different bytes' -Options @('-Qualification', '-Api', '37', '-Replace', '-PreviousSha256', $previous) -ErrorContains 'APK SHA-256 mismatch'
    Invoke-Case installed-digest-mismatch -Scenario pulled-mismatch -ErrorContains 'APK SHA-256 mismatch' -InstallCount 1
    Invoke-Case uncertain-install -Scenario install-fails -ErrorContains 'Verify the installed state before another attempt' -InstallCount 1
    $record.version = 1
    $record.Remove('applicationOrigin')
    $record.caSha256 = $null
    $record.apk = 'standard.a.apk'
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding UTF8
    Invoke-Case historical-report -InstallCount 1
} finally {
    foreach ($key in $originalEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key, $originalEnvironment[$key])
    }
    if ($fileRoot) { Remove-Item -LiteralPath $fileRoot -Recurse -Force }
    Remove-Item -LiteralPath $work -Recurse -Force
}
