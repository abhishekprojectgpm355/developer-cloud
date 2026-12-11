param(
    [switch]$KeepOnSuccess
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'target-config.ps1')
. (Join-Path $PSScriptRoot 'disposable-ownership.ps1')

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Set-Location $root

$mainConfig = Get-DatabaseTargetConfig -Target 'Main'
$prismaConfig = Get-DatabaseTargetConfig -Target 'PrismaTest'
$allPassed = $false
$createdResources = $false
$mutex = $null
$hasMutex = $false
$runId = [guid]::NewGuid().ToString('N').Substring(0, 12)
$manifestPath = Join-Path $root "infrastructure\backups\r1-ownership-$runId.json"
$recordedContainerId = $null
$recordedVolumeName = $null
$recordedNetworkName = $null
$recordedEnvHash = $null
$canarySecrets = @()
$capturedOutputs = New-Object System.Collections.Generic.List[string]

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function New-HexSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
        return ([BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant())
    } finally {
        $rng.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

function Get-RoleFingerprint {
    param([string]$Container)
    $q = @'
SELECT encode(sha256(convert_to(string_agg(rolname || ':' || rolpassword, ',' ORDER BY rolname), 'UTF8')), 'hex')
FROM pg_authid WHERE rolname IN ('cloud_app', 'cloud_migrator') HAVING COUNT(*) = 2 AND COUNT(rolpassword) = 2;
'@
    $res = Invoke-BootstrapPsql -Container $Container -Sql $q -TuplesOnly
    Assert-True ($res.Code -eq 0 -and $res.Output -cmatch '^[a-f0-9]{64}$') "Role fingerprint failed on $Container"
    return $res.Output
}

function Get-SchemaFingerprint {
    param([string]$Container)
    $q = @'
SELECT encode(sha256(convert_to(jsonb_build_object(
    'roles', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.rolname) FROM pg_roles r WHERE rolname IN ('cloud_bootstrap','cloud_app','cloud_migrator')),
    'schemas', (SELECT jsonb_agg(to_jsonb(n) ORDER BY n.nspname) FROM pg_namespace n WHERE nspname IN ('public','cloud')),
    'tables', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cloud'),
    'default_acl', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.oid) FROM pg_default_acl a)
)::text, 'UTF8')), 'hex');
'@
    $res = Invoke-BootstrapPsql -Container $Container -Sql $q -TuplesOnly
    Assert-True ($res.Code -eq 0 -and $res.Output -cmatch '^[a-f0-9]{64}$') "Schema fingerprint failed on $Container"
    return $res.Output
}

function Invoke-Capture {
    param([scriptblock]$Action)
    $prev = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $raw = & $Action 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    $txt = (@($raw | ForEach-Object { $_.ToString() }) -join "`n").Trim()
    [void]$capturedOutputs.Add($txt)
    return [PSCustomObject]@{ Code = $code; Output = $txt }
}

try {
    $mutex = New-Object System.Threading.Mutex($false, 'Local\DeveloperCloudE2EBootstrapLock')
    $hasMutex = $mutex.WaitOne(0)
    Assert-True $hasMutex 'Another disposable test runner is already active.'

    Write-Host '=== 1. MANDATORY PREFLIGHT ==='
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint

    $approvedImg = Get-ApprovedPostgresImage
    docker image inspect $approvedImg --format '{{.Id}}' | Out-Null
    Assert-True ($LASTEXITCODE -eq 0) 'Approved PostgreSQL image missing locally.'

    $os = Get-CimInstance Win32_OperatingSystem
    $freeMemGiB = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
    Assert-True ($freeMemGiB -ge 1.0) "Insufficient Windows FreeMem: $freeMemGiB GiB"
    $diskC = [math]::Round((Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'").FreeSpace / 1GB, 2)
    $diskD = [math]::Round((Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='D:'").FreeSpace / 1GB, 2)
    Assert-True ($diskC -ge 2.0 -and $diskD -ge 2.0) 'Insufficient disk space.'

    $vmMemOut = (docker exec $mainConfig.Container grep MemAvailable /proc/meminfo | Out-String)
    Assert-True ($LASTEXITCODE -eq 0 -and ($vmMemOut -match '(\d+)')) 'Failed to read Docker VM MemAvailable.'
    $vmMemGiB = [math]::Round([double]$Matches[1] / 1048576.0, 2)
    Assert-True ($vmMemGiB -ge 1.0) "Insufficient Docker VM MemAvailable: $vmMemGiB GiB"

    Assert-True (@(Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 55432 is already in use.'

    $containers = @(docker ps -a --format '{{.Names}}'); Assert-True ($LASTEXITCODE -eq 0) 'docker ps failed'
    $volumes = @(docker volume ls --format '{{.Name}}'); Assert-True ($LASTEXITCODE -eq 0) 'docker volume ls failed'
    $networks = @(docker network ls --format '{{.Name}}'); Assert-True ($LASTEXITCODE -eq 0) 'docker network ls failed'

    foreach ($c in @('developer-cloud-postgres-1', 'developer-cloud-postgres-fresh-test', 'developer-cloud-fresh-postgres-1', 'developer-cloud-postgres-fault-test')) {
        Assert-True ($containers -ccontains $c) "Missing original container: $c"
    }
    foreach ($v in @('developer-cloud_postgres_data', 'developer-cloud_pg_fresh_test', 'developer-cloud_pg_fault_test', 'developer-cloud-fresh_postgres_data')) {
        Assert-True ($volumes -ccontains $v) "Missing original volume: $v"
    }

    Assert-True ($containers -cnotcontains $prismaConfig.Container) 'PrismaTest container already exists.'
    Assert-True ($volumes -cnotcontains $prismaConfig.Volume) 'PrismaTest volume already exists.'
    Assert-True ($networks -cnotcontains $prismaConfig.ExpectedNetwork) 'PrismaTest network already exists.'
    Assert-True (-not (Test-Path -LiteralPath $prismaConfig.EnvFile)) '.env.prisma-test already exists.'

    git check-ignore -q $prismaConfig.EnvFileName
    Assert-True ($LASTEXITCODE -eq 0) '.env.prisma-test not gitignored.'
    Assert-True (-not (git ls-files -- $prismaConfig.EnvFileName)) '.env.prisma-test is git-tracked.'

    $mainIdBefore = (docker inspect --format '{{.Id}}' $mainConfig.Container).Trim()
    $mainStartedBefore = (docker inspect --format '{{.State.StartedAt}}' $mainConfig.Container).Trim()
    $mainRestartBefore = (docker inspect --format '{{.RestartCount}}' $mainConfig.Container).Trim()
    $mainImageBefore = (docker inspect --format '{{.Config.Image}}' $mainConfig.Container).Trim()
    $mainEnvHashBefore = (Get-FileHash -LiteralPath $mainConfig.EnvFile -Algorithm SHA256).Hash
    $mainRoleFpBefore = Get-RoleFingerprint $mainConfig.Container
    $mainSchemaFpBefore = Get-SchemaFingerprint $mainConfig.Container

    $rMainVer0 = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'bootstrap.ps1') -Mode Verify -Target Main }
    Assert-True ($rMainVer0.Code -eq 0) 'Baseline Main Verify failed.'
    Write-Host "PASS: Preflight | WinFree=${freeMemGiB}GiB | VMMem=${vmMemGiB}GiB | C=${diskC}GiB | D=${diskD}GiB"

    Write-Host '=== 2. PROVISION .env.prisma-test & BOOTSTRAP PrismaTest ==='
    $existingSecrets = @()
    foreach ($f in @('.env', '.env.fresh-compose')) {
        if (Test-Path -LiteralPath $f) {
            foreach ($line in Get-Content -LiteralPath $f) {
                if ($line -match '^(POSTGRES_PASSWORD|POSTGRES_APP_PASSWORD|POSTGRES_MIGRATOR_PASSWORD|VALKEY_PASSWORD)=([a-f0-9]{64})$') {
                    $existingSecrets += $Matches[2]
                }
            }
        }
    }
    while ($canarySecrets.Count -lt 4) {
        $c = New-HexSecret
        if (($existingSecrets -cnotcontains $c) -and ($canarySecrets -cnotcontains $c)) { $canarySecrets += $c }
    }
    $envContent = @"
NODE_ENV=test
APP_NAME=developer-cloud
WEB_PORT=3000
API_PORT=4000
POSTGRES_IMAGE=$approvedImg
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=55432
POSTGRES_DB=developer_cloud
POSTGRES_USER=cloud_bootstrap
POSTGRES_PASSWORD=$($canarySecrets[0])
POSTGRES_APP_USER=cloud_app
POSTGRES_APP_PASSWORD=$($canarySecrets[1])
POSTGRES_MIGRATOR_USER=cloud_migrator
POSTGRES_MIGRATOR_PASSWORD=$($canarySecrets[2])
VALKEY_IMAGE=valkey/valkey:8
VALKEY_HOST=127.0.0.1
VALKEY_PORT=6379
VALKEY_PASSWORD=$($canarySecrets[3])
LOG_LEVEL=debug
"@
    [System.IO.File]::WriteAllText($prismaConfig.EnvFile, $envContent, (New-Object System.Text.UTF8Encoding($false)))
    Remove-Variable envContent, existingSecrets -ErrorAction SilentlyContinue
    $createdResources = $true
    $recordedEnvHash = (Get-FileHash -LiteralPath $prismaConfig.EnvFile -Algorithm SHA256).Hash

    $rBoot = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'bootstrap.ps1') -Mode Initialize -Target PrismaTest -ExpectedState Fresh }
    Assert-True ($rBoot.Code -eq 0 -and $rBoot.Output -match 'INIT_STATE: FRESH' -and $rBoot.Output -match 'PASS: 8/8 cluster isolation tests') 'PrismaTest bootstrap Initialize failed.'

    $inspMeta = @(docker inspect $prismaConfig.Container | Out-String | ConvertFrom-Json)[0]
    $recordedContainerId = $inspMeta.Id
    $recordedVolumeName = $prismaConfig.Volume
    $recordedNetworkName = $prismaConfig.ExpectedNetwork
    Assert-True (-not $inspMeta.NetworkSettings.Networks.PSObject.Properties['developer-cloud_cloud_internal']) 'PrismaTest attached to Main network!'
    Remove-Variable inspMeta -ErrorAction SilentlyContinue

    $manifestObj = New-DisposableOwnershipManifest `
        -Target 'PrismaTest' `
        -RunId $runId `
        -ProjectName $prismaConfig.Project `
        -ServiceName $prismaConfig.Service `
        -ContainerName $prismaConfig.Container `
        -ContainerId $recordedContainerId `
        -VolumeName $recordedVolumeName `
        -VolumeDriver 'local' `
        -NetworkName $recordedNetworkName `
        -ExpectedPurpose $prismaConfig.ExpectedPurposeLabel `
        -EnvFilePath $prismaConfig.EnvFile `
        -EnvFileSha256 $recordedEnvHash `
        -ManifestPath $manifestPath

    Write-Host 'PASS: PrismaTest bootstrapped (FRESH, 11/11 stages, 8/8 isolation, 3/3 escalation, ownership manifest recorded)'

    Write-Host '=== 3. TASK H: FIXTURE MIGRATION DEPLOYMENT & IDEMPOTENCY (R1-G02) ==='
    $rCanonReject = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile Canonical }
    Assert-True ($rCanonReject.Code -ne 0) 'R1-G02: Canonical profile was NOT rejected!'

    $rMig1 = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile Fixture }
    Assert-True ($rMig1.Code -eq 0) 'Fixture migrate deploy (run 1) failed.'

    $rMig2 = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile Fixture }
    Assert-True ($rMig2.Code -eq 0 -and $rMig2.Output -match 'No pending migrations to apply') 'Repeated fixture migrate deploy not idempotent.'

    # Verify _prisma_migrations & fixture table in cloud schema owned by cloud_migrator
    $metaQ = @"
SELECT
    (SELECT schemaname || ':' || tableowner FROM pg_tables WHERE tablename = '_prisma_migrations'),
    (SELECT schemaname || ':' || tableowner FROM pg_tables WHERE tablename = 'prisma_integration_fixture');
"@
    $metaRes = Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql $metaQ -TuplesOnly
    Assert-True ($metaRes.Code -eq 0 -and $metaRes.Output -ceq 'cloud:cloud_migrator|cloud:cloud_migrator') "Unexpected table ownership: $($metaRes.Output)"

    # Explicit per-object runtime grant as cloud_migrator
    $grantPayload = "$($canarySecrets[2])`nGRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cloud.prisma_integration_fixture TO cloud_app;"
    $grantOut = $grantPayload | docker exec -i $prismaConfig.Container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_migrator -d developer_cloud' 2>&1
    Assert-True ($LASTEXITCODE -eq 0) "Explicit runtime grant failed: $grantOut"
    Write-Host 'PASS: Fixture migration deployed (2x idempotent), owned by cloud_migrator, explicit runtime grant applied'

    Write-Host '=== 4. TASK H/I/J: LIVE NODE CJS PRISMA, SECURITY & NESTJS POOL TESTS ==='
    $rLive = Invoke-Capture {
        $env:POSTGRES_HOST = '127.0.0.1'
        $env:POSTGRES_PORT = '55432'
        $env:POSTGRES_DB = 'developer_cloud'
        $env:POSTGRES_APP_USER = 'cloud_app'
        $env:POSTGRES_APP_PASSWORD = $canarySecrets[1]
        $env:TEST_MIGRATOR_PASSWORD = $canarySecrets[2]
        $env:TEST_BOOTSTRAP_PASSWORD = $canarySecrets[0]
        try {
            node 'packages/database/src/tests/prisma-live.cjs'
        } finally {
            Remove-Item Env:POSTGRES_HOST, Env:POSTGRES_PORT, Env:POSTGRES_DB, Env:POSTGRES_APP_USER, Env:POSTGRES_APP_PASSWORD, Env:TEST_MIGRATOR_PASSWORD, Env:TEST_BOOTSTRAP_PASSWORD -ErrorAction SilentlyContinue
        }
    }
    Assert-True ($rLive.Code -eq 0) "prisma-live.cjs failed ($($rLive.Code)): $($rLive.Output)"
    Write-Host 'PASS: Live Prisma CRUD, security matrix, NestJS AppModule, pool bounds, timeout & shutdown'

    Write-Host '=== 5. PR-04: EXECUTION-TIME MIGRATION FAILURE & TRANSACTIONAL ROLLBACK TEST ==='
    $preFailRows = (Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT COUNT(*) FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $preFailFp = (Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT encode(sha256(convert_to(COALESCE(string_agg(id::text || ':' || code || ':' || label, '|' ORDER BY code), ''), 'UTF8')), 'hex') FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    Write-Host "PreFailFixtureRows=$preFailRows | PreFailFixtureFP=$preFailFp"

    $rFailMig = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile FixtureFail }
    Assert-True ($rFailMig.Code -ne 0) 'Failing migration unexpectedly succeeded!'
    Assert-True ($rFailMig.Output -match 'R1_INTENTIONAL_EXECUTION_FAILURE') 'Expected intentional failure marker missing in output!'
    Write-Host "FailMigrationExitCode=$($rFailMig.Code) | MarkerFound=True"

    $probeFailTbl = Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'cloud' AND tablename = '__r1_rollback_probe';" -TuplesOnly
    Assert-True ($probeFailTbl.Code -eq 0 -and $probeFailTbl.Output -eq '0') 'Partial table __r1_rollback_probe was not rolled back!'
    Write-Host "RollbackProbeTableCount=$($probeFailTbl.Output)"

    $postFailRows = (Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT COUNT(*) FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $postFailFp = (Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT encode(sha256(convert_to(COALESCE(string_agg(id::text || ':' || code || ':' || label, '|' ORDER BY code), ''), 'UTF8')), 'hex') FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    Assert-True ($postFailRows -eq $preFailRows -and $postFailFp -ceq $preFailFp) "Existing fixture data changed after failed migration ($preFailRows/$preFailFp -> $postFailRows/$postFailFp)!"
    Write-Host "PostFailFixtureRows=$postFailRows | PostFailFixtureFP=$postFailFp"

    $probeFailHist = Invoke-BootstrapPsql -Container $prismaConfig.Container -Sql "SELECT COUNT(*) FROM cloud._prisma_migrations WHERE migration_name = '202611280002_exec_fail' AND finished_at IS NULL;" -TuplesOnly
    Assert-True ($probeFailHist.Code -eq 0 -and $probeFailHist.Output -eq '1') 'Failed migration record missing in _prisma_migrations!'
    Write-Host "FailedMigrationMetadataCount=$($probeFailHist.Output) (finished_at IS NULL)"

    $rFailMig2 = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile FixtureFail }
    Assert-True ($rFailMig2.Code -ne 0) 'Subsequent migration deploy did not refuse unresolved failed migration!'
    Write-Host "SubsequentDeployExitCode=$($rFailMig2.Code)"

    $appMigReadPayload = "$($canarySecrets[1])`nSELECT COUNT(*) FROM cloud._prisma_migrations;"
    $rAppMigRead = Invoke-Capture { $appMigReadPayload | docker exec -i $prismaConfig.Container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_app -d developer_cloud' }
    Assert-True ($rAppMigRead.Code -ne 0 -and $rAppMigRead.Output -match 'permission denied') "cloud_app unexpectedly read _prisma_migrations: $($rAppMigRead.Output)"

    $appMigWritePayload = "$($canarySecrets[1])`nDELETE FROM cloud._prisma_migrations;"
    $rAppMigWrite = Invoke-Capture { $appMigWritePayload | docker exec -i $prismaConfig.Container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_app -d developer_cloud' }
    Assert-True ($rAppMigWrite.Code -ne 0 -and $rAppMigWrite.Output -match 'permission denied') "cloud_app unexpectedly modified _prisma_migrations: $($rAppMigWrite.Output)"
    Write-Host 'PASS: Execution-time migration failure rolled back DDL+DML, preserved fixture data, recorded failed state, blocked re-deploy, and denied cloud_app read/write'

    Write-Host '=== 6. CANARY CREDENTIAL LEAKAGE SCAN ==='
    $prevP = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $logsRaw = docker logs $prismaConfig.Container 2>&1
        $logCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevP
    }
    Assert-True ($logCode -eq 0) "docker logs failed ($logCode)"
    $logsTxt = (@($logsRaw | ForEach-Object { $_.ToString() }) -join "`n")
    $allOutTxt = $capturedOutputs -join "`n"
    $leaks = 0
    foreach ($sec in $canarySecrets) {
        if ($logsTxt.Contains($sec) -or $allOutTxt.Contains($sec)) { $leaks++ }
    }
    Assert-True ($leaks -eq 0) "Canary credential leakage detected ($leaks matches)!"
    Write-Host 'PASS: 0 canary credential matches in container logs and all captured outputs'

    Write-Host '=== 7. TASK L: MAIN PRESERVATION & VERIFY ==='
    Assert-True ((docker inspect --format '{{.Id}}' $mainConfig.Container).Trim() -ceq $mainIdBefore) 'Main ID changed'
    Assert-True ((docker inspect --format '{{.State.StartedAt}}' $mainConfig.Container).Trim() -ceq $mainStartedBefore) 'Main StartedAt changed'
    Assert-True ((docker inspect --format '{{.RestartCount}}' $mainConfig.Container).Trim() -ceq $mainRestartBefore) 'Main RestartCount changed'
    Assert-True ((docker inspect --format '{{.Config.Image}}' $mainConfig.Container).Trim() -ceq $mainImageBefore) 'Main Image changed'
    Assert-True ((Get-FileHash -LiteralPath $mainConfig.EnvFile -Algorithm SHA256).Hash -ceq $mainEnvHashBefore) 'Main .env hash changed'
    Assert-True ((Get-RoleFingerprint $mainConfig.Container) -ceq $mainRoleFpBefore) 'Main role fingerprint changed'
    Assert-True ((Get-SchemaFingerprint $mainConfig.Container) -ceq $mainSchemaFpBefore) 'Main schema/ACL fingerprint changed'

    $rMainVer1 = Invoke-Capture { & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'bootstrap.ps1') -Mode Verify -Target Main }
    Assert-True ($rMainVer1.Code -eq 0) 'Post-test Main Verify failed.'
    Write-Host 'PASS: Main database completely preserved and Main Verify passed'

    $allPassed = $true
    Write-Host 'ALL PRISMA INTEGRATION & SECURITY TESTS PASSED'
}
finally {
    $canarySecrets = @()
    if ($allPassed -and $createdResources -and -not $KeepOnSuccess) {
        Write-Host '=== 8. OWNERSHIP-VERIFIED CLEANUP ==='
        Remove-OwnedDisposableResources -ManifestPath $manifestPath

        Assert-True (@(docker ps -a --format '{{.Names}}') -cnotcontains $prismaConfig.Container) 'Container still present'
        Assert-True (@(docker volume ls --format '{{.Name}}') -cnotcontains $prismaConfig.Volume) 'Volume still present'
        Assert-True (@(docker network ls --format '{{.Name}}') -cnotcontains $recordedNetworkName) 'Network still present'
        Assert-True (-not (Test-Path -LiteralPath $prismaConfig.EnvFile)) '.env.prisma-test still present'
        Assert-True (@(Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 55432 still bound'
        Write-Host 'PASS: Ownership-verified cleanup & absence confirmed'
    }
    elseif ($createdResources -and -not $allPassed) {
        Write-Warning 'Tests failed; disposable PrismaTest resources preserved for diagnosis.'
    }
    if ($hasMutex -and $null -ne $mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
