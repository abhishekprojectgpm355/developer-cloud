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

$prismaConfig = Get-DatabaseTargetConfig -Target 'PrismaTest'
$helperScript = Join-Path $PSScriptRoot 'http-health-helper.mjs'
$allPassed = $false
$mutex = $null
$hasMutex = $false
$canarySecrets = @()
$apiProc = $null
$runId = '760e2add44d3'
$apiOutLog = Join-Path $env:TEMP "dc-h4-resume-api-out-$runId.log"
$apiErrLog = Join-Path $env:TEMP "dc-h4-resume-api-err-$runId.log"

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function Invoke-HttpProbe {
    param([string]$Url, [int]$TimeoutMs = 4000)
    $prev = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $out = (& node $helperScript $Url $TimeoutMs 2>&1 | Out-String).Trim()
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    if ($code -ne 0) {
        throw "HTTP probe failed ($code) for ${Url}: $out"
    }
    return ($out | ConvertFrom-Json)
}

function Start-IsolatedApi {
    param([string]$AppPassword, [string]$Purpose)
    $env:API_PORT = '4408'
    $env:POSTGRES_HOST = '127.0.0.1'
    $env:POSTGRES_PORT = '55432'
    $env:POSTGRES_DB = 'developer_cloud'
    $env:POSTGRES_APP_USER = 'cloud_app'
    $env:POSTGRES_APP_PASSWORD = $AppPassword
    try {
        $p = Start-Process -FilePath 'node' -ArgumentList @('apps/api/dist/main.js') -WorkingDirectory $root -PassThru -NoNewWindow -RedirectStandardOutput $apiOutLog -RedirectStandardError $apiErrLog
    } finally {
        Remove-Item Env:API_PORT, Env:POSTGRES_HOST, Env:POSTGRES_PORT, Env:POSTGRES_DB, Env:POSTGRES_APP_USER, Env:POSTGRES_APP_PASSWORD -ErrorAction SilentlyContinue
    }
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-Date) -lt $deadline) {
        if ($p.HasExited) { throw "API process exited prematurely ($($p.ExitCode))" }
        try {
            $chk = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/live' -TimeoutMs 2000
            if ($chk.status -eq 200) {
                Write-Host "Started isolated API PID=$($p.Id) StartTime=$($p.StartTime.ToUniversalTime().ToString('o')) Purpose=$Purpose"
                return $p
            }
        } catch {
            Start-Sleep -Milliseconds 200
        }
    }
    throw 'Timed out waiting for API liveness on 127.0.0.1:4408'
}

function Stop-IsolatedApi {
    param($Proc)
    if ($null -ne $Proc -and -not $Proc.HasExited) {
        Stop-Process -Id $Proc.Id -Force
        $Proc.WaitForExit(5000) | Out-Null
        Write-Host "Stopped isolated API PID=$($Proc.Id)"
    }
}

function Assert-OwnershipNow {
    param($Manifest)
    $obs = Get-DockerObservedMetadata -Manifest $Manifest
    Assert-DisposableOwnershipMetadata -Manifest $Manifest -Observed $obs
}

function Wait-ContainerHealthy {
    param([string]$Cid)
    $deadline = (Get-Date).AddSeconds(45)
    while ((Get-Date) -lt $deadline) {
        $st = (docker inspect $Cid --format '{{.State.Status}}|{{.State.Health.Status}}' 2>$null | Out-String).Trim()
        if ($st -ceq 'running|healthy') { return }
        Start-Sleep -Milliseconds 500
    }
    throw "Container $Cid did not become healthy in time."
}

try {
    $mutex = New-Object System.Threading.Mutex($false, 'Local\DeveloperCloudE2EBootstrapLock')
    $hasMutex = $mutex.WaitOne(0)
    Assert-True $hasMutex 'Another disposable test runner is already active.'

    Write-Host '=== H4 RESUME 1. OWNERSHIP & ENVIRONMENT ==='
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint
    Assert-SafeLiteralFilePath -FilePath $ManifestPath -Label 'Manifest'
    $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    Assert-ManifestStructure -Manifest $manifest
    Assert-OwnershipNow -Manifest $manifest
    $cid = $manifest.ContainerId

    $envMap = Read-ValidatedEnvFile -EnvFilePath $prismaConfig.EnvFile
    $canarySecrets = @(
        $envMap['POSTGRES_PASSWORD'],
        $envMap['POSTGRES_APP_PASSWORD'],
        $envMap['POSTGRES_MIGRATOR_PASSWORD'],
        $envMap['VALKEY_PASSWORD']
    )
    $envMap.Clear()

    Write-Host '=== LIVE-01: API STARTUP WITH DB UNAVAILABLE ==='
    $curState = (docker inspect $cid --format '{{.State.Status}}' 2>$null | Out-String).Trim()
    if ($curState -ceq 'running') {
        Assert-OwnershipNow -Manifest $manifest
        docker stop $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker stop (pre-LIVE-01) failed'
    }
    $apiProc = Start-IsolatedApi -AppPassword $canarySecrets[1] -Purpose 'LIVE-01..LIVE-05'
    $l1 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r1 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l1.status -eq 200 -and $l1.json.status -eq 'ok' -and $l1.cacheControl -eq 'no-store') "LIVE-01 live failed"
    Assert-True ($r1.status -eq 503 -and $r1.json.status -eq 'not_ready' -and $r1.json.checks.database -eq 'down' -and $r1.cacheControl -eq 'no-store') "LIVE-01 ready failed: $($r1.body)"
    Write-Host "PASS [LIVE-01]: live=200 ($($l1.elapsedMs)ms) body=$($l1.body) | ready=503 ($($r1.elapsedMs)ms) body=$($r1.body)"

    Write-Host '=== LIVE-02 & LIVE-03: INITIAL DB RECOVERY & HEALTHY CONTRACT ==='
    Assert-OwnershipNow -Manifest $manifest
    $recSw = [System.Diagnostics.Stopwatch]::StartNew()
    docker start $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker start (LIVE-02) failed'
    Wait-ContainerHealthy -Cid $cid
    $r2 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    $recSw.Stop()
    Assert-True (-not $apiProc.HasExited) 'API process exited during recovery!'
    Assert-True ($r2.status -eq 200 -and $r2.json.status -eq 'ok' -and $r2.json.checks.database -eq 'up' -and $r2.cacheControl -eq 'no-store') "LIVE-02 ready failed: $($r2.body)"
    Write-Host "PASS [LIVE-02/03]: PID=$($apiProc.Id) unchanged, ready=200 ($($r2.elapsedMs)ms) body=$($r2.body), totalRecovery=$($recSw.ElapsedMilliseconds)ms"

    Write-Host '=== LIVE-10 (HEALTHY CONCURRENCY): 10 CONCURRENT HTTP READY CALLS ==='
    $jobs = 1..10 | ForEach-Object {
        Start-Job -ScriptBlock {
            param($hs)
            $out = (& node $hs 'http://127.0.0.1:4408/api/v1/health/ready' 4000 | Out-String).Trim() | ConvertFrom-Json
            [int]$out.status
        } -ArgumentList $helperScript
    }
    $codes = @($jobs | Wait-Job | Receive-Job)
    $jobs | Remove-Job -Force
    Assert-True ($codes.Count -eq 10 -and @($codes | Where-Object { $_ -ne 200 }).Count -eq 0) "Concurrent healthy probes failed: $($codes -join ',')"
    Write-Host 'PASS [LIVE-10 Healthy]: 10/10 concurrent HTTP ready=200'

    Write-Host '=== LIVE-04 & LIVE-05: RUNNING DB OUTAGE & RECOVERY ==='
    Assert-OwnershipNow -Manifest $manifest
    docker stop $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker stop (LIVE-04) failed'
    $l4 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r4 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l4.status -eq 200 -and $r4.status -eq 503 -and $r4.json.checks.database -eq 'down') "LIVE-04 outage failed"

    Assert-OwnershipNow -Manifest $manifest
    $rec2Sw = [System.Diagnostics.Stopwatch]::StartNew()
    docker start $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker start (LIVE-05) failed'
    Wait-ContainerHealthy -Cid $cid
    $r5 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    $rec2Sw.Stop()
    Assert-True ($r5.status -eq 200 -and $r5.json.checks.database -eq 'up' -and -not $apiProc.HasExited) "LIVE-05 recovery failed"
    Write-Host "PASS [LIVE-04/05]: outage live=200/ready=503 ($($r4.elapsedMs)ms), recovery ready=200 ($($r5.elapsedMs)ms, total=$($rec2Sw.ElapsedMilliseconds)ms), PID=$($apiProc.Id) unchanged"

    Stop-IsolatedApi -Proc $apiProc; $apiProc = $null

    Write-Host '=== LIVE-06: ACTUAL WRONG-PASSWORD REJECTION ==='
    $apiProc = Start-IsolatedApi -AppPassword ('f' * 64) -Purpose 'LIVE-06 wrong-password'
    $l6 = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r6a = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    $r6b = Invoke-HttpProbe -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l6.status -eq 200 -and $r6a.status -eq 503 -and $r6b.status -eq 503 -and $r6a.json.checks.database -eq 'down') "LIVE-06 wrong password failed"
    Stop-IsolatedApi -Proc $apiProc; $apiProc = $null
    Write-Host "PASS [LIVE-06]: Wrong password rejected (503, $($r6a.elapsedMs)ms / $($r6b.elapsedMs)ms, fail-closed)"

    Write-Host '=== LIVE-07, LIVE-08, LIVE-09, LIVE-10, LIVE-11, LIVE-12 ==='
    & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prisma-migrate.ps1') -Target PrismaTest -ConfigProfile Fixture
    Assert-True ($LASTEXITCODE -eq 0) 'Fixture migrate failed.'
    $grantPayload = "$($canarySecrets[2])`nGRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cloud.prisma_integration_fixture TO cloud_app;"
    $grantPayload | docker exec -i $cid sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_migrator -d developer_cloud' | Out-Null
    Assert-True ($LASTEXITCODE -eq 0) 'Explicit runtime grant failed.'

    $env:POSTGRES_HOST = '127.0.0.1'
    $env:POSTGRES_PORT = '55432'
    $env:POSTGRES_DB = 'developer_cloud'
    $env:POSTGRES_APP_USER = 'cloud_app'
    $env:POSTGRES_APP_PASSWORD = $canarySecrets[1]
    $env:TEST_MIGRATOR_PASSWORD = $canarySecrets[2]
    $env:TEST_BOOTSTRAP_PASSWORD = $canarySecrets[0]
    try {
        node 'packages/database/src/tests/health-live.cjs'
        Assert-True ($LASTEXITCODE -eq 0) "health-live.cjs failed ($LASTEXITCODE)"
        node 'packages/database/src/tests/prisma-live.cjs'
        Assert-True ($LASTEXITCODE -eq 0) "prisma-live.cjs failed ($LASTEXITCODE)"
    } finally {
        Remove-Item Env:POSTGRES_HOST, Env:POSTGRES_PORT, Env:POSTGRES_DB, Env:POSTGRES_APP_USER, Env:POSTGRES_APP_PASSWORD, Env:TEST_MIGRATOR_PASSWORD, Env:TEST_BOOTSTRAP_PASSWORD -ErrorAction SilentlyContinue
    }

    Write-Host '=== H4 CANARY SECRET SCAN ==='
    $prevP = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $logsRaw = docker logs $cid 2>&1
    $ErrorActionPreference = $prevP
    $allTxt = (@($logsRaw) -join "`n") + "`n" + (Get-Content -LiteralPath $apiOutLog -Raw -ErrorAction SilentlyContinue) + "`n" + (Get-Content -LiteralPath $apiErrLog -Raw -ErrorAction SilentlyContinue)
    $leaks = 0
    foreach ($sec in $canarySecrets) { if ($allTxt.Contains($sec)) { $leaks++ } }
    Assert-True ($leaks -eq 0) "Canary secret leakage detected ($leaks matches)!"
    Write-Host 'PASS: 0 canary credential matches across container logs and API stdout/stderr'

    $allPassed = $true
    Write-Host 'ALL H4 RESUMED LIVE SCENARIOS (LIVE-01..LIVE-12) PASSED'
}
finally {
    Stop-IsolatedApi -Proc $apiProc
    $canarySecrets = @()
    if (Test-Path -LiteralPath $apiOutLog) { Remove-Item -LiteralPath $apiOutLog -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $apiErrLog) { Remove-Item -LiteralPath $apiErrLog -Force -ErrorAction SilentlyContinue }
    if ($allPassed) {
        Write-Host '=== H4 18-STEP OWNERSHIP-VERIFIED CLEANUP ==='
        Remove-OwnedDisposableResources -ManifestPath $ManifestPath
        Assert-True (@(Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 55432 still bound'
        Assert-True (@(Get-NetTCPConnection -LocalPort 4408 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 4408 still bound'
        Write-Host 'PASS: Ownership-verified cleanup & port release (4408, 55432) confirmed'
    }
    if ($hasMutex -and $null -ne $mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
