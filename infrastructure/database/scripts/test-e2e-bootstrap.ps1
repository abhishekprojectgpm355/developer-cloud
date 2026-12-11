param(
    [switch]$KeepOnSuccess
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'target-config.ps1')

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Set-Location $root

$mainConfig = Get-DatabaseTargetConfig -Target 'Main'
$e2eConfig = Get-DatabaseTargetConfig -Target 'E2EFresh'
$allPassed = $false
$createdResources = $false
$mutex = $null
$hasMutex = $false
$recordedContainerId = $null
$recordedVolumeName = $null
$recordedEnvHash = $null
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
SELECT encode(
    sha256(
        convert_to(
            string_agg(rolname || ':' || rolpassword, ',' ORDER BY rolname),
            'UTF8'
        )
    ),
    'hex'
)
FROM pg_authid
WHERE rolname IN ('cloud_app', 'cloud_migrator')
HAVING COUNT(*) = 2 AND COUNT(rolpassword) = 2;
'@
    $res = Invoke-BootstrapPsql -Container $Container -Sql $q -TuplesOnly
    Assert-True ($res.Code -eq 0 -and $res.Output -cmatch '^[a-f0-9]{64}$') "Role fingerprint query failed on $Container"
    return $res.Output
}

function Get-CatalogFingerprint {
    param([string]$Container)
    $q = @'
SELECT encode(
    sha256(
        convert_to(
            jsonb_build_object(
                'roles', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.rolname) FROM pg_roles r WHERE rolname IN ('cloud_app','cloud_migrator')),
                'schemas', (SELECT jsonb_agg(to_jsonb(n) ORDER BY n.nspname) FROM pg_namespace n WHERE nspname IN ('public','cloud')),
                'databases', (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.datname) FROM pg_database d),
                'role_settings', (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.setdatabase, s.setrole) FROM pg_db_role_setting s),
                'default_acl', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.oid) FROM pg_default_acl a),
                'memberships', (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) FROM pg_auth_members m)
            )::text,
            'UTF8'
        )
    ),
    'hex'
);
'@
    $res = Invoke-BootstrapPsql -Container $Container -Sql $q -TuplesOnly
    Assert-True ($res.Code -eq 0 -and $res.Output -cmatch '^[a-f0-9]{64}$') "Catalog fingerprint query failed on $Container"
    return $res.Output
}

function Invoke-ScriptRaw {
    param([string]$ScriptName, [string[]]$ScriptArgs)
    $path = Join-Path $PSScriptRoot $ScriptName
    $prev = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $rawOut = & powershell.exe -NoProfile -File $path @ScriptArgs 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    $textOut = (@($rawOut | ForEach-Object { $_.ToString() }) -join "`n").Trim()
    [void]$capturedOutputs.Add($textOut)
    return [PSCustomObject]@{ Code = $code; Output = $textOut }
}

function Invoke-RolePsql {
    param([string]$Container, [string]$Role, [string]$Database, [string]$Password, [string]$Sql)
    $payload = "$Password`n$Sql"
    $prev = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $rawOut = $payload | docker exec -i $Container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d "$1"' $Role $Database 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    $textOut = (@($rawOut | ForEach-Object { $_.ToString() }) -join "`n").Trim()
    [void]$capturedOutputs.Add($textOut)
    return [PSCustomObject]@{ Code = $code; Output = $textOut }
}

$canarySecrets = @()

try {
    $mutex = New-Object System.Threading.Mutex($false, 'Local\DeveloperCloudE2EBootstrapLock')
    $hasMutex = $mutex.WaitOne(0)
    Assert-True $hasMutex 'REV-03: Another E2E bootstrap test runner is already active.'

    Write-Host '=== PREFLIGHT: Resource, Git & Baseline Checks ==='
    Assert-NoProcessOverrides
    Assert-DockerContextAndEndpoint

    $os = Get-CimInstance Win32_OperatingSystem
    $freeMemGiB = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
    Assert-True ($freeMemGiB -ge 1.0) "Insufficient Windows free memory: $freeMemGiB GiB"

    $diskC = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'").FreeSpace / 1GB
    $diskD = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='D:'").FreeSpace / 1GB
    Assert-True ($diskC -ge 2.0 -and $diskD -ge 2.0) 'Insufficient disk space.'

    $vmMemOut = (docker exec $mainConfig.Container grep MemAvailable /proc/meminfo | Out-String)
    Assert-True ($LASTEXITCODE -eq 0 -and ($vmMemOut -match '(\d+)')) 'Failed to read Docker VM MemAvailable.'
    Assert-True (([double]$Matches[1] / 1048576.0) -ge 1.0) 'Insufficient Docker VM MemAvailable.'

    $existingContainers = @(docker ps -a --format '{{.Names}}')
    Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker ps -a failed.'
    $existingVolumes = @(docker volume ls --format '{{.Name}}')
    Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker volume ls failed.'
    Assert-True ($existingContainers -cnotcontains $e2eConfig.Container) 'E2E container already exists.'
    Assert-True ($existingVolumes -cnotcontains $e2eConfig.Volume) 'E2E volume already exists.'
    Assert-True (-not (Test-Path -LiteralPath $e2eConfig.EnvFile)) 'E2E env file already exists.'

    git check-ignore -q $e2eConfig.EnvFileName
    Assert-True ($LASTEXITCODE -eq 0) 'REV-03: .env.e2e-fresh path is not git-ignored.'
    $trackedCheck = git ls-files -- $e2eConfig.EnvFileName
    Assert-True ($LASTEXITCODE -eq 0 -and -not $trackedCheck) 'REV-03: .env.e2e-fresh is tracked by git.'

    $mainIdBefore = (docker inspect --format '{{.Id}}' $mainConfig.Container).Trim()
    $mainStartedBefore = (docker inspect --format '{{.State.StartedAt}}' $mainConfig.Container).Trim()
    $mainEnvHashBefore = (Get-FileHash -LiteralPath $mainConfig.EnvFile -Algorithm SHA256).Hash
    $mainFpBefore = Get-RoleFingerprint $mainConfig.Container
    Write-Host 'PASS: Preflight gates, mutex lock, git protection, and Main baseline recorded'

    Write-Host '=== REV-02: Approved Image Policy Negative Tests ==='
    foreach ($badImg in @(
        'postgres:17-bookworm',
        'docker.io/library/postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7',
        'postgres:17-bookworm@sha256:0000000000000000000000000000000000000000000000000000000000000000'
    )) {
        $threw = $false
        try { Assert-ApprovedPostgresImage -Image $badImg } catch { $threw = $true }
        Assert-True $threw "REV-02: Unapproved image not rejected: $badImg"
    }
    Write-Host 'PASS: REV-02 Unapproved image policy rejected (3/3)'

    Write-Host '=== SETUP: Create Disposable .env.e2e-fresh ==='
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
        if (($existingSecrets -cnotcontains $c) -and ($canarySecrets -cnotcontains $c)) {
            $canarySecrets += $c
        }
    }
    $approvedImage = Get-ApprovedPostgresImage
    $envContent = @"
NODE_ENV=test
APP_NAME=developer-cloud
WEB_PORT=3000
API_PORT=4000
POSTGRES_IMAGE=$approvedImage
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432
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
    [System.IO.File]::WriteAllText($e2eConfig.EnvFile, $envContent, (New-Object System.Text.UTF8Encoding($false)))
    Remove-Variable envContent, existingSecrets -ErrorAction SilentlyContinue
    $createdResources = $true
    $recordedEnvHash = (Get-FileHash -LiteralPath $e2eConfig.EnvFile -Algorithm SHA256).Hash
    Write-Host 'PASS: .env.e2e-fresh created and hash recorded'

    Write-Host '=== REV-01: Pre-Start Compose Validation & Negative Mutation Tests ==='
    $composeArgs = @('--env-file', $e2eConfig.EnvFile, '-p', $e2eConfig.Project)
    foreach ($cf in $e2eConfig.ComposeFiles) { $composeArgs += @('-f', $cf) }
    $rawComposeJson = docker compose @composeArgs config --format json
    Assert-True ($LASTEXITCODE -eq 0) 'REV-01: docker compose config failed'
    $e2eEnvParsed = Read-ValidatedEnvFile -EnvFilePath $e2eConfig.EnvFile
    $validComposeObj = $rawComposeJson | Out-String | ConvertFrom-Json
    Assert-ResolvedComposeConfig -Config $validComposeObj -TargetConfig $e2eConfig -EnvConfig $e2eEnvParsed

    $mutations = @(
        @{ Name = 'mutable-image'; Mutate = { param($c) $c.services.postgres.image = 'postgres:17-bookworm' } },
        @{ Name = 'privileged-true'; Mutate = { param($c) $c.services.postgres | Add-Member -NotePropertyName privileged -NotePropertyValue $true -Force } },
        @{ Name = 'missing-no-new-privs'; Mutate = { param($c) $c.services.postgres.security_opt = @() } },
        @{ Name = 'wrong-mem-limit'; Mutate = { param($c) $c.services.postgres.mem_limit = 536870912 } },
        @{ Name = 'extra-mount'; Mutate = { param($c) $c.services.postgres.volumes += [PSCustomObject]@{ type = 'bind'; source = '/var/run/docker.sock'; target = '/var/run/docker.sock'; read_only = $true } } },
        @{ Name = 'published-port-e2e'; Mutate = { param($c) $c.services.postgres | Add-Member -NotePropertyName ports -NotePropertyValue @([PSCustomObject]@{ host_ip = '127.0.0.1'; published = '5432'; target = 5432; protocol = 'tcp' }) -Force } },
        @{ Name = 'wrong-initdb-args'; Mutate = { param($c) $c.services.postgres.environment.POSTGRES_INITDB_ARGS = '--auth-host=trust' } }
    )
    foreach ($m in $mutations) {
        $mutated = $rawComposeJson | Out-String | ConvertFrom-Json
        & $m.Mutate $mutated
        $rejected = $false
        try { Assert-ResolvedComposeConfig -Config $mutated -TargetConfig $e2eConfig -EnvConfig $e2eEnvParsed } catch { $rejected = $true }
        Assert-True $rejected "REV-01: Mutated Compose config not rejected ($($m.Name))"
    }
    Remove-Variable rawComposeJson, validComposeObj -ErrorAction SilentlyContinue
    Write-Host 'PASS: REV-01 Pre-start Compose validation & 7/7 negative mutations rejected'

    Write-Host '=== E2E-01: Start Fresh Isolated Infrastructure ==='
    docker compose @composeArgs up -d --no-deps --wait --wait-timeout 180 postgres
    Assert-True ($LASTEXITCODE -eq 0) 'E2E-01: Compose startup failed'

    $inspRaw = docker inspect $e2eConfig.Container
    Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker inspect failed'
    $inspMeta = @(($inspRaw | Out-String | ConvertFrom-Json))[0]
    $recordedContainerId = $inspMeta.Id
    $recordedVolumeName = $e2eConfig.Volume
    Remove-Variable inspRaw, inspMeta -ErrorAction SilentlyContinue

    Assert-RuntimeContainerIdentity -TargetConfig $e2eConfig -EnvConfig $e2eEnvParsed
    $e2eEnvParsed.Clear()

    $probe = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql "SELECT COUNT(*) FROM pg_roles WHERE rolname IN ('cloud_app','cloud_migrator');" -TuplesOnly
    Assert-True ($probe.Code -eq 0 -and $probe.Output -eq '0') 'E2E-01: Expected 0 restricted roles'
    Write-Host 'PASS: E2E-01 Fresh isolated infrastructure verified and ownership recorded'

    Write-Host '=== SEC-01: Expected-State Enforcement (Fresh Cluster) ==='
    $s1 = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'E2EFresh', '-ExpectedState', 'Existing')
    Assert-True ($s1.Code -ne 0 -and $s1.Output -match 'Expected EXISTING database state, found FRESH') 'SEC-01: EXISTING-only failed to reject FRESH'

    $s2 = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'Main', '-ExpectedState', 'Fresh')
    Assert-True ($s2.Code -ne 0 -and $s2.Output -match 'Main target requires ExpectedState = Existing') 'SEC-01: Main allowed Fresh ExpectedState'

    $s3 = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'Main', '-ExpectedState', 'Any')
    Assert-True ($s3.Code -ne 0 -and $s3.Output -match 'Main target requires ExpectedState = Existing') 'SEC-01: Main allowed Any ExpectedState'

    $sqlRaw = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'initialize-database.sql') -Raw
    $s4 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $sqlRaw -TuplesOnly
    [void]$capturedOutputs.Add($s4.Output)
    Assert-True ($s4.Code -ne 0) 'SEC-01: Missing expected_state was not rejected by SQL'

    $s5 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql ("\set expected_state 'INVALID'`n" + $sqlRaw) -TuplesOnly
    [void]$capturedOutputs.Add($s5.Output)
    Assert-True ($s5.Code -ne 0 -and $s5.Output -match 'Invalid or missing expected_state') 'SEC-01: Invalid expected_state was not rejected by SQL'
    Write-Host 'PASS: SEC-01 Fresh expected-state enforcement (5/5)'

    Write-Host '=== E2E-02: Partial Initialization Rejection ==='
    $pCreate = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'CREATE ROLE cloud_app NOLOGIN;'
    Assert-True ($pCreate.Code -eq 0) 'E2E-02: Failed to create partial role'
    $catBefore = Get-CatalogFingerprint $e2eConfig.Container
    $pInit = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'E2EFresh')
    Assert-True ($pInit.Code -ne 0 -and $pInit.Output -match 'Partial initialization rejected') 'E2E-02: Partial initialization not rejected'
    Assert-True ($pInit.Output -notmatch 'PASS: Initialization transaction completed') 'E2E-02: Unexpected completion marker'
    Assert-True ($catBefore -ceq (Get-CatalogFingerprint $e2eConfig.Container)) 'E2E-02: Catalog changed on partial rejection'
    $pDrop = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'DROP ROLE cloud_app;'
    Assert-True ($pDrop.Code -eq 0) 'E2E-02: Failed to drop temporary role'
    Write-Host 'PASS: E2E-02 Partial initialization rejection'

    Write-Host '=== E2E-03: Fresh Integrated Initialization ==='
    $rFresh = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'E2EFresh', '-ExpectedState', 'Fresh')
    Assert-True ($rFresh.Code -eq 0) "E2E-03: Fresh Initialize failed ($($rFresh.Code))"
    Assert-True ($rFresh.Output -match 'INIT_STATE: FRESH') 'E2E-03: INIT_STATE: FRESH missing'
    Assert-True ($rFresh.Output -match 'PASS: Atomic initialization transaction completed') 'E2E-03: Completion marker missing'
    Assert-True ($rFresh.Output -match 'PASS: Database bootstrap pipeline') 'E2E-03: Pipeline PASS missing'
    Write-Host 'PASS: E2E-03 Fresh integrated initialization'

    Write-Host '=== SEC-01 & E2E-04: Expected-State (Existing) & Repeated Initialization ==='
    $e2eFpBefore = Get-RoleFingerprint $e2eConfig.Container
    $s6 = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'E2EFresh', '-ExpectedState', 'Fresh')
    Assert-True ($s6.Code -ne 0 -and $s6.Output -match 'Expected FRESH database state, found EXISTING') 'SEC-01: FRESH-only failed to reject EXISTING'
    Assert-True ($e2eFpBefore -ceq (Get-RoleFingerprint $e2eConfig.Container)) 'SEC-01: Fingerprint changed on rejected FRESH-only'

    $rExist = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Initialize', '-Target', 'E2EFresh', '-ExpectedState', 'Existing')
    Assert-True ($rExist.Code -eq 0 -and $rExist.Output -match 'INIT_STATE: EXISTING') 'E2E-04: Repeated Initialize failed'
    Assert-True ($e2eFpBefore -ceq (Get-RoleFingerprint $e2eConfig.Container)) 'E2E-04: Credential fingerprint changed'
    Write-Host 'PASS: SEC-01 Existing check & E2E-04 Repeated initialization'

    Write-Host '=== E2E-05 & E2E-06: Verify and Start Mode Regressions ==='
    $rVer = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Verify', '-Target', 'E2EFresh')
    Assert-True ($rVer.Code -eq 0 -and $rVer.Output -match 'PASS: Database bootstrap pipeline') 'E2E-05: Verify failed'
    $rStart = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Start', '-Target', 'E2EFresh')
    Assert-True ($rStart.Code -eq 0 -and $rStart.Output -match 'PASS: Database bootstrap pipeline') 'E2E-06: Start failed'
    Assert-True ($e2eFpBefore -ceq (Get-RoleFingerprint $e2eConfig.Container)) 'E2E-05/06: Fingerprint changed'
    Write-Host 'PASS: E2E-05 Verify & E2E-06 Start regressions'

    Write-Host '=== REV-05 / SEC-02: Positive & Negative Authentication Tests ==='
    $posBoot = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'SELECT current_user;' -TuplesOnly
    Assert-True ($posBoot.Code -eq 0 -and $posBoot.Output -ceq 'cloud_bootstrap') 'REV-05: Positive bootstrap auth failed'
    $posApp = Invoke-RolePsql $e2eConfig.Container 'cloud_app' 'developer_cloud' $canarySecrets[1] 'SELECT current_user;'
    Assert-True ($posApp.Code -eq 0 -and $posApp.Output -ceq 'cloud_app') 'REV-05: Positive app auth failed'
    $posMig = Invoke-RolePsql $e2eConfig.Container 'cloud_migrator' 'developer_cloud' $canarySecrets[2] 'SELECT current_user;'
    Assert-True ($posMig.Code -eq 0 -and $posMig.Output -ceq 'cloud_migrator') 'REV-05: Positive migrator auth failed'

    $a1 = Invoke-RolePsql $e2eConfig.Container 'cloud_app' 'developer_cloud' '' 'SELECT 1;'
    Assert-True ($a1.Code -ne 0 -and $a1.Output -match 'fe_sendauth: no password supplied|password authentication failed') 'SEC-02: Passwordless login rejection reason mismatch'
    $a2 = Invoke-RolePsql $e2eConfig.Container 'cloud_app' 'developer_cloud' ('0' * 64) 'SELECT 1;'
    Assert-True ($a2.Code -ne 0 -and $a2.Output -match 'password authentication failed') 'SEC-02: Wrong password rejection reason mismatch'
    $a3 = Invoke-RolePsql $e2eConfig.Container 'cloud_app' 'postgres' $canarySecrets[1] 'SELECT 1;'
    Assert-True ($a3.Code -ne 0 -and $a3.Output -match 'pg_hba.conf rejects connection|no pg_hba.conf entry') 'SEC-02: Unauthorized DB rejection reason mismatch'
    $a4 = Invoke-RolePsql $e2eConfig.Container 'cloud_app' 'developer_cloud' $canarySecrets[1] 'SET ROLE cloud_bootstrap;'
    Assert-True ($a4.Code -ne 0 -and $a4.Output -match 'permission denied to set role') 'SEC-02: Unauthorized escalation rejection reason mismatch'
    Write-Host 'PASS: REV-05 / SEC-02 Authentication positive (3/3) and negative (4/4) tests'

    Write-Host '=== REV-04 / SEC-03: Role & Default ACL Drift Rejection ==='
    $verifyRolesSql = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'verify-roles.sql') -Raw

    $d1 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER ROLE cloud_app CONNECTION LIMIT 25;'
    Assert-True ($d1.Code -eq 0) 'SEC-03: Failed to inject connlimit drift'
    $v1 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $verifyRolesSql
    [void]$capturedOutputs.Add($v1.Output)
    Assert-True ($v1.Code -ne 0 -and $v1.Output -match 'cloud_app role attributes or connection limit drift') 'SEC-03: Connection limit drift not rejected'
    $r1 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER ROLE cloud_app CONNECTION LIMIT 20;'
    Assert-True ($r1.Code -eq 0) 'REV-06: Failed to restore connlimit'

    $d2 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'GRANT CREATE ON SCHEMA cloud TO cloud_app;'
    Assert-True ($d2.Code -eq 0) 'SEC-03: Failed to inject schema privilege drift'
    $v2 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $verifyRolesSql
    [void]$capturedOutputs.Add($v2.Output)
    Assert-True ($v2.Code -ne 0 -and $v2.Output -match 'cloud schema privilege drift') 'SEC-03: Schema privilege drift not rejected'
    $r2 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'REVOKE CREATE ON SCHEMA cloud FROM cloud_app;'
    Assert-True ($r2.Code -eq 0) 'REV-06: Failed to restore schema privilege'

    $d3 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER DEFAULT PRIVILEGES FOR ROLE cloud_migrator GRANT EXECUTE ON FUNCTIONS TO PUBLIC;'
    Assert-True ($d3.Code -eq 0) 'REV-04: Failed to inject global default ACL drift'
    $v3 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $verifyRolesSql
    [void]$capturedOutputs.Add($v3.Output)
    Assert-True ($v3.Code -ne 0 -and $v3.Output -match 'Expected global default function privilege policy missing') 'REV-04: Global default ACL drift not rejected'
    $r3 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER DEFAULT PRIVILEGES FOR ROLE cloud_migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;'
    Assert-True ($r3.Code -eq 0) 'REV-06: Failed to restore global default ACL'

    $d4 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER DEFAULT PRIVILEGES FOR ROLE cloud_migrator IN SCHEMA cloud GRANT EXECUTE ON FUNCTIONS TO PUBLIC;'
    Assert-True ($d4.Code -eq 0) 'REV-04: Failed to inject schema default ACL drift'
    $v4 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $verifyRolesSql
    [void]$capturedOutputs.Add($v4.Output)
    Assert-True ($v4.Code -ne 0 -and $v4.Output -match 'Default function ACL grants EXECUTE or grant option to PUBLIC or cloud_app') 'REV-04: Schema default ACL drift not rejected'
    $r4 = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql 'ALTER DEFAULT PRIVILEGES FOR ROLE cloud_migrator IN SCHEMA cloud REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;'
    Assert-True ($r4.Code -eq 0) 'REV-06: Failed to restore schema default ACL'

    $vRestored = Invoke-BootstrapPsql -Container $e2eConfig.Container -Sql $verifyRolesSql
    Assert-True ($vRestored.Code -eq 0) 'REV-06: Restored baseline failed verify-roles.sql'
    Write-Host 'PASS: REV-04 / SEC-03 Role & ACL drift rejection (3/3) + baseline restoration verified'

    Write-Host '=== SEC-04: Runtime Configuration Drift Rejection ==='
    $driftConfig = Get-DatabaseTargetConfig -Target 'E2EFresh'
    $driftConfig.Volume = 'wrong-volume'
    $e2eEnvParsed2 = Read-ValidatedEnvFile -EnvFilePath $e2eConfig.EnvFile
    $driftThrown = $false
    try { Assert-RuntimeContainerIdentity -TargetConfig $driftConfig -EnvConfig $e2eEnvParsed2 } catch { $driftThrown = $true }
    $e2eEnvParsed2.Clear()
    Assert-True $driftThrown 'SEC-04: Runtime volume drift was not rejected'
    Write-Host 'PASS: SEC-04 Runtime configuration drift rejection'

    Write-Host '=== SEC-05: Environment Override & Endpoint Negative Tests ==='
    $envOverrides = @(
        @{ Name = 'cOmPoSe_PrOjEcT_nAmE'; Val = 'bad' },
        @{ Name = 'pOsTgReS_pAsSwOrD'; Val = 'bad' },
        @{ Name = 'VaLkEy_ImAgE'; Val = 'valkey:bad' },
        @{ Name = 'DOCKER_HOST'; Val = 'tcp://127.0.0.1:2375' },
        @{ Name = 'DOCKER_CONTEXT'; Val = 'default' }
    )
    foreach ($ov in $envOverrides) {
        try {
            [Environment]::SetEnvironmentVariable($ov.Name, $ov.Val, 'Process')
            $neg = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Verify', '-Target', 'E2EFresh')
            Assert-True ($neg.Code -ne 0 -and $neg.Output -match 'Unexpected process environment override') "SEC-05: Override $($ov.Name) not rejected"
        } finally {
            [Environment]::SetEnvironmentVariable($ov.Name, $null, 'Process')
        }
    }
    $negTarget = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Verify', '-Target', 'InvalidTarget')
    Assert-True ($negTarget.Code -ne 0) 'SEC-05: Invalid target not rejected'
    Write-Host 'PASS: SEC-05 Environment override & endpoint negative tests (6/6)'

    Write-Host '=== REV-07 / SEC-06: Final Canary Credential Leakage Scan ==='
    $prevPref = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $logsRaw = docker logs $e2eConfig.Container 2>&1
        $logCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    Assert-True ($logCode -eq 0) "REV-07: docker logs failed ($logCode)"
    $logsOut = (@($logsRaw | ForEach-Object { $_.ToString() }) -join "`n")
    $allTestOut = $capturedOutputs -join "`n"
    foreach ($sec in $canarySecrets) {
        Assert-True (-not $logsOut.Contains($sec)) 'SEC-06: Canary credential leaked in container logs!'
        Assert-True (-not $allTestOut.Contains($sec)) 'SEC-06: Canary credential leaked in captured test output!'
    }
    Write-Host 'PASS: REV-07 / SEC-06 Zero canary credentials in container logs and all captured test outputs'

    Write-Host '=== E2E-08: Main Environment Preservation ==='
    $mainIdAfter = (docker inspect --format '{{.Id}}' $mainConfig.Container).Trim()
    $mainStartedAfter = (docker inspect --format '{{.State.StartedAt}}' $mainConfig.Container).Trim()
    $mainEnvHashAfter = (Get-FileHash -LiteralPath $mainConfig.EnvFile -Algorithm SHA256).Hash
    $mainFpAfter = Get-RoleFingerprint $mainConfig.Container
    Assert-True ($mainIdBefore -ceq $mainIdAfter) 'E2E-08: Main container ID changed'
    Assert-True ($mainStartedBefore -ceq $mainStartedAfter) 'E2E-08: Main container restarted'
    Assert-True ($mainEnvHashBefore -ceq $mainEnvHashAfter) 'E2E-08: Main .env hash changed'
    Assert-True ($mainFpBefore -ceq $mainFpAfter) 'E2E-08: Main credential fingerprint changed'

    $rMain = Invoke-ScriptRaw 'bootstrap.ps1' @('-Mode', 'Verify', '-Target', 'Main')
    Assert-True ($rMain.Code -eq 0 -and $rMain.Output -match 'PASS: Database bootstrap pipeline') 'E2E-08: Main Verify failed'
    Write-Host 'PASS: E2E-08 Main environment preservation'

    $allPassed = $true
    Write-Host 'ALL REV-01..REV-07 & SEC-01..SEC-08 E2E TESTS PASSED'
}
finally {
    $canarySecrets = @()
    if ($allPassed -and $createdResources -and -not $KeepOnSuccess) {
        Write-Host '=== REV-03 CLEANUP: Revalidating Ownership & Removing Disposable Resources ==='
        $inspRaw = docker inspect $e2eConfig.Container
        Assert-True ($LASTEXITCODE -eq 0) 'REV-03: Cleanup inspect failed.'
        $insp = @(($inspRaw | Out-String | ConvertFrom-Json))[0]
        Assert-True ($insp.Id -ceq $recordedContainerId) 'REV-03: Container ID mismatch before cleanup.'
        Assert-True ($insp.Config.Labels.'com.docker.compose.project' -ceq $e2eConfig.Project) 'REV-03: Project label mismatch before cleanup.'
        Assert-True ($insp.Config.Labels.'com.docker.compose.service' -ceq $e2eConfig.Service) 'REV-03: Service label mismatch before cleanup.'
        Assert-True ($insp.Config.Labels.'developer-cloud.purpose' -ceq $e2eConfig.ExpectedPurposeLabel) 'REV-03: Purpose label mismatch before cleanup.'
        $mnt = @($insp.Mounts | Where-Object { $_.Destination -eq '/var/lib/postgresql/data' })
        Assert-True ($mnt.Count -eq 1 -and $mnt[0].Name -ceq $recordedVolumeName) 'REV-03: Volume attachment mismatch before cleanup.'
        Assert-True ((Get-FileHash -LiteralPath $e2eConfig.EnvFile -Algorithm SHA256).Hash -ceq $recordedEnvHash) 'REV-03: Env file hash mismatch before cleanup.'

        docker stop $e2eConfig.Container | Out-Null
        Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker stop failed.'
        docker rm $e2eConfig.Container | Out-Null
        Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker rm failed.'
        docker volume rm $e2eConfig.Volume | Out-Null
        Assert-True ($LASTEXITCODE -eq 0) 'REV-03: docker volume rm failed.'
        Remove-Item -LiteralPath $e2eConfig.EnvFile -Force

        $postContainers = @(docker ps -a --format '{{.Names}}')
        Assert-True ($LASTEXITCODE -eq 0 -and ($postContainers -cnotcontains $e2eConfig.Container)) 'REV-03: Container still present after cleanup.'
        $postVolumes = @(docker volume ls --format '{{.Name}}')
        Assert-True ($LASTEXITCODE -eq 0 -and ($postVolumes -cnotcontains $e2eConfig.Volume)) 'REV-03: Volume still present after cleanup.'
        Assert-True (-not (Test-Path -LiteralPath $e2eConfig.EnvFile)) 'REV-03: Env file still present after cleanup.'
        Write-Host 'PASS: REV-03 Disposable resource ownership verified and absence confirmed'
    }
    elseif ($createdResources -and -not $allPassed) {
        Write-Warning 'Tests failed; disposable E2EFresh resources preserved for diagnosis.'
    }

    if ($hasMutex -and $null -ne $mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
