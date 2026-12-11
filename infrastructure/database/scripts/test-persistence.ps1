$ErrorActionPreference = "Stop"

$container = "developer-cloud-postgres-fresh-test"
$expectedVolume = "developer-cloud_pg_fresh_test"

function Assert-TestContainer {

    $json = docker inspect $container

    if ($LASTEXITCODE -ne 0) {
        throw "Container inspection failed."
    }

    $metadata = @(($json | Out-String | ConvertFrom-Json))[0]

    if ($metadata.HostConfig.NetworkMode -ne "none") {
        throw "Unexpected network configuration."
    }

    if ($metadata.Config.Labels.'developer-cloud.purpose' -ne "fresh-test") {
        throw "Unexpected container identity."
    }

    if (-not $metadata.State.Running) {
        throw "Test container is not running."
    }

    $mounts = @(
        $metadata.Mounts |
            Where-Object {
                $_.Destination -eq "/var/lib/postgresql/data"
            }
    )

    if (
        $mounts.Count -ne 1 -or
        $mounts[0].Type -ne "volume" -or
        $mounts[0].Name -ne $expectedVolume
    ) {
        throw "Unexpected database volume."
    }

    $ports = docker port $container

    if ($LASTEXITCODE -ne 0 -or $ports) {
        throw "Unexpected published ports."
    }

    Remove-Variable metadata, json

    Write-Host "PASS: Isolated container safety checks"
}

function Invoke-TestSql {

    param([string]$Sql)

    $Sql |
        docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Persistence SQL execution failed."
    }
}

function Get-TestFingerprint {

    $sql = @"
SELECT COUNT(*)::text || ':' ||
    encode(
        sha256(
            convert_to(
                string_agg(
                    id::text || ':' || payload,
                    ',' ORDER BY id
                ),
                'UTF8'
            )
        ),
        'hex'
    )
FROM cloud.__persistence_test;
"@

    $result = $sql |
        docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -A -t -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Fingerprint query failed."
    }

    $fingerprint = ($result | Out-String).Trim()

    if ($fingerprint -cnotmatch '^1000:[a-f0-9]{64}$') {
        throw "Invalid test fingerprint."
    }

    return $fingerprint
}

function Invoke-TestSqlFile {

    param([string]$Name)

    $path = Join-Path $PSScriptRoot $Name

    if (-not (Test-Path $path -PathType Leaf)) {
        throw "Missing SQL file: $Name"
    }

    Write-Host "Executing: $Name"

    Invoke-TestSql (Get-Content $path -Raw)
}

$timer = [Diagnostics.Stopwatch]::StartNew()

# Stage 1: Validate test environment.

Assert-TestContainer

foreach ($file in @(
    "verify-authentication.sql",
    "verify-roles.sql",
    "test-permissions.sql"
)) {
    if (-not (Test-Path (Join-Path $PSScriptRoot $file) -PathType Leaf)) {
        throw "Required SQL file missing: $file"
    }
}

# Stage 2: Create committed test data.
# CREATE TABLE intentionally fails if fixture already exists.

$fixtureSql = @"
BEGIN;

SET LOCAL synchronous_commit = on;
SET LOCAL ROLE cloud_migrator;

CREATE TABLE cloud.__persistence_test (
    id integer PRIMARY KEY,
    payload text NOT NULL
);

INSERT INTO cloud.__persistence_test (id, payload)
SELECT
    value,
    'persistence-record-' || value::text
FROM generate_series(1, 1000) AS value;

GRANT SELECT ON cloud.__persistence_test TO cloud_app;

RESET ROLE;

COMMIT;
"@

Invoke-TestSql $fixtureSql

Write-Host "PASS: 1000 committed test records"

# Stage 3: Capture data fingerprint.

$before = Get-TestFingerprint

Write-Host "Fingerprint before restart: $before"

# Stage 4: Restart only the isolated container.

Assert-TestContainer

docker restart --timeout 60 $container

if ($LASTEXITCODE -ne 0) {
    throw "Test container restart failed."
}

# Stage 5: Wait for authenticated database readiness.

$ready = $false

for ($attempt = 1; $attempt -le 60; $attempt++) {

    $previousPreference = $ErrorActionPreference

    try {
        $ErrorActionPreference = "Continue"

        $result = "SELECT 1;" |
            docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -A -t -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    if (
        $exitCode -eq 0 -and
        ($result | Out-String).Trim() -eq "1"
    ) {
        $ready = $true
        break
    }

    Start-Sleep -Seconds 2
}

if (-not $ready) {
    throw "Authenticated readiness timeout."
}

Write-Host "PASS: PostgreSQL restart and authenticated readiness"

Assert-TestContainer

# Stage 6: Verify persisted data.

$after = Get-TestFingerprint

Write-Host "Fingerprint after restart:  $after"

if ($before -cne $after) {
    throw "Data integrity mismatch."
}

Write-Host "PASS: All 1000 records preserved"
Write-Host "PASS: SHA-256 fingerprint unchanged"

# Stage 7: Verify persisted permissions and constraints.

$securitySql = @"
DO `$`$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'cloud'
          AND c.relname = '__persistence_test'
          AND pg_get_userbyid(c.relowner) = 'cloud_migrator'
    ) THEN
        RAISE EXCEPTION 'Unexpected fixture ownership';
    END IF;

    IF NOT has_table_privilege(
        'cloud_app',
        'cloud.__persistence_test',
        'SELECT'
    ) THEN
        RAISE EXCEPTION 'Runtime SELECT permission missing';
    END IF;

    IF has_table_privilege(
        'cloud_app',
        'cloud.__persistence_test',
        'INSERT'
    ) OR has_table_privilege(
        'cloud_app',
        'cloud.__persistence_test',
        'UPDATE'
    ) OR has_table_privilege(
        'cloud_app',
        'cloud.__persistence_test',
        'DELETE'
    ) THEN
        RAISE EXCEPTION 'Unexpected runtime write permission';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'cloud.__persistence_test'::regclass
          AND contype = 'p'
    ) THEN
        RAISE EXCEPTION 'Primary key missing';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_database
        WHERE datname <> 'developer_cloud'
          AND (
              has_database_privilege(
                  'cloud_app', datname, 'CONNECT'
              )
              OR has_database_privilege(
                  'cloud_migrator', datname, 'CONNECT'
              )
          )
    ) THEN
        RAISE EXCEPTION 'Cluster isolation policy changed';
    END IF;

    RAISE NOTICE 'PASS: Schema ownership preserved';
    RAISE NOTICE 'PASS: Runtime permissions preserved';
    RAISE NOTICE 'PASS: Primary key preserved';
    RAISE NOTICE 'PASS: Database ACL preserved';
END
`$`$;
"@

Invoke-TestSql $securitySql

# Stage 8: Repeat security regression.

Invoke-TestSqlFile "verify-authentication.sql"
Invoke-TestSqlFile "verify-roles.sql"
Invoke-TestSqlFile "test-permissions.sql"

# Stage 9: Remove only the dedicated fixture.

Assert-TestContainer

$cleanupSql = @"
BEGIN;

SET LOCAL ROLE cloud_migrator;

DROP TABLE cloud.__persistence_test;

RESET ROLE;

COMMIT;

DO `$`$
BEGIN
    IF to_regclass('cloud.__persistence_test') IS NOT NULL THEN
        RAISE EXCEPTION 'Fixture cleanup failed';
    END IF;
END
`$`$;
"@

Invoke-TestSql $cleanupSql

$timer.Stop()

Write-Host "PASS: Persistence fixture cleanup"

Write-Host ""
Write-Host "PASS: Database persistence and restart validation" -ForegroundColor Green

Write-Host (
    "Total duration: {0:N2} seconds" -f
    $timer.Elapsed.TotalSeconds
)
