param(
    [Parameter(Mandatory = $true)]
    [string]$ManifestPath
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
$mutex = $null
$hasMutex = $false
$canarySecrets = @()
$capturedOutputs = New-Object System.Collections.Generic.List[string]

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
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

    Write-Host '=== RESUME 1. OWNERSHIP & ENVIRONMENT VALIDATION ==='
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint
    Assert-SafeLiteralFilePath -FilePath $ManifestPath -Label 'Manifest'
    $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    Assert-ManifestStructure -Manifest $manifest
    $observed = Get-DockerObservedMetadata -Manifest $manifest
    Assert-DisposableOwnershipMetadata -Manifest $manifest -Observed $observed

    $envMap = Read-ValidatedEnvFile -EnvFilePath $prismaConfig.EnvFile
    $canarySecrets = @(
        $envMap['POSTGRES_PASSWORD'],
        $envMap['POSTGRES_APP_PASSWORD'],
        $envMap['POSTGRES_MIGRATOR_PASSWORD'],
        $envMap['VALKEY_PASSWORD']
    )
    $envMap.Clear()
    Write-Host ("Resuming ContainerId=" + $manifest.ContainerId + " | RunId=" + $manifest.RunId)

    Write-Host '=== RESUME 2. LIVE NODE CJS PRISMA, R2-L01..L03 & NESTJS TESTS ==='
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
    Write-Host $rLive.Output
    Write-Host 'PASS: Resumed prisma-live.cjs completed (exit 0)'

    Write-Host '=== RESUME 3. PR-04 EXECUTION-TIME MIGRATION FAILURE & ROLLBACK ==='
    $preFailRows = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT COUNT(*) FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $preFailFp = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT encode(sha256(convert_to(COALESCE(string_agg(id::text || ':' || code || ':' || label, '|' ORDER BY code), ''), 'UTF8')), 'hex') FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $preAclFp = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT encode(sha256(convert_to(COALESCE((SELECT string_agg(nspname || ':' || COALESCE(nspacl::text,''), ',' ORDER BY nspname) FROM pg_namespace WHERE nspname = 'cloud'), '') || '|' || COALESCE((SELECT string_agg(relname || ':' || relowner::regrole::text || ':' || COALESCE(relacl::text,''), ',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cloud'), ''), 'UTF8')), 'hex');" -TuplesOnly).Output
    Write-Host "PreFailFixtureRows=$preFailRows | PreFailFixtureFP=$preFailFp | PreFailOwnerAclFP=$preAclFp"

    $rFailMig = Invoke-Capture { & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile FixtureFail }
    Assert-True ($rFailMig.Code -ne 0) 'Failing migration unexpectedly succeeded!'
    Assert-True ($rFailMig.Output -match 'R1_INTENTIONAL_EXECUTION_FAILURE') 'Expected intentional failure marker missing in output!'
    Write-Host "FailMigrationExitCode=$($rFailMig.Code) | MarkerFound=True"

    $probeFailTbl = Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'cloud' AND tablename = '__r1_rollback_probe';" -TuplesOnly
    Assert-True ($probeFailTbl.Code -eq 0 -and $probeFailTbl.Output -eq '0') 'Partial table __r1_rollback_probe was not rolled back!'
    Write-Host "RollbackProbeTableCount=$($probeFailTbl.Output)"

    $postFailRows = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT COUNT(*) FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $postFailFp = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT encode(sha256(convert_to(COALESCE(string_agg(id::text || ':' || code || ':' || label, '|' ORDER BY code), ''), 'UTF8')), 'hex') FROM cloud.prisma_integration_fixture;" -TuplesOnly).Output
    $postAclFp = (Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT encode(sha256(convert_to(COALESCE((SELECT string_agg(nspname || ':' || COALESCE(nspacl::text,''), ',' ORDER BY nspname) FROM pg_namespace WHERE nspname = 'cloud'), '') || '|' || COALESCE((SELECT string_agg(relname || ':' || relowner::regrole::text || ':' || COALESCE(relacl::text,''), ',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cloud'), ''), 'UTF8')), 'hex');" -TuplesOnly).Output
    Assert-True ($postFailRows -eq $preFailRows -and $postFailFp -ceq $preFailFp) "Existing fixture data changed after failed migration!"
    Assert-True ($postAclFp -ceq $preAclFp) "Ownership/ACL fingerprint changed after failed migration!"
    Write-Host "PostFailFixtureRows=$postFailRows | PostFailFixtureFP=$postFailFp | PostFailOwnerAclFP=$postAclFp"

    $probeFailHist = Invoke-BootstrapPsql -Container $manifest.ContainerId -Sql "SELECT COUNT(*) FROM cloud._prisma_migrations WHERE migration_name = '202611280002_exec_fail' AND finished_at IS NULL;" -TuplesOnly
    Assert-True ($probeFailHist.Code -eq 0 -and $probeFailHist.Output -eq '1') 'Failed migration record missing in _prisma_migrations!'
    Write-Host "FailedMigrationMetadataCount=$($probeFailHist.Output) (finished_at IS NULL)"

    $rFailMig2 = Invoke-Capture { & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile FixtureFail }
    Assert-True ($rFailMig2.Code -ne 0) 'Subsequent migration deploy did not refuse unresolved failed migration!'
    Write-Host "SubsequentDeployExitCode=$($rFailMig2.Code)"

    $appMigReadPayload = "$($canarySecrets[1])`nSELECT COUNT(*) FROM cloud._prisma_migrations;"
    $rAppMigRead = Invoke-Capture { $appMigReadPayload | docker exec -i $manifest.ContainerId sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_app -d developer_cloud' }
    Assert-True ($rAppMigRead.Code -ne 0 -and $rAppMigRead.Output -match 'permission denied') "cloud_app unexpectedly read _prisma_migrations: $($rAppMigRead.Output)"
    Write-Host "AppRoleMetadataReadDeniedExitCode=$($rAppMigRead.Code)"

    $appMigWritePayload = "$($canarySecrets[1])`nDELETE FROM cloud._prisma_migrations;"
    $rAppMigWrite = Invoke-Capture { $appMigWritePayload | docker exec -i $manifest.ContainerId sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_app -d developer_cloud' }
    Assert-True ($rAppMigWrite.Code -ne 0 -and $rAppMigWrite.Output -match 'permission denied') "cloud_app unexpectedly modified _prisma_migrations: $($rAppMigWrite.Output)"
    Write-Host "AppRoleMetadataWriteDeniedExitCode=$($rAppMigWrite.Code)"
    Write-Host 'PASS: Execution-time migration failure rolled back DDL+DML, preserved data/ACLs, recorded failed state, blocked re-deploy, and denied cloud_app read/write'

    Write-Host '=== RESUME 4. CANARY CREDENTIAL LEAKAGE SCAN ==='
    $prevP = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $logsRaw = docker logs $manifest.ContainerId 2>&1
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

    $allPassed = $true
}
finally {
    $canarySecrets = @()
    if ($allPassed) {
        Write-Host '=== RESUME 5. 18-STEP OWNERSHIP-VERIFIED CLEANUP ==='
        Remove-OwnedDisposableResources -ManifestPath $ManifestPath

        Assert-True (@(docker ps -a --format '{{.Names}}') -cnotcontains $prismaConfig.Container) 'Container still present'
        Assert-True (@(docker volume ls --format '{{.Name}}') -cnotcontains $prismaConfig.Volume) 'Volume still present'
        Assert-True (@(docker network ls --format '{{.Name}}') -cnotcontains $prismaConfig.ExpectedNetwork) 'Network still present'
        Assert-True (-not (Test-Path -LiteralPath $prismaConfig.EnvFile)) '.env.prisma-test still present'
        Assert-True (@(Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 55432 still bound'
        Write-Host 'PASS: Ownership-verified cleanup & absence confirmed (port 55432 released)'
    }
    if ($hasMutex -and $null -ne $mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
