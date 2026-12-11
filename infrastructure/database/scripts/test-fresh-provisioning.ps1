$ErrorActionPreference = "Stop"

$container = "developer-cloud-postgres-fresh-test"
$expectedVolume = "developer-cloud_pg_fresh_test"

function New-SecurePassword {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()

    try {
        $rng.GetBytes($bytes)
        return ([BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $rng.Dispose()
    }
}

function Invoke-TestSql {
    param([string]$Sql)

    $Sql |
        docker exec -i $container sh -c 'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -U cloud_bootstrap -d developer_cloud'

    if ($LASTEXITCODE -ne 0) {
        throw "Fresh database SQL execution failed."
    }
}

function Invoke-TestSqlFile {
    param([string]$Name)

    $path = Join-Path $PSScriptRoot $Name

    if (-not (Test-Path $path -PathType Leaf)) {
        throw "Required SQL file missing: $Name"
    }

    Write-Host ""
    Write-Host "Executing: $Name" -ForegroundColor Cyan

    Invoke-TestSql (Get-Content $path -Raw)
}

# Stage 1: Validate isolated test container.

$metadataJson = docker inspect $container

if ($LASTEXITCODE -ne 0) {
    throw "Test container inspection failed."
}

$metadata = @(
    ($metadataJson | Out-String | ConvertFrom-Json)
)[0]

if ($metadata.HostConfig.NetworkMode -ne "none") {
    throw "Test network isolation failed."
}

if ($metadata.Config.Labels.'developer-cloud.purpose' -ne "fresh-test") {
    throw "Unexpected container label."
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

Remove-Variable metadata, metadataJson

Write-Host "PASS: Fresh test container safety checks"

# Stage 2: Validate required SQL files.

$requiredFiles = @(
    "provision-roles.sql",
    "harden-cluster.sql",
    "verify-authentication.sql",
    "verify-roles.sql",
    "test-permissions.sql"
)

foreach ($file in $requiredFiles) {
    if (-not (Test-Path (Join-Path $PSScriptRoot $file) -PathType Leaf)) {
        throw "Missing required file: $file"
    }
}

Write-Host "PASS: Required SQL files"

# Stage 3: Prevent accidental reprovisioning.

$preflightSql = @"
DO `$`$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname IN ('cloud_app', 'cloud_migrator')
    ) THEN
        RAISE EXCEPTION 'Restricted roles already exist';
    END IF;
END
`$`$;
"@

Invoke-TestSql $preflightSql

Write-Host "PASS: Fresh role state verified"

# Stage 4: Generate independent test credentials.

$appPassword = New-SecurePassword
$migratorPassword = New-SecurePassword

$roles = [ordered]@{
    cloud_app = $appPassword
    cloud_migrator = $migratorPassword
}

try {
    $header = @"
\set app_password '$appPassword'
\set migrator_password '$migratorPassword'
"@

    $provisionSql = Get-Content (
        Join-Path $PSScriptRoot "provision-roles.sql"
    ) -Raw

    Invoke-TestSql ($header + "`n" + $provisionSql)

    Write-Host "PASS: Fresh database role provisioning"

    # Stage 5: Apply and verify security policy.

    Invoke-TestSqlFile "harden-cluster.sql"
    Invoke-TestSqlFile "verify-authentication.sql"
    Invoke-TestSqlFile "verify-roles.sql"
    Invoke-TestSqlFile "test-permissions.sql"

    # Stage 6: Verify actual session security.

    foreach ($role in $roles.Keys) {

        $inputSql = @"
$($roles[$role])
DO `$`$
BEGIN
    IF session_user <> '$role'
        OR current_user <> '$role'
        OR current_database() <> 'developer_cloud'
        OR current_schema() IS DISTINCT FROM 'cloud'
    THEN
        RAISE EXCEPTION 'Unexpected session identity';
    END IF;

    BEGIN
        EXECUTE 'SET ROLE cloud_bootstrap';
        RAISE EXCEPTION 'Bootstrap escalation allowed';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'PASS: Bootstrap escalation blocked';
    END;

    IF session_user = 'cloud_app' THEN
        BEGIN
            EXECUTE 'SET ROLE cloud_migrator';
            RAISE EXCEPTION 'Migrator escalation allowed';
        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE 'PASS: Migrator escalation blocked';
        END;
    END IF;
END
`$`$;
"@

        $inputSql |
            docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d developer_cloud' $role

        if ($LASTEXITCODE -ne 0) {
            throw "Fresh session test failed: $role"
        }

        Write-Host "PASS: Fresh session security for $role"
    }

    # Stage 7: Verify cluster isolation.

    $passed = 0

    foreach ($role in $roles.Keys) {
        foreach ($database in @(
            "developer_cloud",
            "postgres",
            "template0",
            "template1"
        )) {

            $inputSql = "$($roles[$role])`nSELECT current_database();"

            $previousPreference = $ErrorActionPreference

            try {
                $ErrorActionPreference = "Continue"

                $result = $inputSql |
                    docker exec -i $container sh -c 'IFS= read -r PGPASSWORD; PGPASSWORD=$(printf %s "$PGPASSWORD" | tr -d "\r"); export PGPASSWORD; exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$0" -d "$1"' $role $database 2>&1

                $exitCode = $LASTEXITCODE
            }
            finally {
                $ErrorActionPreference = $previousPreference
            }

            $output = $result | Out-String

            if ($database -eq "developer_cloud") {
                if ($exitCode -ne 0) {
                    throw "Authorized connection failed: $role"
                }

                Write-Host "PASS: $role -> $database allowed"
            }
            else {
                if ($exitCode -eq 0) {
                    throw "Unauthorized connection: $role -> $database"
                }

                if ($output -notmatch 'pg_hba.conf rejects connection|no pg_hba.conf entry|permission denied for database|not currently accepting connections') {
                    throw "Unexpected connection failure."
                }

                Write-Host "PASS: $role -> $database blocked"
            }

            $passed++
        }
    }

    if ($passed -ne 8) {
        throw "Incomplete cluster isolation tests."
    }

    Write-Host "PASS: $passed/8 fresh cluster isolation tests"

    Write-Host ""
    Write-Host "PASS: Fresh database provisioning and security regression" -ForegroundColor Green
}
finally {
    $roles.Clear()

    Remove-Variable appPassword, migratorPassword, header, inputSql, roles, result, output `
        -ErrorAction SilentlyContinue
}
