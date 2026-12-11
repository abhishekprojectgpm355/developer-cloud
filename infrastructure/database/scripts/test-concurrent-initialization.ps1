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
    ) "Required SQL failed. Raw output withheld."

    return $result.Output
}

function New-TestPassword {

    $bytes = New-Object byte[] 32

    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

    try {
        $rng.GetBytes($bytes)

        return [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $rng.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

function Start-Initializer {
    param(
        [string]$Name,
        [string]$Sql
    )

    Start-Job -ArgumentList $container, $Name, $Sql -ScriptBlock {

        param($target, $applicationName, $payload)

        $ErrorActionPreference = "Continue"

        $result = $payload | docker exec -i $target sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; export PGAPPNAME=$0; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' $applicationName 2>&1

        $exitCode = $LASTEXITCODE

        [PSCustomObject]@{
            ExitCode = $exitCode
            Output = ($result | Out-String).Trim()
        }
    }
}

function Test-RoleLogin {
    param(
        [string]$Role,
        [string]$Password,
        [bool]$ShouldSucceed
    )

    $sql = "SELECT session_user || ':' || current_user || ':' || current_database() || ':' || current_schema();"

    $payload = $Password + "`n" + $sql

    $previousPreference = $ErrorActionPreference

    try {
        $ErrorActionPreference = "Continue"

        $result = $payload | docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d developer_cloud' $Role 2>&1

        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    $output = ($result | Out-String).Trim()

    if ($ShouldSucceed) {

        $expected = "${Role}:${Role}:developer_cloud:cloud"

        Assert-Condition (
            $exitCode -eq 0
        ) "Winning credential authentication failed."

        Assert-Condition (
            $output -ceq $expected
        ) "Unexpected authenticated identity."

        Write-Host "PASS: Winning credential accepted ($Role)"
    }
    else {

        Assert-Condition (
            $exitCode -ne 0
        ) "Losing credential unexpectedly accepted."

        Assert-Condition (
            $output -match 'password authentication failed'
        ) "Expected authentication rejection missing."

        Write-Host "PASS: Losing credential rejected ($Role)"
    }
}

Write-Host "STAGE: Disposable target safety verification"

$checksums = Invoke-RequiredSql "SHOW data_checksums;"
Assert-Condition ($checksums -ceq "on") "Data checksums must be enabled on disposable concurrency-test target."

Write-Host "STAGE: Initialization SQL validation"

$sqlPath = Join-Path $scriptDir "initialize-database.sql"

$originalHash = (Get-FileHash $sqlPath -Algorithm SHA256).Hash

$originalSql = Get-Content -LiteralPath $sqlPath -Raw

$lockStatement = "SELECT pg_advisory_xact_lock(24040651);"

$lockIndex = $originalSql.IndexOf(
    $lockStatement,
    [StringComparison]::Ordinal
)

Assert-Condition (
    $lockIndex -ge 0
) "Expected initialization lock missing."

$freshIndex = $originalSql.IndexOf(
    "INIT_STATE: FRESH",
    [StringComparison]::Ordinal
)

Assert-Condition (
    $freshIndex -gt $lockIndex
) "Unexpected initialization SQL structure."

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

Write-Host "PASS: Initialization SQL validated"
Write-Host "PASS: No existing advisory lock"

Write-Host "STAGE: Independent candidate credentials"

$passwords = @()

while ($passwords.Count -lt 4) {

    $candidate = New-TestPassword

    if ($passwords -cnotcontains $candidate) {
        $passwords += $candidate
    }
}

$appA = $passwords[0]
$migratorA = $passwords[1]
$appB = $passwords[2]
$migratorB = $passwords[3]

Write-Host "PASS: Four distinct candidate credentials"

Write-Host "STAGE: Controlled concurrency preparation"

$barrier = @'

DO $concurrency$
DECLARE
    deadline timestamptz :=
        clock_timestamp() + interval '30 seconds';
BEGIN
    LOOP
        IF EXISTS (
            SELECT 1
            FROM pg_locks l
            JOIN pg_stat_activity a
                ON a.pid = l.pid
            WHERE l.locktype = 'advisory'
              AND l.classid = 0
              AND l.objid = 24040651
              AND l.objsubid = 1
              AND NOT l.granted
              AND a.application_name =
                  'cloud_fault_initializer_b'
              AND a.datname = current_database()
        ) THEN
            RAISE NOTICE
                'CONCURRENT_WAIT_CONFIRMED';
            EXIT;
        END IF;

        IF clock_timestamp() >= deadline THEN
            RAISE EXCEPTION
                'CONCURRENCY_BARRIER_TIMEOUT';
        END IF;

        PERFORM pg_sleep(0.1);
    END LOOP;
END
$concurrency$;

'@

$insertionPoint = $lockIndex + $lockStatement.Length

$sqlA = $originalSql.Insert(
    $insertionPoint,
    "`n" + $barrier + "`n"
)

$headerA = @(
    "\set expected_state 'ANY'"
    "\set app_password '$appA'"
    "\set migrator_password '$migratorA'"
) -join "`n"

$headerB = @(
    "\set expected_state 'ANY'"
    "\set app_password '$appB'"
    "\set migrator_password '$migratorB'"
) -join "`n"

$payloadA = $headerA + "`n" + $sqlA
$payloadB = $headerB + "`n" + $originalSql

$holderQuery = @'
SELECT COUNT(*)
FROM pg_locks l
JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.locktype = 'advisory'
AND l.classid = 0
AND l.objid = 24040651
AND l.objsubid = 1
AND l.granted
AND a.application_name = 'cloud_fault_initializer_a'
AND a.datname = current_database();
'@

$jobA = $null
$jobB = $null

try {

    Write-Host "STAGE: Start initializer A"

    $jobA = Start-Initializer `
        -Name "cloud_fault_initializer_a" `
        -Sql $payloadA

    $acquired = $false

    for ($i = 0; $i -lt 30; $i++) {

        if ((Invoke-RequiredSql $holderQuery) -eq "1") {
            $acquired = $true
            break
        }

        Start-Sleep -Milliseconds 300
    }

    Assert-Condition $acquired "Initializer A did not acquire lock."

    Write-Host "PASS: Initializer A acquired advisory lock"

    Write-Host "STAGE: Start competing initializer B"

    $jobB = Start-Initializer `
        -Name "cloud_fault_initializer_b" `
        -Sql $payloadB

    $completed = @(
        Wait-Job -Job @($jobA, $jobB) -Timeout 90
    )

    Assert-Condition (
        $completed.Count -eq 2
    ) "Concurrent initialization completion timeout."

    Assert-Condition (
        $jobA.State -eq "Completed" -and
        $jobB.State -eq "Completed"
    ) "Initializer job failed."

    $resultA = @(Receive-Job -Job $jobA)
    $resultB = @(Receive-Job -Job $jobB)

    Assert-Condition (
        $resultA.Count -eq 1 -and
        $resultB.Count -eq 1
    ) "Unexpected initializer output."

    Assert-Condition (
        $resultA[0].ExitCode -eq 0
    ) "Initializer A failed. Raw output withheld."

    Assert-Condition (
        $resultB[0].ExitCode -eq 0
    ) "Initializer B failed. Raw output withheld."

    Assert-Condition (
        $resultA[0].Output -match
            'CONCURRENT_WAIT_CONFIRMED'
    ) "Actual overlapping sessions not confirmed."

    Assert-Condition (
        $resultA[0].Output -match 'INIT_STATE: FRESH'
    ) "Initializer A did not select FRESH."

    Assert-Condition (
        $resultA[0].Output -notmatch 'INIT_STATE: EXISTING'
    ) "Unexpected branch in initializer A."

    Assert-Condition (
        $resultB[0].Output -match 'INIT_STATE: EXISTING'
    ) "Initializer B did not select EXISTING."

    Assert-Condition (
        $resultB[0].Output -notmatch 'INIT_STATE: FRESH'
    ) "Competing initializer entered FRESH branch."

    foreach ($result in @($resultA[0], $resultB[0])) {

        Assert-Condition (
            $result.Output -match
                'PASS: Initialization transaction completed'
        ) "Initialization completion marker missing."
    }

    Write-Host "PASS: Actual overlapping sessions confirmed"
    Write-Host "PASS: Initializer A selected FRESH"
    Write-Host "PASS: Initializer B selected EXISTING"
    Write-Host "PASS: Both transactions completed"

    Assert-Condition (
        (Invoke-RequiredSql $lockQuery) -eq "0"
    ) "Advisory lock remains active."

    Write-Host "PASS: Advisory locks released"

    Write-Host "STAGE: Final database state"

    $stateQuery = @'
SELECT
    (
        SELECT COUNT(*)
        FROM pg_roles
        WHERE rolname IN (
            'cloud_app',
            'cloud_migrator'
        )
    )::text
    || ':' ||
    (
        SELECT COUNT(*)
        FROM pg_namespace
        WHERE nspname = 'cloud'
    )::text;
'@

    Assert-Condition (
        (Invoke-RequiredSql $stateQuery) -ceq "2:1"
    ) "Unexpected final initialization state."

    Write-Host "PASS: Exactly two restricted roles"
    Write-Host "PASS: Exactly one cloud schema"

    Write-Host "STAGE: Credential preservation"

    Test-RoleLogin "cloud_app" $appA $true
    Test-RoleLogin "cloud_migrator" $migratorA $true

    Test-RoleLogin "cloud_app" $appB $false
    Test-RoleLogin "cloud_migrator" $migratorB $false

    Write-Host "PASS: Winning credentials preserved"
    Write-Host "PASS: Competing credentials rejected"

    Write-Host "STAGE: Database security regression"

    foreach ($file in @(
        "verify-authentication.sql",
        "verify-roles.sql",
        "test-permissions.sql"
    )) {

        $sql = Get-Content -LiteralPath (
            Join-Path $scriptDir $file
        ) -Raw

        $result = Invoke-TestSql $sql

        Assert-Condition (
            $result.ExitCode -eq 0
        ) "Security regression failed: $file"

        Write-Host "PASS: $file"
    }

    Test-RoleLogin "cloud_app" $appA $true
    Test-RoleLogin "cloud_migrator" $migratorA $true

    Assert-Condition (
        (Get-FileHash $sqlPath -Algorithm SHA256).Hash -ceq
            $originalHash
    ) "Original initialization SQL changed."

    Write-Host "PASS: Original initialization SQL unchanged"
    Write-Host "PASS: Concurrent initialization safety"
    Write-Host "PASS: Concurrent initialization tests completed"
}
finally {

    foreach ($job in @($jobA, $jobB)) {

        if ($null -ne $job) {

            if ($job.State -eq "Running") {
                $null = Wait-Job -Job $job -Timeout 90
            }

            if ($job.State -in @(
                "Completed", "Failed", "Stopped"
            )) {
                Remove-Job -Job $job
            }
            else {
                Write-Warning "Initializer job still active. Do not rerun."
            }
        }
    }

    Remove-Variable `
        passwords, candidate, appA, migratorA, appB, migratorB, `
        headerA, headerB, payloadA, payloadB `
        -ErrorAction SilentlyContinue
}