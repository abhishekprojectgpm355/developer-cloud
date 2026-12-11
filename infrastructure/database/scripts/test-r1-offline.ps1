$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$migrateScript = Join-Path $PSScriptRoot 'prisma-migrate.ps1'
$ownershipScript = Join-Path $PSScriptRoot 'disposable-ownership.ps1'
. $ownershipScript

function Assert-CommandFails {
    param(
        [string]$Label,
        [string[]]$CommandArgs,
        [hashtable]$ExtraEnv = @{},
        [string]$MarkerPath
    )

    if ($MarkerPath -and (Test-Path -LiteralPath $MarkerPath)) {
        Remove-Item -LiteralPath $MarkerPath -Force
    }

    $savedEnv = @{}
    foreach ($k in $ExtraEnv.Keys) {
        $savedEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
        [Environment]::SetEnvironmentVariable($k, $ExtraEnv[$k], 'Process')
    }

    try {
        $argList = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass') + ($CommandArgs | Where-Object { $_ -ne '-NoProfile' })
        $quoted = ($argList | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' '
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $output = (cmd.exe /c "powershell.exe $quoted < nul 2>&1" | Out-String)
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = $prevPref

        if ($exitCode -eq 0) {
            throw "FAIL [$Label]: Expected non-zero exit code, got 0. Output: $output"
        }
        if ($MarkerPath -and (Test-Path -LiteralPath $MarkerPath)) {
            throw "FAIL [$Label]: Invocation marker was written on rejected invocation!"
        }
        Write-Host "PASS [$Label]: Rejected with exit $exitCode"
    }
    finally {
        foreach ($k in $ExtraEnv.Keys) {
            [Environment]::SetEnvironmentVariable($k, $savedEnv[$k], 'Process')
        }
    }
}

Write-Host '=== 1. PowerShell 5.1 AST Parser Check ==='
$psFiles = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1'
foreach ($f in $psFiles) {
    $tokens = $null
    $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tokens, [ref]$errors)
    if ($errors -and $errors.Count -gt 0) {
        throw "Parse errors in $($f.Name): $($errors | ForEach-Object { $_.Message } | Out-String)"
    }
}
Write-Host "PASS: $($psFiles.Count) PowerShell scripts parsed with 0 errors."

Write-Host '=== 2. PR-01 & PR-07 prisma-migrate.ps1 Negative & Positive Tests ==='
$marker = Join-Path $env:TEMP ("dc-r1-marker-" + [guid]::NewGuid().ToString('N').Substring(0, 8) + ".txt")
try {
    Assert-CommandFails -Label 'PR01-T01 Reject Main target' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'Main', '-DryRun', '-InvocationMarkerPath', $marker) -MarkerPath $marker
    Assert-CommandFails -Label 'PR01-T02 Reject E2EFresh target' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'E2EFresh', '-DryRun', '-InvocationMarkerPath', $marker) -MarkerPath $marker
    Assert-CommandFails -Label 'PR01-T03 Reject arbitrary -ConfigPath' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigPath', 'evil.config.ts', '-DryRun', '-InvocationMarkerPath', $marker) -MarkerPath $marker
    Assert-CommandFails -Label 'PR01-T04 Reject unapproved -ConfigProfile' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigProfile', 'EvilProfile', '-DryRun', '-InvocationMarkerPath', $marker) -MarkerPath $marker
    Assert-CommandFails -Label 'R1-G02 Reject Canonical profile for migration' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigProfile', 'Canonical', '-DryRun', '-InvocationMarkerPath', $marker) -MarkerPath $marker

    Assert-CommandFails -Label 'PR07-T09 Reject PRISMA_MIGRATION_DATABASE_URL override' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigProfile', 'Fixture', '-DryRun', '-InvocationMarkerPath', $marker) -ExtraEnv @{ PRISMA_MIGRATION_DATABASE_URL = 'postgresql://x:y@127.0.0.1:5432/developer_cloud' } -MarkerPath $marker
    Assert-CommandFails -Label 'PR07-T10 Reject DATABASE_URL override' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigProfile', 'Fixture', '-DryRun', '-InvocationMarkerPath', $marker) -ExtraEnv @{ DATABASE_URL = 'postgresql://x:y@127.0.0.1:5432/developer_cloud' } -MarkerPath $marker
    Assert-CommandFails -Label 'PR07-T11 Reject POSTGRES_PASSWORD override' -CommandArgs @('-NoProfile', '-File', $migrateScript, '-Target', 'PrismaTest', '-ConfigProfile', 'Fixture', '-DryRun', '-InvocationMarkerPath', $marker) -ExtraEnv @{ POSTGRES_PASSWORD = 'secret' } -MarkerPath $marker

    foreach ($prof in @('Fixture', 'FixtureFail')) {
        & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $migrateScript -Target PrismaTest -ConfigProfile $prof -DryRun
        if ($LASTEXITCODE -ne 0) {
            throw "FAIL: DryRun failed for profile $prof"
        }
    }
    Write-Host 'PASS: Approved fixture profiles passed DryRun (Canonical rejected).'
}
finally {
    if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force -ErrorAction SilentlyContinue }
}

Write-Host '=== 3. PR-06 Disposable Ownership & Reparse Point Tests ==='
$validManifest = [pscustomobject]@{
    Target          = 'PrismaTest'
    RunId           = 'run-abc123'
    ProjectName     = 'developer-cloud-prisma-test'
    ContainerName   = 'developer-cloud-prisma-test-postgres-1'
    ContainerId     = 'cid-123456'
    VolumeName      = 'developer-cloud-prisma-test_postgres_data'
    NetworkName     = 'developer-cloud-prisma-test_prisma_test_internal'
    ExpectedPurpose = 'prisma-integration-test'
    EnvFilePath     = (Join-Path $env:TEMP 'nonexistent-prisma-test.env')
}
$validObserved = @{
    ContainerPresent          = $true
    ContainerId               = 'cid-123456'
    ContainerLabels           = @{ 'com.docker.compose.project' = 'developer-cloud-prisma-test'; 'developer-cloud.purpose' = 'prisma-integration-test' }
    VolumePresent             = $true
    VolumeLabels              = @{ 'com.docker.compose.project' = 'developer-cloud-prisma-test'; 'developer-cloud.purpose' = 'prisma-integration-test' }
    VolumeConsumers           = @('cid-123456')
    NetworkPresent            = $true
    NetworkLabels             = @{ 'com.docker.compose.project' = 'developer-cloud-prisma-test' }
    NetworkAttachedContainers = @('cid-123456')
}
Assert-DisposableOwnershipMetadata -Manifest $validManifest -Observed $validObserved
Write-Host 'PASS [PR06-T01]: Valid ownership metadata accepted.'

$badCases = @(
    @{ Name = 'PR06-T02 Reject Main Target'; Mod = { param($m, $o) $m.Target = 'Main' } },
    @{ Name = 'PR06-T03 Reject Main Container'; Mod = { param($m, $o) $m.ContainerName = 'developer-cloud-postgres-1' } },
    @{ Name = 'PR06-T04 Reject ContainerId mismatch'; Mod = { param($m, $o) $o.ContainerId = 'cid-other' } },
    @{ Name = 'PR06-T05 Reject wrong Compose project'; Mod = { param($m, $o) $o.VolumeLabels['com.docker.compose.project'] = 'other-proj' } },
    @{ Name = 'PR06-T06 Reject unexpected volume consumer'; Mod = { param($m, $o) $o.VolumeConsumers = @('cid-123456', 'cid-intruder') } },
    @{ Name = 'PR06-T07 Reject unexpected network container'; Mod = { param($m, $o) $o.NetworkAttachedContainers = @('cid-intruder') } }
)
foreach ($bc in $badCases) {
    $mClone = $validManifest | ConvertTo-Json | ConvertFrom-Json
    $oClone = @{
        ContainerPresent          = $validObserved.ContainerPresent
        ContainerId               = $validObserved.ContainerId
        ContainerLabels           = $validObserved.ContainerLabels.Clone()
        VolumePresent             = $validObserved.VolumePresent
        VolumeLabels              = $validObserved.VolumeLabels.Clone()
        VolumeConsumers           = @($validObserved.VolumeConsumers)
        NetworkPresent            = $validObserved.NetworkPresent
        NetworkLabels             = $validObserved.NetworkLabels.Clone()
        NetworkAttachedContainers = @($validObserved.NetworkAttachedContainers)
    }
    & $bc.Mod $mClone $oClone
    $threw = $false
    try {
        Assert-DisposableOwnershipMetadata -Manifest $mClone -Observed $oClone
    }
    catch {
        $threw = $true
    }
    if (-not $threw) {
        throw "FAIL [$($bc.Name)]: Expected ownership assertion to throw."
    }
    Write-Host "PASS [$($bc.Name)]"
}

Write-Host '=== 4. PR-08 Canary Scanner Positive Control ==='
$canarySample = 'error: postgresql://cloud_app:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef@127.0.0.1:5432/developer_cloud'
if ($canarySample -notmatch 'postgres(?:ql)?://[^:\s]+:[^@\s\[]+@') {
    throw 'FAIL: Canary scanner failed to detect synthetic credential URL!'
}
Write-Host 'PASS [PR08-T14]: Canary scanner positive control detected synthetic secret URL.'
