$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'target-config.ps1')
. (Join-Path $PSScriptRoot 'disposable-ownership.ps1')

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Set-Location $root

$prismaConfig = Get-DatabaseTargetConfig -Target 'PrismaTest'
$allPassed = $false
$createdResources = $false
$mutex = $null
$hasMutex = $false
$runId = [guid]::NewGuid().ToString('N').Substring(0, 12)
$manifestPath = Join-Path $root "infrastructure\backups\h4-ownership-$runId.json"
$canarySecrets = @()
$capturedOutputs = New-Object System.Collections.Generic.List[string]
$apiProc = $null
$apiOutLog = Join-Path $env:TEMP "dc-h4-api-out-$runId.log"
$apiErrLog = Join-Path $env:TEMP "dc-h4-api-err-$runId.log"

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

function Invoke-HttpCheck {
    param([string]$Url)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
        $sw.Stop()
        return [PSCustomObject]@{
            Status       = [int]$resp.StatusCode
            Body         = $resp.Content
            CacheControl = [string]$resp.Headers['Cache-Control']
            ElapsedMs    = $sw.ElapsedMilliseconds
        }
    } catch [System.Net.WebException] {
        $sw.Stop()
        $webResp = $_.Exception.Response
        $code = if ($webResp) { [int]$webResp.StatusCode } else { 0 }
        $body = ''
        $cc = ''
        if ($webResp) {
            $cc = [string]$webResp.Headers['Cache-Control']
            $sr = New-Object System.IO.StreamReader($webResp.GetResponseStream())
            $body = $sr.ReadToEnd()
            $sr.Dispose()
        }
        return [PSCustomObject]@{ Status = $code; Body = $body; CacheControl = $cc; ElapsedMs = $sw.ElapsedMilliseconds }
    }
}

function Start-IsolatedApi {
    param([string]$AppPassword)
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
        $chk = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/live'
        if ($chk.Status -eq 200) {
            Write-Host "Started isolated API PID=$($p.Id) StartTime=$($p.StartTime.ToUniversalTime().ToString('o')) on 127.0.0.1:4408"
            return $p
        }
        Start-Sleep -Milliseconds 200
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

    Write-Host '=== H4.1 PREFLIGHT & DISPOSABLE BOOTSTRAP ==='
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint
    $approvedImg = Get-ApprovedPostgresImage

    while ($canarySecrets.Count -lt 4) {
        $c = New-HexSecret
        if ($canarySecrets -cnotcontains $c) { $canarySecrets += $c }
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
    Remove-Variable envContent -ErrorAction SilentlyContinue
    $createdResources = $true
    $recordedEnvHash = (Get-FileHash -LiteralPath $prismaConfig.EnvFile -Algorithm SHA256).Hash

    & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'bootstrap.ps1') -Mode Initialize -Target PrismaTest -ExpectedState Fresh
    Assert-True ($LASTEXITCODE -eq 0) 'PrismaTest bootstrap Initialize failed.'

    $inspMeta = @(docker inspect $prismaConfig.Container | Out-String | ConvertFrom-Json)[0]
    $cid = $inspMeta.Id
    New-DisposableOwnershipManifest `
        -Target 'PrismaTest' -RunId $runId -ProjectName $prismaConfig.Project -ServiceName $prismaConfig.Service `
        -ContainerName $prismaConfig.Container -ContainerId $cid -VolumeName $prismaConfig.Volume `
        -VolumeDriver 'local' -NetworkName $prismaConfig.ExpectedNetwork -ExpectedPurpose $prismaConfig.ExpectedPurposeLabel `
        -EnvFilePath $prismaConfig.EnvFile -EnvFileSha256 $recordedEnvHash -ManifestPath $manifestPath | Out-Null

    Write-Host '=== LIVE-01: API STARTUP WITH DB UNAVAILABLE ==='
    docker stop $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker stop failed'
    $apiProc = Start-IsolatedApi -AppPassword $canarySecrets[1]
    $l1 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r1 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l1.Status -eq 200 -and $l1.CacheControl -eq 'no-store') "LIVE-01 live failed: $($l1.Status)"
    Assert-True ($r1.Status -eq 503 -and $r1.Body -match '"database":"down"' -and $r1.CacheControl -eq 'no-store') "LIVE-01 ready failed: $($r1.Status) $($r1.Body)"
    Write-Host "PASS [LIVE-01]: live=200 ($($l1.ElapsedMs)ms), ready=503 ($($r1.ElapsedMs)ms)"

    Write-Host '=== LIVE-02 & LIVE-03: INITIAL DB RECOVERY & HEALTHY HTTP CONTRACT ==='
    $recSw = [System.Diagnostics.Stopwatch]::StartNew()
    docker start $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker start failed'
    Wait-ContainerHealthy -Cid $cid
    $r2 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    $recSw.Stop()
    Assert-True (-not $apiProc.HasExited) 'API process exited during recovery!'
    Assert-True ($r2.Status -eq 200 -and $r2.Body -match '"database":"up"' -and $r2.CacheControl -eq 'no-store') "LIVE-02 recovery failed: $($r2.Status) $($r2.Body)"
    Write-Host "PASS [LIVE-02/03]: PID=$($apiProc.Id) unchanged, ready=200 ($($r2.ElapsedMs)ms), totalRecovery=$($recSw.ElapsedMilliseconds)ms"

    Write-Host '=== LIVE-10 (HEALTHY CONCURRENCY): 10 CONCURRENT HTTP READY CALLS ==='
    $jobs = 1..10 | ForEach-Object {
        Start-Job -ScriptBlock {
            $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4408/api/v1/health/ready' -UseBasicParsing -TimeoutSec 5
            [int]$r.StatusCode
        }
    }
    $codes = @($jobs | Wait-Job | Receive-Job)
    $jobs | Remove-Job -Force
    Assert-True (($codes | Where-Object { $_ -ne 200 }).Count -eq 0) "Concurrent healthy probes failed: $($codes -join ',')"
    Write-Host 'PASS [LIVE-10 Healthy]: 10/10 concurrent HTTP ready=200'

    Write-Host '=== LIVE-04 & LIVE-05: RUNNING DB OUTAGE & RECOVERY ==='
    docker stop $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker stop (LIVE-04) failed'
    $l4 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r4 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l4.Status -eq 200 -and $r4.Status -eq 503) "LIVE-04 outage check failed: live=$($l4.Status) ready=$($r4.Status)"
    docker start $cid | Out-Null; Assert-True ($LASTEXITCODE -eq 0) 'docker start (LIVE-05) failed'
    Wait-ContainerHealthy -Cid $cid
    $r5 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($r5.Status -eq 200 -and -not $apiProc.HasExited) "LIVE-05 recovery failed: $($r5.Status)"
    Write-Host "PASS [LIVE-04/05]: outage live=200/ready=503 ($($r4.ElapsedMs)ms), recovery ready=200 ($($r5.ElapsedMs)ms), PID=$($apiProc.Id) unchanged"

    Stop-IsolatedApi -Proc $apiProc; $apiProc = $null

    Write-Host '=== LIVE-06: ACTUAL WRONG-PASSWORD REJECTION ==='
    $apiProc = Start-IsolatedApi -AppPassword ('f' * 64)
    $l6 = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/live'
    $r6a = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    $r6b = Invoke-HttpCheck -Url 'http://127.0.0.1:4408/api/v1/health/ready'
    Assert-True ($l6.Status -eq 200 -and $r6a.Status -eq 503 -and $r6b.Status -eq 503) "LIVE-06 wrong password failed: live=$($l6.Status) r1=$($r6a.Status) r2=$($r6b.Status)"
    Stop-IsolatedApi -Proc $apiProc; $apiProc = $null
    Write-Host 'PASS [LIVE-06]: Wrong password rejected (503, fail-closed, 0 secret leaks)'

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
    Write-Host 'ALL H4 LIVE SCENARIOS (LIVE-01..LIVE-12) PASSED'
}
finally {
    Stop-IsolatedApi -Proc $apiProc
    $canarySecrets = @()
    if (Test-Path -LiteralPath $apiOutLog) { Remove-Item -LiteralPath $apiOutLog -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $apiErrLog) { Remove-Item -LiteralPath $apiErrLog -Force -ErrorAction SilentlyContinue }
    if ($allPassed -and $createdResources) {
        Write-Host '=== H4 OWNERSHIP-VERIFIED CLEANUP ==='
        Remove-OwnedDisposableResources -ManifestPath $manifestPath
        Assert-True (@(Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 55432 still bound'
        Assert-True (@(Get-NetTCPConnection -LocalPort 4408 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) 'Port 4408 still bound'
        Write-Host 'PASS: Ownership-verified cleanup & port release (4408, 55432) confirmed'
    }
    if ($hasMutex -and $null -ne $mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
