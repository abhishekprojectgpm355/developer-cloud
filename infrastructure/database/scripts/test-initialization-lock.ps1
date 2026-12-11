param(
    [ValidateSet("E2EFresh")]
    [string]$Target = "E2EFresh"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot "target-config.ps1")

$root = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
Set-Location $root

$targetConfig = Assert-StandaloneScriptTarget -Target $Target
$container = $targetConfig.Container
$scriptDir = "infrastructure/database/scripts"
$lockKey = 24040651

function Assert-Condition {
    param(
        [bool]$Condition,
        [string]$Message
    )

    if (-not $Condition) {
        throw $Message
    }
}

function Invoke-TestSql {
    param([string]$Sql)

    $previousPreference = $ErrorActionPreference

    try {
        $ErrorActionPreference = "Continue"

        $result = $Sql | docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    return [PSCustomObject]@{
        ExitCode = $exitCode
        Output = ($result | Out-String).Trim()
    }
}

function Invoke-RequiredSql {
    param([string]$Sql)

    $result = Invoke-TestSql $Sql

    Assert-Condition (
        $result.ExitCode -eq 0
    ) "Required SQL execution failed."

    return $result.Output
}

function Get-CatalogFingerprint {

    $query = @'
SELECT encode(
    sha256(
        convert_to(
            jsonb_build_object(
                'roles', (
                    SELECT jsonb_agg(
                        to_jsonb(r) ORDER BY r.rolname
                    )
                    FROM pg_roles r
                    WHERE rolname IN (
                        'cloud_app',
                        'cloud_migrator'
                    )
                ),
                'schemas', (
                    SELECT jsonb_agg(
                        to_jsonb(n) ORDER BY n.nspname
                    )
                    FROM pg_namespace n
                    WHERE nspname IN ('public', 'cloud')
                ),
                'databases', (
                    SELECT jsonb_agg(
                        to_jsonb(d) ORDER BY d.datname
                    )
                    FROM pg_database d
                ),
                'role_settings', (
                    SELECT jsonb_agg(
                        to_jsonb(s)
                        ORDER BY s.setdatabase, s.setrole
                    )
                    FROM pg_db_role_setting s
                ),
                'default_acl', (
                    SELECT jsonb_agg(
                        to_jsonb(a) ORDER BY a.oid
                    )
                    FROM pg_default_acl a
                ),
                'memberships', (
                    SELECT jsonb_agg(
                        to_jsonb(m) ORDER BY m.oid
                    )
                    FROM pg_auth_members m
                )
            )::text,
            'UTF8'
        )
    ),
    'hex'
);
'@

    $value = Invoke-RequiredSql $query

    Assert-Condition (
        $value -cmatch '^[a-f0-9]{64}$'
    ) "Invalid catalog fingerprint."

    return $value
}

Write-Host "STAGE: Disposable target safety"

$checksums = Invoke-RequiredSql "SHOW data_checksums;"
Assert-Condition ($checksums -ceq "on") "Data checksums must be enabled on disposable lock-test target."

Write-Host "STAGE: Initialization SQL validation"

$sqlPath = Join-Path $scriptDir "initialize-database.sql"

$originalHash = (Get-FileHash $sqlPath -Algorithm SHA256).Hash

$initializationSql = Get-Content -LiteralPath $sqlPath -Raw

Assert-Condition (
    $initializationSql -match "pg_advisory_xact_lock\(24040651\)"
) "Expected advisory lock missing."

Assert-Condition (
    $initializationSql -match "lock_timeout\s*=\s*'15s'"
) "Expected lock timeout missing."

$before = Get-CatalogFingerprint

Write-Host "PASS: Initialization lock configuration"
Write-Host "PASS: Fresh catalog baseline captured"

Write-Host "STAGE: Advisory lock holder"

$lockQuery = @'
SELECT COUNT(*)
FROM pg_locks
WHERE locktype = 'advisory'
AND database = (
    SELECT oid FROM pg_database
    WHERE datname = current_database()
)
AND classid = 0
AND objid = 24040651
AND objsubid = 1;
'@

Assert-Condition (
    (Invoke-RequiredSql $lockQuery) -eq "0"
) "Unexpected existing advisory lock."

$job = $null

try {

    $job = Start-Job -ArgumentList $container, $lockKey -ScriptBlock {

        param($target, $key)

        $ErrorActionPreference = "Continue"

        $sql = @(
            "BEGIN;"
            "SELECT pg_advisory_xact_lock($key);"
            "SELECT pg_sleep(45);"
            "COMMIT;"
        ) -join "`n"

        $result = $sql | docker exec -i $target sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; export PGAPPNAME=cloud_fault_lock_holder; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

        $exitCode = $LASTEXITCODE

        [PSCustomObject]@{
            ExitCode = $exitCode
            Output = ($result | Out-String).Trim()
        }
    }

    $holderQuery = @'
SELECT COUNT(*)
FROM pg_locks l
JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.locktype = 'advisory'
AND l.classid = 0
AND l.objid = 24040651
AND l.objsubid = 1
AND l.granted
AND a.application_name = 'cloud_fault_lock_holder'
AND a.datname = current_database();
'@

    $acquired = $false

    for ($i = 0; $i -lt 30; $i++) {

        if ((Invoke-RequiredSql $holderQuery) -eq "1") {
            $acquired = $true
            break
        }

        Start-Sleep -Milliseconds 500
    }

    Assert-Condition $acquired "Lock holder did not acquire advisory lock."

    Write-Host "PASS: Independent session holds advisory lock"

    Write-Host "STAGE: Initialization lock timeout"

    $timer = [System.Diagnostics.Stopwatch]::StartNew()

    $result = Invoke-TestSql ("\set expected_state 'ANY'`n" + $initializationSql)

    $timer.Stop()

    $seconds = $timer.Elapsed.TotalSeconds

    Assert-Condition (
        $result.ExitCode -eq 3
    ) "Unexpected initialization exit code."

    Assert-Condition (
        $result.Output -match 'canceling statement due to lock timeout'
    ) "Expected PostgreSQL lock timeout missing."

    Assert-Condition (
        $result.Output -notmatch 'INIT_STATE: FRESH'
    ) "Initialization entered fresh branch."

    Assert-Condition (
        $result.Output -notmatch 'INIT_STATE: EXISTING'
    ) "Initialization entered existing branch."

    Assert-Condition (
        $result.Output -notmatch 'PASS: Initialization transaction completed'
    ) "Unexpected initialization completion."

    Assert-Condition (
        $seconds -ge 14 -and $seconds -le 25
    ) "Unexpected lock timeout duration."

    Assert-Condition (
        (Invoke-RequiredSql $holderQuery) -eq "1"
    ) "Lock holder no longer active."

    Write-Host "PASS: Advisory lock timeout triggered"
    Write-Host "PASS: Initialization branch not entered"
    Write-Host "PASS: Transaction completion prevented"

    Write-Host (
        "Timeout duration: {0:N2} seconds" -f $seconds
    )

    Write-Host "STAGE: Post-timeout catalog verification"

    $after = Get-CatalogFingerprint

    Assert-Condition (
        $before -ceq $after
    ) "Catalog changed after lock timeout."

    Write-Host "PASS: Catalog unchanged after timeout"

    Write-Host "STAGE: Lock holder completion"

    $completed = Wait-Job -Job $job -Timeout 60

    Assert-Condition (
        $null -ne $completed
    ) "Lock holder completion timeout."

    Assert-Condition (
        $job.State -eq "Completed"
    ) "Lock holder job did not complete."

    $jobResult = @(Receive-Job -Job $job)

    Assert-Condition (
        $jobResult.Count -eq 1
    ) "Unexpected lock holder output."

    Assert-Condition (
        $jobResult[0].ExitCode -eq 0
    ) "Lock holder SQL failed."

    Assert-Condition (
        (Invoke-RequiredSql $lockQuery) -eq "0"
    ) "Advisory lock not released."

    Write-Host "PASS: Lock holder completed"
    Write-Host "PASS: Advisory lock released"
}
finally {

    if ($null -ne $job) {

        if ($job.State -eq "Running") {

            $null = Wait-Job -Job $job -Timeout 60
        }

        if ($job.State -ne "Running") {

            Remove-Job -Job $job
        }
        else {

            Write-Warning "Lock holder still active. Do not rerun."
        }
    }
}

Write-Host "STAGE: Final integrity verification"

$final = Get-CatalogFingerprint

Assert-Condition (
    $before -ceq $final
) "Final catalog differs from baseline."

Assert-Condition (
    (Get-FileHash $sqlPath -Algorithm SHA256).Hash -ceq $originalHash
) "Initialization SQL unexpectedly changed."

Write-Host "PASS: Original catalog preserved"
Write-Host "PASS: Original initialization SQL unchanged"

$checksumsFinal = Invoke-RequiredSql "SHOW data_checksums;"
Assert-Condition ($checksumsFinal -ceq "on") "Final data_checksums verification failed."

Write-Host "PASS: Advisory lock timeout test completed"