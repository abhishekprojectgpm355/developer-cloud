$ErrorActionPreference = "Stop"

$root = (Resolve-Path (
    Join-Path $PSScriptRoot "../../.."
)).Path

$container = "developer-cloud-postgres-fresh-test"
$previous = "developer-cloud-postgres-fresh-test-previous"
$volume = "developer-cloud_pg_fresh_test"

$timer = [Diagnostics.Stopwatch]::StartNew()

function Get-ContainerMetadata {
    param([string]$Name)

    $json = docker inspect $Name

    if ($LASTEXITCODE -ne 0) {
        throw "Container inspection failed: $Name"
    }

    return @(($json | Out-String | ConvertFrom-Json))[0]
}

function Assert-TestContainer {
    param($Metadata)

    if (
        $Metadata.HostConfig.NetworkMode -ne "none" -or
        $Metadata.Config.Labels.'developer-cloud.purpose' -ne "fresh-test"
    ) {
        throw "Unexpected container identity."
    }

    $mounts = @(
        $Metadata.Mounts |
            Where-Object {
                $_.Destination -eq "/var/lib/postgresql/data"
            }
    )

    if (
        $mounts.Count -ne 1 -or
        $mounts[0].Type -ne "volume" -or
        $mounts[0].Name -ne $volume
    ) {
        throw "Unexpected persistent volume."
    }

    if ($Metadata.HostConfig.PortBindings) {
        $bindings = @(
            $Metadata.HostConfig.PortBindings.PSObject.Properties
        )

        if ($bindings.Count -gt 0) {
            throw "Unexpected published ports."
        }
    }
}

function Invoke-TestSql {
    param([string]$Sql)

    $Sql |
        docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Recreation SQL execution failed."
    }
}

function Get-Fingerprint {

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
FROM cloud.__recreation_test;
"@

    $result = $sql |
        docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -A -t -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Fingerprint query failed."
    }

    $fingerprint = ($result | Out-String).Trim()

    if ($fingerprint -cnotmatch '^1000:[a-f0-9]{64}$') {
        throw "Invalid recreation fingerprint."
    }

    return $fingerprint
}

# Stage 1: Preflight validation.

$original = Get-ContainerMetadata $container

Assert-TestContainer $original

if (-not $original.State.Running) {
    throw "Original test container is not running."
}

$originalId = $original.Id
$originalImageId = $original.Image
$image = $original.Config.Image

if ($image -notmatch '@sha256:[a-f0-9]{64}$') {
    throw "Image reference is not digest-pinned."
}

$names = @(docker ps -a --format '{{.Names}}')

if ($LASTEXITCODE -ne 0) {
    throw "Container inventory failed."
}

if ($names -contains $previous) {
    throw "Previous rollback container already exists."
}

$attached = @(
    docker ps -a --filter "volume=$volume" --format '{{.Names}}'
)

if (
    $LASTEXITCODE -ne 0 -or
    $attached.Count -ne 1 -or
    $attached[0] -ne $container
) {
    throw "Unexpected test volume attachment."
}

$configDir = Join-Path $root "infrastructure/database/config"
$postgresConfig = Join-Path $configDir "postgresql.conf"
$hbaConfig = Join-Path $configDir "pg_hba.conf"

foreach ($file in @($postgresConfig, $hbaConfig)) {
    if (-not (Test-Path $file -PathType Leaf)) {
        throw "Required configuration missing."
    }
}

$requiredSql = @(
    "verify-authentication.sql",
    "verify-roles.sql",
    "test-permissions.sql"
)

foreach ($file in $requiredSql) {
    if (-not (Test-Path (Join-Path $PSScriptRoot $file) -PathType Leaf)) {
        throw "Required SQL file missing: $file"
    }
}

$passwordEntries = @(
    $original.Config.Env |
        Where-Object { $_ -match '^POSTGRES_PASSWORD=' }
)

if ($passwordEntries.Count -ne 1) {
    throw "Test bootstrap credential missing."
}

$testPassword = $passwordEntries[0].Substring(
    "POSTGRES_PASSWORD=".Length
)

if ($testPassword -cnotmatch '^[a-f0-9]{64}$') {
    throw "Unexpected test credential format."
}

Remove-Variable passwordEntries

Write-Host "PASS: Recreation preflight validation"

$previousPassword = [Environment]::GetEnvironmentVariable(
    "POSTGRES_PASSWORD", "Process"
)

try {
    # Stage 2: Create committed test records.

    $fixtureSql = @"
BEGIN;

SET LOCAL synchronous_commit = on;
SET LOCAL ROLE cloud_migrator;

CREATE TABLE cloud.__recreation_test (
    id integer PRIMARY KEY,
    payload text NOT NULL
);

INSERT INTO cloud.__recreation_test (id, payload)
SELECT value, 'recreation-record-' || value::text
FROM generate_series(1, 1000) AS value;

GRANT SELECT ON cloud.__recreation_test TO cloud_app;

RESET ROLE;

COMMIT;
"@

    Invoke-TestSql $fixtureSql

    $before = Get-Fingerprint

    Write-Host "Fingerprint before recreation: $before"

    # Stage 3: Stop and retain original container.

    docker stop --timeout 60 $container

    if ($LASTEXITCODE -ne 0) {
        throw "Original container stop failed."
    }

    docker rename $container $previous

    if ($LASTEXITCODE -ne 0) {
        throw "Original container rename failed."
    }

    Write-Host "PASS: Original container retained for rollback"

    # Stage 4: Create replacement container.

    $env:POSTGRES_PASSWORD = $testPassword

    $dockerArgs = @(
        "run"
        "-d"
        "--name", $container
        "--label", "developer-cloud.purpose=fresh-test"
        "--network", "none"
        "--memory", "1g"
        "--cpus", "1"
        "--shm-size", "128m"
        "--security-opt", "no-new-privileges:true"
        "--stop-signal", "SIGINT"
        "--env", "POSTGRES_PASSWORD"
        "--env", "POSTGRES_USER=cloud_bootstrap"
        "--env", "POSTGRES_DB=developer_cloud"
        "--env", "POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256"
        "--mount", "type=volume,source=$volume,target=/var/lib/postgresql/data"
        "--mount", "type=bind,source=$postgresConfig,target=/etc/postgresql/postgresql.conf,readonly"
        "--mount", "type=bind,source=$hbaConfig,target=/etc/postgresql/pg_hba.conf,readonly"
        $image
        "postgres"
        "-c"
        "config_file=/etc/postgresql/postgresql.conf"
    )

    docker @dockerArgs

    if ($LASTEXITCODE -ne 0) {
        throw "Replacement container creation failed."
    }

    # Stage 5: Authenticated readiness.

    $ready = $false

    for ($attempt = 1; $attempt -le 60; $attempt++) {

        $oldPreference = $ErrorActionPreference

        try {
            $ErrorActionPreference = "Continue"

            $result = "SELECT 1;" |
                docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -A -t -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud' 2>&1

            $exitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $oldPreference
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
        throw "Replacement readiness timeout."
    }

    # Stage 6: Verify replacement identity.

    $replacement = Get-ContainerMetadata $container

    Assert-TestContainer $replacement

    if ($replacement.Id -eq $originalId) {
        throw "Container ID did not change."
    }

    if ($replacement.Image -ne $originalImageId) {
        throw "Replacement image mismatch."
    }

    $oldContainer = Get-ContainerMetadata $previous

    if ($oldContainer.State.Running) {
        throw "Original container unexpectedly running."
    }

    Write-Host "PASS: New container identity"
    Write-Host "PASS: Original image preserved"
    Write-Host "PASS: Persistent volume reattached"
    Write-Host "PASS: Network isolation preserved"

    # Stage 7: Verify data integrity.

    $after = Get-Fingerprint

    Write-Host "Fingerprint after recreation:  $after"

    if ($before -cne $after) {
        throw "Recreation data integrity mismatch."
    }

    Write-Host "PASS: All 1000 records preserved"
    Write-Host "PASS: SHA-256 fingerprint unchanged"

    # Stage 8: Verify persisted database security.

    $securitySql = @"
DO `$`$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_class
        WHERE oid = 'cloud.__recreation_test'::regclass
          AND pg_get_userbyid(relowner) = 'cloud_migrator'
    ) THEN
        RAISE EXCEPTION 'Unexpected fixture ownership';
    END IF;

    IF NOT has_table_privilege(
        'cloud_app',
        'cloud.__recreation_test',
        'SELECT'
    ) THEN
        RAISE EXCEPTION 'Runtime SELECT permission missing';
    END IF;

    IF has_table_privilege(
        'cloud_app',
        'cloud.__recreation_test',
        'INSERT'
    ) OR has_table_privilege(
        'cloud_app',
        'cloud.__recreation_test',
        'UPDATE'
    ) OR has_table_privilege(
        'cloud_app',
        'cloud.__recreation_test',
        'DELETE'
    ) THEN
        RAISE EXCEPTION 'Unexpected write permissions';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'cloud.__recreation_test'::regclass
          AND contype = 'p'
    ) THEN
        RAISE EXCEPTION 'Primary key missing';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_database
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
        RAISE EXCEPTION 'Database isolation changed';
    END IF;

    RAISE NOTICE 'PASS: Ownership preserved';
    RAISE NOTICE 'PASS: Runtime permissions preserved';
    RAISE NOTICE 'PASS: Primary key preserved';
    RAISE NOTICE 'PASS: Database ACL preserved';
END
`$`$;
"@

    Invoke-TestSql $securitySql

    foreach ($file in $requiredSql) {

        Write-Host "Executing: $file"

        Invoke-TestSql (
            Get-Content (Join-Path $PSScriptRoot $file) -Raw
        )
    }

    # Stage 9: Remove dedicated test fixture.

    Invoke-TestSql @"
BEGIN;
SET LOCAL ROLE cloud_migrator;
DROP TABLE cloud.__recreation_test;
RESET ROLE;
COMMIT;
"@

    Write-Host "PASS: Recreation fixture cleanup"

    # Stage 10: Remove only the stopped original container.
    # Never remove its persistent volume.

    $oldContainer = Get-ContainerMetadata $previous

    Assert-TestContainer $oldContainer

    if (
        $oldContainer.Id -ne $originalId -or
        $oldContainer.State.Running
    ) {
        throw "Original container cleanup safety check failed."
    }

    docker rm $previous

    if ($LASTEXITCODE -ne 0) {
        throw "Original container cleanup failed."
    }

    Write-Host "PASS: Original stopped container removed"

    $timer.Stop()

    Write-Host ""
    Write-Host "PASS: Container recreation and persistence validation" -ForegroundColor Green

    Write-Host (
        "Total duration: {0:N2} seconds" -f
        $timer.Elapsed.TotalSeconds
    )
}
catch {
    Write-Host ""
    Write-Host "FAIL: Recreation pipeline stopped." -ForegroundColor Red
    Write-Host "Inspect test containers before retrying."
    Write-Host "Never start both containers on the same volume."

    throw
}
finally {
    [Environment]::SetEnvironmentVariable(
        "POSTGRES_PASSWORD",
        $previousPassword,
        "Process"
    )

    Remove-Variable testPassword, previousPassword, original, replacement, oldContainer `
        -ErrorAction SilentlyContinue
}

