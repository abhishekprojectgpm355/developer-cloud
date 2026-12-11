$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'disposable-ownership.ps1')

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$tempDir = Join-Path $env:TEMP ("dc-r2-test-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

try {
    Write-Host '=== 1. R2-03 FAIL-CLOSED CLEANUP MOCK & NEGATIVE TESTS (20 NEGATIVE + 1 POSITIVE) ==='

    $envFile = Join-Path $tempDir 'mock.env.prisma-test'
    [System.IO.File]::WriteAllText($envFile, "NODE_ENV=test`n", (New-Object System.Text.UTF8Encoding($false)))
    $envHash = (Get-FileHash -LiteralPath $envFile -Algorithm SHA256).Hash

    $manifestPath = Join-Path $tempDir 'manifest.json'
    $baseManifest = @{
        Target          = 'PrismaTest'
        RunId           = 'r2-run-001'
        ProjectName     = 'developer-cloud-prisma-test'
        ServiceName     = 'postgres'
        ContainerName   = 'developer-cloud-prisma-test-postgres-1'
        ContainerId     = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000'
        VolumeName      = 'developer-cloud-prisma-test_postgres_data'
        VolumeDriver    = 'local'
        NetworkName     = 'developer-cloud-prisma-test_prisma_test_internal'
        ExpectedPurpose = 'prisma-integration-test'
        EnvFilePath     = $envFile
        EnvFileSha256   = $envHash
    }
    $baseManifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

    function New-MockDockerRunner {
        param([hashtable]$Overrides = @{}, [System.Collections.Generic.List[string]]$RecordedDestructive)
        return {
            param([string[]]$DockerArgs)
            $cmd = $DockerArgs -join ' '
            if ($DockerArgs[0] -in @('stop', 'rm') -or ($DockerArgs[0] -in @('volume', 'network') -and $DockerArgs[1] -eq 'rm')) {
                [void]$RecordedDestructive.Add($cmd)
                if ($Overrides.ContainsKey('FailOn') -and $cmd -like $Overrides['FailOn']) {
                    return [PSCustomObject]@{ Code = 1; Output = 'simulated destructive failure' }
                }
                if ($Overrides.ContainsKey('MutateAfterStop') -and $DockerArgs[0] -eq 'stop') {
                    $Overrides['ContainerId'] = '9999999999999999999999999999999999999999999999999999999999999999'
                }
                return [PSCustomObject]@{ Code = 0; Output = 'ok' }
            }
            if ($cmd -eq 'context show') {
                if ($Overrides.ContainsKey('Context')) { return $Overrides['Context'] }
                return [PSCustomObject]@{ Code = 0; Output = 'desktop-linux' }
            }
            if ($cmd -like 'context inspect*') {
                if ($Overrides.ContainsKey('Endpoint')) { return $Overrides['Endpoint'] }
                return [PSCustomObject]@{ Code = 0; Output = 'npipe:////./pipe/dockerDesktopLinuxEngine' }
            }
            if ($DockerArgs[0] -eq 'inspect') {
                if ($Overrides.ContainsKey('InspectResult')) { return $Overrides['InspectResult'] }
                $cid = if ($Overrides.ContainsKey('ContainerId')) { $Overrides['ContainerId'] } else { 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000' }
                $proj = if ($Overrides.ContainsKey('ContainerProj')) { $Overrides['ContainerProj'] } else { 'developer-cloud-prisma-test' }
                $purp = if ($Overrides.ContainsKey('ContainerPurpose')) { $Overrides['ContainerPurpose'] } else { 'prisma-integration-test' }
                $runLbl = if ($Overrides.ContainsKey('ContainerRunId')) { $Overrides['ContainerRunId'] } else { 'r2-run-001' }
                $json = "[{`"Id`":`"$cid`",`"Config`":{`"Labels`":{`"com.docker.compose.project`":`"$proj`",`"com.docker.compose.service`":`"postgres`",`"developer-cloud.purpose`":`"$purp`",`"developer-cloud.run-id`":`"$runLbl`"}}}]"
                return [PSCustomObject]@{ Code = 0; Output = $json }
            }
            if ($DockerArgs[0] -eq 'volume' -and $DockerArgs[1] -eq 'inspect') {
                if ($Overrides.ContainsKey('VolumeInspectResult')) { return $Overrides['VolumeInspectResult'] }
                $drv = if ($Overrides.ContainsKey('VolumeDriver')) { $Overrides['VolumeDriver'] } else { 'local' }
                $json = "[{`"Name`":`"developer-cloud-prisma-test_postgres_data`",`"Driver`":`"$drv`",`"Labels`":{`"com.docker.compose.project`":`"developer-cloud-prisma-test`",`"developer-cloud.purpose`":`"prisma-integration-test`"}}]"
                return [PSCustomObject]@{ Code = 0; Output = $json }
            }
            if ($DockerArgs[0] -eq 'ps') {
                if ($Overrides.ContainsKey('PsResult')) { return $Overrides['PsResult'] }
                if ($RecordedDestructive.Count -ge 2) { return [PSCustomObject]@{ Code = 0; Output = '' } }
                $cons = if ($Overrides.ContainsKey('VolumeConsumers')) { $Overrides['VolumeConsumers'] } else { 'aaaa1111bbbb' }
                return [PSCustomObject]@{ Code = 0; Output = $cons }
            }
            if ($DockerArgs[0] -eq 'network' -and $DockerArgs[1] -eq 'inspect') {
                if ($Overrides.ContainsKey('NetworkInspectResult')) { return $Overrides['NetworkInspectResult'] }
                $att = if ($RecordedDestructive.Count -ge 2) { '{}' } elseif ($Overrides.ContainsKey('NetAttached')) { $Overrides['NetAttached'] } else { '{"aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000":{}}' }
                $json = "[{`"Name`":`"developer-cloud-prisma-test_prisma_test_internal`",`"Labels`":{`"com.docker.compose.project`":`"developer-cloud-prisma-test`"},`"Containers`":$att}]"
                return [PSCustomObject]@{ Code = 0; Output = $json }
            }
            return [PSCustomObject]@{ Code = 1; Output = "unexpected mock cmd: $cmd" }
        }.GetNewClosure()
    }

    function Assert-CleanupFails {
        param([string]$Name, [string]$MPath = $manifestPath, [hashtable]$Overrides = @{}, [switch]$AllowPartialDestructive)
        $destr = New-Object System.Collections.Generic.List[string]
        $runner = New-MockDockerRunner -Overrides $Overrides -RecordedDestructive $destr
        $threw = $false
        try {
            Remove-OwnedDisposableResources -ManifestPath $MPath -DockerRunner $runner -SkipFileDeletion
        } catch {
            $threw = $true
        }
        if (-not $threw) { throw "FAIL [$Name]: Expected cleanup to fail closed!" }
        if (-not $AllowPartialDestructive -and $destr.Count -gt 0) {
            throw "FAIL [$Name]: Destructive commands invoked on rejected case: $($destr -join '; ')"
        }
        Write-Host "PASS [$Name]"
    }

    Assert-CleanupFails -Name 'C01 Wrong container ID' -Overrides @{ ContainerId = 'deadbeef' }
    Assert-CleanupFails -Name 'C02 Wrong project label' -Overrides @{ ContainerProj = 'other-project' }
    Assert-CleanupFails -Name 'C03 Wrong purpose label' -Overrides @{ ContainerPurpose = 'other-purpose' }
    Assert-CleanupFails -Name 'C05 Wrong run-id label' -Overrides @{ ContainerRunId = 'wrong-run' }
    Assert-CleanupFails -Name 'C06 Wrong volume driver' -Overrides @{ VolumeDriver = 'nfs' }
    Assert-CleanupFails -Name 'C07 Foreign volume consumer' -Overrides @{ VolumeConsumers = 'foreign-container-id' }
    Assert-CleanupFails -Name 'C08 Foreign network attachment' -Overrides @{ NetAttached = '{"foreign-cid":{}}' }
    Assert-CleanupFails -Name 'C09 Docker inspect failure' -Overrides @{ InspectResult = [PSCustomObject]@{ Code = 1; Output = 'daemon error' } }
    Assert-CleanupFails -Name 'C10 Docker ps enumeration failure' -Overrides @{ PsResult = [PSCustomObject]@{ Code = 1; Output = 'ps error' } }
    Assert-CleanupFails -Name 'C11 Malformed Docker JSON' -Overrides @{ InspectResult = [PSCustomObject]@{ Code = 0; Output = '{not-json' } }
    Assert-CleanupFails -Name 'C12 Missing manifest' -MPath (Join-Path $tempDir 'missing.json')
    Assert-CleanupFails -Name 'C14 Unsafe manifest path (traversal)' -MPath (Join-Path $tempDir '..\manifest.json')
    Assert-CleanupFails -Name 'C14b Unsafe manifest path (ADS)' -MPath "${manifestPath}:stream"
    Assert-CleanupFails -Name 'C17 Identity mutates between stop and rm' -Overrides @{ MutateAfterStop = $true } -AllowPartialDestructive
    Assert-CleanupFails -Name 'C19 Halfway failure (volume rm)' -Overrides @{ FailOn = 'volume rm*' } -AllowPartialDestructive
    Assert-CleanupFails -Name 'C20 Context mismatch' -Overrides @{ Context = [PSCustomObject]@{ Code = 0; Output = 'default' } }
    Assert-CleanupFails -Name 'C20b Endpoint mismatch' -Overrides @{ Endpoint = [PSCustomObject]@{ Code = 0; Output = 'tcp://0.0.0.0:2375' } }

    # C04 Missing RunId & C13 Invalid manifest
    $badManifestPath = Join-Path $tempDir 'bad-manifest.json'
    $badM = $baseManifest.Clone(); $badM.RunId = ''
    $badM | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $badManifestPath -Encoding UTF8
    Assert-CleanupFails -Name 'C04/C13 Missing RunId in manifest' -MPath $badManifestPath

    # C16 Changed env file SHA256
    $tamperedEnv = Join-Path $tempDir 'tampered.env'
    [System.IO.File]::WriteAllText($tamperedEnv, "NODE_ENV=tampered`n", (New-Object System.Text.UTF8Encoding($false)))
    $mTamper = $baseManifest.Clone(); $mTamper.EnvFilePath = $tamperedEnv; $mTamper.EnvFileSha256 = $envHash
    $mTamperPath = Join-Path $tempDir 'tamper-manifest.json'
    $mTamper | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $mTamperPath -Encoding UTF8
    Assert-CleanupFails -Name 'C16 Changed env file fingerprint' -MPath $mTamperPath

    # C15 Reparse-point parent directory
    $juncTarget = Join-Path $tempDir 'real-dir'
    $juncLink = Join-Path $tempDir 'junc-dir'
    New-Item -ItemType Directory -Path $juncTarget -Force | Out-Null
    cmd.exe /c "mklink /J `"$juncLink`" `"$juncTarget`"" | Out-Null
    $juncEnv = Join-Path $juncLink 'mock.env'
    [System.IO.File]::WriteAllText($juncEnv, "NODE_ENV=test`n", (New-Object System.Text.UTF8Encoding($false)))
    $mJunc = $baseManifest.Clone(); $mJunc.EnvFilePath = $juncEnv; $mJunc.EnvFileSha256 = (Get-FileHash -LiteralPath $juncEnv -Algorithm SHA256).Hash
    $mJuncPath = Join-Path $tempDir 'junc-manifest.json'
    $mJunc | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $mJuncPath -Encoding UTF8
    Assert-CleanupFails -Name 'C15 Reparse-point parent directory' -MPath $mJuncPath

    # C18 Already absent resources with valid evidence
    $destrAbsent = New-Object System.Collections.Generic.List[string]
    $runnerAbsent = New-MockDockerRunner -Overrides @{
        InspectResult        = [PSCustomObject]@{ Code = 1; Output = 'Error: No such object: x' }
        VolumeInspectResult  = [PSCustomObject]@{ Code = 1; Output = 'Error: No such volume: x' }
        NetworkInspectResult = [PSCustomObject]@{ Code = 1; Output = 'Error: No such network: x' }
    } -RecordedDestructive $destrAbsent
    Remove-OwnedDisposableResources -ManifestPath $manifestPath -DockerRunner $runnerAbsent -SkipFileDeletion
    if ($destrAbsent.Count -ne 0) { throw 'Expected 0 destructive calls for already absent resources.' }
    Write-Host 'PASS [C18 Already absent resources handled cleanly]'

    # Positive control
    $destrOk = New-Object System.Collections.Generic.List[string]
    $runnerOk = New-MockDockerRunner -RecordedDestructive $destrOk
    Remove-OwnedDisposableResources -ManifestPath $manifestPath -DockerRunner $runnerOk -SkipFileDeletion
    $expectedSeq = @(
        "stop $($baseManifest.ContainerId)",
        "rm $($baseManifest.ContainerId)",
        "volume rm $($baseManifest.VolumeName)",
        "network rm $($baseManifest.NetworkName)"
    )
    if (($destrOk -join '|') -cne ($expectedSeq -join '|')) {
        throw "Positive control cleanup sequence mismatch: $($destrOk -join '|')"
    }
    Write-Host 'PASS [C21 Positive control exact 4-step destructive sequence after ownership checks]'

    Write-Host '=== 2. R2-05 CREDENTIAL LEAKAGE SCANNER CONTROLS & ARTIFACT SCAN ==='
    function Invoke-R2SecretScan {
        param([string[]]$PathsToScan, [string[]]$RealSecrets)
        $matches = 0
        foreach ($p in $PathsToScan) {
            if (-not (Test-Path -LiteralPath $p -PathType Leaf)) {
                throw "Scanner fail-closed: missing required file $p"
            }
            $txt = [System.IO.File]::ReadAllText($p)
            foreach ($s in $RealSecrets) {
                if ($s.Length -ge 8 -and $txt.Contains($s)) { $matches++ }
            }
        }
        return $matches
    }

    # Positive control (synthetic canary)
    $synSecret = 'Canary@Pass:1/2%3?4#5'
    $synFile = Join-Path $tempDir 'canary-pos.txt'
    [System.IO.File]::WriteAllText($synFile, "error: $synSecret", (New-Object System.Text.UTF8Encoding($false)))
    if ((Invoke-R2SecretScan -PathsToScan @($synFile) -RealSecrets @($synSecret)) -ne 1) {
        throw 'Scanner positive control failed!'
    }
    Write-Host 'PASS [R2-05 Scanner Positive Control]'

    # Negative control
    $cleanFile = Join-Path $tempDir 'canary-neg.txt'
    [System.IO.File]::WriteAllText($cleanFile, 'clean diagnostic output', (New-Object System.Text.UTF8Encoding($false)))
    if ((Invoke-R2SecretScan -PathsToScan @($cleanFile) -RealSecrets @($synSecret)) -ne 0) {
        throw 'Scanner negative control failed!'
    }
    Write-Host 'PASS [R2-05 Scanner Negative Control]'

    # Fail-closed on missing file
    $missingThrew = $false
    try { [void](Invoke-R2SecretScan -PathsToScan @((Join-Path $tempDir 'does-not-exist.log')) -RealSecrets @($synSecret)) } catch { $missingThrew = $true }
    if (-not $missingThrew) { throw 'Scanner did not fail closed on missing file!' }
    Write-Host 'PASS [R2-05 Scanner Fail-Closed on Missing File]'

    # Scan actual built artifacts for real .env / .env.fresh-compose secrets
    $realSecrets = @()
    foreach ($ef in @((Join-Path $root '.env'), (Join-Path $root '.env.fresh-compose'))) {
        if (Test-Path -LiteralPath $ef) {
            foreach ($line in Get-Content -LiteralPath $ef) {
                if ($line -match '^(POSTGRES_PASSWORD|POSTGRES_APP_PASSWORD|POSTGRES_MIGRATOR_PASSWORD|VALKEY_PASSWORD)=(.+)$') {
                    $realSecrets += $Matches[2]
                }
            }
        }
    }
    $scanTargets = @()
    foreach ($dir in @('packages\database\dist', 'packages\database\src\generated', 'apps\api\dist', 'apps\web\.next\static')) {
        $full = Join-Path $root $dir
        if (Test-Path -LiteralPath $full) {
            $scanTargets += @(Get-ChildItem -LiteralPath $full -Recurse -File | ForEach-Object { $_.FullName })
        }
    }
    $artifactHits = Invoke-R2SecretScan -PathsToScan $scanTargets -RealSecrets $realSecrets
    if ($artifactHits -ne 0) { throw "Artifact secret scan detected $artifactHits matches!" }
    Write-Host "PASS [R2-05 Artifact Scan: $($scanTargets.Count) built files scanned, 0 real secret matches]"
}
finally {
    if (Test-Path -LiteralPath $tempDir) {
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
